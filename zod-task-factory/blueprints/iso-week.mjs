const V4 = "packages/zod/src/v4";

export default {
  id: "iso-week",
  title: "Add an ISO 8601 week-date string format: `z.iso.week()`",
  kind: "feature",
  area: "string-formats",
  difficulty: "hard",
  rules: [
    "ISO week calendar arithmetic: week 53 exists only in 53-week years",
    "weekday suffix policy (optional / required / forbidden)",
    "new string format wired through core, classic, mini, regexes and the en locale",
    "pattern is exposed to JSON Schema generation",
  ],
  publicApi: ["week", "ZodISOWeek", "ZodMiniISOWeek", "weekday"],
  novelty: [
    { file: `${V4}/classic/iso.ts`, absent: "week" },
    { file: `${V4}/core/regexes.ts`, absent: "\\bweek\\b" },
    { file: `${V4}/core/schemas.ts`, absent: "ISOWeek" },
  ],
  regression: [
    "classic/tests/string-formats.test.ts",
    "classic/tests/datetime.test.ts",
    "classic/tests/to-json-schema.test.ts",
    "mini/tests/string.test.ts",
  ],

  prompt: `
## Request

Zod ships ISO 8601 formats for dates, times, datetimes and durations (\`z.iso.date()\`, \`z.iso.time()\`, \`z.iso.datetime()\`, \`z.iso.duration()\`) but not for **week dates** such as \`2026-W09\` or \`2026-W09-3\`, which scheduling, payroll and reporting APIs use constantly. Add **\`z.iso.week()\`**.

### API

\`\`\`ts
z.iso.week(params?)                       // classic
zm.iso.week(params?)                      // zod/mini
z.iso.week({ weekday: "optional" | "required" | "forbidden" })
\`\`\`

- Returns a string-format schema of the new class **\`ZodISOWeek\`** (classic, exported from \`zod/v4\`) / **\`ZodMiniISOWeek\`** (mini, exported from \`zod/mini\`). It behaves like the other ISO string formats: \`schema.format === "week"\`.
- \`params\` is the usual string-format parameter: a string message or an object with \`error\` / \`message\` / \`abort\`, plus the new \`weekday\` option described below.

### What is valid

Only the ISO 8601 **extended** format is accepted: a four digit year, \`-W\`, a two digit week, and optionally \`-\` and a one digit weekday: \`YYYY-Www\` or \`YYYY-Www-D\`.

1. **Year**: \`0001\`–\`9999\`. \`0000\` is rejected.
2. **Week**: \`01\`–\`53\`, always two digits. \`00\` and \`54\`+ are rejected.
3. **Week 53 only exists in some years.** An ISO year has 53 weeks if its 1 January is a Thursday, or if it is a leap year whose 1 January is a Wednesday. Implement the calendar rule rather than a lookup table. For instance \`2020-W53\`, \`2015-W53\`, \`2009-W53\`, \`2004-W53\`, \`2026-W53\` and \`2032-W53\` are valid, while \`2021-W53\`, \`2022-W53\`, \`2024-W53\`, \`2025-W53\` and \`2027-W53\` are not. This rule applies whether or not a weekday is present.
4. **Weekday**: \`1\` (Monday) to \`7\` (Sunday). \`0\`, \`8\` and \`9\` are rejected.
5. The \`weekday\` option controls the suffix:
   - \`"optional"\` (default): both \`2026-W09\` and \`2026-W09-3\` are valid;
   - \`"required"\`: only \`2026-W09-3\`;
   - \`"forbidden"\`: only \`2026-W09\`.
6. Rejected shapes include: the basic format (\`2026W09\`, \`2026W093\`), lowercase \`w\`, one-digit weeks (\`2026-W9\`), two-digit years, surrounding whitespace, and trailing characters.
7. Non-string input fails with the usual \`invalid_type\` issue.

### Errors, locale and JSON Schema

- An invalid value produces an \`invalid_format\` issue with \`format: "week"\`, including when the pattern matches but the week does not exist in that year (\`2025-W53\`).
- The default English message is \`"Invalid ISO week"\`.
- \`z.toJSONSchema(z.iso.week())\` yields \`type: "string"\` with a \`pattern\` that matches well-formed week dates and rejects malformed ones (the pattern cannot know about 53-week years; the validator does).
`,

  tests: [
    {
      target: `${V4}/classic/tests/iso-week.test.ts`,
      content: `import { expect, test } from "vitest";

import * as zm from "zod/mini";
import * as z from "zod/v4";

const valid = (s: z.ZodType, v: string) => expect(s.safeParse(v).success, v).toBe(true);
const invalid = (s: z.ZodType, v: string) => expect(s.safeParse(v).success, v).toBe(false);

test("accepts well-formed week dates", () => {
  const s = z.iso.week();
  for (const v of ["2026-W01", "2026-W09", "2026-W10", "2026-W52", "2024-W52", "0001-W01", "9999-W52", "2026-W09-1", "2026-W09-7"])
    valid(s, v);
});

test("rejects malformed shapes", () => {
  const s = z.iso.week();
  for (const v of [
    "2026W09",
    "2026W093",
    "2026-w09",
    "2026-W9",
    "2026-W009",
    "26-W09",
    "20266-W09",
    "2026-W09-",
    "2026-W09-12",
    " 2026-W09",
    "2026-W09 ",
    "2026-W09\\n",
    "2026-09",
    "W09",
    "",
  ])
    invalid(s, v);
});

test("week number range", () => {
  const s = z.iso.week();
  for (const v of ["2026-W00", "2026-W54", "2026-W60", "2026-W99"]) invalid(s, v);
  invalid(s, "0000-W01");
});

test("week 53 only exists in 53-week years", () => {
  const s = z.iso.week();
  for (const y of [2004, 2009, 2015, 2020, 2026, 2032, 2037]) valid(s, \`\${y}-W53\`);
  for (const y of [2005, 2019, 2021, 2022, 2023, 2024, 2025, 2027, 2028, 2030]) invalid(s, \`\${y}-W53\`);
});

test("week 53 rule also applies with a weekday and across the full calendar", () => {
  const s = z.iso.week();
  valid(s, "2026-W53-7");
  invalid(s, "2025-W53-1");
  // independent computation: ISO year has 53 weeks iff 28 December falls in week 53
  const dec28Week = (year: number) => {
    const d = new Date(0);
    d.setUTCFullYear(year, 11, 28);
    const day = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - day + 3);
    const jan4 = new Date(0);
    jan4.setUTCFullYear(d.getUTCFullYear(), 0, 4);
    return 1 + Math.round(((d.getTime() - jan4.getTime()) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  };
  for (let year = 1; year <= 9999; year += 1) {
    const has53 = dec28Week(year) === 53;
    expect(s.safeParse(\`\${String(year).padStart(4, "0")}-W53\`).success, String(year)).toBe(has53);
  }
});

test("weekday range", () => {
  const s = z.iso.week();
  for (const v of ["2026-W09-0", "2026-W09-8", "2026-W09-9"]) invalid(s, v);
});

test("weekday option", () => {
  const optional = z.iso.week({ weekday: "optional" });
  valid(optional, "2026-W09");
  valid(optional, "2026-W09-3");

  const required = z.iso.week({ weekday: "required" });
  invalid(required, "2026-W09");
  valid(required, "2026-W09-3");
  invalid(required, "2025-W53-3");

  const forbidden = z.iso.week({ weekday: "forbidden" });
  valid(forbidden, "2026-W09");
  invalid(forbidden, "2026-W09-3");
  invalid(forbidden, "2025-W53");
});

test("issue shape and message", () => {
  const result = z.iso.week().safeParse("2025-W53");
  expect(result.error!.issues).toHaveLength(1);
  expect(result.error!.issues[0]).toMatchObject({ code: "invalid_format", format: "week", message: "Invalid ISO week" });
  const bad = z.iso.week().safeParse("nope");
  expect(bad.error!.issues).toHaveLength(1);
  expect(bad.error!.issues[0]).toMatchObject({ code: "invalid_format", format: "week", message: "Invalid ISO week" });
});

test("custom message", () => {
  expect(z.iso.week("pick a week").safeParse("x").error!.issues[0]!.message).toBe("pick a week");
  expect(z.iso.week({ error: () => "e" }).safeParse("2025-W53").error!.issues[0]!.message).toBe("e");
  expect(z.iso.week({ message: "m", weekday: "required" }).safeParse("2026-W09").error!.issues[0]!.message).toBe("m");
});

test("non-string input", () => {
  expect(z.iso.week().safeParse(202609).error!.issues[0]!.code).toBe("invalid_type");
  expect(z.iso.week().safeParse(null).success).toBe(false);
});

test("class and format metadata", () => {
  const s = z.iso.week();
  expect(s).toBeInstanceOf(z.ZodISOWeek);
  expect(s).toBeInstanceOf(z.ZodStringFormat);
  expect(s.format).toBe("week");
});

test("composes inside larger schemas", () => {
  const schema = z.object({ period: z.iso.week({ weekday: "forbidden" }), days: z.array(z.iso.week({ weekday: "required" })) });
  expect(schema.safeParse({ period: "2026-W09", days: ["2026-W09-1", "2026-W09-2"] }).success).toBe(true);
  const bad = schema.safeParse({ period: "2026-W09", days: ["2026-W09-1", "2026-W09"] });
  expect(bad.error!.issues[0]!.path).toEqual(["days", 1]);
});

test("JSON Schema export carries a usable pattern", () => {
  const json = z.toJSONSchema(z.iso.week()) as { type: string; pattern: string };
  expect(json.type).toBe("string");
  const re = new RegExp(json.pattern);
  expect(re.test("2026-W09")).toBe(true);
  expect(re.test("2026-W09-3")).toBe(true);
  expect(re.test("2026-W54")).toBe(false);
  expect(re.test("2026W09")).toBe(false);
  const required = new RegExp((z.toJSONSchema(z.iso.week({ weekday: "required" })) as { pattern: string }).pattern);
  expect(required.test("2026-W09")).toBe(false);
  expect(required.test("2026-W09-3")).toBe(true);
});

test("mini", () => {
  const s = zm.iso.week();
  expect(s).toBeInstanceOf(zm.ZodMiniISOWeek);
  expect(s.safeParse("2026-W53").success).toBe(true);
  expect(s.safeParse("2025-W53").success).toBe(false);
  expect(zm.iso.week({ weekday: "required" }).safeParse("2026-W09").success).toBe(false);
  expect(zm.iso.week({ weekday: "required" }).safeParse("2026-W09-5").success).toBe(true);
  expect(s.safeParse("bad").error!.issues[0]!.message).toBe("Invalid ISO week");
});
`,
    },
  ],

  solution: [
    {
      file: `${V4}/core/regexes.ts`,
      op: "insertBefore",
      anchor: `/** A regex for any UUID-like identifier: 8-4-4-4-12 hex pattern */`,
      text: `/** ISO 8601 extended week date (\`YYYY-Www[-D]\`). Whether week 53 exists in a given year is checked by the schema, not the pattern. */
export function week(args: { weekday?: "optional" | "required" | "forbidden" | undefined } = {}): RegExp {
  const weekday = args.weekday === "required" ? "-[1-7]" : args.weekday === "forbidden" ? "" : "(?:-[1-7])?";
  return new RegExp(\`^(?!0000)\\\\d{4}-W(?:0[1-9]|[1-4]\\\\d|5[0-3])\${weekday}$\`);
}

`,
    },
    {
      file: `${V4}/core/checks.ts`,
      op: "replace",
      anchor: `  | "time"\n  | "duration"\n`,
      text: `  | "time"\n  | "duration"\n  | "week"\n`,
    },
    {
      file: `${V4}/core/schemas.ts`,
      op: "insertBefore",
      anchor: `//////////////////////////////   ZodIPv4   //////////////////////////////\n`,
      text: `//////////////////////////////   ZodISOWeek   //////////////////////////////

export interface $ZodISOWeekDef extends $ZodStringFormatDef<"week"> {
  weekday?: "optional" | "required" | "forbidden" | undefined;
}
export interface $ZodISOWeekInternals extends $ZodStringFormatInternals<"week"> {
  def: $ZodISOWeekDef;
}

export interface $ZodISOWeek extends $ZodType {
  _zod: $ZodISOWeekInternals;
}

// iso years with 53 weeks: 1 january is a thursday, or a wednesday in a leap year
function hasIsoWeek53(year: number): boolean {
  const weekdayOfDec31 = (y: number) => (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400)) % 7;
  return weekdayOfDec31(year) === 4 || weekdayOfDec31(year - 1) === 3;
}

export const $ZodISOWeek: core.$constructor<$ZodISOWeek> = /*@__PURE__*/ core.$constructor(
  "$ZodISOWeek",
  (inst, def): void => {
    def.pattern ??= regexes.week(def);
    $ZodStringFormat.init(inst, def);

    const matchesPattern = inst._zod.check!;
    inst._zod.check = (payload) => {
      const before = payload.issues.length;
      matchesPattern(payload);
      if (payload.issues.length > before) return;
      if (payload.value.slice(6, 8) !== "53" || hasIsoWeek53(Number(payload.value.slice(0, 4)))) return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: "week",
        input: payload.value,
        pattern: def.pattern!.toString(),
        inst,
        continue: !def.abort,
      });
    };
  }
);

`,
    },
    {
      file: `${V4}/core/schemas.ts`,
      op: "replace",
      anchor: `  | $ZodISODuration\n  | $ZodIPv4\n`,
      text: `  | $ZodISODuration\n  | $ZodISOWeek\n  | $ZodIPv4\n`,
    },
    {
      file: `${V4}/core/api.ts`,
      op: "insertBefore",
      anchor: `// Number\nexport type $ZodNumberParams = TypeParams<schemas.$ZodNumber<number>, "coerce">;`,
      text: `// ISOWeek
export type $ZodISOWeekParams = StringFormatParams<schemas.$ZodISOWeek, "when">;
// @__NO_SIDE_EFFECTS__
export function _isoWeek<T extends schemas.$ZodISOWeek>(Class: util.SchemaClass<T>, params?: string | $ZodISOWeekParams): T {
  return new Class({
    type: "string",
    format: "week",
    check: "string_format",
    ...util.normalizeParams(params),
  });
}

`,
    },
    { file: `${V4}/locales/en.ts`, op: "replace", anchor: `    duration: "ISO duration",\n`, text: `    duration: "ISO duration",\n    week: "ISO week",\n` },
    {
      file: `${V4}/classic/schemas.ts`,
      op: "insertBefore",
      anchor: `// ZodEmail\nexport interface ZodEmail extends ZodStringFormat<"email"> {`,
      text: `//////////      ZodISOWeek      //////////
export interface ZodISOWeek extends ZodStringFormat {
  _zod: core.$ZodISOWeekInternals;
}
export const ZodISOWeek: core.$constructor<ZodISOWeek> = /*@__PURE__*/ core.$constructor("ZodISOWeek", (inst, def) => {
  core.$ZodISOWeek.init(inst, def);
  ZodStringFormat.init(inst, def);
});

`,
    },
    {
      file: `${V4}/classic/iso.ts`,
      op: "replace",
      anchor: `import { ZodISODate, ZodISODateTime, ZodISODuration, ZodISOTime } from "./schemas.js";`,
      text: `import { ZodISODate, ZodISODateTime, ZodISODuration, ZodISOTime, ZodISOWeek } from "./schemas.js";`,
    },
    {
      file: `${V4}/classic/iso.ts`,
      op: "replace",
      anchor: `export { ZodISODate, ZodISODateTime, ZodISODuration, ZodISOTime } from "./schemas.js";`,
      text: `export { ZodISODate, ZodISODateTime, ZodISODuration, ZodISOTime, ZodISOWeek } from "./schemas.js";`,
    },
    {
      file: `${V4}/classic/iso.ts`,
      op: "append",
      text: `
export function week(params?: string | core.$ZodISOWeekParams): ZodISOWeek {
  return core._isoWeek(ZodISOWeek, params);
}
`,
    },
    {
      file: `${V4}/classic/external.ts`,
      op: "replace",
      anchor: `export { ZodISODateTime, ZodISODate, ZodISOTime, ZodISODuration } from "./iso.js";`,
      text: `export { ZodISODateTime, ZodISODate, ZodISOTime, ZodISODuration, ZodISOWeek } from "./iso.js";`,
    },
    {
      file: `${V4}/mini/iso.ts`,
      op: "append",
      text: `
// iso week
export interface ZodMiniISOWeek extends schemas.ZodMiniStringFormat<"week"> {
  _zod: core.$ZodISOWeekInternals;
}
export const ZodMiniISOWeek: core.$constructor<ZodMiniISOWeek> = /*@__PURE__*/ core.$constructor(
  "ZodMiniISOWeek",
  (inst, def) => {
    core.$ZodISOWeek.init(inst, def);
    schemas.ZodMiniStringFormat.init(inst, def);
  }
);
// @__NO_SIDE_EFFECTS__
export function week(params?: string | core.$ZodISOWeekParams): ZodMiniISOWeek {
  return core._isoWeek(ZodMiniISOWeek, params);
}
`,
    },
    { file: `${V4}/mini/external.ts`, op: "replace", anchor: `  ZodMiniISODuration,\n`, text: `  ZodMiniISODuration,\n  ZodMiniISOWeek,\n` },
  ],
};
