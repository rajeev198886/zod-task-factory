// Orchestrates the whole factory: preflight → baseline → profile → candidates → gates → diversity → package.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadBlueprintDir, orderCandidates } from "./blueprints.mjs";
import { featureVector, selectDiverse, similarityMatrix } from "./diversity.mjs";
import { evaluateCandidate } from "./gates.mjs";
import { ideate } from "./ideator.mjs";
import { writeTask, zipDir } from "./package.mjs";
import { buildProfile, serialisableProfile } from "./profile.mjs";
import { baseline, build, checkout, detectToolchain, headCommit, install, isClean, resolveCommit } from "./repo.mjs";
import { log, readJSON, rng, writeFile, writeJSON } from "./util.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "..");

export function loadConfig(overrides = {}) {
  const base = readJSON(path.join(ROOT, "config/default.json"));
  return { ...base, ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)) };
}

export async function generate(opts) {
  const config = loadConfig({ count: opts.count });
  const repo = path.resolve(opts.repo);
  const outDir = path.resolve(opts.out);
  const cacheDir = path.join(outDir, ".cache");
  const seed = opts.seed ?? 1;
  const generatedAt = new Date().toISOString();

  // ── 0. preflight ─────────────────────────────────────────────────────────────────────
  log.step("Preflight");
  if (!fs.existsSync(path.join(repo, ".git"))) throw new Error(`${repo} is not a git clone`);
  if (!isClean(repo)) throw new Error("working tree has uncommitted changes; tasks must start from an unmodified commit");
  if (opts.commit) {
    checkout(repo, resolveCommit(repo, opts.commit));
  }
  const commit = headCommit(repo);
  log.ok(`repo ${repo} @ ${commit.slice(0, 10)}`);
  const tc = detectToolchain(repo);
  if (!tc.ok) {
    throw new Error(
      `toolchain check failed: ${tc.reason}\n  → run \`node factory.mjs qualify --repo ${repo}\` to find the newest commit where pnpm install/build/test work`
    );
  }
  log.ok(`toolchain: ${tc.declared}, vitest`);

  // ── 1. setup + baseline ──────────────────────────────────────────────────────────────
  if (!opts.noSetup) {
    log.step("Setup (pnpm install && pnpm build)");
    const inst = install(repo, tc);
    if (inst.code !== 0) throw new Error(`pnpm install failed:\n${(inst.stdout + inst.stderr).slice(-1500)}`);
    log.ok(`install ${(inst.ms / 1000).toFixed(0)}s`);
    const b = build(repo, tc);
    if (b.code !== 0) throw new Error(`pnpm build failed:\n${(b.stdout + b.stderr).slice(-1500)}`);
    if (b.dirty) throw new Error("pnpm build modified tracked files; the starting commit would no longer be pristine");
    log.ok(`build ${(b.ms / 1000).toFixed(0)}s, tree still clean`);
  }
  log.step("Baseline gate: every existing test must pass at the starting commit");
  let base = null;
  if (opts.skipBaseline) log.warn("baseline skipped (--skip-baseline)");
  else {
    base = baseline(repo, tc, cacheDir, { force: opts.forceBaseline });
    if (!base.ok) throw new Error(`baseline is red at ${commit.slice(0, 10)}: ${base.failed} failing tests. Pick another commit.`);
    log.ok(`${base.passed}/${base.total} tests pass across ${base.files} files`);
  }

  // ── 2. profile ───────────────────────────────────────────────────────────────────────
  log.step("Profile repository");
  const profile = buildProfile(repo);
  writeJSON(path.join(outDir, "repo-profile.json"), serialisableProfile(profile));
  log.ok(`${profile.layout.sourceFiles} source files, ${profile.layout.testFiles} test files, ${profile.surface.schemaClasses.length} schema classes, ${profile.layout.localeFiles} locales`);

  // ── 3. candidates, gates, selection (repeated for up to maxRounds) ────────────────────
  const dirs = [path.join(ROOT, "blueprints"), ...(opts.blueprints ?? [])];
  let pool = [];
  for (const d of dirs) pool.push(...(await loadBlueprintDir(d)));
  if (opts.only?.length) pool = pool.filter((b) => opts.only.includes(b.id));
  const seen = new Set();
  pool = pool.filter((b) => (seen.has(b.id) ? false : (seen.add(b.id), true)));

  const ctx = { repo, tc, profile, config, log };
  const evaluated = []; // {bp, result}
  let selection = null;
  let vectors = [];

  for (let round = 1; round <= config.maxRounds; round++) {
    log.step(`Round ${round}: ${pool.length} candidate blueprint(s)`);
    for (const bp of orderCandidates(pool, seed + round)) {
      log.info(`\n● ${bp.id} — ${bp.title}  [${bp.kind}, ${bp.area}]`);
      const result = await evaluateCandidate(ctx, bp);
      evaluated.push({ bp, result, round });
      if (!isClean(repo)) throw new Error(`gate leaked changes into the working tree after ${bp.id}`);
    }
    vectors = evaluated.filter((e) => e.result.passed).map((e) => featureVector(e.bp, e.result.artifacts));
    log.step(`Diversity selection (${vectors.length} validated candidates → ${config.count})`);
    selection = selectDiverse(vectors, config.count, {
      maxSimilarity: config.maxSimilarity,
      requireDistinctAreas: config.requireDistinctAreas,
      rand: rng(seed),
    });
    if (selection.selected.length >= config.count) break;
    log.warn(`only ${selection.selected.length}/${config.count} tasks so far; asking ideators for more candidates`);
    pool = await ideate(profile, { evaluatedIds: evaluated.map((e) => e.bp.id), round });
    if (!pool.length) {
      log.warn("no further candidates available");
      break;
    }
  }

  // ── 4. package ───────────────────────────────────────────────────────────────────────
  log.step("Package tasks");
  const tasksDir = path.join(outDir, "tasks");
  fs.rmSync(tasksDir, { recursive: true, force: true });
  const chosen = selection.selected.map((v) => evaluated.find((e) => e.bp.id === v.id));
  const index = [];
  for (const { bp, result } of chosen) {
    const { task } = writeTask(tasksDir, bp, result, profile, { baseline: base, seed, generatedAt });
    zipDir(tasksDir, bp.id, path.join(outDir, "dist", `${bp.id}.zip`));
    index.push({ id: task.id, title: task.title, kind: task.kind, area: task.area, hidden_tests: task.hidden_test_count, patch: task.reference_patch_stats });
    log.ok(`${bp.id}`);
  }
  writeJSON(path.join(tasksDir, "index.json"), {
    repo: profile.repo,
    generated_at: generatedAt,
    seed,
    count: index.length,
    tasks: index,
  });
  const matrix = similarityMatrix(vectors);
  writeJSON(path.join(outDir, "similarity.json"), matrix);
  writeFile(path.join(outDir, "report.md"), renderReport({ profile, base, evaluated, selection, matrix, config, seed, generatedAt }));
  if (index.length) zipDir(outDir, "tasks", path.join(outDir, "dist", "all-tasks.zip"));

  log.step(`Done: ${index.length}/${config.count} tasks → ${tasksDir}`);
  if (index.length < config.count) process.exitCode = 2;
  return { index, evaluated, selection };
}

