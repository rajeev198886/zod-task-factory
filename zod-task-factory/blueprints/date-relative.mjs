const V4 = "packages/zod/src/v4";

export default {
  id: "date-relative",
  title: "Add clock-relative `past()` / `future()` checks to dates",
  kind: "feature",
  area: "dates",
  difficulty: "medium",
  rules: [
    "reference instant is read at parse time, not at schema creation",
    "strict comparison against the reference instant",
    "injectable clock via a now option returning a Date or epoch milliseconds",
    "too_small / too_big issues carry the reference instant, matching existing date bounds",
    "dynamic checks do not register static bounds (minDate / maxDate stay null)",
  ],
  publicApi: ["past", "future", "now"],
  novelty: [
    { file: `${V4}/classic/schemas.ts`, absent: "\\bfuture\\b" },
    { file: `${V4}/core/api.ts`, absent: "_future\\b" },
  ],
  regression: ["classic/tests/date.test.ts", "classic/tests/coerce.test.ts", "mini/tests/checks.test.ts"],

  prompt: `
## Request

"Birth date must be in the past", "appointment must be in the future" are among the most common date rules, yet \`z.date().min(new Date())\` is **wrong for any schema that outlives one request**: the bound is frozen when the schema is created. Add checks whose reference point is **the moment of parsing**.

### API

\`\`\`ts
z.date().past(params?)
z.date().future(params?)
\`\`\`

- Both methods are available on classic \`z.date()\` (including \`z.coerce.date()\`) and return a schema of the same type.
- Both are also exported as standalone check factories named \`past\` and \`future\` from **\`zod/mini\`**, used like \`zm.date().check(zm.future())\`.
- \`params\` is the usual check parameter (a string message or an object with \`error\` / \`message\` / \`abort\`) with one extra option:
  - \`now?: () => Date | number\`: a clock to use instead of the real one, returning either a \`Date\` or epoch milliseconds. It exists so tests and callers can pin "now".

### Behaviour

1. The reference instant is obtained **each time a value is parsed**, not when the schema is built. By default it is \`Date.now()\` called at parse time (so fake timers such as \`vi.setSystemTime\` are honoured, and one schema instance gives different answers as time passes). With \`now\`, the function is called once per parsed value.
2. \`future()\` accepts a date strictly **after** the reference instant; \`past()\` accepts a date strictly **before** it. A date equal to the reference instant is rejected by both.
3. A failing \`future()\` reports an issue with \`code: "too_small"\`, \`origin: "date"\`, \`inclusive: false\` and \`minimum\` equal to the reference instant in **epoch milliseconds**. A failing \`past()\` reports \`code: "too_big"\`, \`origin: "date"\`, \`inclusive: false\` and \`maximum\` equal to the reference instant in epoch milliseconds. (This matches how \`.min()\` / \`.max()\` already report date bounds.) The default message comes from the active locale as for any too_small / too_big issue; a string / \`{ error }\` / \`{ message }\` parameter overrides it.
4. They are **dynamic** checks: unlike \`.min()\` / \`.max()\` they must not change \`minDate\` / \`maxDate\`, which stay \`null\`.
5. They compose with each other and with the static bounds: \`z.date().future().max(limit)\` evaluates both and reports each failure separately.
6. Invalid dates are still rejected by the date schema itself with a single \`invalid_type\` issue; the new checks add nothing on top.
7. \`z.coerce.date().future()\` first coerces (ISO string, number) and then applies the check.
8. The check does not mutate the parsed value and existing date behaviour is unchanged.
`,

  tests: [
    {
      target: `${V4}/classic/tests/date-relative.test.ts`,
      content: `import { afterEach, expect, test, vi } from "vitest";

import * as zm from "zod/mini";
import * as z from "zod/v4";

const NOW = Date.UTC(2030, 0, 1, 12, 0, 0);
const clock = { now: () => NOW };

afterEach(() => {
  vi.useRealTimers();
});

test("future(): strictly after the reference instant", () => {
  const s = z.date().future(clock);
  expect(s.safeParse(new Date(NOW + 1)).success).toBe(true);
  expect(s.safeParse(new Date(NOW)).success).toBe(false);
  expect(s.safeParse(new Date(NOW - 1)).success).toBe(false);
});

test("past(): strictly before the reference instant", () => {
  const s = z.date().past(clock);
  expect(s.safeParse(new Date(NOW - 1)).success).toBe(true);
  expect(s.safeParse(new Date(NOW)).success).toBe(false);
  expect(s.safeParse(new Date(NOW + 1)).success).toBe(false);
});

test("future() issue shape", () => {
  const d = new Date(NOW - 5);
  const issue = z.date().future(clock).safeParse(d).error!.issues[0]!;
  expect(issue).toMatchObject({ code: "too_small", origin: "date", inclusive: false, minimum: NOW });
  expect(issue.message).toBe(\`Too small: expected date to be >\${NOW}\`);
});

test("past() issue shape", () => {
  const issue = z.date().past(clock).safeParse(new Date(NOW + 5)).error!.issues[0]!;
  expect(issue).toMatchObject({ code: "too_big", origin: "date", inclusive: false, maximum: NOW });
  expect(issue.message).toBe(\`Too big: expected date to be <\${NOW}\`);
});

test("clock may return a Date or milliseconds", () => {
  const asDate = z.date().future({ now: () => new Date(NOW) });
  expect(asDate.safeParse(new Date(NOW + 1)).success).toBe(true);
  const issue = asDate.safeParse(new Date(NOW - 1)).error!.issues[0]! as z.core.$ZodIssueTooSmall;
  expect(issue.minimum).toBe(NOW);
});

test("clock is called once per parsed value", () => {
  const calls: number[] = [];
  const s = z.date().future({
    now: () => {
      calls.push(1);
      return NOW;
    },
  });
  s.safeParse(new Date(NOW + 1));
  s.safeParse(new Date(NOW + 2));
  expect(calls).toHaveLength(2);
});

test("reference instant is read at parse time (default clock)", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
  const schema = z.date().future();
  const target = new Date("2030-06-01T00:00:00Z");
  expect(schema.safeParse(target).success).toBe(true);
  vi.setSystemTime(new Date("2031-01-01T00:00:00Z"));
  expect(schema.safeParse(target).success).toBe(false);
  const past = z.date().past();
  expect(past.safeParse(target).success).toBe(true);
  vi.setSystemTime(new Date("2029-01-01T00:00:00Z"));
  expect(past.safeParse(target).success).toBe(false);
});

test("custom messages", () => {
  const d = new Date(NOW - 1);
  expect(z.date().future("must be upcoming").safeParse(new Date(0)).error!.issues[0]!.message).toBe("must be upcoming");
  expect(z.date().future({ ...clock, error: () => "e" }).safeParse(d).error!.issues[0]!.message).toBe("e");
  expect(z.date().past({ ...clock, message: "m" }).safeParse(new Date(NOW + 1)).error!.issues[0]!.message).toBe("m");
});

test("dynamic checks do not register static bounds", () => {
  const s = z.date().future().past();
  expect(s.minDate).toBeNull();
  expect(s.maxDate).toBeNull();
  expect(z.date().min(new Date(5)).future().minDate).toEqual(new Date(5));
});

test("composes with static bounds, each failure reported", () => {
  const limit = new Date(NOW + 1000);
  const s = z.date().future(clock).max(limit);
  expect(s.safeParse(new Date(NOW + 10)).success).toBe(true);
  const both = s.safeParse(new Date(NOW + 5000));
  expect(both.error!.issues.map((i) => i.code)).toEqual(["too_big"]);
  const low = s.safeParse(new Date(NOW - 5));
  expect(low.error!.issues.map((i) => i.code)).toEqual(["too_small"]);
  const impossible = z.date().future(clock).past(clock).safeParse(new Date(NOW + 1));
  expect(impossible.error!.issues.map((i) => i.code)).toEqual(["too_big"]);
});

test("invalid dates only produce the type issue", () => {
  const r = z.date().future(clock).safeParse(new Date("not a date"));
  expect(r.error!.issues.map((i) => i.code)).toEqual(["invalid_type"]);
});

test("coerce then check", () => {
  const s = z.coerce.date().future(clock);
  expect(s.safeParse(new Date(NOW + 86_400_000).toISOString()).success).toBe(true);
  expect(s.safeParse(NOW - 1).success).toBe(false);
  expect(s.parse(NOW + 1)).toEqual(new Date(NOW + 1));
});

test("immutability", () => {
  const base = z.date();
  base.future(clock);
  expect(base.safeParse(new Date(0)).success).toBe(true);
});

test("mini: standalone checks", () => {
  const fut = zm.date().check(zm.future(clock));
  expect(fut.safeParse(new Date(NOW + 1)).success).toBe(true);
  expect(fut.safeParse(new Date(NOW)).error!.issues[0]).toMatchObject({ code: "too_small", minimum: NOW });
  const past = zm.date().check(zm.past({ now: () => new Date(NOW) }));
  expect(past.safeParse(new Date(NOW - 1)).success).toBe(true);
  expect(past.safeParse(new Date(NOW)).error!.issues[0]).toMatchObject({ code: "too_big", maximum: NOW });
  expect(zm.date().check(zm.future({ ...clock, error: () => "later" })).safeParse(new Date(0)).error!.issues[0]!.message).toBe("later");
});
`,
    },
  ],

  solution: [
    {
      file: `${V4}/core/api.ts`,
      op: "insertBefore",
      anchor: `export type $ZodCheckMaxSizeParams = CheckParams<checks.$ZodCheckMaxSize, "maximum" | "when">;`,
      text: `export type $ZodCheckRelativeDateParams = CheckParams<checks.$ZodCheck, "when"> & {
  now?: (() => Date | number) | undefined;
};

function _relativeDate(direction: "past" | "future", params?: string | $ZodCheckRelativeDateParams): checks.$ZodCheck<Date> {
  const { now, ...rest } = util.normalizeParams(params) as { now?: () => Date | number };
  const ch: checks.$ZodCheck<Date> = _check<Date>((payload) => {
    const clock = now ? now() : Date.now();
    const reference = typeof clock === "number" ? clock : clock.getTime();
    const time = payload.value.getTime();
    if (direction === "future" ? time > reference : time < reference) return;
    payload.issues.push({
      origin: "date",
      code: direction === "future" ? "too_small" : "too_big",
      ...(direction === "future" ? { minimum: reference } : { maximum: reference }),
      inclusive: false,
      input: payload.value,
      inst: ch,
      continue: !ch._zod.def.abort,
    } as any);
  }, rest as any);
  return ch;
}

// @__NO_SIDE_EFFECTS__
export function _past(params?: string | $ZodCheckRelativeDateParams): checks.$ZodCheck<Date> {
  return _relativeDate("past", params);
}

// @__NO_SIDE_EFFECTS__
export function _future(params?: string | $ZodCheckRelativeDateParams): checks.$ZodCheck<Date> {
  return _relativeDate("future", params);
}

`,
    },
    { file: `${V4}/classic/checks.ts`, op: "replace", anchor: `  _length as length,\n`, text: `  _length as length,\n  _past as past,\n  _future as future,\n` },
    { file: `${V4}/mini/checks.ts`, op: "replace", anchor: `  _length as length,\n`, text: `  _length as length,\n  _past as past,\n  _future as future,\n` },
    {
      file: `${V4}/classic/schemas.ts`,
      op: "replace",
      anchor: `  max(value: number | Date, params?: string | core.$ZodCheckLessThanParams): this;\n`,
      text: `  max(value: number | Date, params?: string | core.$ZodCheckLessThanParams): this;
  /** Require the date to be after the moment of parsing (\`now\` overrides the clock). */
  future(params?: string | core.$ZodCheckRelativeDateParams): this;
  /** Require the date to be before the moment of parsing (\`now\` overrides the clock). */
  past(params?: string | core.$ZodCheckRelativeDateParams): this;
`,
    },
    {
      file: `${V4}/classic/schemas.ts`,
      op: "replace",
      anchor: `  inst.max = (value, params) => inst.check(checks.lte(value, params));\n\n  const c = inst._zod.bag;`,
      text: `  inst.max = (value, params) => inst.check(checks.lte(value, params));
  inst.future = (params) => inst.check(checks.future(params));
  inst.past = (params) => inst.check(checks.past(params));

  const c = inst._zod.bag;`,
    },
  ],
};
