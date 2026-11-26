#!/usr/bin/env bash
# Usage: ./evaluate.sh /path/to/zod-checkout [--with-reference]
# Copies the hidden tests into a checkout of 2db036775c and runs them together with the regression set.
# Exit code 0 = task solved. With --with-reference the reference patch is applied first (self-check of this package).
set -euo pipefail
REPO="${1:?usage: evaluate.sh <zod-checkout> [--with-reference]}"
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO"
if [ "${2:-}" = "--with-reference" ]; then git apply "$HERE/solution.patch"; fi
cp "$HERE/tests/stringbool-trim-overlap.test.ts" "$REPO/packages/zod/src/v4/classic/tests/stringbool-trim-overlap.test.ts"
trap 'rm -f "$REPO/packages/zod/src/v4/classic/tests/stringbool-trim-overlap.test.ts"' EXIT
pnpm exec vitest run packages/zod/src/v4/classic/tests/stringbool-trim-overlap.test.ts classic/tests/stringbool.test.ts classic/tests/codec.test.ts mini/tests/codec.test.ts classic/tests/string.test.ts classic/tests/object.test.ts classic/tests/array.test.ts classic/tests/date.test.ts classic/tests/error.test.ts classic/tests/string-formats.test.ts classic/tests/refine.test.ts mini/tests/index.test.ts
