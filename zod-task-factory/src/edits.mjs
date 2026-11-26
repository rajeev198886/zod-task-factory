// Anchored edit engine. A blueprint's reference solution is a list of edits, each
// located by an exact text anchor that must occur exactly once. If an anchor has
// drifted (the repo changed), the blueprint is reported inapplicable instead of
// silently producing a wrong patch.
import fs from "node:fs";
import path from "node:path";

export class AnchorError extends Error {
  constructor(file, anchor, count) {
    super(
      `anchor ${count === 0 ? "not found" : `ambiguous (${count} matches)`} in ${file}: ${JSON.stringify(anchor.slice(0, 80))}`
    );
    this.file = file;
    this.count = count;
  }
}

function countOccurrences(hay, needle) {
  if (!needle) return 0;
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
}

/** Apply edits to in-memory file contents. Returns Map<file, newContent>. Throws AnchorError. */
export function planEdits(repo, edits) {
  const files = new Map();
  const read = (f) => {
    // Git checkouts on Windows may materialize CRLF even when anchors were
    // authored with LF. Normalize before exact matching so platform line
    // endings do not make valid blueprints appear stale.
    if (!files.has(f)) files.set(f, fs.readFileSync(path.join(repo, f), "utf8").replace(/\r\n/g, "\n"));
    return files.get(f);
  };
  for (const e of edits) {
    const src = read(e.file);
    if (e.op === "append") {
      files.set(e.file, src.endsWith("\n") ? src + e.text : src + "\n" + e.text);
      continue;
    }
    const n = countOccurrences(src, e.anchor);
    if (n !== 1) throw new AnchorError(e.file, e.anchor, n);
    const i = src.indexOf(e.anchor);
    const end = i + e.anchor.length;
    let next;
    if (e.op === "insertAfter") next = src.slice(0, end) + e.text + src.slice(end);
    else if (e.op === "insertBefore") next = src.slice(0, i) + e.text + src.slice(i);
    else if (e.op === "replace") next = src.slice(0, i) + e.text + src.slice(end);
    else throw new Error(`unknown edit op ${e.op}`);
    files.set(e.file, next);
  }
  return files;
}

export function applyPlan(repo, plan) {
  for (const [f, content] of plan) fs.writeFileSync(path.join(repo, f), content);
}
