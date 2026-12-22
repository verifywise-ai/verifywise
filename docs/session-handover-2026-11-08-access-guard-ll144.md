# Session handover: 2026-11-08, access guard and LL144 review fixes

Supersedes `docs/session-handover-2026-11-08-four-prs.md`. All four PRs in that document are merged.

**Status:** Safe to stop. Next action: get the user's go-ahead on a PR for `fix/project-access-guard`, and on merging `fix/ll144-review-findings` into `feat/ll144-generation` (PR #5140). No PR has been opened for either. Nothing is in progress.

## Verified state

| Item | Value |
|---|---|
| `origin/develop` | `8693dd906` (#5267, #5268, #5269, #5270 merged) |
| `fix/project-access-guard`, worktree `~/verifywise-project-access` | HEAD `3b49303de`, pushed, tree clean, 2 ahead / 0 behind develop, no PR, CI has not run |
| `fix/ll144-review-findings`, worktree `~/verifywise-ll144-review` | HEAD `801f4d6d9`, pushed, tree clean, 131 ahead / 14 behind develop, no PR, CI has not run |
| `feat/ll144-generation`, worktree `~/verifywise-ll144-int` | PR #5140 (open, into develop), head `4efdc0536`. Contains `origin/feat/ll144-self-service-module` but none of the fixes below |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, 37 commits BEHIND its remote (`e73b2a43e`). Only `.claude/*` modified. Do not review or edit LL144 here |
| Ports 3000, 5173, 8000, 8100 | nothing listening |
| Dev database | not touched; no migrations run against it |
| Scratch databases | `verifywise_it_dashprefs`, `_extowner`, `_patchauth`, `_projaccess`, `_ll144review` |
| Agents and background tasks | none running |
| Disk | 24 GB free; hit `ENOSPC` briefly during parallel builds |

Gates, read from logs (exit 0 unless stated):

| Branch | Servers unit | Clients vitest | Integration | Other | Semgrep 1.178.0 |
|---|---|---|---|---|---|
| Access guard `3b49303de` | 8987 passed, 0 failed, 5 skipped | 9783 passed, 0 failed, 5 skipped (at `a223ec732`; next commit is Servers only) | 113 passed (guard, patch, lifecycle, external owner) at HEAD. At `a223ec732`: tenant isolation 215/215; RLS on 264/268, the 4 failures hook timeouts that passed on rerun | build, format, API drift at HEAD; typecheck, i18n, client format and build at `a223ec732` | 0 at `a223ec732`, not rerun after the 1-file refactor |
| LL144 `801f4d6d9` | 9753 passed, 0 failed, 5 skipped | 9771 passed, 0 failed, 5 skipped | tenant isolation + file manager: RLS off 267, RLS on 267; coverage audit `ok` | build, format, API drift (920 endpoints), typecheck, i18n strict | 0 at HEAD |

**Not verified:** neither branch has CI. No new UI or stance PDF was opened or read by a person. The real external owner email has not been sent. The "Edit layout" modal and external owner form have not been opened in a browser. The final LL144 fix round (`e9be915c5`..`801f4d6d9`) had no second code review; its 10 items came from the review of the previous round. `/code-review` on the guard ran before the one-file refactor.

## What is done

- #5269 conflicts resolved and merged: `d8e59d97b` merge, `80c6f9767` reminder reset, `94392530f` email cap and RLS contact fix.
- Access guard: `a223ec732` `requireProjectAccess` on 8 routes; `3b49303de` one access query.
- LL144, on `fix/ll144-review-findings`:
  - `63b93a208` merge of develop; `a1efd94a7` merge break (`users.organization_id` removed).
  - `26937d84d` reference rate from non-excluded groups only.
  - `32b478957` scoring tables on scored records; `0684a02b0` gates and totals on the same sample.
  - `93970f819` demographic normalization; `ccf99f35e`, `8242f667e` linear stripping, allowlist, more no-answer and Latino forms.
  - `7bc099d36` advisor stance guard; `87fe8a9e2` folder validation.
  - `c779082e5`, `47daf86c2` stated test-data basis, new derived kind `test_stated`.
  - `f237b460a` moved to `/api/v1/bias-audit`; `96c0fd3ad` formatting.
  - `e9be915c5` no-comparison and only-excluded-nonzero reasons; `801f4d6d9` docs.
- Finding 6 (scope-determination stance) was already built on the remote branch; not redone.
- Review findings and verdicts: memory `ll144-review-findings-unverified.md`.

## What is next

1. Ask the user: open a PR for `fix/project-access-guard` into develop? (Merge develop first; run `/code-review` and Semgrep if anything changes.)
2. Ask the user the LL144 decisions below, then merge `fix/ll144-review-findings` into `feat/ll144-generation` (worktree `~/verifywise-ll144-int`, PR #5140). Expect conflicts: that branch has its own commits. After merging develop, always run `cd Servers && npm run generate:swagger && npm run generate:endpoints` and commit. Do not push to #5140 without the user's say.
3. Open a stance PDF from a real run and read it. Check the new wording: `noComparison`, blank-score counts, `test_stated`, unmatched-value note.
4. Before release: browser-check "Edit layout" and the external owner form, send one real external owner email (ask the user for a recipient), mirror `shared/user-guide-content` edits to `~/website/verifywise/content/user-guide/`.
5. Cleanup, once merged. Check no process runs from a worktree before removing it. Remove `~/verifywise-syslog`, `-dashboard-prefs`, `-external-owner`, `-patch-auth`, later `-project-access`, `-ll144-review`. `~/verifywise-external-owner` node_modules resolve into `~/verifywise-syslog`: do not remove syslog first. Drop the 5 scratch databases.

### Decisions needed from the user

| Decision | Recommendation |
|---|---|
| `GET /api/projects/:id` is unguarded: non-member task assignees need it, because EU AI Act task emails link to `/project-view` (`Servers/services/inAppNotification.service.ts:334`). The external owner's email stays readable there by anyone in the org | Widen the rule to assignees of a task linked to that use case, then guard it |
| Other routes: CE marking `PUT`, FRIA `PUT`, PMM `start-cycle`, and reads `calculateProjectRisks`, `calculateVendorRisks`, `compliance/progress`, `assessment/progress`, `complainces/:projid`, `GET /:id/eu-ai-act-classification`. Writes were inspected at route level only; their controllers may have checks | Check controllers, then guard |
| Reference rate reading of § 5-301(d) | Have counsel or the independent auditor confirm before shipping |
| 2% exclusion runs automatically, though the rule says "an independent auditor may exclude". The stance has an open item for the justification | Needs a product and legal call |
| Blank-score and unmatched-value findings are severity `note`, so the PDF exports. `warn` would withhold it | Keep `note` |
| Demographic allowlist. Sex: Non-binary, Genderqueer, Gender fluid, Agender, Transgender, Transgender man, Transgender woman, Intersex, Two-spirit, Gender non-conforming, Another gender, Other. Race: Middle Eastern or North African, Some other race, Other. Anything else counts as unknown, with only a count stored | User to review |
| 2% share in scoring runs is measured against scored records | Keep |
| A customer with sufficient records who states a test basis gets `test_stated`, but § 5-302(b) Example 3 says such an employer may not rely on test data. The stance does not flag it | Flag or refuse; needs a call |
| Does the stance meet § 5-302(b)'s requirement to explain why historical data was not used and how test data was generated? | Not checked |

## Decisions already made (do not relitigate)

- #5269 and the other PRs were merged by the user, bypassing the review rule as repo admin.
- Reference rate comes from non-excluded categories only. § 5-301(d) does not say it outright; it is our reading.
- Blank scores: out of numerator and denominator, disclosed; not a hard stop. `engine/index.ts` already stated this intent.
- Unrecognized demographic values go to unknown with only a count stored, because a heuristic cannot tell "Jane Doe" from a label and the stance says the dataset is not retained.
- A stated test kind overrides only a derived `historical`.
- Bias audit API lives at `/api/v1/bias-audit`, no legacy alias: unreleased, and no client code calls it yet.
- Email cap: 30 per person per organization per clock hour. Over the cap the save succeeds and the email is skipped. Redis down sends uncounted. The automated security review flagged fail-open; accepted, because the email is the owner's only notice.
- `notifyExternalOwnerAssigned` is awaited before responding; with RLS on, a later query runs on the finished transaction.
- #5270's controller check stays alongside the guard.
- Earlier decisions in `docs/session-handover-2026-11-08-four-prs.md` still stand.

## Traps and hard-won facts

- **The main checkout is stale for LL144.** A review and a verification ran against `78ed2e1ec`, and "finding 6 never built" was wrong as a result. Use `~/verifywise-ll144-review` or the remote tip.
- **`/code-review` with no target reviews the main checkout's branch**, not your worktree. A review meant for #5269 reviewed LL144. Pass an explicit branch or file.
- **`gh pr checks --watch` exits 1 right after a push**, before checks register. A later-launched watcher can also report on an earlier commit. Confirm `headRefOid` and read the buckets.
- **`bypassAuth` integration tests skip the RLS middleware**, which lives in `authenticateJWT`. RLS bugs need real login: see `tests/integration/externalOwner.rls.test.ts`.
- **Do not `await` `userWhoUpdated` in `getProjectStatsById`.** Reviews keep suggesting it; `getUserByIdQuery` is `SELECT *`, so it would return the password hash.
- **Merging 1000+ develop commits broke things with no conflict:** the `/api/bias-audit` mount dropped, `redactSensitiveInfo` moved, `deleteReportByIdQuery` signature changed, and `users.organization_id` removal gave 500s only integration tests caught.
- **Auto-merge can keep two gates or two imports.** `project.ctrl.ts` on #5269 merged cleanly with a duplicate import and redundant check. Read the merged code.
- Oracle fixtures are ported from EvalServer, so they pin its behaviour. Two were deliberately changed: `selection_rate_small_sample_excluded`, `selection_rate_single_group`. Arithmetic now differs from EvalServer; do not regenerate them.
- Node 24 integration runs can segfault right after migrations, before any suite. Rerun. Under high load, `cleanupDatabase` hooks can exceed 60 s; those failures passed on rerun.
- The PDF rule text from context-mode's fetcher came back as binary. Use `curl` + `pdftotext`. Official URL: `https://rules.cityofnewyork.us/wp-content/uploads/2023/04/DCWP-NOA-for-Use-of-Automated-Employment-Decisionmaking-Tools-2.pdf`.
- Automated review findings were mixed but the LL144 second round held 10 of 10; the first round's "no rate limiter" was overstated. Check each.
- Client build and tests in several worktrees at once can fill the disk.

## Open items

| Item | Blocking? |
|---|---|
| Decisions table above | The LL144 ones block shipping LL144; guard ones do not block the guard PR |
| LL144 fixes not yet in #5140 | Blocks LL144 |
| LL144 findings still open: 4 (`toAuthorship` drops null authors, `profileService.ts:99`), 9 (per-route limit, synchronous parse), 10 (expiry sweep has no source exclusion; what a purge does to an expired stance was not checked) | Not blocking; check 10's purge before release |
| Client lifecycle buttons (`UseCaseLifecyclePanel.tsx:50`) still show for non-members the server now refuses | Not blocking |
| External-owned use cases with no members: only Admins can confirm them now | Not blocking |
| Guard check runs outside the write transaction | Not blocking |
| Assignment emails: no per-organization or per-recipient cap; cap absent while Redis is down; over-cap owners are not told | Not blocking |
| Change history keeps the external owner's email after replacement | Not blocking; privacy |
| Owner-change modal is built from fragments, wrong in German | Not blocking |
| Pre-existing bug: `controllers/approvalRequest.ctrl.ts` passes `request.id` as the use case id, so the approver's link opens the wrong use case | Not started |
| One unit shard failure on `94392530f` passed on rerun; report not uploaded, test unknown | Not blocking |
| develop has no required status checks; red CI can be merged | User's setting |
