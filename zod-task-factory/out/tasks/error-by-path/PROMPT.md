# Add an `errorsByPath()` error utility keyed by full dot-path

| | |
|---|---|
| Repository | `zod-lf` (https://github.com/colinhacks/zod.git) |
| Starting commit | `2db036775c2b099a5be307d0ce1d8685823fffcc` |
| Task type | New feature |
| Area | error-reporting |

## Request

Zod has three error shapes: `z.flattenError()` (only the first path segment, so nested problems collapse), `z.treeifyError()` (a tree that is awkward to look things up in) and `z.prettifyError()` (a string). Form libraries and API layers usually want something simpler: **a flat lookup from field path to messages**. Add a utility for it.

### API

```ts
z.errorsByPath(error): Record<string, string[]>
z.errorsByPath(error, mapper): Record<string, U[]>      // mapper: (issue: $ZodIssue) => U
```

It is exported from both `zod/v4` and `zod/mini` (and from the core entry point next to the other error utilities), accepts any Zod error (`ZodError`, `ZodRealError`, or a plain `z.core.$ZodError`), and has the two overloads above: without a mapper the values are the issue **messages**; with a mapper they are whatever the mapper returns. The return type reflects this (`Record<string, string[]>` vs `Record<string, U[]>`).

### Behaviour

1. Every issue is filed under the **full path** of that issue, rendered with the same notation `z.prettifyError()` prints after "→ at": identifiers joined with dots, numeric indices in brackets, and keys that are not plain identifiers in bracketed JSON form. Examples: `name`, `address.zip`, `tags[1]`, `users[0].emails[2]`, `["a-b"]`, `items[0]["unit price"]`.
   (There is already a helper in the error module that produces exactly this notation; reuse it.)
2. Issues with an **empty path** are filed under the key `""` (the empty string).
3. Several issues at the same path are collected in a single array, in the **order the issues appear** in `error.issues`.
4. Keys appear in the result in the order in which their first issue appears.
5. The mapper is called exactly once per issue, in issue order, with the issue as its only argument.
6. Path segments that are `symbol`s or Standard-Schema path objects (`{ key }`) are rendered by the same helper, so they need no special handling.
7. **The result is a plain object, and any key must be safe.** A path such as `["__proto__"]`, `["constructor"]` or `["toString"]` must produce an ordinary *own* property holding an array. The returned object's prototype stays `Object.prototype`, nothing is polluted, and `Object.keys` lists these keys like any other. (The other error utilities in the same module already take care of this; follow their approach.)
8. An error with no issues returns `{}`. The error and its issues are never mutated.

---

## Working agreement

- Start from commit `2db036775c`. Every existing test passes there; keep it that way.
- Do not modify or delete existing tests. Adding new tests for your work is encouraged.
- Follow the conventions in `AGENTS.md` (comment style, formatting, no `console.*`).
- Setup: `pnpm install && pnpm build`. Run tests with `pnpm exec vitest run <path>`.
- Your change is evaluated by a hidden test file that exercises the behaviour described above, plus the existing suite.