function renderReport({ profile, base, evaluated, selection, matrix, config, seed, generatedAt }) {
  const gateNames = ["schema", "novelty", "scope", "anchors", "solvability", "no_leak", "fail_before", "pass_after", "flaky", "regression", "lint", "size"];
  const chosen = new Set(selection.selected.map((s) => s.id));
  const L = [];
  L.push(`# Task factory run report`, "");
  L.push(`- Repository: ${profile.repo.name} @ \`${profile.repo.commit}\` (${profile.repo.commitDate.slice(0, 10)})`);
  L.push(`- Commit subject: ${profile.repo.commitSubject}`);
  L.push(`- Baseline: ${base ? `${base.passed}/${base.total} tests passing in ${base.files} files (${(base.ms / 1000).toFixed(0)}s)` : "skipped"}`);
  L.push(`- Seed: ${seed}; generated ${generatedAt}; target count ${config.count}`, "");
  L.push(`## Candidate gate results`, "");
  L.push(`| candidate | ${gateNames.join(" | ")} | outcome |`);
  L.push(`|---|${gateNames.map(() => ":-:").join("|")}|---|`);
  for (const { bp, result } of evaluated) {
    const cells = gateNames.map((g) => {
      const x = result.gates.find((y) => y.name === g);
      return x ? (x.passed ? "✔" : "✘") : "·";
    });
    const outcome = !result.passed ? "rejected (gate)" : chosen.has(bp.id) ? "**selected**" : "validated, not selected";
    L.push(`| \`${bp.id}\` | ${cells.join(" | ")} | ${outcome} |`);
  }
  const failures = evaluated.filter((e) => !e.result.passed);
  if (failures.length) {
    L.push("", `### Rejections`, "");
    for (const { bp, result } of failures) {
      const g = result.gates.find((x) => !x.passed);
      L.push(`- \`${bp.id}\` failed **${g?.name}**: ${g?.detail}`);
    }
  }
  L.push("", `## Selection`, "");
  for (const s of selection.selected) {
    const e = evaluated.find((x) => x.bp.id === s.id);
    const a = e.result.artifacts;
    L.push(`### ${e.bp.title}`);
    L.push(`- id \`${e.bp.id}\` · ${e.bp.kind} · area **${e.bp.area}** · difficulty ${e.bp.difficulty ?? "medium"}`);
    L.push(`- reference patch: +${a.diffStats.added}/-${a.diffStats.removed} lines in ${a.diffStats.files} files`);
    L.push(`- hidden tests: ${a.hiddenTestCount} cases; before patch ${a.failBefore.failed} failing (${JSON.stringify(a.failBefore.classes)}); after patch all green`);
    L.push(`- rules exercised: ${(e.bp.rules ?? []).join("; ")}`, "");
  }
  if (selection.rejected.length) {
    L.push(`### Validated but not selected`, "");
    for (const r of selection.rejected) L.push(`- \`${r.id}\`: ${r.reason}`);
    L.push("");
  }
  L.push(`## Pairwise similarity of validated candidates`, "", "Lower is more different. Threshold for selection: " + config.maxSimilarity, "");
  const ids = Object.keys(matrix);
  L.push(`| | ${ids.map((i) => `\`${i}\``).join(" | ")} |`, `|---|${ids.map(() => "---").join("|")}|`);
  for (const a of ids) L.push(`| \`${a}\` | ${ids.map((b) => (a === b ? "—" : matrix[a][b])).join(" | ")} |`);
  L.push("");
  return L.join("\n");
}
