# Handover 2026-12-16: organization scope fixes and CI check

## Status
Safe to stop. Next action: review the baseline entries in
`Servers/scripts/orgScope/orgScopedQueries.baseline.json` for real cross-organization holes.
The user has NOT yet said whether to open a PR for `chore/org-scope-query-check`.

## Verified state (2026-12-16)
| Item | Value |
|---|---|
| Branch / worktree | `chore/org-scope-query-check` at `/Users/gorkemcetin/verifywise-orgcheck` (npm ci done in Servers) |
| HEAD | `ee7a223aa5`, 0 unpushed, tree clean |
| Scanner unit tests | `Tests: 23 passed, 23 total` (`scripts/__tests__/checkOrgScopedQueries.test.ts`) |
| `npm run check:org-scope` | `passed (164 known finding(s) in the baseline)` |
| `--verify-tables` vs local dev DB | `current (373 tables ...)` |
| Servers build / format-check | build exit 0; Prettier clean |
| Semgrep 1.178.0 (baseline origin/develop) | 0 findings |
| CI on the branch | NOT checked (no PR, so workflows may not have run) |
| PR #5766 (fix/remove-subscriptions) | OPEN, mergeable UNKNOWN when checked |
| PR #5767 (fix/org-scope-assessments-prefs-tasks) | OPEN, MERGEABLE |
| Local app (main checkout, develop 6fdb0f1294) | :3000 / :5173 / :8000 / :8100 all 200. They are background shells of the old session and may stop at /clear; restart with /run-verifywise |
| DB | Dev DB only read (table list). Scratch DB used earlier for the migration test; dev DB not mutated by this branch |

## What is done
- #5766 `fix/remove-subscriptions`: removes unused subscriptions code + migration `20261215160000-drop-subscriptions.js`; organizations GET/PATCH/DELETE 403 when `:id` != caller's org (c0d16c2812, 717b31a6d8).
- #5767 `fix/org-scope-assessments-prefs-tasks`: assessment writes org- and use-case-scoped; user preferences limited to the caller; task assignees must be org members (REST + Advisor tools) (416c9794d6, eb1ca13bab).
- `b477ead21c` org-scope CI check (`npm run check:org-scope`), baseline, table list, CI steps, runbook §7.1, Servers/CLAUDE.md line.
- `ee7a223aa5` closes eight code-review gaps in the check: aliased UPDATE, `${table}` queries, `@Table` models in any file, opt-out covers only one statement, `where`-only for model calls, restore/truncate/scope(), nested `+` chain queries, Python migrations in `--verify-tables` plus a workflow path trigger.

## What is next
1. Review the baseline (164 findings / 160 entries). Group by file: each entry has `file`, `table`, `sample`. For each, decide one of:
   - real hole → fix (add `organization_id` to the WHERE, or verify the parent first) and remove it from the baseline with `npm run check:org-scope -- --update-baseline`;
   - safe → add `// org-scope: <reason>` above the statement;
   - unsure → list it for the user.
   Start with the entries the user cares about first: Advisor (`advisor/functions/*`), `user_preferences` inserts (no `organization_id` written), `task_assignees` (10), `projects` (9), `oauth_grants` (7), `assessments` (6), the 13 `<interpolated table>` ones.
   Fixes go on a NEW branch off develop (not this CI branch) unless the user says otherwise; worktree with its own npm ci.
2. Report what is real before anyone tells the reporter or customers the codebase is clean.
3. Ask the user (still open): open a PR for `chore/org-scope-query-check` into develop?

## Decisions already made (do not relitigate)
- Subscriptions are dead code: deleted with a drop migration (user: "delete it, i don't mind a migration").
- The organizations fix went on the subscriptions branch (user instruction).
- Full RLS enforcement is a separate project after this release; this CI check is the cheap stopgap (user).
- The check is coarse on purpose (any `organization_id` mention in SQL text passes); isolation tests prove correctness.
- Existing findings go in a baseline keyed by query-text fingerprint, not line; stale entries only warn so parallel PRs (#5766/#5767 change baselined code) do not break each other.
- The table list comes from a migrated DB plus Python migration files, not from parsing the Sequelize migrations (that missed ~100 tables).
- frameworkImpl (GHSA-2x9r-vf2c-gm8f) was checked and is scoped; not vulnerable.

## Traps and hard-won facts
- Never `npx jest`; use `./node_modules/.bin/jest --runTestsByPath <file> --maxWorkers=2`.
- `--write-tables` / `--verify-tables` need the DB env: `DOTENV_CONFIG_PATH=/Users/gorkemcetin/verifywise/Servers/.env ./node_modules/.bin/ts-node --transpile-only -r dotenv/config scripts/orgScope/checkOrgScopedQueries.ts --verify-tables`.
- After merging #5766 or #5767, their fixed queries become stale baseline entries (a warning only); regenerate the baseline on whichever branch merges last.
- Python heredocs with `\"` inside a non-raw string broke an edit script once; use `r'''...'''`.
- zsh does not word-split `$VAR` holding several test files; list them explicitly.
- Semgrep venv: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/d903edbf-7d77-435e-8771-b6ab02e2be80/scratchpad/semvenv` (scratchpad, may be gone; rebuild 1.178.0 if so).

## Open items
- Not fixed, reported by reviewers, unverified (not blocking the CI PR):
  Advisor `complianceFunctions.ts:187` assessment count across orgs; approval workflow `approver_ids` not checked against the org; `/api/ssoConfig/orgs` lists all org names when SSO is enabled.
- `INSERT INTO user_preferences` (changeNotice.utils.ts:97, :147, userPreference.utils.ts:64) never sets `organization_id` (not blocking).
- CI `--verify-tables` has not run in CI yet; the CI DB may differ from local (would fail loudly, not silently).
- Do not put vulnerability details in public PR text.
