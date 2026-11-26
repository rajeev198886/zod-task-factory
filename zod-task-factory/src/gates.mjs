// Stage 3: validation gates. A candidate blueprint becomes a task only if every gate passes.
// Gates are ordered cheap → expensive and short-circuit on first failure.
//
//   schema        blueprint is well-formed
//   novelty       the feature does not already exist at the base commit
//   scope         the request is a feature / behaviour change, not a bug fix
//   anchors       the reference solution still applies to this commit
//   solvability   every new identifier the hidden tests need is named in the prompt
//   no_leak       the prompt does not paste the hidden tests
//   fail_before   hidden tests FAIL on the untouched base commit (and for the right reason)
//   pass_after    hidden tests PASS with the reference patch applied
//   flaky         ... on every repeat run
//   regression    previously-passing tests still pass with the patch applied
//   lint          the patch is clean under the repo's own formatter/linter
//   size          the patch and tests are a realistic, non-trivial size
import fs from "node:fs";
import path from "node:path";
import { AnchorError, applyPlan, planEdits } from "./edits.mjs";
import { restoreTree } from "./repo.mjs";
import { git, run, tokens, writeFile } from "./util.mjs";
import { classifyFailure, runVitest, summariseClasses } from "./vitest.mjs";

const REQUIRED = ["id", "title", "kind", "area", "prompt", "tests", "solution", "publicApi"];

