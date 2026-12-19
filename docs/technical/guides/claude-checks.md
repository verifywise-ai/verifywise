# Claude Code checks (Stop and push hooks)

Claude Code runs the checks of a change before it ends a turn and before it
pushes, so a change that fails CI is found while the session still has the
context to fix it.

## What runs

`node scripts/claude/check.mjs` (from the repo root, or any worktree) checks the
files that differ from the merge-base with `origin/develop`, committed or not:

| Part       | Checks (as in CI)                                                                                                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Clients/` | `prettier --check` (changed files), `npm run typecheck`, `eslint --quiet` (changed files), `vitest related --run` (tests that import a changed file), `scripts/i18n-audit.mjs --strict` |
| `Servers/` | `prettier --check` (changed files), `tsc --noEmit`, `eslint --quiet` (changed files), `jest --findRelatedTests` (unit tests; `tests/integration/` is left out, as in `npm run test`)    |

Exit 0 = pass, 1 = a check found a fault, 2 = could not run (no
`node_modules`, no base commit, a tool that did not start, a time-out). A
change outside `Clients/` and `Servers/` checks nothing. Run it yourself before
you push; it is also the quickest way to see what CI will say.

## The hooks

`.claude/hooks/claude-checks.mjs`, set in `.claude/settings.json`:

- **Stop:** checks each tree of this repo (main tree or worktree) that the
  session wrote to (file tools, or Bash commands that write), as its
  transcript and its subagents' transcripts show. A fail sends the output back
  to Claude, which keeps working. At most 3 times per session.
- **PreToolUse on Bash:** before a `git push`, checks the tree that pushes. A
  fail blocks the push. Uncommitted files under `Clients/` or `Servers/` also
  block once (the check reads the disk, the push sends commits). A push whose
  tree the hook cannot tell (`cd $DIR`, `GIT_DIR=`) is blocked with a request
  for `git -C <absolute path> push`.
- **The same state the second time goes through**, with a note to the user:
  Claude decided the failure is not its to fix and must say why. A pass is
  remembered by a hash of the change, so a state is checked once.
- A pass holds for every session. A fail, a "could not run" and the
  uncommitted-files block belong to one session and one hook (Stop or push), so
  a fail seen at Stop does not let a push through. Whether `node_modules` exists
  is part of the state, so after `npm ci` the check runs again.
- State: `~/.cache/claude-checks` (mode 0700). `CLAUDE_CHECKS_OFF=1` turns the
  hooks off.

The hooks run the `check.mjs` of the tree the session started in, never the
copy in the tree being checked. Deny rules stop Claude from editing
`scripts/claude/check.mjs`, `.claude/hooks/**` and `.claude/settings.json` with
its file tools; a person changes them.

## Limits

- The hooks stop mistakes, not an agent that sets out to get around them: Bash
  can still change the files above, and the state files are open to the same
  user.
- The hooks run the tests of the change, that is code the session wrote,
  outside the permission prompts. The session could run the same tests itself.
- Not seen as a push: `bash -c "git push"`, `eval`, aliases, a script that
  pushes, a push whose source is not `HEAD` from a tree with no change.
- Integration tests (`Servers/tests/integration/`), the e2e suites and the
  Python services are not part of the check; CI runs them.
