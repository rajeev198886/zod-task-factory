// Stage 5: emit task packages. One directory per task, fully self-describing:
//
//   <id>/
//     PROMPT.md          what the solver is shown
//     task.json          machine-readable metadata (commit, tests, commands, provenance)
//     tests/*.test.ts    HIDDEN tests (kept out of the solver's checkout)
//     solution.patch     reference solution (kept out of the solver's checkout)
//     validation.json    every gate result with timings
//     evaluate.sh        copy hidden tests into a checkout and run them
import fs from "node:fs";
import path from "node:path";
import { run, writeFile, writeJSON } from "./util.mjs";

const KIND_LABEL = { feature: "New feature", "behavior-change": "Change to existing behaviour" };

export function renderPrompt(bp, profile) {
  const c = profile.repo.commit.slice(0, 10);
  return `# ${bp.title}

| | |
|---|---|
| Repository | \`${profile.repo.name}\` (${profile.repo.url ?? "local clone"}) |
| Starting commit | \`${profile.repo.commit}\` |
| Task type | ${KIND_LABEL[bp.kind]} |
| Area | ${bp.area} |

${bp.prompt.trim()}

---

## Working agreement

- Start from commit \`${c}\`. Every existing test passes there; keep it that way.
- Do not modify or delete existing tests. Adding new tests for your work is encouraged.
- Follow the conventions in \`${profile.conventions.agentGuide ?? "the repository docs"}\` (comment style, formatting, no \`console.*\`).
- Setup: \`pnpm install && pnpm build\`. Run tests with \`pnpm exec vitest run <path>\`.
- Your change is evaluated by a hidden test file that exercises the behaviour described above, plus the existing suite.
`;
}

export function writeTask(outDir, bp, result, profile, meta) {
  const dir = path.join(outDir, bp.id);
  fs.rmSync(dir, { recursive: true, force: true });
  const art = result.artifacts;
  const hidden = art.tests.map((t) => ({ file: `tests/${path.basename(t.target)}`, target: t.target }));
  for (const t of art.tests) writeFile(path.join(dir, "tests", path.basename(t.target)), t.content);
  writeFile(path.join(dir, "solution.patch"), art.patch);
  writeFile(path.join(dir, "PROMPT.md"), renderPrompt(bp, profile));

  const task = {
    schema_version: 1,
    id: bp.id,
    title: bp.title,
    kind: bp.kind,
    area: bp.area,
    difficulty: bp.difficulty ?? "medium",
    rules: bp.rules ?? [],
    repo: {
      name: profile.repo.name,
      url: profile.repo.url,
      base_commit: profile.repo.commit,
      language: "TypeScript",
      package_manager: profile.toolchain.declared,
    },
    prompt_file: "PROMPT.md",
    hidden_tests: hidden,
    fail_to_pass: hidden.map((h) => h.target),
    pass_to_pass: art.regression,
    reference_patch: "solution.patch",
    reference_patch_stats: art.diffStats,
    new_api_surface: art.newSurface,
    hidden_test_count: art.hiddenTestCount,
    baseline: meta.baseline
      ? { total_tests: meta.baseline.total, passed: meta.baseline.passed, files: meta.baseline.files }
      : null,
    commands: {
      setup: "pnpm install --frozen-lockfile && pnpm build",
      test: "pnpm exec vitest run",
      test_single: "pnpm exec vitest run <path>",
    },
    provenance: {
      generator: "zod-task-factory@1.0.0",
      blueprint: bp.id,
      seed: meta.seed,
      generated_at: meta.generatedAt,
    },
  };
  writeJSON(path.join(dir, "task.json"), task);
  writeJSON(path.join(dir, "validation.json"), { task: bp.id, passed: true, gates: result.gates, fail_before: art.failBefore });

  const copies = hidden.map((h) => `cp "$HERE/${h.file}" "$REPO/${h.target}"`).join("\n");
  const targets = [...task.fail_to_pass, ...task.pass_to_pass].join(" ");
  writeFile(
    path.join(dir, "evaluate.sh"),
    `#!/usr/bin/env bash
# Usage: ./evaluate.sh /path/to/zod-checkout [--with-reference]
# Copies the hidden tests into a checkout of ${profile.repo.commit.slice(0, 10)} and runs them together with the regression set.
# Exit code 0 = task solved. With --with-reference the reference patch is applied first (self-check of this package).
set -euo pipefail
REPO="\${1:?usage: evaluate.sh <zod-checkout> [--with-reference]}"
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO"
if [ "\${2:-}" = "--with-reference" ]; then git apply "$HERE/solution.patch"; fi
${copies}
trap 'rm -f ${hidden.map((h) => `"$REPO/${h.target}"`).join(" ")}' EXIT
pnpm exec vitest run ${targets}
`
  );
  fs.chmodSync(path.join(dir, "evaluate.sh"), 0o755);
  return { dir, task };
}

export function zipDir(parent, name, outZip) {
  fs.rmSync(outZip, { force: true });
  fs.mkdirSync(path.dirname(outZip), { recursive: true });
  const r = run("zip", ["-qr", outZip, name], { cwd: parent });
  if (r.code !== 0) throw new Error(`zip failed: ${r.stderr}`);
}
