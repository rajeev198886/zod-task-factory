// Stage 1: static analysis of the checked-out repository. The profile feeds blueprint
// applicability, the solvability gate (what vocabulary already exists) and the report.
import fs from "node:fs";
import path from "node:path";
import { commitInfo, detectToolchain, headCommit, originUrl } from "./repo.mjs";
import { readJSON, walk } from "./util.mjs";

const SRC_ROOT = "packages/zod/src";

function rel(repo, p) {
  return path.relative(repo, p).split(path.sep).join("/");
}

function matchAll(text, re, group = 1) {
  const out = [];
  for (const m of text.matchAll(re)) out.push(m[group]);
  return out;
}

export function buildProfile(repo) {
  const sha = headCommit(repo);
  const tc = detectToolchain(repo);
  const rootPkg = readJSON(path.join(repo, "package.json"));
  const srcDir = path.join(repo, SRC_ROOT);
  if (!fs.existsSync(srcDir)) throw new Error(`${SRC_ROOT} not found: is this a zod checkout?`);

  const all = walk(srcDir, (p) => p.endsWith(".ts"));
  const tests = all.filter((p) => /\.test\.ts$/.test(p) || p.includes("/tests/"));
  const sources = all.filter((p) => !tests.includes(p) && !p.includes("/v3/") && !p.includes("/locales/"));

  const read = (f) => fs.readFileSync(path.join(repo, f), "utf8");
  const exists = (f) => fs.existsSync(path.join(repo, f));

  // Identifier vocabulary of production code: used to detect which identifiers a hidden test
  // introduces that the repo does not already define (the "new API surface").
  const vocabulary = new Set();
  for (const p of sources) for (const w of fs.readFileSync(p, "utf8").match(/[A-Za-z_$][\w$]*/g) ?? []) vocabulary.add(w);

  const classicSchemas = exists(`${SRC_ROOT}/v4/classic/schemas.ts`) ? read(`${SRC_ROOT}/v4/classic/schemas.ts`) : "";
  const coreApi = exists(`${SRC_ROOT}/v4/core/api.ts`) ? read(`${SRC_ROOT}/v4/core/api.ts`) : "";
  const coreErrors = exists(`${SRC_ROOT}/v4/core/errors.ts`) ? read(`${SRC_ROOT}/v4/core/errors.ts`) : "";
  const coreChecks = exists(`${SRC_ROOT}/v4/core/checks.ts`) ? read(`${SRC_ROOT}/v4/core/checks.ts`) : "";
  const locales = exists(`${SRC_ROOT}/v4/locales`)
    ? fs.readdirSync(path.join(repo, SRC_ROOT, "v4/locales")).filter((f) => f.endsWith(".ts") && f !== "index.ts")
    : [];

  const git = commitInfo(repo, sha);
  return {
    generatedAt: new Date().toISOString(),
    repo: {
      name: rootPkg.name ?? path.basename(repo),
      url: originUrl(repo),
      commit: sha,
      commitDate: git.date,
      commitSubject: git.subject,
    },
    toolchain: tc,
    layout: {
      srcRoot: SRC_ROOT,
      layers: ["core", "classic", "mini"].filter((l) => exists(`${SRC_ROOT}/v4/${l}`)),
      sourceFiles: sources.length,
      testFiles: tests.filter((p) => p.endsWith(".test.ts")).length,
      localeFiles: locales.length,
    },
    surface: {
      schemaClasses: matchAll(classicSchemas, /^export const (Zod\w+): core\.\$constructor/gm).sort(),
      checkFactories: matchAll(coreApi, /^export function (_\w+)/gm).sort(),
      errorUtilities: matchAll(coreErrors, /^export function (\w+)/gm)
        .filter((v, i, a) => a.indexOf(v) === i)
        .sort(),
      stringFormats: matchAll(coreChecks, /^\s+\| "([a-z0-9_]+)"/gm).slice(0, 80),
    },
    conventions: {
      testImport: 'import * as z from "zod/v4"',
      testDir: `${SRC_ROOT}/v4/classic/tests`,
      miniTestDir: `${SRC_ROOT}/v4/mini/tests`,
      agentGuide: exists("AGENTS.md") ? "AGENTS.md" : exists("CLAUDE.md") ? "CLAUDE.md" : null,
      formatter: exists("biome.jsonc") || exists("biome.json") ? "biome" : null,
    },
    vocabularySize: vocabulary.size,
    // not serialised into the JSON report (large); consumed in-process by the gates
    _vocabulary: vocabulary,
  };
}

export function serialisableProfile(profile) {
  const { _vocabulary, ...rest } = profile;
  return rest;
}
