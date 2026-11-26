# zod-task-factory

**Track 1 — Coding Task Factory.** A pipeline that reads a local clone of [`colinhacks/zod`](https://github.com/colinhacks/zod) at a chosen commit and emits **validated, self-contained feature-development task packages**. It is a pipeline, not a pile of tasks: every package it ships has been machine-checked against the real repository.

- Zero dependencies (Node ≥ 20, plain ESM). It drives the repo through its own toolchain: `pnpm install && pnpm build`, `vitest`.
- Produces **5 substantively different tasks** from one repo (feature additions *and* a change to existing behaviour; no bug fixes).
- Every task starts from the **unmodified** chosen commit, on which **all existing tests pass** (checked, not assumed).

```
node factory.mjs generate --repo ../zod --out ./out --count 5 --seed 1
```

## Pipeline

```
 local clone @ commit
        │
  0 Preflight ──── clean tree? pnpm-compatible? ──(no)──► `qualify` finds the newest usable commit
        │
  1 Setup + Baseline gate ── pnpm install → pnpm build (tree must stay clean) → FULL vitest run must be green
        │
  2 Profile ──── schema classes, check factories, error utilities, locales, identifier vocabulary
        │
  3 Candidates ── blueprint library  +  --blueprints dir  +  optional LLM ideator   (seeded order)
        │
  4 Gates (per candidate, short-circuiting) ───────────────────────────────────────────────┐
        │   schema · novelty · scope · anchors · solvability · no_leak                      │ static
        │   fail_before · pass_after · flaky · regression · lint · size                     │ executed
        │
  5 Diversity selection ── pairwise similarity on what the task actually exercises
        │
  6 Package ── PROMPT.md · task.json · hidden tests · solution.patch · validation.json · evaluate.sh · zips · report.md
```

### The gates

| gate | what it proves |
|---|---|
| `schema` | blueprint is well-formed; hidden tests live in a `tests/` dir |
| `novelty` | the feature does **not already exist** at the base commit (absence regexes on the real source) |
| `scope` | prompt reads as a feature request (rejects bug-report language: *bug, fix, crash, regression…*) |
| `anchors` | the reference solution still applies **exactly** to this commit (each anchor must match once) — drifted blueprints are rejected, not mis-applied |
| `solvability` | every new identifier the hidden tests use (auto-extracted: used in tests, absent from the repo's production vocabulary) is **named in the prompt** — a solver can't be failed by a name they were never told |
| `no_leak` | the prompt does not paste hidden-test lines |
| `fail_before` | hidden tests **fail on the untouched commit**, and *why* is classified (missing API / type error / assertion / threw). Behaviour-change tasks must fail by **assertion**, not merely by a missing symbol |
| `pass_after` | hidden tests pass with the reference patch, in vitest's default project, its **typecheck** project and the repo's **compile-mode** project |
| `flaky` | …on every repeat run |
| `regression` | related existing suites + a smoke set stay green with the patch (failed files are retried once to tolerate the repo's pre-existing timing-sensitive tests; retries are recorded) |
| `lint` | patch and tests are clean under the repo's own biome config (and are auto-formatted with it) |
| `size` | patch and test suite are of realistic size |

Working-tree hygiene is enforced after every candidate: if any gate leaks a change into the checkout, the run aborts.

### Variation strategy

Distinctness is measured on *behaviour*, not wording. Similarity between two validated candidates is a weighted Jaccard over: identifiers the reference patch introduces, files it touches, test-case vocabulary, prompt vocabulary, declared rules, and area. Selection is greedy farthest-point with two hard constraints: pairwise similarity under a ceiling (`maxSimilarity`, default 0.45) and **one task per area**. The seed breaks ties, so different seeds give different valid sets. The report prints the full similarity matrix.

## The five delivered tasks

| id | kind | area | what differs (behaviour / rules / interactions) |
|---|---|---|---|
| `array-unique` | feature | collections | `z.array().unique(by?)` — SameValueZero equality, key selector, one issue per repeat at its index, runs on parsed output, mini check factory |
| `object-at-least-one` | feature | objects | `z.object().atLeastOne(keys?)` — cross-field presence rule, construction-time key validation, rules stack, composes with `.partial()` |
| `iso-week` | feature | string formats | `z.iso.week()` — ISO-8601 week calendar arithmetic (week 53 only in long years), weekday policy, wired through core/classic/mini/regexes/locale/JSON-Schema |
| `error-by-path` | feature | error reporting | `z.errorsByPath()` — full-path grouping, prettifyError notation, prototype-safe keys |
| `date-relative` | feature | dates | `z.date().past()/future()` — clock read **at parse time**, injectable clock, issues consistent with existing bounds, dynamic checks don't touch static bounds |
| `stringbool-trim-overlap` | **behaviour change** | codecs | `z.stringbool({ trim })` plus ambiguous truthy/falsy lists now rejected at construction |

(The library holds six candidates; the diversity stage selects five. See `out/report.md` for which and why.)

## Task package layout

```
tasks/<id>/
  PROMPT.md         what the solver sees
  task.json         commit, fail_to_pass / pass_to_pass, commands, patch stats, provenance
  tests/*.test.ts   HIDDEN tests
  solution.patch    reference solution
  validation.json   every gate with detail and timings
  evaluate.sh       copy hidden tests into a checkout, run them (+ regression set)
```

Independently re-verify any package against a checkout at the base commit:

```
node factory.mjs verify --repo ../zod --task out/tasks/array-unique                  # unsolved → expect failures
node factory.mjs verify --repo ../zod --task out/tasks/array-unique --with-reference # reference applied → expect SOLVED
```

## Commands

```
node factory.mjs generate --repo R --out DIR [--commit SHA] [--count 5] [--seed N] [--only a,b]
                          [--blueprints DIR] [--skip-baseline] [--force-baseline] [--no-setup]
node factory.mjs qualify  --repo R [--from HEAD] [--depth install|build|full] [--max 40]
node factory.mjs profile  --repo R
node factory.mjs verify   --repo R --task DIR [--with-reference]
node factory.mjs list
npm test                  # factory unit tests (edit engine, classifier, diversity, ideator parsing, blueprint schema)
```

### Why a `qualify` command?

zod's current `main` pins `packageManager: nub@…`, and pnpm refuses to run it (`ERR_PNPM_OTHER_PM_EXPECTED`); its lockfile is also unreadable by pnpm. The track specifies pnpm, so the factory does not hack around this — `generate` fails fast with a clear message and `qualify` walks first-parent history to the newest commit where `pnpm install --frozen-lockfile && pnpm build` work on a clean tree. For the delivered run that is **`7a00236683c79000dbab0d92f6faf0b7fba39f59`** (the commit just before the nub migration, 2026-09-02).

## Extending the factory (continuous production)

A **blueprint** is a declarative module (`blueprints/*.mjs`): `prompt`, hidden `tests`, an anchored `solution` (list of `insertAfter / insertBefore / replace / append` edits), `publicApi`, `novelty` rules, `rules`. Drop more into `blueprints/` or pass `--blueprints DIR`; they go through exactly the same gates. If fewer than `--count` candidates survive, the pipeline runs further **rounds** (`maxRounds`) and asks the **ideator** (`src/ideator.mjs`) for more.

The ideator asks an LLM (`ANTHROPIC_API_KEY`, `FACTORY_MODEL`) — or any module named by `FACTORY_IDEATOR` — to propose new blueprints in the same schema from the repo profile. Proposals are untrusted by design: a wrong anchor, a hidden test that doesn't fail before / pass after, a prompt that doesn't name the API, all get rejected by the gates, so a bad proposal can never ship.

## Honest limitations

- The **built-in blueprints were authored by hand** (and then machine-validated). What is automated is everything around them: applicability, validation, patch generation, formatting, diversity selection, packaging, re-verification. Scaling past the library relies on the ideator.
- The **LLM ideator is unit-tested with a mocked API but has not been run against a live model** in this environment. The deterministic path (the one that produced the deliverable) does not use it.
- The solvability gate checks that new *identifiers* are named in the prompt, not that the prose is unambiguous. Prompt quality still benefits from human review.
- The environment used Node 22 while the repo's `.nvmrc` says 24; everything passed, but that is worth knowing.
- Only first-party hidden tests are used; there is no model-in-the-loop solve-rate calibration of difficulty (`difficulty` is the author's estimate).