export function extractNewSurface(testSources, vocabulary) {
  const found = new Set();
  for (const src of testSources) {
    // strip string literals and comments so quoted data does not count as identifiers
    const code = src.replace(/\/\/.*$/gm, "").replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    for (const m of code.matchAll(/\.([A-Za-z_$][\w$]*)\s*[(<]/g)) found.add(m[1]);
    for (const m of code.matchAll(/\bz\w*\.([A-Za-z_$][\w$]*)/g)) found.add(m[1]);
    // option keys are not auto-detected (too noisy: test data uses arbitrary keys); blueprints declare them in publicApi
  }
  return [...found].filter((w) => !vocabulary.has(w) && !JS_BUILTINS.has(w) && !TEST_WORDS.has(w) && !/^(get|set)(UTC)?[A-Z]/.test(w) && !/^to(Have|Be|Match|Contain|Equal|Throw|Strict|Resolve|Reject)/.test(w));
}

const JS_BUILTINS = new Set(
  "parse safeParse parseAsync safeParseAsync issues success error data path message code input push map filter join keys values entries has add get set size length test toBe toEqual toThrow toBeDefined toBeUndefined toMatchObject toHaveLength toStrictEqual toBeInstanceOf toContain toBeTruthy toBeFalsy not resolves rejects expectTypeOf toEqualTypeOf toBeString toBeNumber toBeBoolean toBeArray toBeObject toMatchTypeOf describe it expect getTime toISOString setSystemTime useFakeTimers useRealTimers advanceTimersByTime now fn spyOn mock slice sort reduce concat trim toLowerCase toUpperCase some every find includes startsWith endsWith getUTCDay getUTCFullYear setUTCDate UTC from of assign defineProperty getPrototypeOf create hasOwnProperty call apply bind then catch finally stringify toString valueOf instance name cause".split(" ")
);
const TEST_WORDS = new Set(["a", "b", "c", "x", "y", "id", "ok", "i", "n", "k", "v", "key", "item", "foo", "bar", "baz"]);

export function validateBlueprint(bp) {
  const missing = REQUIRED.filter((k) => bp[k] == null);
  if (missing.length) return `missing fields: ${missing.join(", ")}`;
  if (!["feature", "behavior-change"].includes(bp.kind)) return `kind must be feature|behavior-change, got ${bp.kind}`;
  if (!Array.isArray(bp.tests) || !bp.tests.length) return "no hidden tests";
  for (const t of bp.tests)
    if (!/\/tests\/[^/]+\.test\.ts$/.test(t.target)) return `hidden test target must be */tests/*.test.ts: ${t.target}`;
  if (!Array.isArray(bp.solution) || !bp.solution.length) return "no reference solution";
  return null;
}

function countTests(src) {
  return (src.match(/^\s*(?:test|it)(?:\.\w+)?\s*\(/gm) ?? []).length;
}

function formatFiles(repo, files) {
  if (!files.length) return;
  run("pnpm", ["exec", "biome", "format", "--write", ...files], { cwd: repo });
}

export async function evaluateCandidate(ctx, bp) {
  const { repo, tc, profile, config, log } = ctx;
  const gates = [];
  const result = { id: bp.id, passed: false, gates, artifacts: {} };
  const add = (name, passed, detail = "", extra = {}) => {
    gates.push({ name, passed, detail, ...extra });
    (passed ? log.ok : log.fail)(`${name}${detail ? ` — ${detail}` : ""}`);
    return passed;
  };
  const targets = (bp.tests ?? []).map((t) => t.target);

  try {
    // ── schema ────────────────────────────────────────────────────────────────────────────
    const bad = validateBlueprint(bp);
    if (!add("schema", !bad, bad ?? "")) return result;

    // ── novelty ───────────────────────────────────────────────────────────────────────────
    for (const rule of bp.novelty ?? []) {
      const p = path.join(repo, rule.file);
      const text = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
      if (new RegExp(rule.absent).test(text))
        return add("novelty", false, `already present in ${rule.file}: /${rule.absent}/`), result;
    }
    for (const t of bp.tests)
      if (fs.existsSync(path.join(repo, t.target))) return add("novelty", false, `${t.target} already exists`), result;
    add("novelty", true, `${(bp.novelty ?? []).length} absence checks`);

    // ── scope: feature development only ───────────────────────────────────────────────────
    const banned = (config.forbiddenPromptWords ?? []).filter((w) => new RegExp(`\\b${w}`, "i").test(bp.prompt));
    if (!add("scope", banned.length === 0, banned.length ? `prompt reads like a bug report: ${banned.join(", ")}` : `kind=${bp.kind}`))
      return result;

    // ── anchors ───────────────────────────────────────────────────────────────────────────
    let plan;
    try {
      plan = planEdits(repo, bp.solution);
    } catch (e) {
      if (e instanceof AnchorError) return add("anchors", false, e.message), result;
      throw e;
    }
    add("anchors", true, `${bp.solution.length} edits across ${plan.size} files`);

    // ── solvability + no_leak (static, on the prompt) ─────────────────────────────────────
    const testSources = bp.tests.map((t) => t.content);
    const newSurface = [...new Set([...extractNewSurface(testSources, profile._vocabulary), ...bp.publicApi])];
    const promptTokens = tokens(bp.prompt);
    const unnamed = newSurface.filter((w) => !bp.prompt.includes(w) && !promptTokens.has(w.toLowerCase()));
    result.artifacts.newSurface = newSurface;
    if (!add("solvability", unnamed.length === 0, unnamed.length ? `prompt never mentions: ${unnamed.join(", ")}` : `${newSurface.length} new identifiers all specified`))
      return result;

    const promptNorm = bp.prompt.replace(/\s+/g, " ");
    const leaked = testSources
      .flatMap((s) => s.split("\n"))
      .map((l) => l.trim().replace(/\s+/g, " "))
      .filter((l) => l.length >= 45 && !l.startsWith("//") && promptNorm.includes(l));
    if (!add("no_leak", leaked.length === 0, leaked.length ? `prompt contains test line: ${leaked[0].slice(0, 60)}` : "")) return result;

    // ── fail_before: hidden tests must fail on the untouched base commit ───────────────────
    for (const t of bp.tests) writeFile(path.join(repo, t.target), t.content);
    formatFiles(repo, targets);
    const formattedTests = bp.tests.map((t) => ({ ...t, content: fs.readFileSync(path.join(repo, t.target), "utf8") }));
    const nTests = formattedTests.reduce((n, t) => n + countTests(t.content), 0);
    result.artifacts.tests = formattedTests;
    result.artifacts.hiddenTestCount = nTests;

    const before = runVitest(repo, tc, targets, { tag: "before" });
    const classes = summariseClasses(before.failures);
    const behaviourFail = (classes.assertion ?? 0) + (classes.threw ?? 0) > 0;
    const apiFail = (classes.type_error ?? 0) + (classes.missing_api ?? 0) > 0;
    let okBefore = before.exit !== 0 && before.failed > 0;
    let why = `${before.failed} failing, classes=${JSON.stringify(classes)}`;
    if (okBefore && bp.kind === "behavior-change" && !behaviourFail) {
      okBefore = false;
      why += "; behavior-change task must fail by assertion, not only by missing API";
    }
    if (okBefore && bp.kind === "feature" && !apiFail && !behaviourFail) {
      okBefore = false;
      why += "; failure reason not recognised";
    }
    result.artifacts.failBefore = { classes, failed: before.failed, total: before.total, names: [...new Set(before.failures.map((f) => f.name))] };
    if (!add("fail_before", okBefore, why, { ms: before.ms })) return result;

    // ── apply reference solution, format, capture patch ────────────────────────────────────
    applyPlan(repo, plan);
    const changed = [...plan.keys()];
    formatFiles(repo, changed);
    const patch = git(repo, ["diff", "--no-color", "--", ...changed]).stdout;
    result.artifacts.patch = patch;
    result.artifacts.filesChanged = changed;
    const added = (patch.match(/^\+(?!\+\+)/gm) ?? []).length;
    const removed = (patch.match(/^-(?!--)/gm) ?? []).length;
    result.artifacts.diffStats = { added, removed, files: changed.length };

    // ── pass_after + flaky ────────────────────────────────────────────────────────────────
    let allPass = true;
    let after;
    for (let i = 0; i < (config.flakeRuns ?? 2); i++) {
      after = runVitest(repo, tc, targets, { tag: `after${i}` });
      if (after.exit !== 0 || after.failed > 0 || after.total === 0) {
        allPass = false;
        const first = after.failures[0];
        add(i === 0 ? "pass_after" : "flaky", false, `run ${i + 1}: ${after.failed} failing${first ? ` — ${first.name}: ${first.message.split("\n")[0].slice(0, 140)}` : `\n${after.tail}`}`);
        return result;
      }
    }
    add("pass_after", true, `${after.passed}/${after.total} (incl. typecheck + compile-mode projects)`, { ms: after.ms });
    add("flaky", true, `${config.flakeRuns ?? 2} consecutive green runs`);
    result.artifacts.afterTotals = { total: after.total, passed: after.passed };

    // ── regression: related existing suites still green ────────────────────────────────────
    const regression = [...new Set([...(bp.regression ?? []), ...(config.smokeTests ?? [])])];
    result.artifacts.regression = regression;
    let reg = runVitest(repo, tc, regression, { tag: "regression" });
    const retried = [];
    // pre-existing timing-sensitive tests can flake under load: rerun only the failing files (up to twice)
    for (let attempt = 0; attempt < 2 && reg.exit !== 0 && reg.failures.length; attempt++) {
      const failedFiles = [...new Set(reg.failures.map((f) => path.relative(repo, f.file)))];
      const names = reg.failures.map((f) => f.name);
      const again = runVitest(repo, tc, failedFiles, { tag: "regression-retry" });
      if (again.exit === 0 && again.failed === 0) {
        retried.push(...names);
        reg = { ...reg, exit: 0, failed: 0, passed: reg.total, failures: [] };
      } else reg = { ...again, total: reg.total, files: reg.files };
    }
    const regDetail = `${reg.passed}/${reg.total} tests in ${reg.files} files${retried.length ? `; flaky on first run, green on retry: ${[...new Set(retried)].join("; ")}` : ""}`;
    if (!add("regression", reg.exit === 0 && reg.failed === 0 && reg.total > 0, regDetail, { ms: reg.ms, retried })) {
      const f = reg.failures[0];
      if (f) log.info(`${f.file}: ${f.name}: ${f.message.split("\n")[0].slice(0, 160)}`);
      return result;
    }
    result.artifacts.regressionTotals = { total: reg.total, files: reg.files };

    // ── lint ──────────────────────────────────────────────────────────────────────────────
    const lint = run("pnpm", ["exec", "biome", "lint", ...changed, ...targets], { cwd: repo });
    if (!add("lint", lint.code === 0, lint.code === 0 ? "biome lint clean" : (lint.stdout + lint.stderr).trim().split("\n").slice(0, 6).join(" | "))) return result;

    // ── size ──────────────────────────────────────────────────────────────────────────────
    const [minL, maxL] = config.solutionLines ?? [10, 500];
    const sizeOk = added >= minL && added <= maxL && nTests >= (config.minHiddenTests ?? 5);
    if (!add("size", sizeOk, `+${added}/-${removed} lines in ${changed.length} files, ${nTests} hidden tests`)) return result;

    result.passed = true;
    return result;
  } finally {
    restoreTree(repo, targets);
  }
}

export { classifyFailure };
