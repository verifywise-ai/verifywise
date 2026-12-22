# Session handover: 2026-11-09 late, training assignments #5260

Supersedes `docs/session-handover-2026-11-09-night-v267-docs.md`, except its Traps and Open items. Those still apply unless a row below closes them.

**Status:** NOT safe to stop while 2 build agents are running. Next action: wait for both to report, then step 1 of "What is next". If they were stopped, resume them from `.superpowers/training-assignments/agent-briefs.md` in the worktree.

## Verified state

Checked at the time of writing.

| Item | Value |
|---|---|
| Worktree | `~/verifywise-training-assign`, branch `feat/training-assignments`, HEAD `7f748d990` (= `origin/develop` as last fetched), 0 commits on the branch, not pushed |
| Worktree tree | NOT clean. 21 tracked files modified (502 insertions, 27 deletions) plus 18 untracked paths, partly written by agents still running. Half-applied until they report |
| PR for the branch | None open |
| Subagents | Backend Architect (`Servers/`) RUNNING, stops at `/clear`. Frontend Developer (`Clients/`) FINISHED: typecheck, i18n strict (6758/6758), format-check, build exit 0; vitest 953 files passed, 1 skipped, 9935 tests passed, 5 skipped. Tested against mocks only, real date picker unverified. New files include `Modals/TrainingAssignments/AssignmentStatusChip.tsx` and `MyTrainingTable.tsx` |
| Build spec and briefs | `~/verifywise-training-assign/.superpowers/training-assignments/{spec.md,agent-briefs.md}`. Do not commit these |
| Website repo | HEAD `cec3877b`, `main` level with `github/main`, pushed. Deploy not checked |
| GitHub release v2.6.7 | Notes rewritten in the v2.6.6 layout, 20 PR entries kept, still Latest, publish date unchanged, no new image build |
| PR #5140 LL144 | OPEN at head `95f2c79f8` when last checked this session. Not re-checked at the end |
| Issue #5260 | OPEN, assigned to MuhammadKhalilzadeh, who had no open PRs or matching branch |
| Ports 3000, 5173, 5001, 5002, 8000, 8100 | 0 listeners |
| Dev database `verifywise` | Not touched by this session |
| Scratch database | Agents were told to use `verifywise_it_trainassign`. Whether it exists yet: not verified |
| Disk | 8.9 GB free, 98% used. Down from 14 GB after two `npm ci` runs. Watch this during integration builds |
| Customer email | `~/Desktop/verifywise-v2.6.7-customer-email.txt`, not sent, `[Name]` placeholder |

Gates:

| Gate | Result |
|---|---|
| Website `npm run build` | Exit 0, 2335 of 2335 static pages, run before commit `cec3877b` |
| Website production pages | 5 new articles, 2 updated pages and 1 screenshot returned 200, control returned 404 |
| Website `tsc --noEmit` | Exit 2, all listed errors under `remotion/`, none under `content/user-guide` |
| All `Servers` and `Clients` gates for #5260 | NOT RUN by this session. The code is mid-edit by the agents, so a result would mean nothing. Agents will report their own runs; re-run them yourself |
| `/code-review` on #5260 | Not run. No commit exists |
| Browser check of #5260 | Not done |

## What is done

- Website guide committed and pushed: `cec3877b` (50 files: 32 guide paths, 18 screenshots).
- v2.6.7 GitHub release notes rewritten.
- Discord post for v2.6.7 drafted; the user posted a version of it.
- Customer sheet mapped: v2.6.7 answers rows 4, 5, 6, 8, 9a. Rows 1, 3, 10, 12, 13 are open as #5253, #5254, #5260, #5261, #5262.
- Customer email written, humanized, how-tos added.
- `docs/technical/domains/training.md`: "Training Assignments" section added in the worktree, uncommitted. No cron time in it on purpose.
- After the frontend agent reported: added a confirmation dialog to Remove in `Modals/TrainingAssignments/index.tsx`, with de/fr/es strings. Modal tests 20 of 20 pass. Full frontend gates need re-running after this edit (step 2).

## What is next

