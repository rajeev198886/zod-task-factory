// Stage 4: pick N tasks that are *substantively* different. Renaming or rewording does not count,
// so similarity is measured on what the task actually exercises: which files the reference patch
// touches, which identifiers it introduces, which test cases and rules it asserts, and the area.
import { jaccard, tokens } from "./util.mjs";

const SRC_FILE_RE = /^diff --git a\/(\S+)/gm;

function addedIdentifiers(patch) {
  const ids = new Set();
  for (const line of patch.split("\n")) {
    if (!line.startsWith("+") || line.startsWith("+++")) continue;
    for (const m of line.matchAll(/[A-Za-z_$][\w$]{3,}/g)) ids.add(m[0].toLowerCase());
  }
  return ids;
}

export function featureVector(bp, artifacts) {
  const patch = artifacts.patch ?? "";
  const testNames = new Set();
  for (const t of artifacts.tests ?? [])
    for (const m of t.content.matchAll(/^\s*(?:test|it)\s*\(\s*(["'`])(.+?)\1/gm)) for (const tok of tokens(m[2])) testNames.add(tok);
  return {
    id: bp.id,
    area: bp.area,
    kind: bp.kind,
    files: new Set([...patch.matchAll(SRC_FILE_RE)].map((m) => m[1])),
    identifiers: addedIdentifiers(patch),
    prompt: tokens(bp.prompt),
    testNames,
    rules: new Set(bp.rules ?? []),
  };
}

const WEIGHTS = { files: 0.15, identifiers: 0.3, prompt: 0.2, testNames: 0.2, rules: 0.05, area: 0.1 };

export function similarity(a, b) {
  return (
    WEIGHTS.files * jaccard(a.files, b.files) +
    WEIGHTS.identifiers * jaccard(a.identifiers, b.identifiers) +
    WEIGHTS.prompt * jaccard(a.prompt, b.prompt) +
    WEIGHTS.testNames * jaccard(a.testNames, b.testNames) +
    WEIGHTS.rules * jaccard(a.rules, b.rules) +
    WEIGHTS.area * (a.area === b.area ? 1 : 0)
  );
}

export function similarityMatrix(vectors) {
  const m = {};
  for (const a of vectors) {
    m[a.id] = {};
    for (const b of vectors) m[a.id][b.id] = a.id === b.id ? 1 : Number(similarity(a, b).toFixed(3));
  }
  return m;
}

/**
 * Greedy farthest-point selection with hard constraints:
 *  - pairwise similarity must stay below `maxSimilarity`
 *  - each task must come from a different `area` (when requireDistinctAreas)
 * The seed breaks ties so different seeds yield different (but equally valid) task sets.
 */
export function selectDiverse(vectors, n, { maxSimilarity = 0.5, requireDistinctAreas = true, rand = Math.random } = {}) {
  const pool = [...vectors];
  const selected = [];
  const rejected = [];
  const jitter = new Map(pool.map((v) => [v.id, rand() * 1e-6]));
  while (selected.length < n && pool.length) {
    let best = null;
    let bestScore = -Infinity;
    for (const c of pool) {
      let score;
      if (!selected.length) score = pool.reduce((s, o) => s + (o === c ? 0 : 1 - similarity(c, o)), 0) / Math.max(1, pool.length - 1);
      else score = Math.min(...selected.map((s) => 1 - similarity(c, s)));
      score += jitter.get(c.id);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    pool.splice(pool.indexOf(best), 1);
    const clash = selected.find(
      (s) => similarity(best, s) > maxSimilarity || (requireDistinctAreas && s.area === best.area)
    );
    if (clash) {
      rejected.push({ id: best.id, reason: `too similar to ${clash.id} (sim=${similarity(best, clash).toFixed(2)}, area ${best.area} vs ${clash.area})` });
      continue;
    }
    selected.push(best);
  }
  for (const c of pool) rejected.push({ id: c.id, reason: "not needed: target count reached" });
  return { selected, rejected };
}
