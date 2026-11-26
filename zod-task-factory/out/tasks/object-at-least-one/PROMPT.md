# Add `atLeastOne()` to object schemas (cross-field presence rule)

| | |
|---|---|
| Repository | `zod-lf` (https://github.com/colinhacks/zod.git) |
| Starting commit | `2db036775c2b099a5be307d0ce1d8685823fffcc` |
| Task type | New feature |
| Area | objects |

## Request

Forms and API payloads often say "provide *at least one* of these fields" (email **or** phone, `id` **or** `slug`). Expressing that today takes a `.refine()` that hard-codes the key names a second time and reports a generic "Invalid input". Add a declarative **`atLeastOne`** rule to object schemas.

### API

```ts
z.object(shape).atLeastOne(keys?, params?)
```

- `keys` is an optional list of keys of the shape. It is typed as `readonly (keyof Shape & string)[]`, so passing a name that is not in the shape is a **type error**. When omitted, the rule covers **every key of the shape**.
- `params` is the usual check parameter: a string message, or an object with `error` / `message` / `abort`.
- The method returns a schema of the **same type** (like `.min()` on strings does); it only adds a check.

### Behaviour

1. A key is **present** when its value in the parsed object is **not `undefined`**. An explicit `undefined` counts as absent; `null`, `0`, `""` and `false` count as present.
2. The rule passes when at least one of the covered keys is present, and fails otherwise.
3. On failure there is exactly one issue with `code: "custom"`, an empty `path` (the issue belongs to the object itself, so inside another object it appears at that object's path), `params: { keys: [...] }` listing the covered keys in the order given (or shape order), and the default message `"At least one of these keys is required: <keys joined by ", ">"`.
4. A string or `{ error }` / `{ message }` parameter replaces the default message.
5. The key list is validated **when `atLeastOne` is called**, not when parsing:
   - a key that is not in the shape throws an `Error` whose message contains `Unknown key "<key>"`;
   - an empty key list (including the default list of an empty shape) throws an `Error` whose message contains `at least one key`.
6. It composes with the other object operations that come *before* it. `z.object({ a: z.string(), b: z.string() }).partial().atLeastOne()` means "every field optional, but not all of them missing".
7. Calling it more than once stacks independent rules: `.atLeastOne(["a", "b"]).atLeastOne(["c", "d"])` requires one of `a`/`b` **and** one of `c`/`d`, each reporting its own issue.
8. Existing behaviour of object parsing (stripping, strict/loose handling, unrecognized keys, optionality) is unchanged.

---

## Working agreement

- Start from commit `2db036775c`. Every existing test passes there; keep it that way.
- Do not modify or delete existing tests. Adding new tests for your work is encouraged.
- Follow the conventions in `AGENTS.md` (comment style, formatting, no `console.*`).
- Setup: `pnpm install && pnpm build`. Run tests with `pnpm exec vitest run <path>`.
- Your change is evaluated by a hidden test file that exercises the behaviour described above, plus the existing suite.
