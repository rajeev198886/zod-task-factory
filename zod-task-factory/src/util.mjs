// Small zero-dependency helpers shared by every pipeline stage.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function run(cmd, args = [], opts = {}) {
  const t0 = Date.now();
  const windowsShim = process.platform === "win32" && /^(pnpm|npm|npx|corepack)(\.cmd)?$/i.test(cmd);
  const r = spawnSync(windowsShim ? `${cmd.replace(/\.cmd$/i, "")}.cmd` : cmd, args, {
    cwd: opts.cwd,
    env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1", ...(opts.env ?? {}) },
    encoding: "utf8",
    // Only package-manager .cmd shims need a shell on Windows. Keep Git and
    // other executables on direct spawn so their arguments remain untouched.
    shell: windowsShim,
    maxBuffer: 256 * 1024 * 1024,
    timeout: opts.timeout ?? 30 * 60 * 1000,
    input: opts.input,
  });
  return {
    code: r.status ?? (r.signal ? 128 : 1),
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
    ms: Date.now() - t0,
    cmd: [cmd, ...args].join(" "),
  };
}

export function git(repo, args, opts = {}) {
  return run("git", args, { cwd: repo, ...opts });
}

export function sha1(s) {
  return createHash("sha1").update(s).digest("hex");
}

export function readJSON(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

export function writeJSON(p, v) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
}

export function writeFile(p, text) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}

export function walk(dir, filter = () => true, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === "node_modules" || ent.name === ".git" || ent.name === "dist") continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, filter, out);
    else if (filter(p)) out.push(p);
  }
  return out;
}

export const log = {
  step: (m) => console.log(`\n\x1b[1m▶ ${m}\x1b[0m`),
  ok: (m) => console.log(`  \x1b[32m✔\x1b[0m ${m}`),
  warn: (m) => console.log(`  \x1b[33m!\x1b[0m ${m}`),
  fail: (m) => console.log(`  \x1b[31m✘\x1b[0m ${m}`),
  info: (m) => console.log(`    ${m}`),
};

export function tokens(text) {
  return new Set(
    String(text)
      .toLowerCase()
      .replace(/[^a-z0-9_$]+/g, " ")
      .split(" ")
      .filter((t) => t.length > 2)
  );
}

export function jaccard(a, b) {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

// Seeded PRNG (mulberry32) so a given --seed always orders candidates the same way.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
