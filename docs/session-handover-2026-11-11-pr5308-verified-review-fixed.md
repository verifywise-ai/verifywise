# Session handover: 2026-11-11 (morning), PR #5308 verified + review fixed; backend i18n PR prepared

Supersedes `docs/session-handover-2026-11-11-pr5308-fixes-and-features.md` (its Decisions still hold; repeated below where relevant).

**Status:** Safe to stop. Nothing is pushed. Next action: push `feature/vw-cq-one-fix-to-all` from `~/verifywise-pr5308` (`git push`, in background), then update the PR #5308 body. Second track: `/code-review` was done on `fix/backend-i18n-key-refresh`; user must decide its scope (see Open items) before push + PR.

## Verified state (checked at end of session)

| Item | Value |
|---|---|
| PR worktree | `~/verifywise-pr5308`, branch `feature/vw-cq-one-fix-to-all`, HEAD `fd285a14e`, tree clean |
| Unpushed (PR) | 77 commits vs `origin/feature/vw-cq-one-fix-to-all` (still `1be8b2981` on GitHub, CONFLICTING there until pushed) |
| Clients gates @ fd285a14e | `npm run typecheck` 0 errors; `format-check` clean; `i18n:audit:strict` DE/FR/ES 6740/6740, 0 gaps |
| Servers gates @ fd285a14e | `npx tsc --noEmit` 0 errors; `format-check` clean; `check:api-drift` no drift |
| Full suites | Servers `npm run test`: 595 suites, 9434 passed / 5 skipped (run by backend fix agent with all final edits in tree). Clients full `npx vitest run` last at `2eca20362`-era: 9922 passed + the 8 failures since fixed (4 load-timeouts, 4 stale tests); **NOT rerun after the last 9 commits** (agent ran 44 files / 401 tests on Groups, Framework, PolicyDashboard; I ran Roles/hooks 120 files / 751) |
| Integration (scratch DB `verifywise_it_pr5308`) | tenant-isolation 50 suites / 268 tests pass with RLS on AND off; `auditTenantIsolationCoverage.ts` → `"status": "ok"`. Run at `3dc1a1b82`-era, **before** the review-fix commits (those touch groups/policy templates/framework-import). Scratch DB still exists. |
| Browser check | DONE on this branch (before review fixes): roles create/rename/collision/delete, groups create/edit keeps members/attach to use case, policy template duplicate/edit/save/delete, framework import → attach → assess (status, owner) → re-import (2 added, 2 retired) → delete blocked 409. Not redone after review fixes. |
| i18n worktree | `~/verifywise-i18n-backend`, branch `fix/backend-i18n-key-refresh`, HEAD `d5a449f2e`, clean, 1 commit on origin/develop @ 60a74d745, **not on remote** |
| Dev DB | Backup taken first: `docs/verifywise-dev-pre-pr5308-2026-11-11.dump` (25M). Now migrated to `20261111094001` (6 PR migrations). Contains test data: role "Model validator", group "Validation team" attached to UC-49 (project 8), imported framework "Browser check policy" attached to UC-49 with 2.1 In progress + owner on 1.1, framework-import extension ENABLED for org 1. Demo data intact (8 projects). |
| Processes | backend :3000 (pid 88796, from `~/verifywise-pr5308/Servers`, `npm run watch`) and Vite :5173 (pid 3050, worktree Clients) — started by this session as background tasks; they will likely be reaped when the session ends. Worktree has gitignored `Servers/.env` + `Clients/.env` copied from main checkout. |
| Subagents | none running |

## What is done (this session, all on `feature/vw-cq-one-fix-to-all`)

