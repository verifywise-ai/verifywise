# Session handover: 2026-11-11 (late), PR #5308 review fixes + two missing features

Supersedes `docs/session-handover-2026-11-11-onboarding-5310-5311-review-5308.md` (its Decisions/Traps still hold).

**Status:** Safe to stop; nothing running. All work is committed locally in `~/verifywise-pr5308`, **NOT pushed**. Next action: finish the WIP checks below (tests, i18n, regen, integration on scratch DB, /code-review), then push to Muhammad's branch.

## Verified state

| Item | Value |
|---|---|
| Worktree | `~/verifywise-pr5308`, branch `feature/vw-cq-one-fix-to-all` (tracks origin, same repo, pushable), HEAD `981cf41d1`, tree clean |
| Unpushed | 61 commits vs `origin/feature/vw-cq-one-fix-to-all` (includes the develop merge `d31894e34`); 12 are mine (list below) |
| Typecheck at HEAD | Servers `tsc --noEmit` 0 errors; Clients `npm run typecheck` 0 errors |
| Full suites | Last run at `f5d54ada5` (before the two WIP feature commits): Clients vitest 9905 passed / 5 skipped; Servers `npm run test` 593 suites, 9348 passed / 5 skipped. **Not rerun after the WIP commits.** |
| Other gates at `f5d54ada5` | Servers format-check, build, `check:api-drift` (963/963) clean; Clients format-check clean, eslint 0 errors; Clients `i18n:audit:strict` 0 gaps de/fr/es; Servers `i18n:audit:strict` passes |
| PR #5308 on GitHub | still head `1be8b2981`, CONFLICTING (my merge is local only) |
| PR #5311 | OPEN, CLEAN, ready for the user to merge (unchanged) |
| Processes | none (I killed the backend agent's leftover jest run in the worktree; it only read files) |
| Subagents | none running |
| `Servers/tools/design-tokens` in worktree | built (`npm run build:tokens`); needed for Servers tsc |

My commits on the branch (oldest first): `d31894e34` merge develop · `09bfaa23a` drop MULTI_AGENT_PLAN.md, revert temp workflow_dispatch, rename migrations 20261109*→20261111* · `b26a073cf` migration ref fix · `74aa804a2` policy templates fixes · `04151a1eb` groups fixes · `e52178a8f` policies doc · `2f7ad4108` framework import fixes (own `imported_frameworks` table, /api/v1) · `f5d54ada5` i18n + swagger/endpoints regen · `3a4cda919` **[WIP]** roles CRUD · `981cf41d1` **[WIP]** imported framework assessment.

## What is done

- Reviewed #5308 with 3 reviewers; verified the top findings myself (groups 404 `/groups` vs `/api/v1/groups`, edit wipes members, Editor self-grant via project groups, tags PATCH 500, unscoped `frameworks` reader, burndown 217>215).
- Fixed ~30 findings across groups, policy templates, framework import (commits above). Translations for all review-fix strings added.
- Built (WIP, unverified): custom role create/rename/delete in Settings → Roles; imported frameworks attachable to use cases and assessable with the generic framework UI.

## What is next (in order)

1. **Roles tests (never run):** `cd ~/verifywise-pr5308/Clients && npx vitest run src/presentation/pages/SettingsPage/Roles src/presentation/pages/SettingsPage/__tests__/SettingsPage.test.tsx src/application/hooks/__tests__/useRoles.test.ts`. Agent expects selector fixes (`/^Name/` label lookup, `aria-pressed`).
2. **Backend unit (final run interrupted):** `cd ~/verifywise-pr5308/Servers && npx jest extensions/framework-import routes/v1/__tests__ utils/__tests__/project utils/__tests__/dashboard.utils.test.ts controllers/__tests__/project.ctrl.test.ts controllers/__tests__/fileManager.ctrl.test.ts --testPathIgnorePatterns=/tests/integration/` (paths BEFORE the flag).
3. **Fix backend bug the roles agent found:** `Servers/controllers/role.ctrl.ts:425-439` `updateRoleById` catch doesn't map `ValidationException` → 400 (copy from `createRole`); rename collisions return 500 today.
4. **i18n:** run `cd Clients && npm run i18n:audit:strict`; add de/fr/es for the new roles + imported-assessment strings (agents' string lists are in this session's transcript; the audit is the source of truth). Modules: roles → `settings.ts`, imported assessment → `frameworks.ts`. Backend: run `npm run i18n:audit:strict` in Servers; new `req.t` messages may need `npm run i18n:extract` + translations in `Servers/locales/{de,fr}.json`.
5. **Regenerate:** `cd Servers && npm run generate:swagger && npm run generate:endpoints && npm run check:api-drift`.
6. **Full gates:** Clients `typecheck`, `format-check`, `i18n:audit:strict`, full `npx vitest run`; Servers `format-check`, `build`, `npm run test`. Docs prettier: the 3 docs the backend agent touched were already unformatted at HEAD (not a gate).
7. **Integration + tenant isolation on a scratch DB** (recipe: memory `local-integration-tests-scratch-db.md`; CI env in `.github/workflows/backend-checks.yml` lines 168-182; `DB_NAME=verifywise_it_pr5308`, creds from `~/verifywise/Servers/.env`). Run `npm run test:integration -- --testPathPatterns=tenant-isolation` both with and without `RLS_ENFORCEMENT_ENABLED=true`, plus `npx ts-node scripts/auditTenantIsolationCoverage.ts` → `"status": "ok"`. New isolation tests never run: `framework-import`, `imported-framework-assessment`, `groups-sub-resources`. Never plain `npx jest` there.
8. **Browser check** (never done for any of this): groups page + edit keeps members + use case group picker; Roles create/rename/delete + permissions; policy template editor page; framework import → add to a use case → assess (status, owner, evidence, risks) → re-import with a changed file (retired items) → delete blocked while attached. Needs dev DB migrated with the 6 new migrations: take a `pg_dump` first (see 11-10 handover), and note the migrations were renamed to `20261111*`.
9. Squash the `[WIP]` subjects (or amend messages), then `/code-review` on the branch (only with a clean worktree: it can reset it), fix, push (`git push` in background). Then update the PR #5308 body via `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/5308 -F body=@file` (no test plan section, no AI mention). User guide: per memory, each user-visible feature needs its in-app guide update (`shared/user-guide-content/`) mirrored to the website.
10. Cleanup when convenient: worktrees `~/verifywise-setup-error`, `~/verifywise-pr5310` (after #5311 merges), `~/verifywise-custom-roles` (obsolete); local refs `pr-5310`, `pr-5308`.

## Decisions already made (do not relitigate)

- **Keep the Roles tab** in #5308 (user), and it must support creating/renaming/deleting roles (user: "PRs cannot ship without those").
- **Imported frameworks must be attachable to use cases and assessable** in #5308 (user). Design: `docs/imported-framework-assessment-spec.md` (fixed decisions at top); backend contract deviations: `docs/imported-framework-assessment-contract-notes.md`.
- **I fix #5308 on Muhammad's branch** (user chose this over asking the author or splitting).
- Imported frameworks live in their own org-scoped tables, never in `frameworks`/`projects_frameworks`: a cascading FK from `frameworks` to `organizations` makes `TRUNCATE organizations CASCADE` (integration cleanup) wipe the bundled catalog; ids 26+ are reserved for bundled frameworks.
- Imported hierarchy = three_level: L1 framework (group), L2 topic, L3 subtopic (subtopics are optional in the import, so topics must be trackable).
- Use-case level only (organizational projects rejected); `default_framework_ids` and reports out of scope (bundled 5–25 aren't in reports either).
- Framework import router lives at `/api/v1/framework-import` (new contracts never on unversioned paths; `extensions.md` updated).
- 5 PR migrations renamed `20261109*` → `20261111*` (never deployed); assessment migration is `20261111094001`.

## Traps and hard-won facts

- Subagent prompts are rewritten by a hook (context-mode appends a block), so auto mode rejects the first Agent call; reissuing with the hook's exact input works.
- Running agents in parallel in one worktree worked by giving each disjoint files and committing by path; shared files (tenant isolation registry, routes/v1/index.ts) were edited by two agents without loss.
- A vitest run during concurrent edits hung >10 min with ~14 processes; run suites only on a stable tree.
- Roles: renaming a role forces people with it to sign in again (auth compares token roleName with the live name). Server compares role names case-sensitively and untrimmed; client check is stricter.
- Backend agent: imported impl PATCH/risks only require use case visibility (same as bundled PATCH, which has no permission check). Small race: data saved on an item between a re-import's has-data check and its delete can be lost (no row locks). Imported rows have no Notes tab (notes enum has no imported values).
- Org Framework Dashboard deliberately unchanged for imported frameworks (only renders the organizational project, where attach is rejected). Use case Overview cards for imported frameworks have no test.
- `/code-review` repeated a wrong claim in the previous session; verify backend findings yourself.

## Open items

| Item | Blocking? |
|---|---|
| Roles tests never run; role rename 500 on collision (role.ctrl.ts) | Blocks push |
| Imported assessment: final unit run, integration/isolation never run, no browser check | Blocks push |
| i18n for new roles + imported-assessment strings; swagger/endpoints regen | Blocks push (CI) |
| `/code-review` not yet run on any of this | Blocks push (standing order) |
| User guide pages for groups, roles, policy templates, framework import | Blocks "done" per memory rule |
| PR #5308 body describes the old state | Update after push |
| #5311 ready to merge | User action |
| Training emails never sent for real (deferred by user) | No |
| Security review flag: imported impl PATCH / PUT risks skip the pending-approval check (attach/detach have it). Checked: bundled `frameworkImpl.ctrl.ts` impl updates don't check it either, so this is parity, not a new gap. Whether pending approvals should freeze framework assessment edits app-wide is a product question for the user | No (parity) |
