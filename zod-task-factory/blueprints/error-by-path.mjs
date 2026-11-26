const V4 = "packages/zod/src/v4";

export default {
  id: "error-by-path",
  title: "Add an `errorsByPath()` error utility keyed by full dot-path",
  kind: "feature",
  area: "error-reporting",
  difficulty: "easy",
  rules: [
    "groups all issues by their full path, not just the first segment",
    "path keys use the same notation as prettifyError (a.b[0], a[\"x-y\"])",
    "root-level issues live under the empty-string key",
    "keys such as __proto__ / constructor are ordinary own properties",
    "optional mapper decides the value stored per issue",
  ],
  publicApi: ["errorsByPath"],
  novelty: [
    { file: `${V4}/core/errors.ts`, absent: "errorsByPath" },
    { file: `${V4}/classic/external.ts`, absent: "errorsByPath" },
  ],
  regression: ["classic/tests/error-utils.test.ts", "classic/tests/error.test.ts", "mini/tests/error-utils.test.ts"],

  prompt: `
## Request

Zod has three error shapes: \`z.flattenError()\` (only the first path segment, so nested problems collapse), \`z.treeifyError()\` (a tree that is awkward to look things up in) and \`z.prettifyError()\` (a string). Form libraries and API layers usually want something simpler: **a flat lookup from field path to messages**. Add a utility for it.

### API

\`\`\`ts
z.errorsByPath(error): Record<string, string[]>
z.errorsByPath(error, mapper): Record<string, U[]>      // mapper: (issue: $ZodIssue) => U
\`\`\`

It is exported from both \`zod/v4\` and \`zod/mini\` (and from the core entry point next to the other error utilities), accepts any Zod error (\`ZodError\`, \`ZodRealError\`, or a plain \`z.core.$ZodError\`), and has the two overloads above: without a mapper the values are the issue **messages**; with a mapper they are whatever the mapper returns. The return type reflects this (\`Record<string, string[]>\` vs \`Record<string, U[]>\`).

### Behaviour

1. Every issue is filed under the **full path** of that issue, rendered with the same notation \`z.prettifyError()\` prints after "→ at": identifiers joined with dots, numeric indices in brackets, and keys that are not plain identifiers in bracketed JSON form. Examples: \`name\`, \`address.zip\`, \`tags[1]\`, \`users[0].emails[2]\`, \`["a-b"]\`, \`items[0]["unit price"]\`.
   (There is already a helper in the error module that produces exactly this notation; reuse it.)
2. Issues with an **empty path** are filed under the key \`""\` (the empty string).
3. Several issues at the same path are collected in a single array, in the **order the issues appear** in \`error.issues\`.
4. Keys appear in the result in the order in which their first issue appears.
5. The mapper is called exactly once per issue, in issue order, with the issue as its only argument.
6. Path segments that are \`symbol\`s or Standard-Schema path objects (\`{ key }\`) are rendered by the same helper, so they need no special handling.
7. **The result is a plain object, and any key must be safe.** A path such as \`["__proto__"]\`, \`["constructor"]\` or \`["toString"]\` must produce an ordinary *own* property holding an array. The returned object's prototype stays \`Object.prototype\`, nothing is polluted, and \`Object.keys\` lists these keys like any other. (The other error utilities in the same module already take care of this; follow their approach.)
8. An error with no issues returns \`{}\`. The error and its issues are never mutated.
`,

  tests: [
    {
      target: `${V4}/classic/tests/error-by-path.test.ts`,
      content: `import { expect, expectTypeOf, test } from "vitest";

import * as zm from "zod/mini";
import * as z from "zod/v4";

const schema = z.object({
  name: z.string().min(3),
  tags: z.array(z.string()),
  address: z.object({ zip: z.string().length(5) }),
});

function errorOf(input: unknown) {
  const r = schema.safeParse(input);
  if (r.success) throw new Error("expected failure");
  return r.error;
}

test("groups messages under their full dot path", () => {
  const out = z.errorsByPath(errorOf({ name: "a", tags: ["ok", 5], address: { zip: "1" } }));
  expect(Object.keys(out)).toEqual(["name", "tags[1]", "address.zip"]);
  expect(out.name).toHaveLength(1);
  expect(out["tags[1]"]![0]).toContain("string");
  expect(out["address.zip"]).toHaveLength(1);
  expect(out.name![0]).toBe(errorOf({ name: "a", tags: [], address: { zip: "12345" } }).issues[0]!.message);
});

test("root-level issues live under the empty key", () => {
  const err = z.string().min(3).safeParse("a").error!;
  const out = z.errorsByPath(err);
  expect(Object.keys(out)).toEqual([""]);
  expect(out[""]).toEqual([err.issues[0]!.message]);
});

test("several issues at the same path keep issue order", () => {
  const err = z.string().min(5).regex(/^x/).safeParse("ab").error!;
  const out = z.errorsByPath(err, (i) => i.code);
  expect(out).toEqual({ "": ["too_small", "invalid_format"] });
});

test("mapper is called once per issue, in order, with the issue", () => {
  const err = errorOf({ name: "a", tags: [1, 2], address: { zip: "1" } });
  const seen: unknown[] = [];
  const out = z.errorsByPath(err, (issue) => {
    seen.push(issue);
    return issue.path.length;
  });
  expect(seen).toEqual(err.issues);
  expect(out).toEqual({ name: [1], "tags[0]": [2], "tags[1]": [2], "address.zip": [2] });
});

test("path notation matches prettifyError", () => {
  const err = new z.ZodError([
    { code: "custom", path: ["users", 0, "emails", 2], message: "m1", input: 1 },
    { code: "custom", path: ["a-b"], message: "m2", input: 1 },
    { code: "custom", path: ["items", 0, "unit price"], message: "m3", input: 1 },
    { code: "custom", path: [Symbol("s")], message: "m4", input: 1 },
    { code: "custom", path: [{ key: "k" }, { key: 3 }] as any, message: "m5", input: 1 },
  ]);
  const out = z.errorsByPath(err);
  expect(out).toEqual({
    "users[0].emails[2]": ["m1"],
    '["a-b"]': ["m2"],
    'items[0]["unit price"]': ["m3"],
    '["Symbol(s)"]': ["m4"],
    "k[3]": ["m5"],
  });
  for (const key of Object.keys(out)) expect(z.prettifyError(err)).toContain(\`at \${key}\`);
});

test("dangerous keys are ordinary own properties", () => {
  const err = new z.ZodError([
    { code: "custom", path: ["__proto__"], message: "p", input: 1 },
    { code: "custom", path: ["constructor"], message: "c", input: 1 },
    { code: "custom", path: ["toString"], message: "t", input: 1 },
    { code: "custom", path: ["__proto__"], message: "p2", input: 1 },
  ]);
  const out = z.errorsByPath(err);
  expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  expect(Object.keys(out)).toEqual(["__proto__", "constructor", "toString"]);
  expect(Object.getOwnPropertyDescriptor(out, "__proto__")!.value).toEqual(["p", "p2"]);
  expect(Object.getOwnPropertyDescriptor(out, "constructor")!.value).toEqual(["c"]);
  expect(Object.getOwnPropertyDescriptor(out, "toString")!.value).toEqual(["t"]);
  expect(({} as any).p).toBeUndefined();
  expect(Object.prototype.hasOwnProperty.call(out, "toString")).toBe(true);
});

test("union issues are filed at the union's own path", () => {
  const err = z.object({ v: z.union([z.string(), z.number()]) }).safeParse({ v: {} }).error!;
  const out = z.errorsByPath(err);
  expect(Object.keys(out)).toEqual(["v"]);
  expect(out.v).toHaveLength(1);
});

test("no issues, no mutation", () => {
  expect(z.errorsByPath(new z.ZodError([]))).toEqual({});
  const err = errorOf({ name: "a", tags: [], address: { zip: "1" } });
  const before = JSON.stringify(err.issues);
  z.errorsByPath(err);
  expect(JSON.stringify(err.issues)).toBe(before);
});

test("accepts thrown errors and core errors", () => {
  let thrown: unknown;
  try {
    schema.parse({ name: "a", tags: [], address: { zip: "12345" } });
  } catch (e) {
    thrown = e;
  }
  expect(z.errorsByPath(thrown as z.ZodError)).toHaveProperty("name");
  const core = new z.core.$ZodError([{ code: "custom", path: ["x"], message: "m", input: 1 }]);
  expect(z.errorsByPath(core)).toEqual({ x: ["m"] });
});

test("types", () => {
  const err = new z.ZodError([]);
  expectTypeOf(z.errorsByPath(err)).toEqualTypeOf<Record<string, string[]>>();
  expectTypeOf(z.errorsByPath(err, (i) => i.path.length)).toEqualTypeOf<Record<string, number[]>>();
});

test("mini export", () => {
  const r = zm.safeParse(zm.object({ a: zm.object({ b: zm.number() }) }), { a: { b: "x" } });
  expect(zm.errorsByPath(r.error!)).toEqual({ "a.b": [r.error!.issues[0]!.message] });
  expect(zm.errorsByPath(r.error!, (i) => i.code)).toEqual({ "a.b": ["invalid_type"] });
});
`,
    },
  ],

  solution: [
    {
      file: `${V4}/core/errors.ts`,
      op: "insertAfter",
      anchor: `  return { formErrors, fieldErrors };\n}\n`,
      text: `
export function errorsByPath<T>(error: $ZodError<T>): Record<string, string[]>;
export function errorsByPath<T, U>(error: $ZodError<T>, mapper: (issue: $ZodIssue) => U): Record<string, U[]>;
export function errorsByPath<T, U>(error: $ZodError<T>, mapper = (issue: $ZodIssue) => issue.message as U) {
  const byPath: Record<string, U[]> = {};
  for (const issue of error.issues) node<U[]>(byPath, toDotPath(issue.path), () => []).push(mapper(issue));
  return byPath;
}
`,
    },
    { file: `${V4}/classic/external.ts`, op: "replace", anchor: `  flattenError,\n`, text: `  flattenError,\n  errorsByPath,\n` },
    { file: `${V4}/mini/external.ts`, op: "replace", anchor: `  flattenError,\n`, text: `  flattenError,\n  errorsByPath,\n` },
  ],
};
