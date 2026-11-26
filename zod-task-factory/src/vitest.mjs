// Runs vitest through the repo's own toolchain and normalises the JSON report.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run } from "./util.mjs";

/**
 * Failure classes, used by the fail-before gate to tell *why* a hidden test fails on the base commit:
 *  - type_error      tsc diagnostic from vitest's typecheck project (new API surface does not exist yet)
 *  - missing_api     runtime "x is not a function" / "cannot read properties of undefined"
 *  - assertion       an expectation ran and produced a different value (behaviour differs)
 *  - threw           the code under test threw/not-threw differently from what was expected
 *  - other
 */
export function classifyFailure(message = "") {
  const m = String(message);
  if (/does not exist on type|is not assignable to|has no exported member|Expected \d+(-\d+)? arguments|Cannot find (name|module)|TS\d{4}|No overload matches|Object literal may only specify/.test(m))
    return "type_error";
  if (/is not a function|is not a constructor|Cannot read propert(y|ies) of undefined/.test(m)) return "missing_api";
  if (/AssertionError|expected .* to (be|equal|deeply|have|match|contain|throw|not)|toMatchInlineSnapshot|toThrow/i.test(m))
    return /did not throw|to throw/i.test(m) ? "threw" : "assertion";
  return "other";
}

export function runVitest(repo, tc, files, { tag = "run", extraArgs = [] } = {}) {
  const out = path.join(os.tmpdir(), `factory-${tag}-${process.pid}-${Date.now()}.json`);
  const [cmd, ...pre] = tc.testPrefix;
  const r = run(cmd, [...pre, ...files, "--reporter=json", `--outputFile=${out}`, ...extraArgs], { cwd: repo });
  const res = {
    exit: r.code,
    ms: r.ms,
    total: 0,
    passed: 0,
    failed: 0,
    files: 0,
    failures: [],
    tail: (r.stdout + "\n" + r.stderr).trim().split("\n").slice(-25).join("\n"),
  };
  if (fs.existsSync(out)) {
    try {
      const j = JSON.parse(fs.readFileSync(out, "utf8"));
      res.total = j.numTotalTests;
      res.passed = j.numPassedTests;
      res.failed = j.numFailedTests;
      const names = new Set();
      for (const f of j.testResults ?? []) {
        if (path.isAbsolute(f.name)) names.add(f.name); // typecheck results use relative names; count runtime files once
        if (f.status === "failed" && !(f.assertionResults ?? []).some((a) => a.status === "failed")) {
          // suite-level failure (e.g. import error or a tsc crash) has no per-test entry
          res.failures.push({ file: f.name, name: "<suite>", message: f.message ?? "", cls: classifyFailure(f.message) });
        }
        for (const a of f.assertionResults ?? []) {
          if (a.status !== "failed") continue;
          const message = (a.failureMessages ?? []).join("\n");
          res.failures.push({ file: f.name, name: a.fullName, message, cls: classifyFailure(message) });
        }
      }
      res.files = names.size;
    } catch (e) {
      res.parseError = String(e);
    }
    fs.rmSync(out, { force: true });
  }
  return res;
}

export function summariseClasses(failures) {
  const c = {};
  for (const f of failures) c[f.cls] = (c[f.cls] ?? 0) + 1;
  return c;
}
