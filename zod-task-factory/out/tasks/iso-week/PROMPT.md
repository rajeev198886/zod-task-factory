# Add an ISO 8601 week-date string format: `z.iso.week()`

| | |
|---|---|
| Repository | `zod-lf` (https://github.com/colinhacks/zod.git) |
| Starting commit | `2db036775c2b099a5be307d0ce1d8685823fffcc` |
| Task type | New feature |
| Area | string-formats |

## Request

Zod ships ISO 8601 formats for dates, times, datetimes and durations (`z.iso.date()`, `z.iso.time()`, `z.iso.datetime()`, `z.iso.duration()`) but not for **week dates** such as `2026-W09` or `2026-W09-3`, which scheduling, payroll and reporting APIs use constantly. Add **`z.iso.week()`**.

### API

```ts
z.iso.week(params?)                       // classic
zm.iso.week(params?)                      // zod/mini
z.iso.week({ weekday: "optional" | "required" | "forbidden" })
```

- Returns a string-format schema of the new class **`ZodISOWeek`** (classic, exported from `zod/v4`) / **`ZodMiniISOWeek`** (mini, exported from `zod/mini`). It behaves like the other ISO string formats: `schema.format === "week"`.
- `params` is the usual string-format parameter: a string message or an object with `error` / `message` / `abort`, plus the new `weekday` option described below.

### What is valid

Only the ISO 8601 **extended** format is accepted: a four digit year, `-W`, a two digit week, and optionally `-` and a one digit weekday: `YYYY-Www` or `YYYY-Www-D`.

1. **Year**: `0001`–`9999`. `0000` is rejected.
2. **Week**: `01`–`53`, always two digits. `00` and `54`+ are rejected.
3. **Week 53 only exists in some years.** An ISO year has 53 weeks if its 1 January is a Thursday, or if it is a leap year whose 1 January is a Wednesday. Implement the calendar rule rather than a lookup table. For instance `2020-W53`, `2015-W53`, `2009-W53`, `2004-W53`, `2026-W53` and `2032-W53` are valid, while `2021-W53`, `2022-W53`, `2024-W53`, `2025-W53` and `2027-W53` are not. This rule applies whether or not a weekday is present.
4. **Weekday**: `1` (Monday) to `7` (Sunday). `0`, `8` and `9` are rejected.
5. The `weekday` option controls the suffix:
   - `"optional"` (default): both `2026-W09` and `2026-W09-3` are valid;
   - `"required"`: only `2026-W09-3`;
   - `"forbidden"`: only `2026-W09`.
6. Rejected shapes include: the basic format (`2026W09`, `2026W093`), lowercase `w`, one-digit weeks (`2026-W9`), two-digit years, surrounding whitespace, and trailing characters.
7. Non-string input fails with the usual `invalid_type` issue.

### Errors, locale and JSON Schema

- An invalid value produces an `invalid_format` issue with `format: "week"`, including when the pattern matches but the week does not exist in that year (`2025-W53`).
- The default English message is `"Invalid ISO week"`.
- `z.toJSONSchema(z.iso.week())` yields `type: "string"` with a `pattern` that matches well-formed week dates and rejects malformed ones (the pattern cannot know about 53-week years; the validator does).

---

## Working agreement

- Start from commit `2db036775c`. Every existing test passes there; keep it that way.
- Do not modify or delete existing tests. Adding new tests for your work is encouraged.
- Follow the conventions in `AGENTS.md` (comment style, formatting, no `console.*`).
- Setup: `pnpm install && pnpm build`. Run tests with `pnpm exec vitest run <path>`.
- Your change is evaluated by a hidden test file that exercises the behaviour described above, plus the existing suite.
