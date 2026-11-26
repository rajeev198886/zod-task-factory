import { expect, expectTypeOf, test } from "vitest";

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
  for (const key of Object.keys(out)) expect(z.prettifyError(err)).toContain(`at ${key}`);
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
