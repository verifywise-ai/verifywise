# Session handover: 2026-11-27, FRIA/CE marking tabs and the NAII follow-ups

## Status
Safe to stop. Only #5566 is still open. Its CI is 17 success and 2 skipped, and it waits for the user to merge it. Next action: once #5566 merges, remove `~/verifywise-followups` and its local branch.

## Verified state (2026-11-27, after #5570 merged)

| Item | Value |
|---|---|
| #5570 `fix/eu-only-tabs` | MERGED 17:04Z by the user, head `db77787807` (in `origin/develop`). Worktree and local branch removed. |
| #5566 `fix/frameworks-i18n-and-report-sections` | OPEN, head `e682d353f6`, 0 unpushed, tree clean. CI: 17 SUCCESS, 2 SKIPPED. `mergeable` showed UNKNOWN (GitHub still computing). |
| #5570 CI at merge | Every check SUCCESS. Skipped: full-history secret scan and the flake check. |
| Local gates on the #5570 head | Client typecheck 0 errors; i18n strict 0 gaps de/fr/es; format clean in both packages; client build 0. Vitest across ProjectView and repositories: 2135 passed. Server build 0. New route test: 7 passed. Semgrep (CI rulesets, baseline `origin/develop`): exit 0. |
| Processes | No `node dist/index.js`, worker or vite running from a worktree (pgrep empty). |
| Dev DB | Only read with SELECTs this session; nothing written. |
| Main checkout `~/verifywise` | On `develop` at `dd0a4029e0` (behind origin). Untracked docs only. Not pulled this session. |
| Website mirror | `~/website/verifywise/content/user-guide/content/{ai-governance/project-overview.ts, ai-governance/use-cases.ts, compliance/fria.ts, compliance/ce-marking.ts}` updated and uncommitted, by design. `use-cases.ts` keeps its website-only import line. |
| Not verified | #5570 was never clicked through in a running app. The SQL "has work = true" branches were not run against real data: the dev DB has no FRIA or CE marking with saved work. |

## What is done
- #5568: org Overview EU AI Act (organization) card and dialog copy. Merged.
- #5569: ISO status summaries and sub-rows in org reports. Merged.
- #5570: FRIA and CE marking tabs only with the EU AI Act or saved work. Merged. Commits:
  - `9bd22910fc`: feature.
  - `3fc9e48c4a`: the 7 review fixes.
  - `db77787807`: tests use NYC LL 144 instead of ISO.
- #5566: develop merged in twice (`reporting.md` Last Updated conflicts only); head `e682d353f6`.

## What is next
1. The user merges #5566. Never merge it yourself.
2. Then: `git -C ~/verifywise worktree remove ~/verifywise-followups && git -C ~/verifywise branch -D fix/frameworks-i18n-and-report-sections`.
3. Optional manual check of #5570 on a running app:
   - A use case with no framework, or only NYC LL 144: no FRIA or CE marking tabs.
   - Add the EU AI Act, add a FRIA risk item, then remove the EU AI Act: the FRIA tab stays, with the note and an "Add EU AI Act" button.
   - The organizational use case: no tabs. If its FRIA holds work, the note reads "Applies to use cases with the EU AI Act" and has no button.

## Decisions already made (do not relitigate)
- **Tab rule:** FRIA and CE marking show only with the EU AI Act (id 1). Without it, a tab is hidden unless it holds saved work; then it stays with the note. The user chose "both" (hide, and note).
- **Extras:** the user picked all four:
  - The organizational use case (framework 29) counts as no EU AI Act.
  - Old links to a hidden tab open Overview.
  - An "Add EU AI Act" button (`?tab=frameworks&addFramework=1`).
  - The guide update.
- **No button on the organizational use case:** the server refuses a non-organizational framework there (`Servers/utils/framework.utils.ts:215`).
- **If the work check fails, show both tabs.** Never hide saved work; the note then drops the "holds saved work" claim.
- **New endpoint `GET /api/v1/projects/:id/eu-ai-act-work`:** needed because the legacy `GET /api/fria/:projectId` and `GET /api/ce-marking/:projectId` create blank records.
- **No change notice:** nothing was moved or renamed.
- **No What's new entry:** these are fixes.
- **Standing rules:**
  - Never merge PRs.
  - Never commit the website.
  - PR bodies: summary only, unassigned, no AI mention.
  - Run /code-review, the gates and Semgrep before pushing.
  - Keep worktrees until their PR merges.

## Traps and hard-won facts
- **Most frameworks are organizational.** ISO 42001, ISO 27001, NIST AI RMF and 14 more are `is_organizational = true`. A regular use case can only take EU AI Act (1), PCI-DSS Lite (7), ALTAI (10), FTC (11), NYC LL 144 (12), AI Ethics (14), OECD (15), Texas (22), Colorado (23), HIPAA (24) or EN 18286 (28), or none, since frameworks are optional. I wrongly suggested an "ISO-only use case" test and the user caught it.
- **What counts as saved work:**
  - **FRIA:** opening the tab creates the FRIA plus 10 `fria_rights` rows, so the rights rows are not work. Work means `updated_by`, `updated_at > created_at`, status not draft, version above 1, or child rows.
  - **CE marking:** creation writes one audit row with `change_type = 'create'`; any other change type means work.
- **Mocked modules in tests:** importing `FRAMEWORK_IDS` from `ProjectFrameworks` broke ProjectView tests, which mock that module. Import it from `application/constants/frameworks` instead.
- **Effect ordering:** the work effect originally reset to `undefined` on every `refreshKey`, which made kept tabs blink. The answer is now stored per project id.
- **Permissions loading:** `?addFramework=1` must wait for `usePermissionsSettled()` (custom roles load later). That path has no unit test; built-in roles settle at once.
- **Semgrep exit code:** `| tail` hides Semgrep's exit code. Redirect to a file and `echo $?`.
- **Note strings live in a `MESSAGES` object, not JSX,** so `i18n:audit` doesn't count them. Their keys are in `useCases.ts` (de/fr/es) by hand.

## Open items
- Manual UI check of #5570 not done. Not blocking (merged, CI green).
- The SQL "has work = true" branches are covered by mocked route tests only. Not blocking.
- #5566 waiting for the user's merge. Not blocking.
