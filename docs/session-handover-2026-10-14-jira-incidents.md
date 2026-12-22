# Session handover — 2026-10-14 (Jira incidents extension)

## Status

Safe to stop. **Next action: invoke `superpowers:writing-plans` on the approved spec** `docs/superpowers/specs/2026-10-14-jira-incidents-design.md`, working in worktree `/Users/gorkemcetin/verifywise-jira-incidents` (branch `feature/jira-incidents`).

## Verified state (checked at handover)

| Item | Value |
|---|---|
| Work branch | `feature/jira-incidents` @ `7f2745d6d`, worktree `/Users/gorkemcetin/verifywise-jira-incidents`, 0 unpushed, no tracked changes |
| Commits on branch vs `origin/develop` | 2: `b569636af` (spec), `7f2745d6d` (self-review fixes). Docs only, no code |
| Gates | **Not run**: branch has no code changes yet. Nothing to gate |
| Spec status | **Approved by user** (including the retention change, see Decisions) |
| Plan | Not written |
| Main checkout `/Users/gorkemcetin/verifywise` | Branch `feat/ll144-self-service-module` @ `04b4bccd2`, **1 unpushed commit — belongs to another session (LL 144 bias module). Do not touch, push, or switch it.** |
| Old worktree `/Users/gorkemcetin/verifywise-mhr` | `feature/multiple-high-risk-roles` @ `57d472092`, 0 unpushed. PR **#4980 MERGED** 2026-10-15T00:11:57Z. Finished; removable on user say-so |
| Postgres | `postgresql@16` on :5432 accepting (restarted this session with `brew services start postgresql@16`); `postgresql@17` on :5433 accepting (started 12:16 by another session — leave it) |
| Dev DBs on :5432 | `verifywise` (shared; latest migration `20261014120200-rls-policies-bias-audit-tables.js` from the LL 144 session), `verifywise_mhr` (clone, latest `20261014063014-multiple-high-risk-roles.js`), `verifywise_mrm_test` (integration-test DB) |
| App servers | None running (:3000, :5173, :8000, :8100 all free) |

## What is done

- Jira incidents spec written and approved: `b569636af`, review fixes `7f2745d6d`.
- (Earlier in the session, separate work) Multiple high-risk roles: PR #4980 merged; ledger `verifywise-mhr/.superpowers/sdd/2026-10-14-multiple-high-risk-roles/progress.md`.
- Answered: top-20 changes since v2.6 (46 of 47 PRs shipped in v2.6.1, released 2026-10-14); LOC count (below).

## What is next

1. `cd /Users/gorkemcetin/verifywise-jira-incidents` (do not work in the main checkout).
2. Invoke `superpowers:writing-plans` with the spec path above. Save the plan to `docs/superpowers/plans/2026-10-14-jira-incidents.md`, commit and push on `feature/jira-incidents`.
3. During planning, confirm the two items the spec defers: exact Jira permission keys for `mypermissions` (spec §5.1) and that classic API tokens work against the site URL while scoped tokens need `api.atlassian.com/ex/jira/<cloudId>` (§5.1).
4. Show the plan to the user for review; they choose execution. Per user memory: **always subagent-driven** (`superpowers:subagent-driven-development`), don't ask which mode.
5. Worktree has no `node_modules` and no `Servers/.env` yet. Before running gates: symlink `node_modules` from the main checkout (as was done for `verifywise-mhr`) or `npm install`, and copy `Servers/.env` / `Servers/.env.test` from the main checkout.

## Decisions already made — do not relitigate

Full table in spec §13. Key ones:

