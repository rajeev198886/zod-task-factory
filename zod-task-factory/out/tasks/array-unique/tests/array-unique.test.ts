import { expect, expectTypeOf, test } from "vitest";

import * as z from "zod/v4";
import * as zm from "zod/mini";

test("accepts arrays without repeats", () => {
  const schema = z.array(z.number()).unique();
  expect(schema.parse([1, 2, 3])).toEqual([1, 2, 3]);
  expect(schema.parse([])).toEqual([]);
  expect(schema.parse([7])).toEqual([7]);
});

test("reports a repeat at the index of the later occurrence", () => {
  const result = z.array(z.number()).unique().safeParse([1, 2, 1]);
  expect(result.success).toBe(false);
  expect(result.error!.issues).toHaveLength(1);
  expect(result.error!.issues[0]).toMatchObject({ code: "custom", path: [2], message: "Duplicate item" });
});

test("one issue per repeated element, first occurrence is never reported", () => {
  const result = z.array(z.number()).unique().safeParse([1, 1, 1, 2, 2]);
  expect(result.error!.issues.map((i) => i.path)).toEqual([[1], [2], [4]]);
});

test("uses SameValueZero equality", () => {
  const schema = z.array(z.any()).unique();
  expect(schema.safeParse([Number.NaN, Number.NaN]).success).toBe(false);
  expect(schema.safeParse([0, -0]).success).toBe(false);
  expect(schema.safeParse([1, "1"]).success).toBe(true);
  expect(schema.safeParse([null, undefined]).success).toBe(true);
});

test("objects are compared by reference", () => {
  const shared = { id: 1 };
  const schema = z.array(z.object({ id: z.number() })).unique();
  expect(schema.safeParse([{ id: 1 }, { id: 1 }]).success).toBe(true);
  const parsed = z.array(z.any()).unique().safeParse([shared, shared]);
  expect(parsed.success).toBe(false);
});

test("key selector decides what counts as a duplicate", () => {
  const schema = z.array(z.object({ id: z.number(), name: z.string() })).unique((x) => x.id);
  expect(
    schema.safeParse([
      { id: 1, name: "a" },
      { id: 2, name: "a" },
    ]).success
  ).toBe(true);
  const bad = schema.safeParse([
    { id: 1, name: "a" },
    { id: 2, name: "b" },
    { id: 1, name: "c" },
  ]);
  expect(bad.error!.issues).toHaveLength(1);
  expect(bad.error!.issues[0]!.path).toEqual([2]);
});

test("selector is called once per element, in order", () => {
  const seen: number[] = [];
  z.array(z.number())
    .unique((n) => {
      seen.push(n);
      return n;
    })
    .parse([3, 1, 2]);
  expect(seen).toEqual([3, 1, 2]);
});

test("custom messages", () => {
  expect(z.array(z.string()).unique("no repeats").safeParse(["a", "a"]).error!.issues[0]!.message).toBe("no repeats");
  expect(
    z
      .array(z.string())
      .unique({ error: () => "dup!" })
      .safeParse(["a", "a"]).error!.issues[0]!.message
  ).toBe("dup!");
  expect(
    z
      .array(z.string())
      .unique((s) => s, "by-key")
      .safeParse(["a", "a"]).error!.issues[0]!.message
  ).toBe("by-key");
  expect(
    z
      .array(z.string())
      .unique((s) => s, { message: "legacy" })
      .safeParse(["a", "a"]).error!.issues[0]!.message
  ).toBe("legacy");
});

test("runs on the parsed output", () => {
  const schema = z.array(z.string().toLowerCase()).unique();
  expect(schema.safeParse(["A", "a"]).success).toBe(false);
  expect(schema.parse(["A", "b"])).toEqual(["a", "b"]);
});

test("path is relative to the array when nested", () => {
  const schema = z.object({ tags: z.array(z.string()).unique() });
  const result = schema.safeParse({ tags: ["x", "y", "x"] });
  expect(result.error!.issues[0]!.path).toEqual(["tags", 2]);
});

test("composes with other array checks and does not mutate input", () => {
  const schema = z.array(z.number()).min(2).max(4).unique();
  const input = [1, 2, 2];
  const snapshot = [...input];
  expect(schema.safeParse(input).success).toBe(false);
  expect(input).toEqual(snapshot);
  expect(schema.safeParse([1]).error!.issues.map((i) => i.code)).toEqual(["too_small"]);
  expect(schema.safeParse([1, 2, 3]).success).toBe(true);
});

test("does not add issues when the array itself is invalid", () => {
  const result = z.array(z.number()).unique().safeParse("nope");
  expect(result.error!.issues).toHaveLength(1);
  expect(result.error!.issues[0]!.code).toBe("invalid_type");
});

test("immutability: the original schema is unchanged", () => {
  const base = z.array(z.number());
  const unique = base.unique();
  expect(base.safeParse([1, 1]).success).toBe(true);
  expect(unique.safeParse([1, 1]).success).toBe(false);
});

test("types", () => {
  const s = z.array(z.object({ id: z.number() })).unique((x) => x.id);
  expectTypeOf(s).toEqualTypeOf<z.ZodArray<z.ZodObject<{ id: z.ZodNumber }, z.core.$strip>>>();
  // @ts-expect-error selector receives the output element type
  z.array(z.object({ id: z.number() })).unique((x) => x.nope);
});

test("mini: standalone check factory", () => {
  const schema = zm.array(zm.string()).check(zm.unique());
  expect(schema.safeParse(["a", "b"]).success).toBe(true);
  const bad = schema.safeParse(["a", "b", "a"]);
  expect(bad.error!.issues[0]).toMatchObject({ code: "custom", path: [2], message: "Duplicate item" });
  const keyed = zm.array(zm.object({ id: zm.number() })).check(zm.unique((x) => x.id, "dup id"));
  expect(keyed.safeParse([{ id: 1 }, { id: 1 }]).error!.issues[0]!.message).toBe("dup id");
});
