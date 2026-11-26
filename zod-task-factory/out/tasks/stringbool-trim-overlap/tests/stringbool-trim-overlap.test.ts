import { expect, test } from "vitest";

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
  expect(s.parse("  yes\n")).toBe(true);
  expect(s.parse("\tOFF ")).toBe(false);
  expect(s.parse("TRUE")).toBe(true);
  expect(s.parse(" 0 ")).toBe(false);
});

test("trimmed values that still do not match fail as before", () => {
  const r = z.stringbool({ trim: true }).safeParse("  maybe ");
  expect(r.success).toBe(false);
  expect(r.error!.issues[0]).toMatchObject({ code: "invalid_value", expected: "stringbool" });
  expect((r.error!.issues[0] as z.core.$ZodIssueInvalidValue).values).toEqual([
    "true",
    "1",
    "yes",
    "on",
    "y",
    "enabled",
    "false",
    "0",
    "no",
    "off",
    "n",
    "disabled",
  ]);
  expect(z.stringbool({ trim: true }).safeParse("   ").success).toBe(false);
});

test("trim works with custom lists and with case handling", () => {
  const custom = z.stringbool({ trim: true, truthy: ["ja"], falsy: ["nein"] });
  expect(custom.parse(" JA ")).toBe(true);
  expect(custom.parse("\nNein")).toBe(false);

  const sensitive = z.stringbool({ trim: true, case: "sensitive", truthy: ["Yes"], falsy: ["No"] });
  expect(sensitive.parse(" Yes ")).toBe(true);
  expect(sensitive.parse("No\t")).toBe(false);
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
  expect(() => z.stringbool({ truthy: ["Yes"], falsy: ["YES"], case: "insensitive" })).toThrow(
    "Ambiguous stringbool value"
  );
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
