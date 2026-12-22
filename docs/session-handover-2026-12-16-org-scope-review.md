# Handover 2026-12-16 (evening): organization scope review, follow-ups, Advisor progress tool

Supersedes `docs/session-handover-2026-12-16-org-scope-check.md` (the morning one).

## Status
Safe to stop. Single next action: when the user merges PR #5771, nothing else is due; the only open item needing work is a user decision (public SSO org names, below).

## Verified state (checked at handover time)
| Item | Value |
|---|---|
| Main checkout | `~/verifywise` on `develop` at 6fdb0f1294 (behind origin; not pulled this session). Uncommitted there, not mine: `D .claude/scheduled_tasks.lock`, `M .claude/settings.json`, many untracked docs. Leave them. |
| My worktrees | none (orgcheck, orgfix, orgfix2, advprog all removed after their PRs) |
| PRs | #5766, #5767, #5768, #5769, #5770 MERGED. #5771 OPEN, MERGEABLE CLEAN, 23 checks pass incl. `Tenant Isolation Integration Tests (regression-suites)` |
| Subagents / background commands | none running (ListAgents shows only peer sessions) |
| Local app | :3000 /health/live 200, :5173 200, :8000 200, :8100 200 (old background shells, not started by this session) |
| Dev DB `verifywise` | only read this session (SELECTs, information_schema). Not mutated. It has NOT run the #5766 drop-subscriptions migration yet (main checkout is behind). |
| Scratch DB | `verifywise_it_advprog` (mine, safe to drop). Other `verifywise_it_*` DBs belong to other sessions. |
| Website | `~/website/verifywise` main at 7d02db53, pushed to `github`, deployed with `vercel --prod` from a clean worktree; live page https://verifywise.ai/user-guide/settings/single-sign-on contains the new sentence (curl-verified). |

## What is done
- #5768 org-scope CI check MERGED; follow-up commit added `intake_forms_alignment_backup` to `orgScopedTables.json` (CI `--verify-tables` caught local-DB drift).
- Baseline review of all 160 entries (verdicts: scratchpad, gone after reboot; summary below).
- #5769 MERGED: Advisor `get_project_compliance_progress` assessment count scoped; `fetch_roles` / `fetch_users` / `get_user_detail` use `getAllRolesForOrganizationQuery`.
- #5770 MERGED: SSO login picker lists only orgs with SSO on; `check-status` answers a turned-off config like none (`hasConfig:false`); 34 unused model statics removed (incl. AssessmentModel's 3); 5 orphaned server i18n keys removed (en/de/fr); baseline regenerated to 129 findings / 127 entries; `subscriptions` + `subscription_history` removed from the table list.
- Website guide mirror of #5770's single-sign-on.ts: 7d02db53, deployed.
- #5771 OPEN: `get_project_compliance_progress` fixed (it read legacy `controls`, failed on every call). `frameworkProgress` moved from `mcp/tools/compliance.ts` to `Servers/utils/frameworkProgress.utils.ts`, used by MCP `get_compliance_posture` and the Advisor tool. Bundled frameworks now report `items` via `getFrameworkDashboardQuery` (MCP behaviour change); a failing bundled count gives that framework a note instead of failing the report. `advisorUseCaseScope.test.ts` added to CI regression suites. No guide change.

## What is next
1. Nothing to do on #5771 until the user merges it (user merges; never merge PRs).
2. If the user wants the remaining SSO leak closed: design the email-domain organization lookup for the login page (see Open items). Not started.

## Decisions already made (do not relitigate)
- SSO picker: quick fix only (SSO-enabled orgs listed); proper fix = email-domain org lookup, separate PR (user said yes 2026-12-16).
- Unused model statics: delete, don't annotate with `// org-scope:` (user said yes).
- Baseline entries that are safe but filtered inside interpolated fragments stay in the baseline; no `// org-scope:` comments were added for them.
- Private use case access in Advisor tools is enforced centrally by `useCaseRefusalForTool` in `advisor/toolBridge.ts:208` (params `project_id`/`projectId`/`use_case_id`); individual tools need not re-check.
- Full RLS enforcement is a separate project after this release (user, earlier).
- Never put vulnerability details in public PR text.

## Traps and hard-won facts
- `/code-review` was wrong once: it said `get_project_compliance_progress` skips private use case checks; the bridge checks them. It was right that the tool crashed and (second pass) that ISO/NIST/org frameworks read 0.
- My memory said a use case carries only EU AI Act + bundled frameworks. The organizational project carries ISO 42001/27001, NIST AI RMF, EU AI Act (organization, id 29) and bundled ones, and Advisor tools accept its id.
- Unit tests with mocked `sequelize.query` hid the `controls` crash; only a real DB showed it. Run a read-only check against the dev DB or the integration suite.
- ts-node refuses scripts outside the project tsconfig (TS5107/5109); put a temp script under the worktree's `Servers/scripts/`, end it with `process.exit(0)` (Advisor imports keep the process alive), run with `timeout`, delete it.
- Fresh worktree: plain `tsc` fails on missing `tools/design-tokens/palette` until `npm run build` (prebuild generates it).
- The `i18n en.json check` CI step fails on unused server message keys; deleting code can orphan keys.
- `--verify-tables` in CI compares against a freshly migrated DB; the local dev DB can drift (it lacked `intake_forms_alignment_backup`).
- zsh: quote `--include='*.ts'`; don't put a command with args in a variable (use a function); `${=VAR}` to word-split.
- Model specs (`domain.layer/tests/*.model.spec.ts`) test local copies (`TestVendorModel` etc.), not the real models.
- The Semgrep venv must be first on PATH; `semgrep --version` must print 1.178.0 (a global 1.156 exists). Venv lived in this session's scratchpad.

## Open items
- **Public SSO org names (not blocking, user decision):** `GET /api/ssoConfig/orgs` is unauthenticated when SSO is on and lists id + name of every org with SSO enabled. Proper fix: login page finds the org from the typed email's domain (needs per-org verified domains, conflict rule). Distinct from the approved OIDC "allowed email domains" follow-up.
- Minor existence oracles (not blocking, not fixed): role update/delete and governance scenario GET answer 404 vs 403 for other orgs' ids; GitHub webhook replies reveal whether a repo is registered by any tenant; `check-status` without `organizationId` returns the first SSO org's public sign-in ids (by design).
- `user_preferences` INSERTs leave `organization_id` null (per-user table, harmless).
- Scratch DB `verifywise_it_advprog` can be dropped.
