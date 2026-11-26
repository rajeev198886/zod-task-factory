// Optional candidate source: ask an LLM to propose further blueprints from the repo profile.
//
// This is the scaling path of the factory ("continuously produces" tasks). It is deliberately
// untrusted: whatever the model proposes goes through exactly the same gates as the built-in
// blueprints (anchors must resolve, hidden tests must fail before / pass after, ...), so a bad
// proposal is rejected by the pipeline and can never ship in a package.
//
// Enable with ANTHROPIC_API_KEY (model via FACTORY_MODEL), or point FACTORY_IDEATOR at a module
// that exports `async function ideate(profile, state) → blueprint[]`.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SCHEMA_HINT = `Return ONLY a JSON array. Each element is a blueprint object:
{
  "id": "kebab-case-unique",
  "title": "...",
  "kind": "feature" | "behavior-change",
  "area": "one word area, different from existing tasks",
  "difficulty": "easy|medium|hard",
  "rules": ["short rule statements the hidden tests assert"],
  "prompt": "markdown feature request: exact API names, signatures, defaults, error messages, edge cases. Must read as a feature request, never as a bug report.",
  "publicApi": ["every new identifier the tests use"],
  "novelty": [{"file": "repo-relative path", "absent": "regex that must NOT match that file yet"}],
  "tests": [{"target": "packages/zod/src/v4/classic/tests/<name>.test.ts", "content": "vitest file importing \\"zod/v4\\""}],
  "solution": [{"file": "repo-relative path", "op": "insertAfter|insertBefore|replace|append", "anchor": "exact text occurring exactly once", "text": "code"}],
  "regression": ["existing test file path fragments that must stay green"]
}`;

export function parseProposals(text) {
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) return [];
  let arr;
  try {
    arr = JSON.parse(m[0]);
  } catch {
    return [];
  }
  return Array.isArray(arr) ? arr.filter((b) => b && typeof b === "object" && typeof b.id === "string") : [];
}

export async function ideate(profile, state = {}) {
  if (process.env.FACTORY_IDEATOR) {
    const mod = await import(pathToFileURL(path.resolve(process.env.FACTORY_IDEATOR)).href);
    return (await mod.ideate(profile, state)) ?? [];
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return [];
  const root = profile.repo.root ?? process.cwd();
  const excerpt = (rel, n) => {
    const p = path.join(root, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8").slice(0, n) : "";
  };
  const user = [
    `You design feature-development tasks for the repository ${profile.repo.name} at commit ${profile.repo.commit}.`,
    `Already used ids (do not repeat, and propose substantively different behaviour): ${(state.evaluatedIds ?? []).join(", ")}`,
    `Repository surface:\n${JSON.stringify(profile.surface).slice(0, 6000)}`,
    `Excerpt of packages/zod/src/v4/core/api.ts:\n${excerpt("packages/zod/src/v4/core/api.ts", 6000)}`,
    SCHEMA_HINT,
    "Propose 3 blueprints.",
  ].join("\n\n");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: process.env.FACTORY_MODEL ?? "claude-sonnet-5-5", max_tokens: 16000, messages: [{ role: "user", content: user }] }),
  });
  if (!res.ok) return [];
  const data = await res.json();
  const text = (data.content ?? []).map((c) => c.text ?? "").join("\n");
  return parseProposals(text).map((b) => ({ ...b, _source: "ideator" }));
}
