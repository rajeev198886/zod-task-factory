// Repository handling: toolchain detection, preflight, commit qualification, baseline.
import fs from "node:fs";
import path from "node:path";
import { git, log, readJSON, run, writeJSON } from "./util.mjs";
import { runVitest } from "./vitest.mjs";

export function resolveCommit(repo, ref) {
  const r = git(repo, ["rev-parse", "--verify", `${ref}^{commit}`]);
  if (r.code !== 0) throw new Error(`cannot resolve ${ref} in ${repo}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

export function headCommit(repo) {
  return resolveCommit(repo, "HEAD");
}

export function isClean(repo) {
  // ignored files (node_modules, dist, build output) do not count as modifications
  return git(repo, ["status", "--porcelain"]).stdout.trim() === "";
}

export function commitInfo(repo, sha) {
  const r = git(repo, ["log", "-1", "--format=%H%x00%an%x00%aI%x00%s", sha]);
  const [hash, author, date, subject] = r.stdout.trim().split("\0");
  return { hash, author, date, subject };
}

export function originUrl(repo) {
  return git(repo, ["remote", "get-url", "origin"]).stdout.trim() || null;
}

/**
 * The factory drives the repo through pnpm (the track's documented workflow).
 * A repo pinned to a different package manager (e.g. a `packageManager: nub@…` field,
 * which pnpm refuses to run under) is reported as unsupported rather than hacked around;
 * `qualify` then walks back to the nearest commit where the pnpm workflow is intact.
 */
export function detectToolchain(repo) {
  const pkgPath = path.join(repo, "package.json");
  if (!fs.existsSync(pkgPath)) return { ok: false, reason: "no package.json at repo root" };
  const pkg = readJSON(pkgPath);
  const declared = String(pkg.packageManager ?? "");
  const name = declared.split("@")[0];
  if (name && name !== "pnpm") return { ok: false, reason: `packageManager is "${declared}", pipeline drives pnpm` };
  if (!fs.existsSync(path.join(repo, "pnpm-lock.yaml"))) return { ok: false, reason: "no pnpm-lock.yaml" };
  const hasVitest = JSON.stringify(pkg.devDependencies ?? {}).includes("vitest");
  if (!hasVitest) return { ok: false, reason: "vitest is not a root devDependency" };
  return {
    ok: true,
    pm: "pnpm",
    declared: declared || "pnpm",
    install: ["pnpm", "install", "--frozen-lockfile"],
    build: ["pnpm", "build"],
    testPrefix: ["pnpm", "exec", "vitest", "run"],
  };
}

export function checkout(repo, sha) {
  const r = git(repo, ["checkout", "--detach", "--quiet", sha]);
  if (r.code !== 0) throw new Error(`git checkout ${sha} failed: ${r.stderr}`);
}

/** Restore the working tree to HEAD and delete the given untracked files. Never touches ignored files. */
export function restoreTree(repo, extraUntracked = []) {
  git(repo, ["reset", "--hard", "--quiet", "HEAD"]);
  for (const f of extraUntracked) fs.rmSync(path.join(repo, f), { force: true });
  git(repo, ["clean", "-fdq", "--", "packages"]);
}

export function install(repo, tc) {
  const [cmd, ...args] = tc.install;
  return run(cmd, args, { cwd: repo });
}

export function build(repo, tc) {
  const [cmd, ...args] = tc.build;
  const r = run(cmd, args, { cwd: repo });
  // Zod's root postbuild formatter runs after package outputs are emitted and
  // can rewrite source timestamps on Windows even when the bytes are unchanged.
  // Keep the freshness sentinel newer than those sources after a successful build.
  if (r.code === 0 && process.platform === "win32") {
    const builtEntry = path.join(repo, "packages", "zod", "v4", "index.js");
    if (fs.existsSync(builtEntry)) {
      const now = new Date();
      fs.utimesSync(builtEntry, now, now);
    }
  }
  // the repo's postbuild step runs a formatter; a commit whose build dirties the tree is not a clean start
  return { ...r, dirty: !isClean(repo) };
}

/**
 * Baseline gate: a task must start from a commit where *all* existing tests pass.
 * The full-suite result is cached per commit because it takes minutes.
 */
export function baseline(repo, tc, cacheDir, { force = false } = {}) {
  const sha = headCommit(repo);
  // Test outcomes can vary by Node release and host platform. Keep cache
  // entries scoped to the runtime so a result from another environment is
  // never reused as this run's baseline.
  const runtime = `${process.platform}-${process.arch}-node${process.versions.node}`;
  const cache = path.join(cacheDir, `baseline-${sha}-${runtime}.json`);
  if (!force && fs.existsSync(cache)) {
    const cached = readJSON(cache);
    log.ok(`baseline cached: ${cached.passed}/${cached.total} tests across ${cached.files} files (${(cached.ms / 1000).toFixed(0)}s)`);
    return cached;
  }
  log.info("running the full test suite (this takes a few minutes)…");
  const res = runVitest(repo, tc, [], { tag: "baseline" });
  const out = {
    commit: sha,
    exit: res.exit,
    files: res.files,
    total: res.total,
    passed: res.passed,
    failed: res.failed,
    ms: res.ms,
    ok: res.exit === 0 && res.failed === 0 && res.total > 0,
    ranAt: new Date().toISOString(),
  };
  writeJSON(cache, out);
  return out;
}

/**
 * Commit qualification: walk first-parent history from `from` and return the first commit where
 * the pnpm workflow (install → build → [tests]) works on a clean tree.
 */
export function qualify(repo, { from = "HEAD", maxCandidates = 40, depth = "build", cacheDir }) {
  if (!isClean(repo)) throw new Error("working tree is not clean; refusing to qualify");
  const list = git(repo, ["rev-list", "--first-parent", `-n${maxCandidates}`, from]).stdout.trim().split("\n");
  const rejected = [];
  for (const sha of list) {
    const info = commitInfo(repo, sha);
    checkout(repo, sha);
    const tc = detectToolchain(repo);
    const label = `${sha.slice(0, 8)} ${info.subject.slice(0, 60)}`;
    if (!tc.ok) {
      log.fail(`${label} — ${tc.reason}`);
      rejected.push({ sha, reason: tc.reason });
      continue;
    }
    const inst = install(repo, tc);
    if (inst.code !== 0) {
      const why = (inst.stdout + inst.stderr).split("\n").find((l) => /ERR_|error/i.test(l)) ?? "install failed";
      log.fail(`${label} — install: ${why.trim().slice(0, 100)}`);
      rejected.push({ sha, reason: `install: ${why.trim()}` });
      restoreTree(repo);
      continue;
    }
    if (depth === "install") return { sha, info, tc, rejected };
    const b = build(repo, tc);
    if (b.code !== 0 || b.dirty) {
      log.fail(`${label} — build ${b.code !== 0 ? "failed" : "dirtied the tree"}`);
      rejected.push({ sha, reason: b.code !== 0 ? "build failed" : "build dirtied tree" });
      restoreTree(repo);
      continue;
    }
    if (depth === "build") return { sha, info, tc, rejected };
    const base = baseline(repo, tc, cacheDir);
    if (!base.ok) {
      log.fail(`${label} — baseline tests failing (${base.failed} failed)`);
      rejected.push({ sha, reason: "baseline tests failing" });
      continue;
    }
    return { sha, info, tc, rejected, baseline: base };
  }
  return null;
}
