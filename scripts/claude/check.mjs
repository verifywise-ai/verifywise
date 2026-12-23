#!/usr/bin/env node
// The checks of one change, as CI runs them on a PR (frontend-checks.yml,
// backend-checks.yml), but only for the files the change touches:
//
//   Clients/  prettier --check, typecheck (npm run typecheck), eslint --quiet,
//             i18n audit; with --tests also vitest related tests
//   Servers/  prettier --check, tsc --noEmit, eslint --quiet; with --tests
//             also jest --findRelatedTests (unit tests only, as npm run test)
//
//   node scripts/claude/check.mjs              compare with merge-base origin/develop
//   node scripts/claude/check.mjs --base REF   compare with REF
//   node scripts/claude/check.mjs --tests      also run the related tests (slow:
//                                              a change to a shared module, such
//                                              as an i18n module, runs most of
//                                              the suite)
//
// Exit 0 = pass, 1 = a check ran and found a fault, 2 = could not run (no
// node_modules, bad base, a tool that did not start, a time-out).
// CHECK_DEADLINE (epoch ms) in the environment stops the run before a hook
// that called it is killed. Claude Code's push hook
// (.claude/hooks/claude-checks.mjs) runs this file without --tests. Spec:
// docs/technical/guides/claude-checks.md.

import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

class CannotRun extends Error {}

const args = process.argv.slice(2);
const baseArg = args.includes("--base")
  ? args[args.indexOf("--base") + 1]
  : undefined;
const withTests = args.includes("--tests");
const deadline = Number(process.env.CHECK_DEADLINE) || Date.now() + 20 * 60_000;

const git = (a, cwd) =>
  execFileSync("git", a, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 << 20,
    stdio: ["ignore", "pipe", "pipe"],
  });
const tail = (s, n) => s.trimEnd().split("\n").slice(-n).join("\n");

// One child process in its own process group, stopped at the deadline.
// Resolves { status, out }; status null = it did not start or was stopped.
function run(cmd, argv, cwd) {
  return new Promise((resolve) => {
    const left = deadline - Date.now();
    if (left < 5_000)
      return resolve({ status: null, out: "no time left before the deadline" });
    let out = "";
    let child;
    try {
      child = spawn(cmd, argv, {
        cwd,
        detached: true,
        env: { ...process.env, CI: "true", TZ: "UTC", FORCE_COLOR: "0" },
      });
    } catch (e) {
      return resolve({ status: null, out: String(e.message) });
    }
    const timer = setTimeout(() => {
      out += "\n(stopped: the deadline was reached)";
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
    }, left);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ status: null, out: `${out}\n${e.message}` });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ status: signal ? null : code, out });
    });
  });
}

const PARTS = {
  Clients: {
    prettierExt: /\.(tsx?|jsx?|json|css|scss|md|html)$/,
    lintExt: /\.(tsx?|jsx?)$/,
  },
  Servers: { prettierExt: /\.(tsx?|jsx?|json|md)$/, lintExt: /\.(tsx?|jsx?)$/ },
};

