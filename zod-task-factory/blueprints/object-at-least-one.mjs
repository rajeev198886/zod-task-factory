const V4 = "packages/zod/src/v4";

export default {
  id: "object-at-least-one",
  title: "Add `atLeastOne()` to object schemas (cross-field presence rule)",
  kind: "feature",
  area: "objects",
  difficulty: "medium",
  rules: [
    "a key is present when its parsed value is not undefined (null counts as present)",
    "default key set is every key of the shape; an explicit subset may be given",
    "construction-time validation of the key list",
    "issue is attached to the object itself, with the key list in issue.params",
    "multiple calls stack as independent rules",
  ],
  publicApi: ["atLeastOne"],
  novelty: [
    { file: `${V4}/classic/schemas.ts`, absent: "atLeastOne" },
    { file: `${V4}/core/api.ts`, absent: "_atLeastOne" },
  ],
  regression: ["classic/tests/object.test.ts", "classic/tests/partial.test.ts", "classic/tests/pickomit.test.ts", "classic/tests/refine.test.ts"],

  prompt: `
## Request

Forms and API payloads often say "provide *at least one* of these fields" (email **or** phone, \`id\` **or** \`slug\`). Expressing that today takes a \`.refine()\` that hard-codes the key names a second time and reports a generic "Invalid input". Add a declarative **\`atLeastOne\`** rule to object schemas.

### API

\`\`\`ts
z.object(shape).atLeastOne(keys?, params?)
\`\`\`

- \`keys\` is an optional list of keys of the shape. It is typed as \`readonly (keyof Shape & string)[]\`, so passing a name that is not in the shape is a **type error**. When omitted, the rule covers **every key of the shape**.
- \`params\` is the usual check parameter: a string message, or an object with \`error\` / \`message\` / \`abort\`.
- The method returns a schema of the **same type** (like \`.min()\` on strings does); it only adds a check.

### Behaviour

1. A key is **present** when its value in the parsed object is **not \`undefined\`**. An explicit \`undefined\` counts as absent; \`null\`, \`0\`, \`""\` and \`false\` count as present.
2. The rule passes when at least one of the covered keys is present, and fails otherwise.
3. On failure there is exactly one issue with \`code: "custom"\`, an empty \`path\` (the issue belongs to the object itself, so inside another object it appears at that object's path), \`params: { keys: [...] }\` listing the covered keys in the order given (or shape order), and the default message \`"At least one of these keys is required: <keys joined by ", ">"\`.
4. A string or \`{ error }\` / \`{ message }\` parameter replaces the default message.
5. The key list is validated **when \`atLeastOne\` is called**, not when parsing:
   - a key that is not in the shape throws an \`Error\` whose message contains \`Unknown key "<key>"\`;
   - an empty key list (including the default list of an empty shape) throws an \`Error\` whose message contains \`at least one key\`.
6. It composes with the other object operations that come *before* it. \`z.object({ a: z.string(), b: z.string() }).partial().atLeastOne()\` means "every field optional, but not all of them missing".
7. Calling it more than once stacks independent rules: \`.atLeastOne(["a", "b"]).atLeastOne(["c", "d"])\` requires one of \`a\`/\`b\` **and** one of \`c\`/\`d\`, each reporting its own issue.
8. Existing behaviour of object parsing (stripping, strict/loose handling, unrecognized keys, optionality) is unchanged.
`,

  tests: [
    {
      target: `${V4}/classic/tests/object-at-least-one.test.ts`,
      content: `import { expect, test } from "vitest";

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
  expect(contact.atLeastOne(keys, "give me one").safeParse({ name: "n" }).error!.issues[0]!.message).toBe("give me one");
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
  expect(none.error!.issues.map((i) => (i as z.core.$ZodIssueCustom).params)).toEqual([{ keys: ["a", "b"] }, { keys: ["c", "d"] }]);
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
`,
    },
  ],

  solution: [
    {
      file: `${V4}/core/api.ts`,
      op: "insertBefore",
      anchor: `export type $ZodCheckMaxSizeParams = CheckParams<checks.$ZodCheckMaxSize, "maximum" | "when">;`,
      text: `export type $ZodCheckAtLeastOneParams = CheckParams<checks.$ZodCheck, "when">;
// @__NO_SIDE_EFFECTS__
export function _atLeastOne<T extends Record<string, any>>(
  keys: readonly string[],
  params?: string | $ZodCheckAtLeastOneParams
): checks.$ZodCheck<T> {
  const normalized = util.normalizeParams(params) as any;
  normalized.error ??= () => \`At least one of these keys is required: \${keys.join(", ")}\`;
  const ch: checks.$ZodCheck<T> = _check<T>((payload) => {
    const value = payload.value;
    for (const key of keys) if (value[key] !== undefined) return;
    payload.issues.push({ code: "custom", input: value, params: { keys: [...keys] }, inst: ch, continue: !ch._zod.def.abort });
  }, normalized);
  return ch;
}

`,
    },
    {
      file: `${V4}/classic/schemas.ts`,
      op: "insertAfter",
      anchor: `  keyof(): ZodEnum<util.ToEnum<keyof Shape & string>>;\n`,
      text: `  /** Require at least one of \`keys\` (default: every key of the shape) to be present, i.e. not \`undefined\`. */
  atLeastOne(keys?: readonly (keyof Shape & string)[], params?: string | core.$ZodCheckAtLeastOneParams): this;
`,
    },
    {
      file: `${V4}/classic/schemas.ts`,
      op: "insertAfter",
      anchor: `    keyof() {\n      return _enum(Object.keys(this._zod.def.shape));\n    },\n`,
      text: `    atLeastOne(keys?: readonly string[], params?: any) {
      const shape = this._zod.def.shape;
      const covered = keys ?? Object.keys(shape);
      if (!covered.length) throw new Error("atLeastOne requires at least one key");
      for (const key of covered) {
        if (!Object.prototype.hasOwnProperty.call(shape, key)) throw new Error(\`Unknown key "\${key}" passed to atLeastOne\`);
      }
      return this.check(core._atLeastOne(covered, params) as any);
    },
`,
    },
  ],
};
