# Session handover 2026-11-14: Risks + Policies audit done, decisions accepted, build PR A next

Supersedes `docs/session-handover-2026-11-14-ui-fixes.md` (everything in it is merged).

## Status

Safe to stop. No subagents or background commands from this session are running. Next action: build **PR A (tenant checks)** from the audit page, on a fresh branch off `origin/develop`.

## Verified state (checked at handover)

| Item | State |
|---|---|
| Main checkout `~/verifywise` | `develop` @ `5f2e6c36d` (83+ commits behind origin/develop; not pulled, by design). No tracked changes in Servers/Clients/shared. |
| Audit worktree `~/verifywise-audit-rp` | detached @ `8be0607fb`, tree clean, own `npm ci` in Servers + Clients. Behind origin/develop now (#5363 etc. merged after). |
| `~/verifywise-evals-palette` | `fix/evals-dashboard-palette-tokens` @ `38da0cab0`, 0 unpushed, clean. **PR #5363 MERGED** (21 pass, 2 skipping). Worktree can be removed. |
| PR #5346 (Inna) | MERGED (state reported by gh). #5363 superseded it. |
| PR #5349 (hono bump) | MERGED (`8be0607fb`). |
| Ports | :3000, :5173, :8000, :8100 all down (curl 000). Audit servers were stopped. |
| Dev DB | Baseline: orgs = 1 Acme Dev, 2 Meridian (demo). Acme: 4 risks, 2 policies. 0 audit leftovers (test users 7–10, org 3, risks 9–18, policies 5–9 all deleted). |
| Gates | No code changed in this audit, so none run. #5363's gates (before merge): typecheck 0, format clean, lint 0 errors, i18n 100%, EvalsDashboard vitest 21 files / 305 tests, Semgrep 1.178.0 0 findings. |

## What is done

- #5363 merged: #5346 merged onto develop + fixes (Arena dark-on-dark code text, always-visible edit pencil, opaque running overlay; review fixes flexShrink, theme-aware black, pencil colour). Commits `2e8bc5ee0`, `38da0cab0`.
- #5349 reviewed safe (MCP transport mirror-tested on hono 2.1.5 vs 2.1.8, identical); merged.
- Risks + Policies audit published: **https://claude.ai/artifact/DzZtdjgx9dzrGwiuG9Ynqb** (version 2, "Decisions revised"). Source: session scratchpad `4ca708b2…/scratchpad/rp-audit/index.html` (gone after the session; the published page is the source of truth, read it with the Artifact tool `action: read`).
- Findings: Risks 7H/12M/10L, Policies 4H/13M/18L; 22 reproduced live. Each finding has file:line evidence, a fix and a PR letter on the page.
- Memory: `~/.claude/projects/-Users-gorkemcetin-verifywise/memory/risks-policies-audit-2026-11-14.md`.

## What is next

1. Read the audit page (Artifact tool, `action: "read"`, url above). PR order on the page: **A** tenant checks → **B** policy save → **C** risk form/history → **D** one risk level → **E** archived risks/bulk → **F** one policy reminder sweep → **G** policy approval via approval workflows → **H** policy integrity/advisor → **I** copy/docs.
2. PR A: `git fetch origin develop` once, then a new worktree `~/verifywise-rp-tenant` on branch `fix/risks-policies-tenant-checks` off `origin/develop`, with its own `npm ci` (never symlink node_modules). Scope (IDs from the page):
   - R-H4: reject `risk_owner` / `risk_approval` not in `organization_members` for `req.organizationId` (create, update, bulk `set_owner` `risks.ctrl.ts:738-745`, import `riskImport.service.ts:237-243`). Validator `risks.validator.ts:73-76,157-160`.
   - R-M5: check `projects` / `frameworks` ids belong to the org before insert (`risk.utils.ts:598-652`; unused helpers `validateRiskProjectsQuery` / `validateRiskFrameworksQuery` at `:29-57`).
   - P-M3: check `assigned_reviewer_ids`, `policy_owner_id`, bulk `reviewerId`, `reviewer_ids` in requestReview (`policyManager.utils.ts:140-185, 319-347, 561-605`; `policy.ctrl.ts:391-411, 614-622`).
   - P-M4: policy folder ids + org filter on the folder join (`utils/policyFolder.utils.ts:21-26, 57-97`).
   - P-M12: allow-list create/update fields (`policy.ctrl.ts:97` spreads `req.body`; `is_demo` is injectable).
   - P-L15: link creation org/type checks + de-dup (`controllers/policy-linked-objects.ctrl.ts:144-180`).
   - R-L5: `authorize("risks.edit")` on `POST /riskHistory/snapshot` (`routes/riskHistory.route.ts:13`).
   - P-L14: guard `POST /ai-editor/command` (`routes/aiEditor.route.ts:7`) or remove the unused feature.
   - P-L5: gate folder actions in the UI on permission (`PolicyManager.tsx:751`).
   Add tenant-isolation tests (registry `Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts` if tables change).
3. Per standing orders: one build/test agent at a time (`--maxWorkers=2`), gates from package dirs, Semgrep 1.178.0 with `--baseline-commit origin/develop`, `/code-review` after each PR, then open the PR yourself (no test plan in body, no assignee), user merges.

## Decisions already made — do not relitigate

User 2026-11-14: "Go with your recommendations" on the page's v2 decisions:
1. **Risk level:** one shared "effective level" = `current_risk_level` if set, else `risk_level_autocalculated`, on server and client, everywhere (chip, sort, cards, filters, export, reports, trend snapshots, compliance score, proactive detection). Heat map keeps the inherent level and says so. Normalize "Very Low risk" / missing "No risk". Rationale: most summaries already use this rule.
2. **Policy approval via existing approval workflows** (seeded per-org "Policy Approval", like files/use cases): "Submit for approval"; final approval → Approved; rejection → Draft + comment; Approved/Published not hand-selectable; Publish only after approval; wire unused transition table in `policiesValidation.utils.ts`; Admin may approve directly only when no active policy workflow; retire `/policies/:id/review/*`; route advisor approve through it; new policies start Draft. Rationale: the compliance score counts Published.
3. **Risk register visibility:** apply `projectVisibilitySql` for non-Admins: org-level (unlinked) risks + risks linked to ≥1 visible use case; linking needs use-case access. Rationale: files/tasks/reports/RACI/AI apps already follow it.
4. **Policy reminders:** one sweep like training #5260 (once within 7 days, once overdue via the unused `policy_overdue` type, stamped columns cleared on date change), to owner + reviewers (fallback author), skip Archived/Deprecated; replaces email + Slack jobs; renewal workflow → owner; fix P-M13.
5. **Risk approval status:** Pending / Approved / Rejected / Not required (incident values), default Not required, approver optional; naming one sets Pending + notifies; only that approver or an Admin decides.

## Traps and hard-won facts

- **Dev DB shared schema is `verifywise`**, not `public` (`1HNeOiZeFu`, `a4ayc80OGd` are old tenant schemas). Use `set search_path=verifywise`.
- **No super admin on the dev DB** → `/api/super-admin/*` returns 403. The E2E factory's `seedAdmin` targets `.env.test` (test DB). For multi-role tests insert users + `organization_members` by SQL (reuse user 1's `password_hash`) and delete them after.
- **`Servers/.env` has a live RESEND_API_KEY**: never use invites to create test users. Local email sends fail ("Email ID is not set"), but notification rows are written.
- **Never point destructive cross-tenant probes at Meridian** (demo). Create a throwaway org and target that.
- The Playwright MCP browser was held by another session; drive `@playwright/test` (1.65) from a worktree's Clients via `createRequire` instead.
- `GET /api/policies/:id` returns `data` as an array; another org's id gives `200 []`, not 404 (P-L18). `GET /api/projectRisks/:id` for a missing id gives 204 (R-L9).
- Policy create API 500s without `tags` / with `tags: []` / unknown tag / without `next_review_date` (P-L6); the UI never sends those, so UI testing alone misses it.
- The headless date-picker test did not type into the MUI date field; P-M1 (policy date shift) is verified in code only.
- R-H5 crash reproduced, but its "crashes again on reload" part did not (the saved sort was reset).
- Code-agent reports were accurate wherever checked live. Their "UNVERIFIED" items are marked on the page.
- Another Claude session works in this repo (shared `.git`): fetch once, never stash.

## Open items

- PRs A–I not started. Blocking for the audit work, nothing else.
- Not verified live: P-M1 date picker, P-M7 task list, P-H2 automation 500, R-M10 export, R-H6 vendor likelihood, R-H3/R-M11 report contents, email delivery. Not blocking (code-verified).
- `~/verifywise-evals-palette` and `~/verifywise-audit-rp` worktrees can be removed (check no process runs from them). Not blocking.
- Main checkout is 83+ commits behind `origin/develop`; pulling needs the local catch-up (npm install, alembic in EvalServer + AIGateway). Not blocking.
- Next release "What's new": AI Detection items + CI threshold admin note (from the previous handover). Not blocking.