async function main() {
  let root;
  let base;
  try {
    root = git(["rev-parse", "--show-toplevel"]).trim();
    base = git(
      [
        "rev-parse",
        "--verify",
        `${baseArg ?? git(["merge-base", "HEAD", "origin/develop"], root).trim()}^{commit}`,
      ],
      root,
    ).trim();
  } catch (e) {
    throw new CannotRun(
      `cannot find the base commit (${baseArg ?? "merge-base with origin/develop"}): ${String(e.message).split("\n")[0]}`,
    );
  }

  // Committed and uncommitted changes against the base, plus new files.
  const changed = git(
    ["diff", "--name-only", "--diff-filter=ACMRD", base],
    root,
  )
    .split("\n")
    .filter(Boolean);
  const untracked = git(["ls-files", "--others", "--exclude-standard"], root)
    .split("\n")
    .filter(Boolean);
  const all = [...new Set([...changed, ...untracked])];
  const results = [];
  console.log(`check: base ${base.slice(0, 9)}, ${all.length} changed file(s)`);

  for (const [part, cfg] of Object.entries(PARTS)) {
    const mine = all
      .filter((f) => f.startsWith(`${part}/`))
      .map((f) => f.slice(part.length + 1));
    if (!mine.length) continue;
    const dir = join(root, part);
    const bin = (name) => join(dir, "node_modules", ".bin", name);
    if (!existsSync(join(dir, "node_modules")))
      throw new CannotRun(
        `node_modules is missing in ${dir}: run npm ci there`,
      );
    const present = mine.filter((f) => existsSync(join(dir, f)));
    const step = async (name, cmd, argv) => {
      const r = await run(cmd, argv, dir);
      if (r.status === null || (r.status !== 0 && !r.out.trim()))
        throw new CannotRun(`${part} ${name} did not run: ${tail(r.out, 6)}`);
      results.push({
        name: `${part}: ${name}`,
        ok: r.status === 0,
        detail: tail(r.out, r.status === 0 ? 2 : 40),
      });
    };

    const pretty = present.filter((f) => cfg.prettierExt.test(f));
    if (pretty.length)
      await step("prettier --check", bin("prettier"), [
        "--check",
        "--ignore-unknown",
        ...pretty,
      ]);

    if (part === "Clients") {
      await step("typecheck", process.execPath, [
        "node_modules/@typescript/native/bin/tsc",
        "-b",
      ]);
    } else {
      await step("tsc --noEmit", bin("tsc"), ["--noEmit", "-p", "."]);
    }

    const lint = present.filter((f) => cfg.lintExt.test(f));
    if (lint.length)
      await step("eslint --quiet", bin("eslint"), [
        "--quiet",
        "--no-warn-ignored",
        ...lint,
      ]);

    // Tests: the changed test files and the tests that import a changed file.
    // Deleted files are left out (the tools cannot open them); the typecheck
    // above finds a broken import of one.
    const code = present.filter((f) => /\.(tsx?|jsx?)$/.test(f));
    if (withTests && code.length && part === "Clients") {
      const r = await run(
        bin("vitest"),
        ["related", "--run", "--reporter=dot", "--passWithNoTests", ...code],
        dir,
      );
      if (r.status === null)
        throw new CannotRun(`Clients vitest did not run: ${tail(r.out, 6)}`);
      results.push({
        name: "Clients: tests of the change",
        ok: r.status === 0,
        detail: tail(r.out, r.status === 0 ? 3 : 60),
      });
    }
    if (withTests && code.length && part === "Servers") {
      const r = await run(
        bin("jest"),
        [
          "--findRelatedTests",
          ...code,
          "--testPathIgnorePatterns=/tests/integration/",
          "--testPathIgnorePatterns=/helpers/",
          "--passWithNoTests",
          "--forceExit",
          "--silent",
        ],
        dir,
      );
      if (r.status === null)
        throw new CannotRun(`Servers jest did not run: ${tail(r.out, 6)}`);
      results.push({
        name: "Servers: tests of the change (unit)",
        ok: r.status === 0,
        detail: tail(r.out, r.status === 0 ? 4 : 60),
      });
    }

    if (
      part === "Clients" &&
      existsSync(join(dir, "scripts", "i18n-audit.mjs"))
    ) {
      await step("i18n audit (strict)", process.execPath, [
        "scripts/i18n-audit.mjs",
        "--strict",
      ]);
    }
  }

  if (!results.length) {
    console.log(
      "check: nothing in Clients/ or Servers/ changed, nothing to check.",
    );
    return 0;
  }
  const failed = results.filter((r) => !r.ok);
  for (const r of failed) console.log(`\n--- ${r.name}: FAIL\n${r.detail}`);
  console.log("\ncheck summary:");
  for (const r of results)
    console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name}`);
  return failed.length ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.log(
      `check: could not run: ${e instanceof CannotRun ? e.message : e.stack}`,
    );
    process.exit(2);
  });
