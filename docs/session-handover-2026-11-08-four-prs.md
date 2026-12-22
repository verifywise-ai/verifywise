# Session handover: 2026-11-08, four open PRs

Supersedes `docs/session-handover-2026-11-08-shadow-ai-bugs.md`, whose work is finished and open as #5267.

**Status:** Safe to stop. Next action: get #5267, #5268, #5269 and #5270 reviewed and merged. Merge order and the known conflict are under "What is next". Nothing is in progress.

## Verified state (2026-11-08)

| PR | Branch | Worktree | HEAD | Unpushed / dirty | CI | Mergeable |
|---|---|---|---|---|---|---|
| [#5267](https://github.com/verifywise-ai/verifywise/pull/5267) Shadow AI bugs | `fix/shadow-ai-product-bugs` | `~/verifywise-syslog` | `f98a7665d` | 0 / 0 | 31 passed, 2 skipped | yes |
| [#5268](https://github.com/verifywise-ai/verifywise/pull/5268) dashboard, issue #5257 | `feat/customizable-dashboard-5257` | `~/verifywise-dashboard-prefs` | `d9af4faab` | 0 / 0 | 31 passed, 2 skipped | yes |
| [#5269](https://github.com/verifywise-ai/verifywise/pull/5269) external owners, issue #5256 | `feat/external-use-case-owners-5256` | `~/verifywise-external-owner` | `5e245a5f4` | 0 / 0 | 31 passed, 2 skipped | yes |
| [#5270](https://github.com/verifywise-ai/verifywise/pull/5270) legacy PATCH access | `fix/project-patch-access-check` | `~/verifywise-patch-auth` | `08547ca7e` | 0 / 0 | 31 passed, 2 skipped | yes |

All four are unreviewed (REVIEW_REQUIRED) and unmerged. `origin/develop` is `ef36a6937`.

Local gates, last full run on each branch (exit 0 unless stated):

| Branch | Servers unit | Clients vitest | Other gates | Semgrep 1.178.0 |
|---|---|---|---|---|
| #5267 | 8862 passed, 0 failed, 5 skipped | 9707 passed, 0 failed, 5 skipped | build, format, API drift, typecheck, i18n strict | 0 findings |
| #5268 | 8882 passed, 0 failed, 5 skipped | 9755 passed, 0 failed, 5 skipped | same | 0 findings |
| #5269 | 8914 passed, 0 failed, 5 skipped | 9730 passed, 0 failed, 5 skipped | same | 0 findings |
| #5270 | 8850 passed, 0 failed, 5 skipped | 9706 passed, 0 failed, 5 skipped | same | 0 findings |

Caveats on those numbers:
- #5267: the local numbers are from `5c4efcf03`. `f98a7665d` only regenerated the API spec, and CI ran on it.
- #5269: the full run was just before `5e245a5f4`, a test-only change. That test (10 passed) and Semgrep were rerun, and CI ran on the final commit.
- #5270: the full Servers run was before `08547ca7e` (client fix, docs, one comment). Full vitest ran on the final commit, and CI ran on it.

Integration, on scratch databases: #5268 isolation and coverage 48 passed; #5269 `integration/(externalOwner|useCaseLifecycle)` 53 passed; #5270 `integration/(projectPatchAccess|useCaseLifecycle)` 24 passed. Full integration and tenant isolation ran only in CI.

| Other | Value |
|---|---|
| Ports 3000, 5173, 8000, 8100 | nothing listening |
| Dev database | not touched; no migrations were run against it |
| Scratch databases left in place | `verifywise_it_dashprefs`, `verifywise_it_extowner`, `verifywise_it_patchauth` |
| Agents and background tasks | none running from this session |

**Not verified:** none of the new UI was opened in a browser; no real external owner email was sent (sender mocked, template compile and escaping tested); neither migration `down` was run; the MCP update path was tested at the service layer only.

## What is done

- #5267: `a4b6e0273` sort, governance risk and one alert per tool; `214c5de63` docs; `039b63ec4` review fixes; `d89ca3ee4` falsy description 500; `c1c5467a7` develop merged; `5c4efcf03` review fixes (array `data_sensitivity`, `risk_entry_id` saved, 409 when already governed, client 5000-character check); `f98a7665d` regenerated spec.
- #5268: `ad5b6c8e5` backend; `a4269ca60` frontend; `d9af4faab` review fixes (reads the stored layout before each save, keeps unknown keys, no close during save, no blank warm load).
- #5269: `627f5ab0f` backend; `7299ddaab` frontend; `0596e1373` docs; `ff8f0818d` writes moved to `/api/v1/projects`; `c3d9eba84` docs; `103be8f8d` authorization, owner rule under lock, handover access; `6d1f4626b` docs; `a0bd4c616` every v1 PATCH gated, legacy external-owner replacement gated; `d23d8e78a` docs; `5e245a5f4` Semgrep false positive.
- #5270: `89b46406c` PATCH requires access; `08547ca7e` settings form recovers from a rejected save.

## What is next

1. Review and merge. Suggested order: #5267, #5268, #5270, #5269.
2. **#5269 and #5270 conflict.** Both add the identical `canViewProjectQuery` to `Servers/utils/project.utils.ts` and both edit `updateProjectById` in `Servers/controllers/project.ctrl.ts` and `docs/technical/domains/use-cases.md`. On the second to merge, keep one helper and one check. With #5270 in, the v1-only gate in `updateProjectById` becomes redundant: run the check for all callers once and drop the `acceptsExternalOwner` condition on it.
3. **Generated files.** #5268 and #5269 both regenerate `Servers/swagger.yaml` and `docs/api-docs/src/config/endpoints.ts`. After the first merges, merge develop into the other, then run `cd Servers && npm run generate:swagger && npm run generate:endpoints` and commit. Do not resolve those by hand.
4. Before release: browser-check the "Edit layout" modal and the external owner form, and send one real external owner email.
5. After merging: remove the 4 worktrees (check no process runs from them first) and drop the 3 scratch databases.

## Decisions already made (do not relitigate)

- One PR per issue, not separate backend and frontend PRs (user).
- 5257 and 5256 were the two easiest; 5258 is much larger (new tables and a questionnaire flow).
- External owner email matching an existing org member is **not** rejected (user: "No").
- Legacy `PATCH /api/projects/:id` access check approved as its own PR (user), which is #5270.
- `projects.owner` is already nullable. No database CHECK requiring an owner, because `ON DELETE SET NULL` would then block deleting a user.
- External owner writes live on `/api/v1/projects`; legacy `/api/projects` validators are unchanged and it ignores the new fields (`Servers/CLAUDE.md`, API Versioning). Reads stay on legacy, so legacy responses gain the two fields.
- Dashboard layouts are per view (`operations.task-radar`), stored with `position` as the issue specified. Up and down buttons instead of drag.
- External owners: email only, no links in the email, no access to anything.
- The FRIA owner uses "Name (external)", deliberately.
- Blocked Shadow AI alert names the first user only (accepted earlier).

## Traps and hard-won facts

- **`npm run check:api-drift` passing locally is not what CI checks.** CI also regenerates the spec and diffs it. Always run `generate:swagger` and `generate:endpoints` and commit the result.
- **Do not `await` `userWhoUpdated` in `getProjectStatsById`.** A review suggested it, but `getUserByIdQuery` is `SELECT *`, so it would put the password hash in the response.
- **Changed contracts on `/api/*` must go through `/api/v1`.** My first brief for #5256 missed this, and a review caught it.
- express-validator's `isIn` and `isInt` check array elements one by one and accept `[]`. Add a type guard, or arrays reach SQL and return 500.
- `PIPESTATUS` is empty in zsh, so exit codes came back blank once. Write output to a file and read `$?`. Quote globs like `--include='*.ts'`.
- A trailing `git rev-parse --short A B` made a successful push report exit 128. Check the remote before retrying a push.
- `approval-workflows.test.ts` timed out a 5-second hook in CI on #5268 and passed on rerun. It is a flake, unrelated to that PR.
- Semgrep flags a literal `<script>` passed to the template compiler in tests. Use another payload; the repo has no `nosemgrep` comments.
- Client 403s: details listed in `SESSION_DENIED_DETAILS` in `customAxios.ts` log the user out. "Access denied" is not one of them; do not reuse those strings for ordinary refusals.
- The automated reviews were unverified and mixed. Real bugs came from them, and so did the unsafe `await` above and a redundant `position` suggestion. Check each against the code.

## Open items

| Item | Blocking? |
|---|---|
| Same access gap on `DELETE /api/projects/:id`, `PATCH /api/projects/:id/status`, `POST /api/projects/:id/eu-ai-act-classification` and the `/api/v1/use-case-lifecycle` writes. An unrelated Editor can still delete or retire a use case. `GET /api/projects/:id` is also unscoped. A shared route guard would close them together. | Not blocking these PRs; needs the user's go-ahead. `DELETE` is the most serious. |
| `#5269` / `#5270` conflict and generated files (see "What is next") | Blocks the second merge only |
| UI not browser-checked; no real email sent | Blocks release, not review |
| User guide edits in `shared/user-guide-content` (#5268, and #5269 if it changed the owner docs) are not mirrored to `~/website/verifywise/content/user-guide/`. Mirror at release, not before. | Not blocking |
| Website mirror of the 3 Shadow AI guide files is ahead of release until #5267 ships | Only if the website deploys first |
| A custom role with `useCase.edit` is treated as a plain member by the visibility rule, so it needs membership to edit | Not blocking; noted in #5270 |
| #5268: saves between devices are last-write-wins after the fresh read | Not blocking |
| #5267: the 409 check has no row lock | Not blocking |
| #5269: post-market monitoring cycles and task or risk notices do not reach external owners (documented) | Not blocking |
| Shadow AI bug 2 (Users/Departments tabs ignore the period) and audit bugs 5 to 9, in memory `syslog-parser-followups.md` | Not started, not blocking |
| Stale local branch `fix/shadow-ai-sort-governance-alerts` (`309114d9e`) can be deleted | Not blocking |
