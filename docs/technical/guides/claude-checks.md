# Claude Code checks (Stop and push hooks)

Claude Code runs the static checks of a change before it pushes, so a change
that fails CI on formatting, types, lint or translations is found while the
session still has the context to fix it. The tests are left to CI: run them
here with `--tests`.

## What runs

`node scripts/claude/check.mjs` (from the repo root, or any worktree) checks the
files that differ from the merge-base with `origin/develop`, committed or not
(the tests only with `--tests`):

| Part       | Checks (as in CI)                                                                                                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Clients/` | `prettier --check` (changed files), `npm run typecheck`, `eslint --quiet` (changed files), `vitest related --run` (tests that import a changed file), `scripts/i18n-audit.mjs --strict` |
| `Servers/` | `prettier --check` (changed files), `tsc --noEmit`, `eslint --quiet` (changed files), `jest --findRelatedTests` (unit tests; `tests/integration/` is left out, as in `npm run test`)    |

Exit 0 = pass, 1 = a check found a fault, 2 = could not run (no
`node_modules`, no base commit, a tool that did not start, a time-out). A
change outside `Clients/` and `Servers/` checks nothing. Without `--tests` it
takes about 30 seconds. With `--tests` it can take minutes: `vitest related`
follows imports, and a change to a module most screens import (an i18n module,
through `translations.ts` and `useTranslation`) runs most of the Clients suite.

## The hook

`.claude/hooks/claude-checks.mjs`, set in `.claude/settings.json` as a
PreToolUse hook on Bash (timeout 900 s; the checks take about 30 s, the
rest is headroom for a cold or busy machine):

- Before a `git push`, it runs `check.mjs` (no tests) in the tree that pushes.
  A fail blocks the push. Uncommitted files under `Clients/` or `Servers/`
  also block once (the check reads the disk, the push sends commits). A push
  whose tree the hook cannot tell (`cd $DIR`, `GIT_DIR=`) is blocked with a
  request for `git -C <absolute path> push`.
- **The same state the second time goes through**, with a note to the user:
  Claude decided the failure is not its to fix and must say why. A pass is
  remembered by a hash of the change, so a state is checked once.
- A pass holds for every session; a fail belongs to one session. Whether
  `node_modules` exists is part of the state, so after `npm ci` the check runs
  again.
- State: `~/.cache/claude-checks` (mode 0700). `CLAUDE_CHECKS_OFF=1` turns the
  hook off.

There is no Stop hook. It ran the tests at the end of every turn, which took
10 to 15 minutes on a change to a shared module, ran again after every commit,
and reported crashed or timed-out test workers as failures when the machine was
busy.

The hook runs the `check.mjs` of the tree the session started in, never the
copy in the tree being checked. Deny rules stop Claude from editing
`scripts/claude/check.mjs`, `.claude/hooks/**` and `.claude/settings.json` with
its file tools; a person changes them.

## Limits

- The hook stops mistakes, not an agent that sets out to get around it: Bash
  can still change the files above, and the state files are open to the same
  user.
- Not seen as a push: `bash -c "git push"`, `eval`, aliases, a script that
  pushes, a push whose source is not `HEAD` from a tree with no change.
- Tests (unit, integration, e2e) and the Python services are not part of the
  hook's check; CI runs them.
