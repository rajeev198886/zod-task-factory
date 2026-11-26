#!/usr/bin/env node
// zod-task-factory — CLI entry point.
import fs from "node:fs";
import path from "node:path";
import { generate, loadConfig, ROOT } from "./src/pipeline.mjs";
import { loadBlueprintDir } from "./src/blueprints.mjs";
import { buildProfile, serialisableProfile } from "./src/profile.mjs";
import { checkout, detectToolchain, headCommit, install, isClean, qualify, resolveCommit, restoreTree } from "./src/repo.mjs";
import { git, log, readJSON, run } from "./src/util.mjs";
import { runVitest } from "./src/vitest.mjs";

const HELP = `zod-task-factory — turn a local zod clone into validated feature-development tasks

USAGE
  node factory.mjs generate --repo <clone> --out <dir> [--commit <sha>] [--count 5] [--seed 1]
                            [--only id,id] [--blueprints <dir>] [--skip-baseline] [--force-baseline] [--no-setup]
  node factory.mjs qualify  --repo <clone> [--from HEAD] [--depth install|build|full] [--max 40] [--out <dir>]
  node factory.mjs profile  --repo <clone>
  node factory.mjs verify   --repo <clone> --task <task-dir> [--with-reference]
  node factory.mjs list

COMMANDS
  generate  run the whole pipeline and write task packages (+ report, zips) to --out
  qualify   walk back from --from to the newest commit where pnpm install/build (/tests) work
  profile   print the static repo profile used by the pipeline
  verify    independently re-check a finished task package against a checkout
  list      show built-in blueprint library
`;

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const o = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("--")) {
      o._.push(a);
      continue;
    }
    const k = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const next = rest[i + 1];
    if (next === undefined || next.startsWith("--")) o[k] = true;
    else (o[k] = next), i++;
  }
  return { cmd, o };
}

async function main() {
  const { cmd, o } = parseArgs(process.argv.slice(2));
  if (!cmd || cmd === "help" || o.help) return console.log(HELP);

  if (cmd === "list") {
    for (const b of await loadBlueprintDir(path.join(ROOT, "blueprints")))
      console.log(`${b.id.padEnd(28)} ${b.kind.padEnd(16)} ${b.area.padEnd(14)} ${b.title}`);
    return;
  }

  if (!o.repo) throw new Error("--repo <path to local zod clone> is required");
  const repo = path.resolve(o.repo);

  if (cmd === "profile") {
    console.log(JSON.stringify(serialisableProfile(buildProfile(repo)), null, 2));
    return;
  }

  if (cmd === "qualify") {
    const out = path.resolve(o.out ?? path.join(process.cwd(), "out"));
    const q = qualify(repo, { from: o.from ?? "HEAD", maxCandidates: Number(o.max ?? 40), depth: o.depth ?? "build", cacheDir: path.join(out, ".cache") });
    if (!q) throw new Error("no qualifying commit found in range");
    console.log(`\nqualifying commit: ${q.sha}\n  ${q.info.date.slice(0, 10)}  ${q.info.subject}\n  rejected before it: ${q.rejected.length}`);
    return;
  }

  if (cmd === "generate") {
    if (!o.out) throw new Error("--out <dir> is required");
    await generate({
      repo,
      out: o.out,
      commit: o.commit,
      count: o.count ? Number(o.count) : undefined,
      seed: o.seed ? Number(o.seed) : 1,
      only: o.only ? String(o.only).split(",") : undefined,
      blueprints: o.blueprints ? [path.resolve(o.blueprints)] : [],
      skipBaseline: !!o.skipBaseline,
      forceBaseline: !!o.forceBaseline,
      noSetup: !!o.noSetup,
    });
    return;
  }

  if (cmd === "verify") {
    if (!o.task) throw new Error("--task <task-dir> is required");
    const taskDir = path.resolve(o.task);
    const task = readJSON(path.join(taskDir, "task.json"));
    if (!isClean(repo)) throw new Error("checkout is not clean");
    const head = headCommit(repo);
    if (head !== task.repo.base_commit) throw new Error(`checkout is at ${head.slice(0, 10)}, task needs ${task.repo.base_commit.slice(0, 10)}`);
    const tc = detectToolchain(repo);
    if (!tc.ok) throw new Error(tc.reason);
    const targets = task.hidden_tests.map((h) => h.target);
    try {
      if (o.withReference) {
        const r = git(repo, ["apply", path.join(taskDir, task.reference_patch)]);
        if (r.code !== 0) throw new Error(`reference patch does not apply: ${r.stderr}`);
      }
      for (const h of task.hidden_tests) fs.copyFileSync(path.join(taskDir, h.file), path.join(repo, h.target));
      const res = runVitest(repo, tc, [...task.fail_to_pass, ...task.pass_to_pass], { tag: "verify" });
      const solved = res.exit === 0 && res.failed === 0;
      console.log(`${task.id}: ${solved ? "SOLVED" : "NOT SOLVED"} — ${res.passed}/${res.total} passing, ${res.failed} failing${o.withReference ? " (reference patch applied)" : ""}`);
      for (const f of res.failures.slice(0, 5)) console.log(`  ✘ ${f.name}: ${f.message.split("\n")[0].slice(0, 150)}`);
      process.exitCode = solved ? 0 : 1;
    } finally {
      restoreTree(repo, targets);
    }
    return;
  }

  throw new Error(`unknown command ${cmd}\n\n${HELP}`);
}

main().catch((e) => {
  console.error(`\n\x1b[31merror:\x1b[0m ${e.message}`);
  process.exit(1);
});
