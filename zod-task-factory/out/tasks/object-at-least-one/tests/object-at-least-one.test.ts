import { expect, test } from "vitest";

import * as z from "zod/v4";

const contact = z.object({
  name: z.string(),
  email: z.string().optional(),
  phone: z.string().optional(),
});

test("default key set is the whole shape", () => {
  const schema = z.object({ a: z.string().optional(), b: z.number().optional() }).atLeastOne();
  expect(schema.safeParse({}).success).toBe(false);
  expect(schema.safeParse({ a: "x" }).success).toBe(true);
  expect(schema.safeParse({ b: 1 }).success).toBe(true);
  expect(schema.safeParse({ a: "x", b: 1 }).success).toBe(true);
});

test("explicit key subset", () => {
  const schema = contact.atLeastOne(["email", "phone"]);
  expect(schema.safeParse({ name: "n" }).success).toBe(false);
  expect(schema.safeParse({ name: "n", phone: "1" }).success).toBe(true);
  expect(schema.safeParse({ name: "n", email: "e@x.io" }).success).toBe(true);
});

test("issue shape", () => {
  const result = contact.atLeastOne(["email", "phone"]).safeParse({ name: "n" });
  expect(result.error!.issues).toHaveLength(1);
  expect(result.error!.issues[0]).toMatchObject({
    code: "custom",
    path: [],
    message: "At least one of these keys is required: email, phone",
    params: { keys: ["email", "phone"] },
  });
});

test("keys are reported in the order given", () => {
  const result = contact.atLeastOne(["phone", "email"]).safeParse({ name: "n" });
  expect((result.error!.issues[0] as z.core.$ZodIssueCustom).params).toEqual({ keys: ["phone", "email"] });
  expect(result.error!.issues[0]!.message).toBe("At least one of these keys is required: phone, email");
});

test("undefined is absent, null and falsy values are present", () => {
  const schema = z
    .object({ a: z.string().nullable().optional(), b: z.number().optional(), c: z.boolean().optional() })
    .atLeastOne();
  expect(schema.safeParse({ a: undefined }).success).toBe(false);
  expect(schema.safeParse({ a: null }).success).toBe(true);
  expect(schema.safeParse({ b: 0 }).success).toBe(true);
  expect(schema.safeParse({ c: false }).success).toBe(true);
});

test("custom messages", () => {
  const keys = ["email", "phone"] as const;
  expect(contact.atLeastOne(keys, "give me one").safeParse({ name: "n" }).error!.issues[0]!.message).toBe(
    "give me one"
  );
  expect(contact.atLeastOne(keys, { error: () => "e" }).safeParse({ name: "n" }).error!.issues[0]!.message).toBe("e");
  expect(contact.atLeastOne(keys, { message: "m" }).safeParse({ name: "n" }).error!.issues[0]!.message).toBe("m");
});

test("key list is validated at construction time", () => {
  expect(() => contact.atLeastOne(["nope"] as any)).toThrow('Unknown key "nope"');
  expect(() => contact.atLeastOne([])).toThrow("at least one key");
  expect(() => z.object({}).atLeastOne()).toThrow("at least one key");
});

test("types", () => {
  const schema = contact.atLeastOne(["email"]);
  const _same: typeof contact = schema;
  void _same;
  const _typeOnly = () =>
    // @ts-expect-error "nope" is not a key of the shape
    contact.atLeastOne(["nope"]);
  void _typeOnly;
});

test("works after partial()", () => {
  const schema = z.object({ a: z.string(), b: z.string() }).partial().atLeastOne();
  expect(schema.safeParse({}).success).toBe(false);
  expect(schema.safeParse({ b: "x" }).success).toBe(true);
});

test("rules stack independently", () => {
  const schema = z
    .object({ a: z.string().optional(), b: z.string().optional(), c: z.string().optional(), d: z.string().optional() })
    .atLeastOne(["a", "b"])
    .atLeastOne(["c", "d"]);
  const none = schema.safeParse({});
  expect(none.error!.issues.map((i) => (i as z.core.$ZodIssueCustom).params)).toEqual([
    { keys: ["a", "b"] },
    { keys: ["c", "d"] },
  ]);
  const half = schema.safeParse({ a: "x" });
  expect(half.error!.issues.map((i) => (i as z.core.$ZodIssueCustom).params)).toEqual([{ keys: ["c", "d"] }]);
  expect(schema.safeParse({ a: "x", d: "y" }).success).toBe(true);
});

test("issue path is the path of the object itself", () => {
  const schema = z.object({ owner: contact.atLeastOne(["email", "phone"]) });
  const result = schema.safeParse({ owner: { name: "n" } });
  expect(result.error!.issues[0]!.path).toEqual(["owner"]);
});

test("not an object: only the type issue", () => {
  const result = contact.atLeastOne(["email", "phone"]).safeParse("nope");
  expect(result.error!.issues.map((i) => i.code)).toEqual(["invalid_type"]);
});

test("object parsing is otherwise unchanged", () => {
  const strict = z.strictObject({ a: z.string().optional(), b: z.string().optional() }).atLeastOne();
  expect(strict.parse({ a: "x" })).toEqual({ a: "x" });
  expect(strict.safeParse({ a: "x", extra: 1 }).error!.issues[0]!.code).toBe("unrecognized_keys");
  const stripped = z.object({ a: z.string().optional() }).atLeastOne();
  expect(stripped.parse({ a: "x", extra: 1 })).toEqual({ a: "x" });
});
