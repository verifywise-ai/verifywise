# Session handover — #5262 intake → custom field mapping (2026-11-12)

## Status
All 8 plan tasks are done, each passed its own review, and the final whole-branch review's fixes are re-reviewed clean. The branch is NOT pushed. `/code-review` (high) was still running when this was written; see "What is next". **Next action:** read the `/code-review` result, fix its findings, push, check in the browser, then ask the user before opening a PR.

## Verified state
| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-5262`, `feature/5262-intake-custom-field-mapping` |
| HEAD | `4c147ed30` (19 commits on top of `c23689c0e` = origin/develop at branch start) |
| Pushed? | **No.** No remote branch exists yet (`git ls-remote` empty). |
| Tracked tree | Clean. Untracked (kept off-git on purpose, like other `docs/plans/*`): `docs/plans/2026-11-11-5262-intake-custom-field-mapping-{spec,plan}.md`; `.superpowers/` is git-ignored via `.git/info/exclude`. |
| Gates at `5a1472ea4` (I ran them) | Servers: build 0, format-check 0, `npm run test` 603 suites, 9569 passed, 5 skipped. Clients: typecheck 0, `i18n:audit:strict` 0, format-check 0, `npx vitest run` 960 files / 10078 passed (1 file, 5 tests skipped), build 0. |
| Gates at `4c147ed30` (fix subagent reported; not re-run by me) | Servers 604 suites / 9580 passed; Clients vitest 10079 passed; typecheck, i18n strict, format and build clean. |
| Integration at `4c147ed30` (I ran it) | `npm run test:integration -- --testPathPatterns=intakeCustomFields` on scratch DB `verifywise_it_5262`: **14/14 passed**. |
| Dev DB `verifywise` | Not touched. Migration `20261112090001` is NOT applied to the dev DB; only the scratch DB `verifywise_it_5262` has it. |
| Servers | None started by this session. Browser check NOT done yet. |
| Website mirror | `~/website/verifywise/content/user-guide/`: `content/ai-governance/intake-form-fields.ts`, `content/ai-governance/ai-apps.ts` and `userGuideConfig.ts` changed and **uncommitted** (by design: never commit the website). |
| Cherry-pick | `5e3284555` = copy of `630e402f0` (develop build fix, PR **#5320, still OPEN**). Drop it when rebasing after #5320 merges. |

## What is done (commits on the branch)
- `5e3284555` cherry-picked build fix (temporary, see above)
- `b4d595cec` T1 shared helpers + duplicate-mapping rule (server/client byte-identical)
- `e66d21663` T2 `ai_app` custom-field entity type + migration `20261112090001`, transaction-aware ownership check, AI app delete cleanup
- `d66e0a7d4`, `5f04beb92` T3 resolver (answers → values/skips) + publish validator
- `a3a2a2dbd` T4 approval writes (savepoints), publish check, preview `customFields`
- `6189622eb`, `bbbc6687c` T4b custom-field value writes need entity edit permission; label rule, preview fallback, fixture formatting
- `e0d0dd6fd`, `b5fdcf6f8` T5 integration tests (14)
- `fbb63bc5b`, `7821c2345`, `d3a29c77c` T6 AI app modal + table custom fields; no duplicate app on flush failure; persistent warning
- `5255b30c2` T7 builder picker, coverage problems, read-only review block, approval skip snackbar
- `5a1472ea4` T8 user guide + `docs/technical/domains/intake-forms.md`
- `5d6ac0865`, `c37f8fb14`, `aa7f5ec73`, `4c147ed30` final-review fixes: snackbar ignores clickaway, task custom-field rule, swagger 403, follow-ups

Ledger (source of truth, every ruling and deferred minor): `~/verifywise-5262/.superpowers/sdd/2026-11-11-5262-intake-custom-field-mapping-plan/progress.md`. Per-task briefs, reports and review diffs are in the same folder.

## What is next
1. Get the `/code-review high feature/5262-intake-custom-field-mapping` result. It was running in the background in the old session. **A fresh session cannot see that run, so re-run it** in `~/verifywise-5262`. Don't run tests in the worktree while it runs (it can hard-reset the worktree).
2. Fix its findings, re-run the gates (`cd Servers && npm run build && npm run format-check && npm run test`; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npx vitest run && npm run build`), and run the local Semgrep gate per memory.
3. If #5320 has merged: `git rebase origin/develop` and drop `5e3284555`. Otherwise push as is and note it in the PR.
4. Push: `git -C ~/verifywise-5262 push -u origin feature/5262-intake-custom-field-mapping` (`run_in_background`).
5. Browser check (not done). Run the worktree stack against a migrated DB, either the scratch DB `verifywise_it_5262` or the dev DB after migrating it (ask the user first; dev DB migration is a shared-state change). Check:
   - the builder picker's "Custom fields" group and the option copy;
   - the publish block;
   - the review preview's Custom fields block;
   - the approval skip snackbar;
   - AI app modal/table custom fields;
   - Settings → Custom fields shows AI apps.
6. Ask the user: "Should I open a PR?" PR body: summary only, no test plan, no assignee, `Fixes #5262`.

## Decisions already made — do not relitigate
- Spec decisions 1–8 (in the spec file), including **exact type pairs only**; textarea/email/url are not mappable (already on the issue body; the user was annoyed at being asked again).
- Q1: mapped custom-field values in the review preview are **read-only** (user, 2026-11-11).
- **Fix the custom-field value permission gap in #5262** (user: "fix it here. they shouldnt be able to do this"). `PUT/DELETE /custom-fields/values` need the entity's edit permission: vendor/vendor_risk → `vendor.edit`, policy → `policy.edit`, project → `useCase.edit`, project_risk → `risks.edit`, model_inventory/model_risk → `model.edit`, ai_app → `aiApp.edit`.
- **Tasks:** allowed with `task.edit` OR when the user is the task's creator or an assignee (mirrors `PUT /tasks/:id`; controller ruling after the final review; recorded in the ledger).
- Custom-field labels in skips and values = the definition label; the question label only for `field_removed`.
- After a successful AI app create, a custom-field flush failure closes the modal, refreshes the list and shows a persistent warning (no duplicate on retry). `NewModelInventory` has the same issue but was left alone (it predates #5262).
- Intake approval writes custom fields directly, not through the gated route, so the approving reviewer needs no entity edit permission.

## Traps and hard-won facts
- **Subagent dispatches fail first time** in auto mode: the context-mode plugin hook appends a block to every Agent prompt, so the classifier gives no verdict. Re-issue the exact input the error quotes (it then has the block appended twice). Every dispatch this session needed two calls.
- **A resumed implementer can swallow a SendMessage** while it has a background wait monitor. It replied "stale notification" and no commit appeared. Check `git log` and re-send explicitly.
- The handover from 2026-11-11 listed spec Q1/Q2 as open; Q2 was already answered on the issue body. Always `gh issue view` before asking (saved to memory).
- `assertEntityBelongsToOrg` used to run outside the transaction, so writing custom fields to an entity created in the same transaction failed. Fixed in T2; keep it transaction-aware.
- `approveSubmissionQuery` returns a plain row (`QueryTypes.SELECT`), so the response spread is safe. The client repository type for approve was wrong before (`{submission, createdEntity}`); fixed in T7.
- Integration run: there is no `Servers/.env` in the worktree. The command (with env vars, password from `~/verifywise/Servers/.env`) is in `task-5-report.md`. `DB_NAME=verifywise_it_5262`, guarded against the dev DB.

## Open items
| Item | Blocking? |
|---|---|
| `/code-review` result (re-run in the new session) | **Yes**, before push |
| Browser check not done | Yes, before PR (standing preference) |
| #5320 not merged; branch carries its cherry-pick `5e3284555` | No (drop on rebase) |
| Deferred minors (~20, triaged by the final reviewer as "can wait"), listed in the ledger | No |
| Pre-existing, outside #5262: `POST /api/intake/forms` 500s without `description`; AI app row click opens the edit modal for Reviewer/Auditor (the server refuses the save); the `NewModelInventory` duplicate-on-retry; `GET /custom-fields/values` needs only a login | No (report to the user, possibly as issues) |
| What's new entry for the next release must mention #5262 (custom field mapping, AI app custom fields, value permission change) | No |
| Peer session verifywise-06 owns PR #5320 (`~/verifywise-build-fix`); leave it alone | — |
