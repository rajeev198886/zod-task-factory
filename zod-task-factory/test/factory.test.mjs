import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadBlueprintDir, orderCandidates } from "../src/blueprints.mjs";
import { featureVector, selectDiverse, similarity } from "../src/diversity.mjs";
import { AnchorError, applyPlan, planEdits } from "../src/edits.mjs";
import { extractNewSurface, validateBlueprint } from "../src/gates.mjs";
import { ideate, parseProposals } from "../src/ideator.mjs";
import { jaccard, rng } from "../src/util.mjs";
import { classifyFailure } from "../src/vitest.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "factory-test-"));

test("edit engine: insert/replace/append and anchor validation", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "a.ts"), "one\ntwo\nthree\n");
  const plan = planEdits(dir, [
    { file: "a.ts", op: "insertAfter", anchor: "one\n", text: "1.5\n" },
    { file: "a.ts", op: "replace", anchor: "three\n", text: "3\n" },
    { file: "a.ts", op: "append", text: "end\n" },
  ]);
  applyPlan(dir, plan);
  assert.equal(fs.readFileSync(path.join(dir, "a.ts"), "utf8"), "one\n1.5\ntwo\n3\nend\n");
  assert.throws(() => planEdits(dir, [{ file: "a.ts", op: "replace", anchor: "nope", text: "" }]), AnchorError);
  fs.writeFileSync(path.join(dir, "b.ts"), "x x");
  assert.throws(() => planEdits(dir, [{ file: "b.ts", op: "replace", anchor: "x", text: "y" }]), /ambiguous/);
});

test("classifier separates API gaps from behavioural failures", () => {
  assert.equal(classifyFailure("Property 'unique' does not exist on type 'ZodArray'"), "type_error");
  assert.equal(classifyFailure("Object literal may only specify known properties"), "type_error");
  assert.equal(classifyFailure("TypeError: x.unique is not a function"), "missing_api");
  assert.equal(classifyFailure("AssertionError: expected 2 to be 3"), "assertion");
  assert.equal(classifyFailure("AssertionError: expected [Function] to throw an error"), "threw");
  assert.equal(classifyFailure("boom"), "other");
});

test("new-surface extraction ignores known vocabulary, builtins and matchers", () => {
  const vocab = new Set(["array", "min", "object", "string"]);
  const src = `
    import * as z from "zod/v4";
    expect(z.array(z.string()).unique()).toBeDefined();
    const d = new Date(); d.setUTCFullYear(2020);
    z.object({}).atLeastOne(["a"]);
    // commented.hidden()
    const s = "z.fromString.thing()";
  `;
  const found = extractNewSurface([src], vocab).sort();
  assert.deepEqual(found, ["atLeastOne", "unique"]);
});

test("blueprint schema validation", () => {
  assert.match(validateBlueprint({ id: "x" }), /missing fields/);
  const ok = {
    id: "x", title: "t", kind: "feature", area: "a", prompt: "p", publicApi: [],
    tests: [{ target: "p/tests/x.test.ts", content: "" }],
    solution: [{ file: "f", op: "append", text: "" }],
  };
  assert.equal(validateBlueprint(ok), null);
  assert.match(validateBlueprint({ ...ok, kind: "bugfix" }), /kind must be/);
  assert.match(validateBlueprint({ ...ok, tests: [{ target: "p/x.ts", content: "" }] }), /hidden test target/);
});

test("similarity: identical tasks are 1, disjoint tasks are low; renaming does not help", () => {
  const mk = (id, area, ids, prompt, tests) => ({
    id, area, kind: "feature", files: new Set(["f"]), identifiers: new Set(ids), prompt: new Set(prompt), testNames: new Set(tests), rules: new Set(),
  });
  const a = mk("a", "x", ["unique", "select"], ["array", "duplicate"], ["dup"]);
  const same = mk("b", "x", ["unique", "select"], ["array", "duplicate"], ["dup"]);
  const other = mk("c", "y", ["week", "iso"], ["calendar", "string"], ["year"]);
  assert.ok(similarity(a, same) > 0.9);
  assert.ok(similarity(a, other) < 0.2);
});

