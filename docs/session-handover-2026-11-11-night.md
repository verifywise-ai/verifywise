# Session handover: 2026-11-11 (night), #5319 merged, #5318 open

Supersedes `docs/session-handover-2026-11-11-pr5308-merged.md`.

## Status

Safe to stop. Nothing of this session is running. **Next action:** watch PR #5318's CI. When it is green and the user merges it, commit and push the website file `content/user-guide/content/developers/automations-api.ts`.

## Verified state (checked at end of session)

| Item | Value |
|---|---|
| develop | `2155ea0d7` (#5319 merged 2026-11-11 20:36 UTC). Develop E2E was green on `b69df0e3a` (run 43075491684, 5/5 shards) before #5319. No develop E2E run since #5319. |
| PR #5319 (custom roles → permission keys, Fixes #5314) | MERGED `2155ea0d7` |
| PR #5318 (backend i18n, Fixes #5313) | OPEN, head `30fc36430`, branch `fix/backend-i18n-call-sites`, 0 unpushed, tree clean. CI at handover: 5 success, 1 skipped, 14 queued, 7 in progress (E2E, ESLint, ZAP, secrets, Helm). The counts were the same as at a check about 20 min earlier, so CI may be stuck in the runner queue. Not verified green. mergeable=UNKNOWN. |
| #5318 local gates (agent's run, `Servers`) | build exit 0; format-check clean; `npm run test` 596/596 suites, 9441 passed, 5 skipped; `i18n:audit:strict` 1385 keys, de/fr 0 missing, 0 stale, 2 untranslated (`{score} ({band})`, `pong`); `i18n:check-en` OK; `test:i18n-scripts` 5/5; `i18n:extract --dry-run` 0 added, 0 removed. **I reran check-en, audit:strict and test:i18n-scripts myself: same numbers.** |
| #5319 local gates (agent's run, before merge) | Servers: build, format-check pass; test 598/598 suites, 9514 passed, 5 skipped; swagger/endpoints regenerated with zero diff; check:api-drift 972/972. Clients: typecheck, i18n:audit:strict (DE/FR/ES 100%), format-check, build pass; vitest 956 files, 10047 passed, 5 skipped. Integration and E2E NOT run locally. |
| Main checkout `~/verifywise` | branch `feat/ll144-self-service-module` @ `78ed2e1ec` (unrelated LL144 work). Tracked changes are only `.claude/scheduled_tasks.lock` and `.claude/settings.json`, which predate this session. |
| Worktree for #5318 | `~/verifywise-i18n-call-sites` (keep until #5318 merges) |
| Dev DB `verifywise` | All 7 `20261111*` migrations recorded. `20261111120001` was applied by hand via psql (its exact INSERT plus the SequelizeMeta row) because the main checkout's branch lacks the file. It inserted 0 rows: the only custom role, "Model validator" (org 1, id 5), holds no `*.edit` key. Browser-check rows from earlier sessions are kept on purpose (user: leave it). |
| Ports 3000 / 5173 / 8000 / 8100 | Nothing listening |
| Website `~/website/verifywise` (remote `github`) | `main` = `github/main`. Pushed: `fa175b74` (guide for #5308) and `b447f8ff` (roles page for #5319). Uncommitted: `content/user-guide/content/developers/automations-api.ts` (from #5318; publish after merge). A separate session `website-1e` was busy in that repo at handover. Stage only that one file. |
| Subagents / background tasks | None running |

## What is done

- Develop E2E rerun after the Ubuntu mirror outage: green on `b69df0e3a`
- PR #5315 (team table Created at / Last logged in) reviewed: good to merge (user's call to merge)
- Issues #5260 and #5262 assessed: neither ready to close (see Open items)
- Cleanup: worktrees pr5308, i18n-backend, setup-error, pr5310 and custom-roles-gating removed; scratch DB `verifywise_it_pr5308` dropped; local refs pr-5308, pr-5310, pr-5315 deleted; `~/verifywise/.playwright-mcp` deleted (user ran it)
- Website guide for #5308 committed and pushed: `fa175b74`
- #5313 and #5314 assigned to gorkem-bwl
- #5314 → PR #5319: commits `4ba55245f`, `85cdc4c2b`, `5c0b6e6f1`, then review fixes `cbef2d5ec`, `c34481a66`, `2c81c0d09`. `/code-review` medium: 8 findings, all fixed. Merged `2155ea0d7`.
- #5313 → PR #5318: commits `832f72a7c`, `312e8f00c`, `42f5ed882`, `39f10f430`, then review fixes `193a37845`, `2b41474fe`, `30fc36430`. `/code-review` medium: 10 findings; 9 fixed, AI Gateway subject reverted (follow-up).
- Website roles page for #5319 committed and pushed: `b447f8ff`
- Dev DB: migration `20261111120001` applied
- Memory `MEMORY.md` top entry updated (release prep list, #5318 to-do)

## What is next

1. **PR #5318:** `gh pr checks 5318 --repo verifywise-ai/verifywise`. If checks stay queued, rerun with `gh run rerun <id> --repo verifywise-ai/verifywise`. Fix any real failure in `~/verifywise-i18n-call-sites`. Merging is the user's call.
2. **After #5318 merges:**
   - In `~/website/verifywise`: `git add content/user-guide/content/developers/automations-api.ts`, commit, then `git push github main`.
   - Remove the `~/verifywise-i18n-call-sites` worktree (check `lsof -a -d cwd +D <path>` first).
   - Optionally rerun develop E2E: `gh workflow run e2e-tests.yml --repo verifywise-ai/verifywise --ref develop`.
3. **Next release (none planned soon, per the user):**
   - Use the `verifywise-release` skill. Target DBs need the 7 `20261111*` migrations.
   - Write a What's new entry in `Clients/src/presentation/components/UserGuide/WhatsNewSection.tsx`, title translated to de/fr/es, covering #5306 (training assignments), #5308 (groups, custom roles, framework import, org policy templates), #5311 (setup modal error), #5319 (screens follow custom-role permissions) and #5318 if merged.
   - #5319 behaviour change to state in that entry: Reviewer and Auditor lose API-only access to post-market monitoring config and question writes and to `POST /ai-incident-managements`.

## Decisions already made — do not relitigate

- **No release soon** (user, 2026-11-11). What's new entry deferred to release time.
- **Website guide publishes before release.** The user said "Push now" for the #5308 guide. Committing and pushing website guide files for merged PRs is authorized; the user asked for it explicitly.
- **Dev DB browser-check rows stay** (user: "Leave it").
- **#5314 scope:**
  - Role-name gates stay where the server also checks the role name: Team/updateUserById, Features, MCP, LLM Evals keys, AI Trust Index settings, intake routing, evidence folders, file downloads, demo data, "All tasks".
  - Four keys stay screen-only, labelled as such in the Roles screen: `framework.edit`, `framework.audit`, `useCase.members`, `evals.edit`. Enforcing them would lock out flows built-in roles use today: Auditor audit fields, and Editors changing members via the project form.
- **#5313 subject translation:** subjects translated, bodies stay English. The risk-deadline subject test was changed from "stays English" to "translated", accepted because the issue asks for it.
- **AI Gateway config-change subject reverted to English.** Composing translated nouns and participles breaks French and German agreement, so it needs one key per entity and action pair. Follow-up.

## Traps and hard-won facts

- **Pure super admin:** a SuperAdmin with no organization got 403 from every `authorize(key)`, because the SuperAdmin row was deleted from `roles` (migration 20260813133028). That broke `auditLedger.super`, `invitation.super` and `user.deleteSuper` on develop before #5319. #5319 fixes it in `requestHasPermission` (`Servers/utils/rolePermissions.utils.ts`). It is safe because `isSuperAdmin` is set only after `isUserSuperAdmin()` checks the `super_admins` table (`auth.middleware.ts` ~196).
- **Where permissions live:** built-in role permissions come from code (`legacyRoles` / `BUILTIN_ROLE_PERMISSIONS` in `Servers/config/rolePermissions.config.ts`), not seeded rows. New keys for built-in roles need no migration; custom roles need `role_permissions` rows (missing row = deny).
- **Middleware order:** `csrfProtection` used to run before `i18nMiddleware`, so `req.t` was undefined there. #5318 reorders them in `app.ts`.
- **Translation call style:** `translateRequest` remains for the intake controllers. Everything else uses `req.t!`.
- **New checks in #5318:** `npm run i18n:check-en` is CI-enforced. `-- --report` lists 27 untranslated email subjects and 30 in-app titles; these are report-only.
- **Scanner tests:** they live in `Servers/scripts/node-tests/` and run with `npm run test:i18n-scripts`. Jest picks up anything in `scripts/__tests__`, so don't put them there.
- **Permission prompts:** compound shell commands (`cd && ...`, loops, chained `rm`) were denied by the permission system. Plain single commands went through. `rm -rf .playwright-mcp` was denied even alone; the user ran it with `!`.
- **Agent tool:** a hook rewrites Agent prompts, so the first auto-mode call returns "no verdict". Reissuing the exact rewritten input works.
- **Safety classifier timeout:** it timed out during the #5314 agent's run. I verified that agent's work by hand (branch clean and pushed, migration SQL, super admin path, main checkout untouched) before opening the PR.
- **Dev DB migrations:** the main checkout is on LL144, which lacks develop's newest migrations. Applying a develop migration to the dev DB means running its SQL by hand or using a develop-based checkout. Never use the sequelize CLI from a worktree aimed at a test DB.
- **`gh pr create` warning:** run from `~/verifywise`, it prints "143 uncommitted changes". That refers to the main checkout's untracked files, not the PR branch.

## Open items

| Item | Blocking? |
|---|---|
| #5318 CI not finished; checks appeared stuck in queue at handover | Blocks merging #5318 |
| Website `automations-api.ts` uncommitted (waits for #5318) | No |
| #5260 (training assignments) still open: assigning to groups, AI app `required_training_id` picker, advisor "who is overdue" tool. Auto-complete was skipped on purpose; the issue text should be updated. | No |
| #5262 (intake → custom fields) not started | No |
| #5315 (team table columns) reviewed good-to-merge, not merged by this session. Nits: `last_login` is per user, not per org; relative dates are English-only. | No |
| #5319 follow-ups: server role-name checks still allowlisted (shadowAi 17, shadowAiApiKey 8, advisor, aiGatewaySettings, aiTrustIndex, featureSettings, fileManager inner list, intakeForm, lifecycle, user, virtualFolder, mcp.route); role-name checks in server utils (task.utils, projectVisibility, reporting) not scanned; Shadow AI and AI Gateway client screens not audited; swagger "Requires role" notes stale for the converted routes | No |
| #5318 follow-ups: 27 email subjects and 30 in-app titles still English; AI Gateway subject; email bodies English; de/fr for new keys not reviewed by a native speaker | No |
| Earlier, still open: imported framework impl PATCH/risks skip the pending-approval check (product call); real training/owner emails never sent locally (no `EMAIL_ID`, `RESEND_API_KEY=dummy`) | No |
| No develop E2E run since #5319 merged | No |