- Cloud only, classic API token of a service account, admin-only settings. SaaS and self-hosted.
- **Hourly polling on the existing sync engine** (engine is hours-only, 1–168; no sub-hour change). "Sync now" for urgent.
- Inbound only: incidents start in Jira; VerifyWise never creates Jira issues.
- Import copies summary (first line of description), description (ADF → text), priority → severity. Required fields from admin defaults (use case, type, reporter). **No name-matching of other fields** (incidents have no custom fields).
- After import only status syncs, both ways; newest change wins; loser → log + conflict badge.
- **Admin status mapping both ways**, defaults from Jira status categories; Mitigated/Suspended/Emergency action default to "Don't change Jira". Severity mapping same pattern.
- **Own extension `jira-incidents` and own connection** (not shared with Jira Assets).
- No comments, attachments, backfill, webhooks, Data Center, scoped tokens in v1.
- Never delete an incident from a sync; no echo (handled by `last_*` status snapshot, no origin flag needed).
- Simulated Jira Cloud mock (`Servers/tests/mocks/jiraCloud/`) for integration tests and local manual runs; localhost URL override only in `NODE_ENV` development/test. **Customer's test run is the real-site check.**
- Self-review (user approved): project access checked before any link change; `deleted_in_jira` reversible; JQL cut-off in service account time zone; **sync activity log is an audit record following the existing audit period** (replaced a separate 90-day setting).

## Traps and hard-won facts

- **Main checkout belongs to another session** (LL 144). Work only in the worktree. Never `git stash` / `stash pop` — the stash list is shared across worktrees.
- **Auto mode's classifier blocks some actions**: subagent dispatches ("Auto-Mode Bypass", "Data Exfiltration") and DB migrations even on the clone ("Modify Shared Resources"). If a dispatch is denied, do not retry or work around it; ask the user to leave auto mode.
- **Sync engine is hours-only**: `extension_sync_settings.interval_hours` CHECK 1..168; tick every 5 min but due test is hourly (`Servers/extensions/sync-engine/sql.ts:112`).
- `createNewIncidentQuery` enqueues the `incident_added` automation **inside** the transaction (before commit) — the spec moves it after commit for all callers (§4.4).
- The high-severity incident response workflow is fired from the **controller**, not the query — an importer must trigger it itself.
- `recordEntityCreation` has no `changedBySystem` option (only updates do) — spec adds it.
- Jira Assets client is Assets-API-only (`api.atlassian.com/jsm/assets/...`) and has no 429/Retry-After handling; don't reuse it for issues.
- Jira Assets stores tokens with older CBC `createSecureValue`; the spec uses `encryption.utils.ts` (AES-256-GCM).
- Retention: new tables join `AUDIT_RECORD_TABLES` in `Servers/utils/dataRetention.utils.ts`; there is no generic "record kind" registry.
- Context notes from the code exploration (file:line facts for the plan): `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/522910dc-d217-41e5-badc-973ba106ea20/scratchpad/jira-incidents-context.md` (scratchpad; may be gone after the session — the spec carries the essentials).

## Open items

- **Not blocking — advisor file access (security, develop code, not started):** `Servers/advisor/functions/evidenceAiFunctions.ts` (commit `9e93f5d83`) reads any org file by id with only `organization_id`, no `canUserAccessFile` like `Servers/controllers/file.ctrl.ts:62`. Needs its own `fix/` branch when the user says go.
- **Not blocking — #4980 unverified items (now merged):** migration round trip on data with `eu_ai_act_classifications` rows, e2e `use-cases.spec.ts`, in-app check. Code reading shows the backfill is safe. Release note: CSV export header "Role" → "High-risk roles".
- **Not blocking — cleanup on user say-so:** remove `/Users/gorkemcetin/verifywise-mhr` worktree and its `.superpowers` workspace.
- **Not blocking — Jira Assets panel wording** is reused by the shared `ExtensionSyncPanel`; the plan must give jira-incidents its own `describeCompletedRun`.

## Reference numbers (answered this session)

- LOC on develop `30760186d` (cloc 2.08, tests and migrations separated): ~720k code lines (TypeScript 672k, Python 35k); tests 241k; migrations 19k; 1.73M raw tracked lines.
- Top 20 changes since v2.6: given in chat; 46 of 47 merged PRs are in v2.6.1; only #4980 is after it.
