# Add a `unique()` check for arrays

| | |
|---|---|
| Repository | `zod-lf` (https://github.com/colinhacks/zod.git) |
| Starting commit | `2db036775c2b099a5be307d0ce1d8685823fffcc` |
| Task type | New feature |
| Area | collections |

## Request

Users regularly need to reject arrays that contain repeated entries (tag lists, id lists, selected options). Today this needs a hand-written `.refine()` that cannot say *which* element is the repeat. Add a first-class **`unique`** check for arrays.

### API

```ts
z.array(T).unique(params?)
z.array(T).unique(by, params?)      // by: (item: output<T>) => unknown
```

- It is available on `ZodArray` in the classic API and returns `this`-typed schemas like `.min()`/`.max()` do.
- It is also exported as a standalone check factory named `unique` from **`zod/mini`** (so `z.array(z.string()).check(z.unique())` works in mini). It must accept the same arguments.
- `params` is the usual check parameter: a string message, or an object with `error`/`message` and `abort`.
- The `by` selector is typed with the array's *output* element type: `z.array(z.object({ id: z.number() })).unique((x) => x.id)` must type-check, and accessing a property that does not exist on `x` must be a type error.

### Behaviour

1. Two elements are duplicates when they are equal under **SameValueZero** (the algorithm used by `Set`): `NaN` equals `NaN`, `0` equals `-0`, `1` and `"1"` are different, and objects are compared **by reference** (no deep comparison).
2. With a `by` selector, the selector's return values are compared instead of the elements themselves. The selector is called once per element, in order.
3. Only the *repeats* are reported: the first occurrence is fine, every later occurrence is one issue. `[1, 1, 1, 2, 2]` therefore yields three issues.
4. Each issue has `code: "custom"`, `path: [index]` where `index` is the position of the repeated element (the path is relative to the array, so inside an object it becomes e.g. `["tags", 2]`), and the default message `"Duplicate item"`.
5. A string `params` (or `{ error }` / `{ message }`) replaces the default message.
6. The check runs on the array's *parsed output*. For `z.array(z.string().toLowerCase()).unique()`, `["A", "a"]` contains a duplicate.
7. The check never mutates its input and never throws for an empty array.
8. Elements that fail validation are the element schema's business: if the array itself is invalid the unique check must not add noise on top.

---

## Working agreement

- Start from commit `2db036775c`. Every existing test passes there; keep it that way.
- Do not modify or delete existing tests. Adding new tests for your work is encouraged.
- Follow the conventions in `AGENTS.md` (comment style, formatting, no `console.*`).
- Setup: `pnpm install && pnpm build`. Run tests with `pnpm exec vitest run <path>`.
- Your change is evaluated by a hidden test file that exercises the behaviour described above, plus the existing suite.
