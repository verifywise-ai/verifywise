#!/usr/bin/env node
// Claude Code hook (Stop and PreToolUse on Bash): Claude may not stop, or push,
// while its change fails scripts/claude/check.mjs.
// Spec: docs/technical/guides/claude-checks.md.
//
// - Stop: checks the trees of this repo (main tree or a worktree) that this
//   session wrote to, as its transcript shows (file tools; Bash commands that
//   write). Fail -> exit 2 and Claude keeps working.
// - PreToolUse on Bash: before a `git push`, checks the tree that pushes.
//   Fail -> the push is blocked (exit 2).
// - The same failing state the second time goes through, with a note to the
//   operator: Claude decided it is not its to fix. The same holds for "could not
//   run" and, for a push, for uncommitted files under Clients/ or Servers/.
// - A pass is remembered by a hash of the change, so a state is checked once.
// - These hooks stop mistakes, not an agent that sets out to get around them:
//   the state files and Bash are open to anything that runs as the same user.
// - CLAUDE_CHECKS_OFF=1 turns it off.

import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const started = Date.now();
const BUDGET_MS = 840_000; // the hook timeout in settings.json is 900 s
// The check next to this hook (the tree the session started in), never the
// copy in the tree being checked.
const CHECK = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "scripts",
  "claude",
  "check.mjs",
);
const STATE = join(homedir(), ".cache", "claude-checks");
const APP = ["Clients", "Servers"];

const notes = [];
const allow = () => {
  if (notes.length)
    process.stdout.write(JSON.stringify({ systemMessage: notes.join("\n") }));
  process.exit(0);
};
const block = (text) => {
  process.stderr.write(`${text}\n`);
  process.exit(2);
};
if (process.env.CLAUDE_CHECKS_OFF === "1") allow();

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8") || "{}");
} catch {
  allow();
}
try {
  mkdirSync(STATE, { recursive: true, mode: 0o700 });
} catch {
  allow();
}

const git = (cwd, a) =>
  execFileSync("git", a, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 << 20,
    stdio: ["ignore", "pipe", "ignore"],
  });
const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};
const project = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
let trees;
try {
  trees = git(project, ["worktree", "list", "--porcelain"])
    .split("\n")
    .filter((l) => l.startsWith("worktree "))
    .map((l) => real(l.slice("worktree ".length)))
    .sort((a, b) => b.length - a.length);
} catch {
  allow();
}
const treeOf = (p) => {
  const abs = real(p);
  return trees.find((t) => abs === t || abs.startsWith(t + sep));
};

// ---- Reading a Bash command ------------------------------------------------
// Not a shell parser: enough to find where a command pushes or writes, and to
// say "unknown" where a guess would be wrong.

// Same-length copy with heredoc bodies and quoted text replaced by x, so text
// in a commit message or an echo is not read as a command. A quoted "git" is
// kept: `"git" push` is a push.
function mask(cmd) {
  let out = cmd;
  for (const m of cmd.matchAll(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n/g)) {
    const from = m.index + m[0].length;
    const rel = cmd.slice(from).search(new RegExp(`^\\s*${m[2]}\\s*$`, "m"));
    const to = rel === -1 ? cmd.length : from + rel;
    out =
      out.slice(0, from) +
      out.slice(from, to).replace(/[^\n]/g, "x") +
      out.slice(to);
  }
  return out.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (q) =>
    q.slice(1, -1) === "git"
      ? q
      : q[0] + q.slice(1, -1).replace(/[^\n]/g, "x") + q.at(-1),
  );
}

