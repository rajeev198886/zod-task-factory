// Candidate sources. A *blueprint* is a declarative description of one feature task:
// prompt, hidden tests and an anchored reference solution. Blueprints come from
//   1. the built-in library in ./blueprints (verified archetypes), and
//   2. any extra directory passed with --blueprints, and
//   3. ideators (see src/ideator.mjs) that propose new blueprints from the repo profile.
// Whatever the source, every blueprint passes through the same gates.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { rng } from "./util.mjs";

export async function loadBlueprintDir(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".mjs")).sort()) {
    const mod = await import(pathToFileURL(path.resolve(dir, f)).href);
    const bp = mod.default;
    if (bp) out.push({ ...bp, _source: path.join(path.basename(dir), f) });
  }
  return out;
}

export function orderCandidates(candidates, seed) {
  const r = rng(seed);
  return candidates
    .map((c) => ({ c, k: r() }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.c);
}
