# Make `z.stringbool()` whitespace-tolerant and reject ambiguous word lists

| | |
|---|---|
| Repository | `zod-lf` (https://github.com/colinhacks/zod.git) |
| Starting commit | `2db036775c2b099a5be307d0ce1d8685823fffcc` |
| Task type | Change to existing behaviour |
| Area | codecs |

## Request

`z.stringbool()` is used for environment variables and query strings, where values arrive as `" true"`, `"yes\n"` or `"On "`. Today any surrounding whitespace makes parsing fail. Separately, the word lists have a sharp edge: if the same word appears in both `truthy` and `falsy`, the truthy list silently wins, so `z.stringbool({ truthy: ["no"] })` quietly turns `"no"` into `true` because `"no"` is also one of the default falsy words. Change `z.stringbool` in two ways.

### 1. New option `trim`

```ts
z.stringbool({ trim: true })      // trim?: boolean, default false
```

- When `true`, leading and trailing whitespace (as removed by `String.prototype.trim`) is stripped from the input **before** it is matched.
- Trimming happens **before** case normalisation, so it works with both `case: "insensitive"` (default) and `case: "sensitive"`. With `{ trim: true, case: "sensitive", truthy: ["Yes"], falsy: ["No"] }`, `" Yes "` is `true` and `" yes "` is still rejected.
- Default (`trim` omitted or `false`) is **unchanged**: `" yes "` still fails.
- Only parsing (string → boolean) trims. Encoding (boolean → string) is unchanged and still returns the first word of the relevant list.
- Values that do not match after trimming still produce the existing `invalid_value` issue (`expected: "stringbool"`, `values` = the truthy words followed by the falsy words).

### 2. Ambiguous word lists are rejected

When `z.stringbool(params)` is **called**, after the truthy and falsy lists have been resolved (your own lists or the defaults, whichever applies to each side) and normalised for the `case` option, check whether any word occurs in both lists. If so, throw an `Error` whose message is

```
Ambiguous stringbool value "<word>": listed in both truthy and falsy
```

where `<word>` is the **normalised** word (lower-cased in the default insensitive mode). It names the first offending word in truthy-list order.

- Detection uses the case mode: `truthy: ["Yes"], falsy: ["YES"]` collides when insensitive (word reported as `yes`), but is allowed with `case: "sensitive"`.
- It includes the defaults: `{ truthy: ["no"] }` collides with the default falsy list, and `{ falsy: ["yes"] }` with the default truthy list.
- Repeating a word inside one list is not ambiguous and does not throw.
- Calling `z.stringbool()` with no list options keeps working exactly as before.

Both changes apply to `z.stringbool` in classic and in `zod/mini`.

---

## Working agreement

- Start from commit `2db036775c`. Every existing test passes there; keep it that way.
- Do not modify or delete existing tests. Adding new tests for your work is encouraged.
- Follow the conventions in `AGENTS.md` (comment style, formatting, no `console.*`).
- Setup: `pnpm install && pnpm build`. Run tests with `pnpm exec vitest run <path>`.
- Your change is evaluated by a hidden test file that exercises the behaviour described above, plus the existing suite.