1. Read both agent reports. Review the diff against `.superpowers/training-assignments/spec.md`. Agents touched files the spec did not name; check each is justified: `Servers/controllers/trainingRegistar.ctrl.ts`, `Servers/locales/{de,en,fr}.json`, `Clients/src/domain/types/widget.types.ts`, `Clients/src/presentation/components/Inputs/Datepicker/index.tsx`.
2. Run the gates yourself, unfiltered. `Servers`: `npm run build`, `npm run test`, `npm run format-check`, `npm run generate:swagger`, `npm run generate:endpoints`, `npm run check:api-drift`, then integration and tenant isolation on the scratch DB, with and without `RLS_ENFORCEMENT_ENABLED=true`. `Clients`: `npm run typecheck`, `npm run i18n:audit:strict`, `npm run format-check`, `npx vitest run`, `npm run build`. Then Semgrep as in `feedback_semgrep_before_push.md`.
3. Browser check against a scratch copy of the DB: assign two people, duplicate skipped, past date refused, trainee marks complete in My training, Editor marks all complete, read-only role, row click does not fire from the Assigned column.
4. User guide, from the real screen labels: add a section to `shared/user-guide-content/content/training/training-tracking.ts`, add the Assigned column to its column list, and extend keywords at `shared/user-guide-content/userGuideConfig.ts:495`. Run the humanizer. Copy to `~/website/verifywise/content/user-guide/`: `training-tracking.ts` was identical to the website copy; `userGuideConfig.ts` is NOT, so edit that one by hand. Do not commit the website unless asked.
5. Add the cron time to `docs/technical/domains/training.md` if useful. Commit `feat(training): ...` with a detailed body. Do not stage `.superpowers/`.
6. `/code-review`, fix, push with `run_in_background: true`.
7. Open the PR into `develop`: the user asked for it explicitly ("Implement ... as a PR"), so no further confirmation. Summary only, no test plan, unassigned, no mention of AI. Use `Refs #5260` unless the user says to close it. List "Differences from the issue" and "Not in this PR" as below.

## Decisions already made (do not relitigate)

- #5260 is built here. The user asked after the earlier "another terminal owns it" note; that terminal is gone and left no branch, worktree or PR.
- One row per person with `user_id`, instead of the issue's `subject_type`/`subject_id`: per-person completion needs it, and a group can expand to rows later.
- Overdue is derived from the due date, not stored, so it cannot go stale.
- Due date is required.
- A "My training" tab at `/training/my-training`, and notifications link there: the old link opened an edit form.
- "Mark all complete" is an explicit action in place of the issue's auto-complete: a finished training record does not prove each person took it.
- Reminders: one before (within 7 days), one after the due date.
- Not in this PR: groups (#5253 does not exist yet), AI app `required_training_id` picker, advisor tools, change history for assignments.
- v2.6.7 notes follow the v2.6.6 layout. Customer email covers the 6 released features and leaves out training.
- The website commit was a one-off authorization. Default remains that Claude does not commit there.
- LL144 findings stay deferred. Do not raise unprompted.

## Traps and hard-won facts

- The website repo's remote is `github`, not `origin`. `git push origin main` fails with exit 128.
- In the website, committing only part of the guide breaks it: `userGuideConfig.ts` registers articles whose content lives in other files. Screenshots in `public/images/user-guide/` must go with their articles.
- The website's `.next/prerender-manifest.json` has no guide articles, even existing ones, because they render on demand. An empty search there proves nothing. Serve the build and request the page.
- `curl -o` applies to the first URL only.
- `Agent` calls were rejected once by auto mode because a hook rewrites the input. Re-issue with the exact input quoted in the error.
- `grep --include=pattern-*` fails under zsh unless quoted.
- `gh api compare --paginate` printed the files, then failed with "cannot iterate over: null" on the empty page. The first page was good, but it caps at 300 files. Use local `git diff` on fetched tags.
- `/code-review <branch>` reviews against the LOCAL `develop`, which is stale, and can hard-reset the target worktree. Wait for it before touching the worktree.
- A worktree showing no changes at 27 minutes had 39 changed paths at 38. Agents read for a long time first; empty status was not a stall.
- Users can belong to several organizations (#5179). Check membership, not `users.organization_id`.
- `Servers` `npx jest <pattern>` can wipe the dev DB. Use `npm run test` or `npm run test:integration`.

## Open items

| Item | Blocking? |
|---|---|
| Agents' code unreviewed, gates unrun, no commit | Blocks the #5260 PR |
| Issue #5260 is assigned to a teammate | Not blocking; tell the user in the PR handoff |
| "Users or groups" in the customer sheet: this PR is users only | Not blocking the PR; the sheet wording needs it noted |
| AI app training picker and advisor tools from the issue's guide | Reason the PR says `Refs`, not `Closes`; user's call |
| Real emails never sent: external owner, AI app owner summary, new training emails | Test before the customer email goes out |
| Customer email steps not clicked through; external owner "save" step inferred from the PR and browser notes | Not blocking; check before sending |
| Customer's deployment version unknown | Check before sending the email |
| Customer sheet not updated to "Available" for rows 4, 5, 6, 8, 9a | User's task |
| 23 older website guide paths went live without their content being read | Not blocking; user approved committing them |
| Website deploy not confirmed | Not blocking |
| Sheet rows 2, 11 and anything past 13 not seen | Could raise the count of open asks |
| Disk at 98% | Could fail builds |