test("diversity selection enforces distinct areas and similarity ceiling", () => {
  const mk = (id, area, ids) => ({
    id, area, kind: "feature", files: new Set(["f"]), identifiers: new Set(ids), prompt: new Set(ids), testNames: new Set(ids), rules: new Set(),
  });
  const vs = [mk("a", "arr", ["p", "q"]), mk("a2", "arr", ["p", "q", "r"]), mk("b", "obj", ["m", "n"]), mk("c", "date", ["u", "v"])];
  const { selected, rejected } = selectDiverse(vs, 3, { maxSimilarity: 0.6, rand: rng(1) });
  const areas = selected.map((s) => s.area);
  assert.equal(new Set(areas).size, areas.length, "areas are distinct");
  assert.equal(selected.length, 3);
  assert.ok(rejected.some((r) => r.id === "a" || r.id === "a2"));
});

test("seeded ordering is deterministic and seed-sensitive", () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}` }));
  const o1 = orderCandidates(items, 7).map((x) => x.id).join();
  assert.equal(o1, orderCandidates(items, 7).map((x) => x.id).join());
  assert.notEqual(o1, orderCandidates(items, 8).map((x) => x.id).join());
  assert.equal(jaccard(new Set(), new Set()), 0);
});

test("every built-in blueprint is structurally valid and mutually distinct in area", async () => {
  const bps = await loadBlueprintDir(path.resolve(import.meta.dirname, "../blueprints"));
  assert.ok(bps.length >= 6);
  for (const bp of bps) assert.equal(validateBlueprint(bp), null, bp.id);
  assert.ok(bps.some((b) => b.kind === "behavior-change"), "library covers behaviour changes");
  assert.equal(new Set(bps.map((b) => b.id)).size, bps.length, "unique ids");
  assert.equal(new Set(bps.map((b) => b.area)).size, bps.length, "one blueprint per area");
});

test("featureVector reads files and identifiers from the patch", () => {
  const bp = { id: "t", area: "a", kind: "feature", prompt: "hello world feature", rules: ["r"] };
  const patch = "diff --git a/x/y.ts b/x/y.ts\n+++ b/x/y.ts\n+export function frobnicate() {}\n";
  const v = featureVector(bp, { patch, tests: [{ content: 'test("does a thing", () => {})' }] });
  assert.ok(v.files.has("x/y.ts"));
  assert.ok(v.identifiers.has("frobnicate"));
  assert.ok(v.testNames.has("thing"));
});

test("ideator: parses proposals defensively and is inert without credentials", async () => {
  assert.deepEqual(parseProposals("no json here"), []);
  assert.deepEqual(parseProposals("[not valid json"), []);
  const good = parseProposals('prefix [{"id":"a"},{"nope":1},"str"] suffix');
  assert.deepEqual(good.map((b) => b.id), ["a"]);
  const saved = { key: process.env.ANTHROPIC_API_KEY, ext: process.env.FACTORY_IDEATOR, fetch: globalThis.fetch };
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.FACTORY_IDEATOR;
  assert.deepEqual(await ideate({ repo: {}, surface: {} }, {}), []);
  // mocked API call
  process.env.ANTHROPIC_API_KEY = "test";
  let seenBody;
  globalThis.fetch = async (_url, init) => {
    seenBody = JSON.parse(init.body);
    return { ok: true, json: async () => ({ content: [{ text: '[{"id":"from-llm","title":"t"}]' }] }) };
  };
  try {
    const out = await ideate({ repo: { name: "zod", commit: "abc" }, surface: {} }, { evaluatedIds: ["array-unique"] });
    assert.deepEqual(out.map((b) => b.id), ["from-llm"]);
    assert.equal(out[0]._source, "ideator");
    assert.match(seenBody.messages[0].content, /array-unique/);
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.key === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved.key;
    if (saved.ext !== undefined) process.env.FACTORY_IDEATOR = saved.ext;
  }
});