- `abf75898d` fix(roles): Roles tab infinite render loop when no role selected (froze Settings for orgs with no custom roles; pre-existing in Muhammad's code)
- `9152e452a` fix(roles): rename collision/reserved name → 400 (was 500); roll back unmatched update
- `d3a694c2c` i18n for roles + imported strings; reworded modal text to drop apostrophe
- `fc7ef9ac5` swagger/endpoints regen (972/972)
- `22897ee2d` prettier; `a0a31623d` stale tests (role.repository call shape, modal wording)
- `233224c3f` fix(policy-templates): delete returned 404 after deleting (QueryTypes.DELETE returns rows directly; unit mock hid it; caught by isolation matrix)
- `4ad376e99` fix(roles): sentence-case toggles, 30px Allow/Deny, no 404 refetch after delete
- `8cd6451c1` fix(framework-import): ProjectModel.toJSON whitelist dropped `imported_frameworks` → attached frameworks never showed (core feature was broken); catalog/modal copy; duplicate toast
- `[WIP]` subjects removed via filter-branch (`548cec5a6` imported assessment, `744063334` roles CRUD)
- `/code-review` (high) on branch → 10 findings, all verified real; fixed: `6ed0e27ef` unique violation → 409 + migration copy, `4e8b24654` groups 400 on bad id + single query, `4c3454668` policy template description validation, `e57305dcf` group create retry + delete error visible, `a0a867d12` real Excel row numbers, `c28b51fc3` import controls gated on `ext.frameworkImport.edit`, `fd285a14e` templates gated on `policyTemplate.edit`. Finding 9 (34px groups picker) deliberately left: members picker above is also 34px (pre-existing).
- Backend i18n (separate branch): `d5a449f2e` en.json 1021→1242 keys, 246 de + 246 fr added, 26 dead keys removed (verified 0 call sites). Merged, not raw extract (raw extract drops 103 live keys).

## What is next

1. Optional but recommended before push: `cd ~/verifywise-pr5308/Clients && npx vitest run` (full; ~10 min; run on a stable tree) and integration rerun: `cd ~/verifywise-pr5308/Servers && zsh <scratch>/it-env.sh on npm run test:integration -- --testPathPatterns=tenant-isolation` — the env wrapper was in this session's scratchpad (gone); recreate from memory `local-integration-tests-scratch-db.md` with `DB_NAME=verifywise_it_pr5308`.
2. Push: `cd ~/verifywise-pr5308 && git push` (background). Same-repo branch, pushable. Then update PR body: `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/5308 -F body=@file` (no test plan section, no AI mention, no assignee).
3. User guide (blocks "done" per memory): pages for groups, custom roles, policy templates, framework import + assessment in `shared/user-guide-content/`, mirrored to `~/website/verifywise/content/user-guide/` (never commit website).
4. i18n PR: get the user's scope decision (Open items), then `cd ~/verifywise-i18n-backend && git push -u origin fix/backend-i18n-key-refresh` and `gh pr create` — **user explicitly asked for this separate small PR ("do separate small PR")**, so opening it is authorized once reviewed.
5. Optional dev-DB tidy: dev rows from the browser check (above) can stay or be removed; the extension row in dev still has the OLD catalog copy (migration text changed after it ran).
6. Cleanup when convenient: drop scratch DB `verifywise_it_pr5308`; worktrees `~/verifywise-setup-error`, `~/verifywise-pr5310` (#5311 is MERGED into develop), `~/verifywise-custom-roles` (obsolete); local refs `pr-5310`, `pr-5308`; screenshots/xlsx in `~/verifywise/.playwright-mcp/` (untracked).

## Decisions already made (do not relitigate)

- Keep Roles tab; must support create/rename/delete (user). Imported frameworks must be attachable + assessable (user). I fix #5308 on Muhammad's branch (user).
- Imported frameworks live in own org-scoped tables, never `frameworks`/`projects_frameworks` (TRUNCATE organizations CASCADE would wipe the bundled catalog).
- Router at `/api/v1/framework-import`; migrations renamed `20261111*` (never deployed, so editing their copy is fine).
- Backend i18n goes in a separate small PR (user, 2026-11-11). Don't include it in #5308; `Servers/locales/en.json` was reverted on #5308.
- i18n refresh merges extract output into en.json instead of replacing (raw extract deletes 103 live keys).
- Groups picker stays 34px to match the pre-existing members picker.

## Traps and hard-won facts

- `const { data = [] } = useQuery(...)` + `useEffect([data])` that sets state = infinite loop when the query is disabled. Use a module-level empty constant.
- `sequelize.query(..., { type: QueryTypes.DELETE })` with RETURNING resolves to the rows array itself, not `[rows, meta]`. Unit tests mocking `[[row], 1]` hide this.
- Sequelize UniqueConstraintError: Postgres code is on `.original`/`.parent`, not `.code`.
- `ProjectModel.toJSON` whitelists keys: anything added to `project.dataValues` must also be added there or it silently vanishes from the API.
- Clients i18n audit truncates strings at apostrophes and does not extract multi-line JSX text; such strings show as covered/absent incorrectly. Avoid apostrophes in new UI strings.
- Servers `i18n:audit:strict` only checks de/fr against en.json, never en.json against code; and `i18n:extract` is lossy both ways. Don't commit raw extract output.
- Playwright MCP can only write under `~/verifywise` (used `.playwright-mcp/`); cold Vite lazy routes take 15-30s on first load (screenshots mid-load looked like data loss — it was not). A loose `getByRole('button', {name: /^Delete/})` hit the sidebar "Delete demo data" — always scope selectors.
- Framework import UI is gated on the `framework-import` extension being enabled per org (Extensions page).
- Agent prompts get rewritten by the context-mode hook; first Agent call in auto mode is rejected; reissuing the hook's exact input works. Two agents editing different hunks of one file worked by staging only their own hunks.
- Backend root `/` returns 404 on this branch (not 400) — health check by an API route instead.

## Open items

| Item | Blocking? |
|---|---|
| Full Clients vitest + integration not rerun after the 7 review-fix commits | Recommended before push (not strictly blocking: targeted suites + full Servers pass) |
| i18n PR scope: review found ~58 new keys sit on bare `STATUS_CODE["..."]` literals and 7 on template-literal email subjects, so their de/fr never reach users; extractor still lossy; CI has no en.json-vs-code check; developer guide `shared/user-guide-content/content/developers/automations-api.ts:44` documents a removed message; `{score} ({band})` identity key. **User decides**: ship as data-only PR (safe, partial) or widen to wrap call sites / fix extractor / add CI check. Review details in this session's transcript; helper script was in scratchpad (gone). | Blocks i18n PR |
| User guide pages for groups, roles, policy templates, framework import | Blocks "done" (memory rule) |
| PR #5308 body describes old state | After push |
| Security/product question (from earlier): imported impl PATCH/risks skip pending-approval check — parity with bundled frameworks | No |
| Training emails never sent for real (deferred by user) | No |
