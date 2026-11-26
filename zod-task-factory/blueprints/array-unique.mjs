const V4 = "packages/zod/src/v4";

export default {
  id: "array-unique",
  title: "Add a `unique()` check for arrays",
  kind: "feature",
  area: "collections",
  difficulty: "medium",
  rules: [
    "duplicates are detected with SameValueZero (NaN equals NaN, +0 equals -0, no deep equality)",
    "optional key selector decides what counts as a duplicate",
    "one issue per repeated element, located at that element's index",
    "runs on the parsed output of the elements",
  ],
  publicApi: ["unique"],
  novelty: [
    { file: `${V4}/classic/schemas.ts`, absent: "\\bunique\\s*\\(" },
    { file: `${V4}/core/api.ts`, absent: "_unique\\b" },
  ],
  regression: ["classic/tests/array.test.ts", "classic/tests/set.test.ts", "mini/tests/checks.test.ts"],

  prompt: `
## Request

Users regularly need to reject arrays that contain repeated entries (tag lists, id lists, selected options). Today this needs a hand-written \`.refine()\` that cannot say *which* element is the repeat. Add a first-class **\`unique\`** check for arrays.

### API

\`\`\`ts
z.array(T).unique(params?)
z.array(T).unique(by, params?)      // by: (item: output<T>) => unknown
\`\`\`

- It is available on \`ZodArray\` in the classic API and returns \`this\`-typed schemas like \`.min()\`/\`.max()\` do.
- It is also exported as a standalone check factory named \`unique\` from **\`zod/mini\`** (so \`z.array(z.string()).check(z.unique())\` works in mini). It must accept the same arguments.
- \`params\` is the usual check parameter: a string message, or an object with \`error\`/\`message\` and \`abort\`.
- The \`by\` selector is typed with the array's *output* element type: \`z.array(z.object({ id: z.number() })).unique((x) => x.id)\` must type-check, and accessing a property that does not exist on \`x\` must be a type error.

### Behaviour

1. Two elements are duplicates when they are equal under **SameValueZero** (the algorithm used by \`Set\`): \`NaN\` equals \`NaN\`, \`0\` equals \`-0\`, \`1\` and \`"1"\` are different, and objects are compared **by reference** (no deep comparison).
2. With a \`by\` selector, the selector's return values are compared instead of the elements themselves. The selector is called once per element, in order.
3. Only the *repeats* are reported: the first occurrence is fine, every later occurrence is one issue. \`[1, 1, 1, 2, 2]\` therefore yields three issues.
4. Each issue has \`code: "custom"\`, \`path: [index]\` where \`index\` is the position of the repeated element (the path is relative to the array, so inside an object it becomes e.g. \`["tags", 2]\`), and the default message \`"Duplicate item"\`.
5. A string \`params\` (or \`{ error }\` / \`{ message }\`) replaces the default message.
6. The check runs on the array's *parsed output*. For \`z.array(z.string().toLowerCase()).unique()\`, \`["A", "a"]\` contains a duplicate.
7. The check never mutates its input and never throws for an empty array.
8. Elements that fail validation are the element schema's business: if the array itself is invalid the unique check must not add noise on top.
`,

  tests: [
    {
      target: `${V4}/classic/tests/array-unique.test.ts`,
      content: `import { expect, expectTypeOf, test } from "vitest";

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
  expect(schema.safeParse([{ id: 1, name: "a" }, { id: 2, name: "a" }]).success).toBe(true);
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
  expect(z.array(z.string()).unique({ error: () => "dup!" }).safeParse(["a", "a"]).error!.issues[0]!.message).toBe("dup!");
  expect(z.array(z.string()).unique((s) => s, "by-key").safeParse(["a", "a"]).error!.issues[0]!.message).toBe("by-key");
  expect(z.array(z.string()).unique((s) => s, { message: "legacy" }).safeParse(["a", "a"]).error!.issues[0]!.message).toBe(
    "legacy"
  );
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
`,
    },
  ],

  solution: [
    {
      file: `${V4}/core/api.ts`,
      op: "insertBefore",
      anchor: `export type $ZodCheckMaxSizeParams = CheckParams<checks.$ZodCheckMaxSize, "maximum" | "when">;`,
      text: `export type $ZodCheckUniqueParams = CheckParams<checks.$ZodCheck, "when">;
// @__NO_SIDE_EFFECTS__
export function _unique<T>(
  by?: ((item: T) => unknown) | string | $ZodCheckUniqueParams,
  params?: string | $ZodCheckUniqueParams
): checks.$ZodCheck<readonly T[]> {
  const select = typeof by === "function" ? by : undefined;
  const normalized = util.normalizeParams(select ? params : by) as any;
  normalized.error ??= () => "Duplicate item";
  const ch: checks.$ZodCheck<readonly T[]> = _check<readonly T[]>((payload) => {
    const seen = new Set<unknown>();
    const items = payload.value;
    for (let i = 0; i < items.length; i++) {
      const key = select ? select(items[i] as T) : items[i];
      if (seen.has(key)) {
        payload.issues.push({ code: "custom", input: items[i], path: [i], inst: ch, continue: !ch._zod.def.abort });
      } else seen.add(key);
    }
  }, normalized);
  return ch;
}

`,
    },
    { file: `${V4}/classic/checks.ts`, op: "replace", anchor: `  _length as length,\n`, text: `  _length as length,\n  _unique as unique,\n` },
    { file: `${V4}/mini/checks.ts`, op: "replace", anchor: `  _length as length,\n`, text: `  _length as length,\n  _unique as unique,\n` },
    {
      file: `${V4}/classic/schemas.ts`,
      op: "replace",
      anchor: `  length(len: number, params?: string | core.$ZodCheckLengthEqualsParams): this;\n\n  unwrap(): T;`,
      text: `  length(len: number, params?: string | core.$ZodCheckLengthEqualsParams): this;
  unique(params?: string | core.$ZodCheckUniqueParams): this;
  unique(by: (item: core.output<T>) => unknown, params?: string | core.$ZodCheckUniqueParams): this;

  unwrap(): T;`,
    },
    {
      file: `${V4}/classic/schemas.ts`,
      op: "replace",
      anchor: `    length(n, params) {\n      return this.check(checks.length(n, params));\n    },\n    unwrap() {\n      return this.element;`,
      text: `    length(n, params) {
      return this.check(checks.length(n, params));
    },
    unique(by?: any, params?: any) {
      return this.check(checks.unique(by, params) as any);
    },
    unwrap() {
      return this.element;`,
    },
  ],
};
