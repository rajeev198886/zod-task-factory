const V4 = "packages/zod/src/v4";

export default {
  id: "stringbool-trim-overlap",
  title: "Make `z.stringbool()` whitespace-tolerant and reject ambiguous word lists",
  kind: "behavior-change",
  area: "codecs",
  difficulty: "medium",
  rules: [
    "opt-in trim of surrounding whitespace before matching",
    "case normalisation happens after trimming and still honours the case option",
    "a word present in both truthy and falsy lists is now rejected at construction",
    "overlap is judged on the resolved lists (including defaults) after case normalisation",
    "default behaviour without the new option is unchanged",
  ],
  publicApi: ["trim", "Ambiguous stringbool value"],
  novelty: [{ file: `${V4}/core/api.ts`, absent: "Ambiguous stringbool|trim\\?: boolean" }],
  regression: ["classic/tests/stringbool.test.ts", "classic/tests/codec.test.ts", "mini/tests/codec.test.ts"],

  prompt: `
## Request

\`z.stringbool()\` is used for environment variables and query strings, where values arrive as \`" true"\`, \`"yes\\n"\` or \`"On "\`. Today any surrounding whitespace makes parsing fail. Separately, the word lists have a sharp edge: if the same word appears in both \`truthy\` and \`falsy\`, the truthy list silently wins, so \`z.stringbool({ truthy: ["no"] })\` quietly turns \`"no"\` into \`true\` because \`"no"\` is also one of the default falsy words. Change \`z.stringbool\` in two ways.

### 1. New option \`trim\`

\`\`\`ts
z.stringbool({ trim: true })      // trim?: boolean, default false
\`\`\`

- When \`true\`, leading and trailing whitespace (as removed by \`String.prototype.trim\`) is stripped from the input **before** it is matched.
- Trimming happens **before** case normalisation, so it works with both \`case: "insensitive"\` (default) and \`case: "sensitive"\`. With \`{ trim: true, case: "sensitive", truthy: ["Yes"], falsy: ["No"] }\`, \`" Yes "\` is \`true\` and \`" yes "\` is still rejected.
- Default (\`trim\` omitted or \`false\`) is **unchanged**: \`" yes "\` still fails.
- Only parsing (string → boolean) trims. Encoding (boolean → string) is unchanged and still returns the first word of the relevant list.
- Values that do not match after trimming still produce the existing \`invalid_value\` issue (\`expected: "stringbool"\`, \`values\` = the truthy words followed by the falsy words).

### 2. Ambiguous word lists are rejected

When \`z.stringbool(params)\` is **called**, after the truthy and falsy lists have been resolved (your own lists or the defaults, whichever applies to each side) and normalised for the \`case\` option, check whether any word occurs in both lists. If so, throw an \`Error\` whose message is

\`\`\`
Ambiguous stringbool value "<word>": listed in both truthy and falsy
\`\`\`

where \`<word>\` is the **normalised** word (lower-cased in the default insensitive mode). It names the first offending word in truthy-list order.

- Detection uses the case mode: \`truthy: ["Yes"], falsy: ["YES"]\` collides when insensitive (word reported as \`yes\`), but is allowed with \`case: "sensitive"\`.
- It includes the defaults: \`{ truthy: ["no"] }\` collides with the default falsy list, and \`{ falsy: ["yes"] }\` with the default truthy list.
- Repeating a word inside one list is not ambiguous and does not throw.
- Calling \`z.stringbool()\` with no list options keeps working exactly as before.

Both changes apply to \`z.stringbool\` in classic and in \`zod/mini\`.
`,

  tests: [
    {
      target: `${V4}/classic/tests/stringbool-trim-overlap.test.ts`,
      content: `import { expect, test } from "vitest";

import * as zm from "zod/mini";
import * as z from "zod/v4";

test("default is unchanged: whitespace still fails", () => {
  const s = z.stringbool();
  expect(s.safeParse(" yes ").success).toBe(false);
  expect(s.safeParse("yes").data).toBe(true);
  expect(z.stringbool({ trim: false }).safeParse(" yes").success).toBe(false);
});

test("trim strips surrounding whitespace before matching", () => {
  const s = z.stringbool({ trim: true });
  expect(s.parse("  yes\\n")).toBe(true);
  expect(s.parse("\\tOFF ")).toBe(false);
  expect(s.parse("TRUE")).toBe(true);
  expect(s.parse(" 0 ")).toBe(false);
});

test("trimmed values that still do not match fail as before", () => {
  const r = z.stringbool({ trim: true }).safeParse("  maybe ");
  expect(r.success).toBe(false);
  expect(r.error!.issues[0]).toMatchObject({ code: "invalid_value", expected: "stringbool" });
  expect((r.error!.issues[0] as z.core.$ZodIssueInvalidValue).values).toEqual([
    "true", "1", "yes", "on", "y", "enabled", "false", "0", "no", "off", "n", "disabled",
  ]);
  expect(z.stringbool({ trim: true }).safeParse("   ").success).toBe(false);
});

test("trim works with custom lists and with case handling", () => {
  const custom = z.stringbool({ trim: true, truthy: ["ja"], falsy: ["nein"] });
  expect(custom.parse(" JA ")).toBe(true);
  expect(custom.parse("\\nNein")).toBe(false);

  const sensitive = z.stringbool({ trim: true, case: "sensitive", truthy: ["Yes"], falsy: ["No"] });
  expect(sensitive.parse(" Yes ")).toBe(true);
  expect(sensitive.parse("No\\t")).toBe(false);
  expect(sensitive.safeParse(" yes ").success).toBe(false);
});

test("encoding is unaffected by trim", () => {
  const s = z.stringbool({ trim: true, truthy: ["ja"], falsy: ["nein"] });
  expect(z.encode(s, true)).toBe("ja");
  expect(z.encode(s, false)).toBe("nein");
  expect(z.encode(z.stringbool({ trim: true }), true)).toBe("true");
});

test("overlapping custom lists throw at construction", () => {
  expect(() => z.stringbool({ truthy: ["x", "ok"], falsy: ["no", "ok"] })).toThrow(
    'Ambiguous stringbool value "ok": listed in both truthy and falsy'
  );
});

test("overlap is judged after case normalisation", () => {
  expect(() => z.stringbool({ truthy: ["Yes"], falsy: ["YES"] })).toThrow('Ambiguous stringbool value "yes"');
  expect(() => z.stringbool({ truthy: ["Yes"], falsy: ["YES"], case: "insensitive" })).toThrow("Ambiguous stringbool value");
  const ok = z.stringbool({ case: "sensitive", truthy: ["Ok"], falsy: ["OK"] });
  expect(ok.parse("Ok")).toBe(true);
  expect(ok.parse("OK")).toBe(false);
});

test("overlap with the default lists is detected", () => {
  expect(() => z.stringbool({ truthy: ["no"] })).toThrow('Ambiguous stringbool value "no"');
  expect(() => z.stringbool({ falsy: ["yes"] })).toThrow('Ambiguous stringbool value "yes"');
  expect(() => z.stringbool({ truthy: ["NO"] })).toThrow('Ambiguous stringbool value "no"');
  expect(z.stringbool({ truthy: ["no"], falsy: ["yes"] }).parse("no")).toBe(true);
});

test("first offending word in truthy order is reported", () => {
  expect(() => z.stringbool({ truthy: ["a", "b", "c"], falsy: ["c", "b"] })).toThrow('"b"');
});

test("repeats within a single list are fine", () => {
  const s = z.stringbool({ truthy: ["a", "a", "A"], falsy: ["b", "b"] });
  expect(s.parse("a")).toBe(true);
  expect(s.parse("B")).toBe(false);
});

test("non-overlapping configurations behave as before", () => {
  const s = z.stringbool({ truthy: ["ja", "oui"], falsy: ["nein", "non"] });
  expect(s.parse("OUI")).toBe(true);
  expect(s.parse("non")).toBe(false);
  expect(s.safeParse("yes").success).toBe(false);
  for (const v of ["true", "1", "yes", "on", "y", "enabled"]) expect(z.stringbool().parse(v)).toBe(true);
  for (const v of ["false", "0", "no", "off", "n", "disabled"]) expect(z.stringbool().parse(v)).toBe(false);
});

test("mini applies both changes", () => {
  expect(zm.parse(zm.stringbool({ trim: true }), " on ")).toBe(true);
  expect(zm.safeParse(zm.stringbool(), " on ").success).toBe(false);
  expect(() => zm.stringbool({ truthy: ["no"] })).toThrow('Ambiguous stringbool value "no"');
});
`,
    },
  ],

  solution: [
    {
      file: `${V4}/core/api.ts`,
      op: "replace",
      anchor: `  case?: "sensitive" | "insensitive" | undefined;\n}`,
      text: `  case?: "sensitive" | "insensitive" | undefined;
  /**
   * Strip surrounding whitespace before matching.
   *
   * @default false
   */
  trim?: boolean | undefined;
}`,
    },
    {
      file: `${V4}/core/api.ts`,
      op: "insertAfter",
      anchor: `  const truthySet = new Set(truthyArray);\n  const falsySet = new Set(falsyArray);\n`,
      text: `  for (const word of truthySet) {
    if (falsySet.has(word)) throw new Error(\`Ambiguous stringbool value \${JSON.stringify(word)}: listed in both truthy and falsy\`);
  }
`,
    },
    {
      file: `${V4}/core/api.ts`,
      op: "replace",
      anchor: `      let data: string = input;\n      if (params.case !== "sensitive") data = data.toLowerCase();`,
      text: `      let data: string = input;
      if (params.trim) data = data.trim();
      if (params.case !== "sensitive") data = data.toLowerCase();`,
    },
  ],
};
