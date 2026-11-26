# Task factory run report

- Repository: zod-lf @ `2db036775c2b099a5be307d0ce1d8685823fffcc` (2026-11-26)
- Commit subject: test: allow Windows tree-shaking tests more time
- Baseline: 8106/8106 tests passing in 198 files (193s)
- Seed: 1; generated 2026-11-26T12:03:37.176Z; target count 5

## Candidate gate results

| candidate | schema | novelty | scope | anchors | solvability | no_leak | fail_before | pass_after | flaky | regression | lint | size | outcome |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| `error-by-path` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | **selected** |
| `date-relative` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | validated, not selected |
| `iso-week` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | **selected** |
| `stringbool-trim-overlap` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | **selected** |
| `array-unique` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | **selected** |
| `object-at-least-one` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | **selected** |

## Selection

### Add an `errorsByPath()` error utility keyed by full dot-path
- id `error-by-path` · feature · area **error-reporting** · difficulty easy
- reference patch: +10/-0 lines in 3 files
- hidden tests: 11 cases; before patch 33 failing ({"missing_api":22,"type_error":11}); after patch all green
- rules exercised: groups all issues by their full path, not just the first segment; path keys use the same notation as prettifyError (a.b[0], a["x-y"]); root-level issues live under the empty-string key; keys such as __proto__ / constructor are ordinary own properties; optional mapper decides the value stored per issue

### Make `z.stringbool()` whitespace-tolerant and reject ambiguous word lists
- id `stringbool-trim-overlap` · behavior-change · area **codecs** · difficulty medium
- reference patch: +11/-0 lines in 1 files
- hidden tests: 12 cases; before patch 20 failing ({"other":6,"threw":8,"type_error":6}); after patch all green
- rules exercised: opt-in trim of surrounding whitespace before matching; case normalisation happens after trimming and still honours the case option; a word present in both truthy and falsy lists is now rejected at construction; overlap is judged on the resolved lists (including defaults) after case normalisation; default behaviour without the new option is unchanged

### Add an ISO 8601 week-date string format: `z.iso.week()`
- id `iso-week` · feature · area **string-formats** · difficulty hard
- reference patch: +101/-3 lines in 10 files
- hidden tests: 14 cases; before patch 42 failing ({"missing_api":28,"type_error":14}); after patch all green
- rules exercised: ISO week calendar arithmetic: week 53 exists only in 53-week years; weekday suffix policy (optional / required / forbidden); new string format wired through core, classic, mini, regexes and the en locale; pattern is exposed to JSON Schema generation

### Add a `unique()` check for arrays
- id `array-unique` · feature · area **collections** · difficulty medium
- reference patch: +29/-0 lines in 4 files
- hidden tests: 15 cases; before patch 45 failing ({"missing_api":30,"type_error":15}); after patch all green
- rules exercised: duplicates are detected with SameValueZero (NaN equals NaN, +0 equals -0, no deep equality); optional key selector decides what counts as a duplicate; one issue per repeated element, located at that element's index; runs on the parsed output of the elements

### Add `atLeastOne()` to object schemas (cross-field presence rule)
- id `object-at-least-one` · feature · area **objects** · difficulty medium
- reference patch: +34/-0 lines in 2 files
- hidden tests: 13 cases; before patch 39 failing ({"missing_api":26,"type_error":13}); after patch all green
- rules exercised: a key is present when its parsed value is not undefined (null counts as present); default key set is every key of the shape; an explicit subset may be given; construction-time validation of the key list; issue is attached to the object itself, with the key list in issue.params; multiple calls stack as independent rules

### Validated but not selected

- `date-relative`: not needed: target count reached

## Pairwise similarity of validated candidates

Lower is more different. Threshold for selection: 0.45

| | `error-by-path` | `date-relative` | `iso-week` | `stringbool-trim-overlap` | `array-unique` | `object-at-least-one` |
|---|---|---|---|---|---|---|
| `error-by-path` | — | 0.079 | 0.091 | 0.05 | 0.122 | 0.093 |
| `date-relative` | 0.079 | — | 0.153 | 0.114 | 0.359 | 0.248 |
| `iso-week` | 0.091 | 0.153 | — | 0.074 | 0.142 | 0.14 |
| `stringbool-trim-overlap` | 0.05 | 0.114 | 0.074 | — | 0.115 | 0.17 |
| `array-unique` | 0.122 | 0.359 | 0.142 | 0.115 | — | 0.297 |
| `object-at-least-one` | 0.093 | 0.248 | 0.14 | 0.17 | 0.297 | — |