const KEYWORDS = new Set([
  "if",
  "then",
  "elif",
  "else",
  "while",
  "until",
  "do",
  "!",
  "time",
  "exec",
  "nohup",
  "command",
  "builtin",
  "xargs",
]);
const WRAPPERS = new Set([
  "env",
  "sudo",
  "nice",
  "timeout",
  "stdbuf",
  "ionice",
]);
const isGit = (t) => /^(?:\\?git|"git"|'git')$/.test(t);
const unquote = (s) => s.replace(/^(["'])(.*)\1$/, "$2");
// A folder argument from `from`, or null when the shell decides it.
const folder = (raw, from) => {
  const p = unquote(raw);
  if (from === null || !p || p === "-" || /[$`*?]/.test(p) || /^~[^/]/.test(p))
    return null;
  return resolve(from, p.replace(/^~(?=\/|$)/, homedir()));
};

// The simple commands of a command line, in order: { words, dir }, where dir is
// the folder that the `cd`s before it lead to (null = unknown). Words come from
// the real command, split where the masked copy has white space.
function commands(cmd, cwd) {
  const masked = mask(cmd);
  const list = [];
  let dir = cwd;
  for (const seg of masked.matchAll(/[^;&|(){}\n]+/g)) {
    const words = [...seg[0].matchAll(/\S+/g)].map((w) =>
      cmd.slice(seg.index + w.index, seg.index + w.index + w[0].length),
    );
    if (!words.length) continue;
    let i = 0;
    while (i < words.length && KEYWORDS.has(words[i])) i++;
    if (words[i] === "cd") {
      dir = words[i + 1] === undefined ? homedir() : folder(words[i + 1], dir);
      continue;
    }
    list.push({ words: words.slice(i), dir });
  }
  return { masked, list };
}

// The `git <sub>` of a simple command: { dir } or null. Skips assignments,
// wrappers (env, sudo, nice, timeout, ...) with their options and values, and
// git's global options; -C moves the folder; GIT_DIR, GIT_WORK_TREE,
// --git-dir and --work-tree make it unknown.
function gitSub(words, dir, subs) {
  let i = 0;
  let unknown = false;
  for (;;) {
    const w = words[i];
    if (w === undefined) return null;
    if (/^[A-Za-z_]\w*=/.test(w)) {
      if (/^GIT_(?:DIR|WORK_TREE)=/.test(w)) unknown = true;
      i++;
    } else if (WRAPPERS.has(w) || KEYWORDS.has(w)) {
      i++;
      // Options and their values, up to the next command word.
      while (
        i < words.length &&
        !isGit(words[i]) &&
        (words[i].startsWith("-") ||
          /^[\d.]+[smhd]?$/.test(words[i]) ||
          words[i - 1].startsWith("-"))
      )
        i++;
    } else break;
  }
  if (!isGit(words[i])) return null;
  i++;
  let d = dir;
  while (i < words.length && words[i].startsWith("-")) {
    const w = words[i];
    if (w === "-C") {
      d = folder(words[i + 1] ?? "", d);
      i += 2;
    } else if (
      w === "-c" ||
      w === "--git-dir" ||
      w === "--work-tree" ||
      w === "--namespace"
    ) {
      if (w !== "-c" && w !== "--namespace") unknown = true;
      i += 2;
    } else {
      if (/^--(?:git-dir|work-tree)=/.test(w)) unknown = true;
      i++;
    }
  }
  if (!subs.includes(words[i])) return null;
  return { dir: unknown ? null : d };
}

// ---- State of a tree ---------------------------------------------------------
function stateOf(tree) {
  const base = git(tree, ["merge-base", "HEAD", "origin/develop"]).trim();
  const head = git(tree, ["rev-parse", "HEAD"]).trim();
  const diff = git(tree, ["diff", base, "--", ...APP]);
  const others = git(tree, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    ...APP,
  ])
    .split("\0")
    .filter(Boolean);
  if (!diff && others.length === 0) return null; // nothing in Clients/ or Servers/
  const h = createHash("sha256").update(diff).update(head);
  // Whether node_modules is there: after `npm ci` (the advice for "could not
  // run") the state is new and is checked again.
  for (const part of APP)
    h.update(`nm-${part}=${existsSync(join(tree, part, "node_modules"))}`);
  for (const f of [
    CHECK,
    join(tree, "Clients/package-lock.json"),
    join(tree, "Servers/package-lock.json"),
    ...others.map((o) => join(tree, o)),
  ]) {
    h.update(f);
    try {
      h.update(readFileSync(f));
    } catch {}
  }
  return { key: h.digest("hex").slice(0, 20) };
}
// A pass holds for every session. The other markers belong to one session and
// one hook (push or stop): a failure seen at Stop, or in another session, does
// not let a push through.
const SESSION = String(input.session_id || "nosession").replace(/[^\w-]/g, "");
const mark = (kind, key) =>
  join(STATE, kind === "pass" ? `pass-${key}` : `${kind}-${key}-${SESSION}`);
const seen = (kind, key) => existsSync(mark(kind, key));
const note = (kind, key) =>
  writeFileSync(mark(kind, key), new Date().toISOString(), { mode: 0o600 });

function runCheck(tree) {
  const deadline = started + BUDGET_MS;
  if (deadline - Date.now() < 30_000)
    return { status: 2, out: "no time left in this hook" };
  const r = spawnSync(process.execPath, [CHECK], {
    cwd: tree,
    encoding: "utf8",
    maxBuffer: 256 << 20,
    env: { ...process.env, CHECK_DEADLINE: String(deadline) },
    timeout: deadline - Date.now() + 15_000,
  });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd();
  return { status: r.status === 0 || r.status === 1 ? r.status : 2, out };
}
const lastLines = (s, n = 80) => s.split("\n").slice(-n).join("\n");

// ---- PreToolUse: git push --------------------------------------------------------
if (input.hook_event_name === "PreToolUse") {
  const command = input.tool_input?.command;
  if (input.tool_name !== "Bash" || typeof command !== "string") allow();
  const pushes = commands(command, input.cwd || project)
    .list.map((c) => gitSub(c.words, c.dir, ["push"]))
    .filter(Boolean);
  if (!pushes.length) allow();
  if (pushes.some((p) => p.dir === null)) {
    block(
      "Push blocked: this hook cannot tell which tree pushes (a $VARIABLE, `cd -`, GIT_DIR or --git-dir decides it). Use `git -C <absolute path> push ...`.",
    );
  }
  const toCheck = new Set();
  for (const p of pushes) {
    try {
      const t = treeOf(git(p.dir, ["rev-parse", "--show-toplevel"]).trim());
      if (t) toCheck.add(t); // another repo: not this hook's
    } catch {}
  }
  for (const tree of toCheck) {
    let st;
    try {
      st = stateOf(tree);
    } catch (e) {
      notes.push(`push check skipped in ${tree}: git failed.`);
      continue;
    }
    if (!st) continue;
    // The check reads the files on disk; the push sends commits.
    const dirty = git(tree, [
      "status",
      "--porcelain",
      "--untracked-files=all",
      "--",
      ...APP,
    ]).trimEnd();
    if (dirty) {
      if (!seen("pushdirty", st.key)) {
        note("pushdirty", st.key);
        block(
          `Push blocked: files under Clients/ or Servers/ in ${tree} are not committed, and the check reads the files on disk, not the commits you push. Commit or stash them, then push again (the same state goes through the second time):\n${lastLines(dirty, 30)}`,
        );
      }
      notes.push(
        `push from ${tree} with uncommitted files under Clients/ or Servers/.`,
      );
    }
    if (seen("pass", st.key)) continue;
    if (seen("pushfail", st.key) || seen("pushcannot", st.key)) {
      notes.push(
        `push of a state that did not pass the checks in ${tree}; it was pushed again without a change. Run: cd ${tree} && node scripts/claude/check.mjs`,
      );
      continue;
    }
    const r = runCheck(tree);
    if (r.status === 0) {
      note("pass", st.key);
      continue;
    }
    if (r.status === 1) {
      note("pushfail", st.key);
      block(
        `Push blocked: the checks of the work to push fail in ${tree}. Fix them, commit, and push again. If a failure is not caused by your change, say so to the operator with the evidence; the same state goes through the second time.\n\n${lastLines(r.out)}`,
      );
    }
    if (!/no time left/.test(r.out)) note("pushcannot", st.key);
    block(
      `Push blocked: the checks could not run in ${tree}. If node_modules is missing, run \`npm ci\` in Clients/ and Servers/, then push again. If it cannot be fixed, tell the operator; the same state goes through the second time.\n\n${lastLines(r.out, 12)}`,
    );
  }
  allow();
}

// ---- Stop ------------------------------------------------------------------
if (
  input.hook_event_name !== "Stop" ||
  !input.transcript_path ||
  !existsSync(input.transcript_path)
)
  allow();

const transcripts = [input.transcript_path];
try {
  const sub = join(input.transcript_path.replace(/\.jsonl$/, ""), "subagents");
  for (const f of readdirSync(sub))
    if (f.endsWith(".jsonl")) transcripts.push(join(sub, f));
} catch {}

// A Bash command writes when it has a redirect or a write verb. Wide on
// purpose: a tree counted by mistake costs one check of work that is there.
const WRITES =
  /(?:^|[\s;&|(])(?:>>?|sed\s+(?:\S+\s+)*?-i|perl\s+-\S*i|tee|cp|mv|rm|touch|ln|patch|npm\s+(?:ci|i|install|run)|npx\s+(?:prettier|eslint)|python3?|node)(?=[\s;&|)]|$)|\bgit\s+(?:\S+\s+)*?(?:commit|apply|am|merge|rebase|cherry-pick|revert|checkout|switch|reset|pull|restore|stash|mv|rm)\b/;
const touched = new Set();
for (const file of transcripts) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const line of text.split("\n")) {
    if (!line.includes('"tool_use"')) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const cwd = entry.cwd || input.cwd || project;
    for (const c of entry?.message?.content ?? []) {
      if (c?.type !== "tool_use") continue;
      const i = c.input ?? {};
      const add = (p) => {
        const t = p && treeOf(resolve(cwd, p));
        if (t) touched.add(t);
      };
      if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(c.name))
        add(i.file_path || i.notebook_path);
      if (c.name === "Bash" && typeof i.command === "string") {
        const { masked, list } = commands(i.command, cwd);
        if (!WRITES.test(masked)) continue;
        const abs = [
          ...i.command.matchAll(/(?:^|[\s'"=(])((?:~|\/)[^\s'";&|)]+)/g),
        ].map((m) => m[1].replace(/^~(?=\/|$)/, homedir()));
        abs.forEach(add);
        for (const cmdline of list) add(cmdline.dir ?? cwd);
        if (!abs.length) add(cwd);
      }
    }
  }
}
if (!touched.size) allow();

const countFile = join(STATE, `count-${input.session_id}`);
const count = existsSync(countFile)
  ? Number(readFileSync(countFile, "utf8")) || 0
  : 0;
for (const tree of touched) {
  let st;
  try {
    st = stateOf(tree);
  } catch {
    continue;
  }
  if (!st || seen("pass", st.key)) continue;
  if (seen("stopfail", st.key) || seen("stopcannot", st.key)) {
    notes.push(
      `Claude stopped with a change that does not pass the checks in ${tree}. Run: cd ${tree} && node scripts/claude/check.mjs`,
    );
    continue;
  }
  if (count >= 3) {
    notes.push(
      `checks not run in ${tree}: this session was sent back 3 times already.`,
    );
    continue;
  }
  const r = runCheck(tree);
  if (r.status === 0) {
    note("pass", st.key);
    continue;
  }
  if (r.status === 1) {
    note("stopfail", st.key);
    writeFileSync(countFile, String(count + 1), { mode: 0o600 });
    block(
      `Stop hook: the checks of your change fail in ${tree}. Fix them before you end the turn. If a failure is not caused by your change, say so to the operator with the evidence, and stop; the same state goes through the next time.\n\n${lastLines(r.out)}`,
    );
  }
  if (!/no time left/.test(r.out)) note("stopcannot", st.key);
  notes.push(`checks could not run in ${tree}: ${lastLines(r.out, 3)}`);
}
allow();
