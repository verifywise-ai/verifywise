# Session handover — 2026-11-15, Extensions audit (PRs A–H)

## Status
Safe to stop: no agent or background task is running. **Next action:** PR B Task 3 (docs) in `~/verifywise-ext-b`, then review, gates, push and PR. See "What is next".

## Verified state (checked at handover time)
| Item | State |
|---|---|
| Main checkout `~/verifywise` | `develop` at `2a3ed8c341` (#5379 merged). Tracked changes: only `.claude/scheduled_tasks.lock` and `.claude/settings.json` (the user's own, leave them). Untracked: `docs/ext-audit-tools/` (probe scripts + audit page source) and this file. |
| PR A `~/verifywise-ext-a`, `fix/model-lifecycle-permissions` | HEAD `ab5043739c`, 0 unpushed, tree clean. **#5382 OPEN**, CI: 31 pass, 2 skipping, 0 failing. |
| PR B `~/verifywise-ext-b`, `fix/jira-assets-access` | HEAD `54f6af0699`, 2 commits ahead of origin/develop, **not pushed**, no branch on origin, tree clean. |
| PR A gates (on `ab5043739c`) | Servers: build OK; format-check clean; i18n:audit:strict missing 0 / untranslated 2 (same 2 on develop); i18n:check-en OK; swagger + endpoints no diff; jest 654 suites, 10341 passed, 5 skipped. Clients: typecheck clean; i18n:audit:strict DE/FR/ES 6760/6760, 0 gaps; format-check clean; vitest 1014 files passed (1 skipped), 11085 tests passed. Integration `model-lifecycle.isolation` + `deferred-tables`: 7/7 RLS off, 7/7 RLS on. Semgrep 1.178.0 `--baseline-commit origin/develop`: exit 0, no output. |
| PR B gates | Only targeted ones so far: jest 5 suites / 351 (implementer); build and format-check OK; swagger/endpoints no diff. Integration `jira-assets-use-cases.isolation` + `deferred-tables`: 5/5 RLS off, 5/5 RLS on (run by the lead). **Not yet run:** full jest, Clients gates, Semgrep, /code-review. |
| Local stack | Started by this session, so it **stops when the session ends**. At check time: :5173 200, :8000 200; :3000 and :8100 answered 404 on `/` (a root URL; real endpoints not called). Restart with the `run-verifywise` skill if needed. |
| Dev DB | Baseline except: an empty org **id 5 "Ext Audit B"** row. The append-only `audit_ledger` holds 6 rows referencing it and refuses DELETE, so the org row can't go. Test users 15–20 and all other org-5 data are deleted. The #5380 migration `change_notice_releases` has run (rows present). |
| Scratch DBs | `verifywise_it_ext_a`, `verifywise_it_ext_b` (safe to drop or reuse). |

## What is done
- Extensions audit published: https://claude.ai/artifact/LjCtdyYYnuco929LyumaEr (6 H / 14 M / 10 L; source copy `docs/ext-audit-tools/index.html`).
- #5380 merged by the user; main checkout pulled to `2a3ed8c341`; backend restart ran migration `20261114195554`; worktree `~/verifywise-notice-new-users` removed.
- PR A #5382 (E-H1, E-H2, E-M14): `56702acb51` role checks; `3f8377d6b3` organization id guards + dataset guard + lifecycle isolation test; `118aec79b2` read-only UI; `ac9ae45006` docs (guide mirrored to the website, uncommitted there); `ab5043739c` review fixes.
- PR B (E-H3, E-M5): `45cda8c4f0` numeric Jira ids + Admin-only discovery; `54f6af0699` use-case visibility + isolation test.

## What is next
1. **PR B Task 3, docs**, plan at `~/verifywise-ext-b/.superpowers/sdd/ext-b/plan.md` "Task 3":
   - `docs/technical/infrastructure/extensions.md`, the jira-assets row in "Per-extension routes": schemas, object-types and objects are `extension.admin`; ids numeric only (400); use-case list and detail and custom-frameworks-progress follow use-case visibility (403).
   - The Jira Assets section of `shared/user-guide-content/content/integrations/extensions.ts`, if it covers who sees imported use cases. Mirror to `~/website/verifywise/content/user-guide/content/integrations/extensions.ts` by editing in place (it was identical to the repo file before PR A; PR A's version isn't on develop yet, so edit only the Jira Assets lines).
2. `/code-review high` on `~/verifywise-ext-b`, triaged. **Never while tests run there; it can reset the worktree.**
3. Gates: `docs/ext-audit-tools/gates.sh ~/verifywise-ext-b > log` (sequential, about 25 min). Then integration: `docs/ext-audit-tools/run-it.sh ~/verifywise-ext-b verifywise_it_ext_b 'jira-assets|deferred-tables'` with and without the `rls` 4th arg. Then Semgrep (command in memory `feedback_semgrep_before_push`; venv at the old scratchpad `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/b3de4a37-.../scratchpad/semgrep-venv/bin`, which may be gone, so recreate with `pip install semgrep==1.178.0`).
4. Push (`run_in_background`) and `gh pr create --base develop`: body is a summary only, no test plan, no AI mention, unassigned. Model it on #5382's body.
5. Then PR C onward, in the order from the audit page: **C** secrets/outbound (E-M1 strip `enablement.configuration`, require ENCRYPTION_KEY in prod, E-M2 per decision 2, E-M3, E-M6) → **D** Slack delivery (E-H5 central in `sendSlackNotification`, E-M4, E-L9; decision 1) → **E** Slack setup (E-H4, E-M11) → **F** settings/flows (E-H6, E-M7–M10, E-L1, E-L5, E-L8; decision 4) → **G** hygiene/isolation (E-L2–L4) → **H** copy/i18n/design/docs (E-M12, E-M13, E-L6, E-L7, E-L10). For each: new worktree `~/verifywise-ext-<x>` off origin/develop, own `npm ci` in Servers and Clients, plan + `progress.md` in `.superpowers/sdd/ext-<x>/`, one implementer agent at a time.

## Decisions already made — do not relitigate
- **All 4 audit decisions accepted by the user (2026-11-15) as recommended:**
  1. Slack connections belong to the organization. Existing connections keep sending only what they send today until an Admin saves routing again (quiet start).
  2. Outbound: private ranges allowed by default; always block loopback, link-local and metadata after DNS resolution; no redirects; status code only, no body echo; an env flag blocks private ranges on hosted deployments.
  3. No Admin override on lifecycle approvals; only the named approver decides.
  4. Confirm before disabling an extension, naming what stops.
- Extensions → Integrations rename belongs to the phase 4 plan, not these PRs; keep the current name in copy.
- PR A skipped review findings, by reasoning: the bulk-upload 400 shape stays (legacy contract); two primary-key lookups per lifecycle item request are acceptable; per-item `useCan` is acceptable.
- PR A: the organization 404 runs before the role 403 (reveals nothing). `/object-types/:id/attributes` stays open in PR B because `JiraUseCaseSettings` (use-case Jira tab) calls it for non-admins.
- Standing user rules: open PRs yourself after /code-review + gates + Semgrep; never merge; nothing that never fired may start firing after a fix; a bulk action sends one notice, not one per item; a deploy must not send a burst.

## Traps and hard-won facts
- **`npx jest` without `--testPathIgnorePatterns=/tests/integration/` wipes the dev DB.** The unit run is in `gates.sh`.
- Integration tests: always via `run-it.sh` (`npm run test:integration` with the scratch `DB_NAME`; the guard refuses the dev DB name). The first run on a new scratch DB migrates it (about 45 s).
- Dev DB: a deferred trigger `check_orphan_user_has_superadmin` rejects a user inserted without `organization_members` **in the same transaction**. `audit_ledger` is append-only. `Servers/.env` has a real Resend key, so never use invites; make test users with SQL reusing user 1's `password_hash`.
- `extension_enablements` JSON: `GET /api/extensions[/:key]` returns `enablement.configuration` with encrypted secrets to every role (E-M1, PR C).
- The re-enable bug (E-M8) is server-side too: `POST /enable` with no configuration fails "Field 'tracking_server_url' is required".
- Prettier: `shared/user-guide-content/**` is not covered by either package's `format-check`, and `extensions.ts` was already unformatted on develop; don't reformat it in a feature PR.
- Servers `i18n:audit:strict` reports 2 untranslated keys on develop too; not caused by these PRs.
- `/code-review` was accurate on PR A (9 findings, 6 real). Subagent reports were accurate; the lead still re-ran integration tests itself, because the implementers are told not to.
- Semgrep: confirm `semgrep --version` prints 1.178.0 (an older global copy is on PATH), and capture semgrep's own exit code, not a piped `tail`'s.
- The scratchpad of this session goes away; runners and probe scripts are copied to `docs/ext-audit-tools/` (untracked, never commit). `q.sh` there runs SQL on the dev DB using `Servers/.env` creds.

## Open items
- PR A #5382: waiting for the user to merge (CI green). After it merges and before PR H, the guide's Model Lifecycle text is on develop. Not blocking.
- Dev DB org 5 "Ext Audit B" leftover (can't delete; harmless, no members). Not blocking.
- Raised during the PR B build: a non-numeric `selected_object_type_id` saved via `POST /config` is still accepted at save time (sync then fails with 400). Real ids are numeric. Candidate for PR G (E-L3 validation on save). Not blocking.
- `jira_assets_use_cases` is not in `tenantIsolation.registry.ts` (the coverage guard only checks registry → file). Register in PR G (E-L4). Not blocking.
- The risks/policies session (verifywise-38) was told PR D will add an organization argument to `sendSlackNotification`, which its #5381 sweep calls. Coordinate if #5381 is still open when PR D is built.
- Older open items unchanged: #5140 LL144 findings, What's new entry, intake keyword fallback, unused i18n keys after group-by removal.
