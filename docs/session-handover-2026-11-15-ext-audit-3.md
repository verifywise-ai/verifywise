# Session handover — 2026-11-15 (3), Extensions audit PR D opened

Previous: `docs/session-handover-2026-11-15-ext-audit-2.md` (B–D), `docs/session-handover-2026-11-15-ext-audit.md` (PR A, audit, tools). Their decisions and traps still apply.

## Status
Safe to stop: no subagent or background command of this session is running. **Next action:** #5387 now conflicts with develop in one file (`docs/technical/infrastructure/extensions.md`). Merge origin/develop into `fix/slack-delivery` in `~/verifywise-ext-d`, resolve, re-run gates, push. Then start PR E.

## Verified state (checked at handover)
| Item | State |
|---|---|
| PR D #5387 `~/verifywise-ext-d` `fix/slack-delivery` | OPEN, head `8d51ab621d`, 0 unpushed, tree clean. CI: 31 SUCCESS, 2 SKIPPED. mergeable UNKNOWN; `git merge-tree` vs origin/develop: CONFLICT (content) in `docs/technical/infrastructure/extensions.md` only (develop is 51 commits ahead: #5384, #5385, #5386 merged). |
| Gates at `8d51ab621d` (local, after merging develop @ that time) | Servers `npm run test`: 668 suites passed, 10752 passed / 5 skipped (the first run crashed with exit 139, segfault, no summary; the rerun passed). Servers build + format-check clean, `check:api-drift` 984/984. Clients typecheck exit 0, `i18n:audit:strict` exit 0, format-check clean, vitest 1012 files passed / 1 skipped, 11063 tests passed / 5 skipped. Integration (`run-it.sh ... 'slack\|deferred-tables\|tenantIsolation\|limiter\|rate-limiting\|policy\|model-lifecycle'`): 10 suites, 320/320, RLS off and on. Semgrep 1.178.0 baseline origin/develop: exit 0. |
| Other PRs | #5381, #5382 (A), #5383 (B), #5385 (C), #5384, #5386 MERGED. |
| Main checkout `~/verifywise` | `develop` @ `2a3ed8c341` (behind origin; not pulled). Tracked changes only the user's `.claude/scheduled_tasks.lock`, `.claude/settings.json` (leave). Untracked handover files and `docs/ext-audit-tools/` (never commit). |
| Local stack (root URL) | :5173 200, :8000 200, :3000 404, :8100 404 (alive). Not started by this session. |
| Scratch DB | `verifywise_it_ext_d`: migrated by the integration runs (incl. develop's migrations at `8d51ab621d`). `verifywise_it_ext_b`, `_c` unchanged (safe to drop). Dev DB not touched. |
| Website mirror `~/website/verifywise/content/user-guide/content/integrations/` | Uncommitted edits from PRs A–D (`extensions.ts`, `slack-integration.ts`, plus `api-access.ts`, `automations.ts` from others). Never commit there. |
| Semgrep venv | `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/eebaffb7-7224-41ac-8785-5521db209ba7/scratchpad/semgrep-venv` (pip `semgrep==1.178.0`; `semgrep --version` prints 1.156.0 — that is the CLI string, pip shows 1.178.0). Scratchpad may vanish → recreate with `pip install semgrep==1.178.0`. |
| Peer sessions | `ListAgents`: website-95, civicone-ef, verifywise-38, mp-1b, mp-1f — none started by this session, none in ext-d. |

## What is done
- `f99e665219` duplicate Slack posts: `ownConnectionsOnly`; deadline sweep org post once per row.
- Task 3: `79f86b4e1e` org-scoped Admin-only management API; `a4d6e42aef` client on extension routes; `9ff3ccc73e` (legacy removal, later reverted by `e6f02714b5`); `508c1e5d1e` isolation test defaults `ENCRYPTION_ALGORITHM`.
- Task 4: `6f52717190` technical docs; `3e2171b5b3`, `3a1c524c8a` user guide (repo + website mirror).
- /code-review high fixes: `6a2bbbb2fd` (org post only when no recipient already told), `3802e8a533` (policy due-soon loop; file later deleted by develop), `02b369a124` (`withOrganizationScope` in create/update/delete), `e6f02714b5` (legacy `/api/slackWebhooks` restored as gated alias), `0f9be8236b` (`delivery_scope` in toJSON), `88843b0f17` (dead model helpers), `d2ad3a528d` (unused client hook/repository deleted), `5b2bbdc50b` (MAX_POSTGRES_ID, shared enablement check), `2c030fe467` (migration comment).
- `fe6ecfda09` swagger/endpoints restored from develop + regenerated (no API-doc diff).
- `8d51ab621d` merge develop: policyDueSoon deleted (develop), worker = develop, ceiling 207, both registry entries, `policyReviewReminderSweep` scoped (own connections per recipient + one org post per reminder when reached > 0).
- PR #5387 opened (body in scratchpad `pr-d-body.md`). Memory + `.superpowers/sdd/ext-d/progress.md` updated.

## What is next
1. `cd ~/verifywise-ext-d && git fetch origin && git merge origin/develop` → resolve `docs/technical/infrastructure/extensions.md` (keep both sides' sections; #5385 added outbound/secrets text, this PR the Slack sections). Check whether #5385/#5384/#5386 changed anything Slack-related or calls `sendSlackNotification` (`git grep -n "sendSlackNotification(" origin/develop -- Servers`) — every call must pass `organizationId`.
2. Gates: `zsh ~/verifywise/docs/ext-audit-tools/gates.sh ~/verifywise-ext-d > <scratch>/gates-d.log`; integration via `run-it.sh` with and without `rls` (pattern above); Semgrep (command in previous handover). Push with `run_in_background`.
3. PR E (Slack setup) per the audit order: E-H4 OAuth return with `state` — the UI never POSTs the OAuth `code` at all (also broken on develop); E-M11; cleanup path for NULL-organization connections; optionally label legacy user-scope connections (`delivery_scope` is now in the API response). Then F, G, H (audit order in `docs/session-handover-2026-11-15-ext-audit.md`).

## Decisions already made — do not relitigate
- Duplicate posts: organization-wide connections get ONE post per event; user-scope connections get a post per own recipient (user rule "one notice, not one per item"). Deadline sweep org post only on the first run that tells anyone (no recipient already notified). Policy reminder sweep org post only when someone was reached (the stamp's condition).
- `/api/slackWebhooks` stays as a deprecated alias with the same gates (Servers/CLAUDE.md: legacy surface frozen, removal via ADR 0001 in a dedicated later PR). Client uses `/api/extensions/slack/oauth/workspaces`. Release notes must list the deprecation.
- All six Slack management routes are `extension.admin`: the only screen (Extensions → Slack settings) is Admin-only.
- NULL-organization connections stay invisible and unsending in PR D; cleanup belongs to PR E. Not deleted by the migration (previous decision).
- Policy due-soon file fix discarded in the merge: develop replaced that job (#5381).
- Enablement lookup per Slack send not cached (nightly jobs; acceptable).
- Earlier decisions (previous handovers) still stand.

## Traps and hard-won facts
- Integration env (CI and `run-it.sh`) has no `ENCRYPTION_ALGORITHM`; `tools/createSecureValue.ts` reads it at load. Any integration test that encrypts must default it (`aes-256-cbc`, what every deployment sets) at the top of the file.
- RLS "on" runs connect as the table owner, so they cannot catch missing `app.current_org` in explicit `sequelize.transaction()`s (`rls.middleware.ts` only injects the request transaction when none is passed). Codebase-wide gap; Slack uses `withOrganizationScope`.
- Regenerating swagger after deleting and restoring routes replaces documented operations with bare stubs. Fix: `git checkout origin/develop -- Servers/swagger.yaml docs/api-docs/src/config/endpoints.ts`, then `generate:swagger` + `generate:endpoints`.
- `Servers/CLAUDE.md` names `scripts/apiDeprecations.ts`; it doesn't exist.
- zsh: `cmd && VAR='x!' other` inline env assignments after `eval` failed ("command not found: SUPERADMIN_PASSWORD=..."). Use `run-it.sh` or a copied script (`run-it-full.sh` in scratchpad writes the full log).
- `run-it.sh` tails 40 lines; for failures use the full-log copy.
- Servers full unit run once segfaulted (exit 139) after `policyReviewReminderJobs.test.ts` touched pg after teardown; rerun passed. Clients full vitest exceeds 10 min (ran in background) and had load timeouts in an earlier run (4 unrelated tests, passed alone).
- An RLS-off integration run once had 2 failures that did not reproduce in two reruns; which tests was not captured.
- /code-review (high) on D: 10 findings, 9 real and fixed; the per-send enablement-query cost was judged acceptable. Subagent reports were accurate; one subagent first committed a non-building split and fixed it itself.

## Open items
1. **Blocking merge of #5387:** content conflict with develop in `docs/technical/infrastructure/extensions.md` (next action).
2. Not blocking: Slack connect from the UI is broken (OAuth `code` never sent) — pre-existing, PR E.
3. Not blocking: NULL-organization connections keep their encrypted tokens with no removal path — PR E.
4. Not blocking: `Servers/CLAUDE.md` stale `apiDeprecations.ts` reference; deprecation of `/api/slackWebhooks` must go in release notes.
5. Not blocking: `docs/user-guide-audit/settings/notifications.md` mentions the deleted `useSlackIntegrations` hook (historical audit note).
6. Not blocking: main checkout `~/verifywise` develop not pulled (behind origin).
7. Older items unchanged (previous handovers): dev DB org 5 leftover, #5140 LL144, What's new entries, intake fallback, unused i18n keys, audit artifact link gone.
