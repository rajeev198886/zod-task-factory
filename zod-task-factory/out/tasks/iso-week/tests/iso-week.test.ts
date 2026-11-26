import { expect, test } from "vitest";

import * as zm from "zod/mini";
import * as z from "zod/v4";

const valid = (s: z.ZodType, v: string) => expect(s.safeParse(v).success, v).toBe(true);
const invalid = (s: z.ZodType, v: string) => expect(s.safeParse(v).success, v).toBe(false);

test("accepts well-formed week dates", () => {
  const s = z.iso.week();
  for (const v of [
    "2026-W01",
    "2026-W09",
    "2026-W10",
    "2026-W52",
    "2024-W52",
    "0001-W01",
    "9999-W52",
    "2026-W09-1",
    "2026-W09-7",
  ])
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
    "2026-W09\n",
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
  for (const y of [2004, 2009, 2015, 2020, 2026, 2032, 2037]) valid(s, `${y}-W53`);
  for (const y of [2005, 2019, 2021, 2022, 2023, 2024, 2025, 2027, 2028, 2030]) invalid(s, `${y}-W53`);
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
    expect(s.safeParse(`${String(year).padStart(4, "0")}-W53`).success, String(year)).toBe(has53);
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
  expect(result.error!.issues[0]).toMatchObject({
    code: "invalid_format",
    format: "week",
    message: "Invalid ISO week",
  });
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
  const schema = z.object({
    period: z.iso.week({ weekday: "forbidden" }),
    days: z.array(z.iso.week({ weekday: "required" })),
  });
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
