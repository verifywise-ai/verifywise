# Handover: Copilot usage extension, part 2, Task 6 round 3 and the final checks left (2026-12-13, evening)

Follows `session-handover-2026-12-13-copilot-usage-part2-b.md`. Its decisions and traps still hold; its "Status", "Verified state" and "What is next" do not.

## Status
Safe to stop: no agent is running, everything is committed, nothing is pushed. Next action: Task 6 fix round 3 (five prompt replacements), instructions written, not started.

## Verified state
| Item | Value |
|---|---|
| Worktree, branch | `/Users/gorkemcetin/verifywise-copilot-usage`, `feature/copilot-usage` |
| HEAD | `31e06db021`, 51 commits above base `0c47a50bf0`, tree clean |
| Pushed | Nothing; no such branch on origin. **Never push, open a PR or merge until the user says so** |
| Servers on HEAD | `tsc --noEmit` 0; `tsconfig.copilot.json` 0; format clean; 915 unit and route tests in 17 suites |
| Database tests on HEAD | 123 passed in 5 files (4 integration, 1 isolation), with row-level security on, and again with it off |
| Clients on HEAD | typecheck 0; format clean; 521 tests passed in 35 files (ShadowAI and Extensions pages; sidebars and Inputs not rerun) |
| Reported by builders, not rerun | Servers build at `fc432cdb62`; Clients build and strict i18n audit at `af05b55467` (last client change) |
| Not run on HEAD | Full Servers and Clients suites, both builds, Semgrep |
| Preview | API `localhost:3055` and web `localhost:5190`, both 200, on the code of `af05b55467` or later. They belong to this Claude process: expect them to stop when it is closed |
| Preview database | `verifywise_it_copilot_usage`, not changed in this session |
| Recognition quality | **Not measured.** No model has been called |

## What is done
- Task 6, labelled prompts, scoring, script: `e944f0a4f7`, round 1 `f038feb82e`, round 2 `fc432cdb62`. 357 prompts in 312 conversations (en, de, fr); 126 held back, 62 of them real cases. One finding open.
- Task 5b, asked for by the user: the tab is called "Sensitive uses", is explained, and is hidden from customers: `60af462571`, `af05b55467`. Reviewed clean, seen in Chrome.
- Task 7, docs: `31e06db021`. **Not reviewed.**
- Research on checking files: `docs/research/copilot-file-checks-2026-12-13.md` (this repository, untracked).
- Test kit for it: `~/verifywise-private/copilot-test/file-test/` (`CHECKLIST.md`, 9 files, `read.js`). The script was tried on the test account and works.

## What is next
Use superpowers:subagent-driven-development. Workspace W = `.superpowers/sdd/2026-12-13-copilot-usage-2-purposes/` in the worktree; `progress.md` there is the source of truth, with 23 rulings.
1. Task 6 round 3: one builder with `W/task-6-findings-3.md`, `task-6-brief.md`, `task-6-dispatch.md`, `task-6-report.md`; base = HEAD. Then `review-package` and a scoped re-review. Ruling 23: this is the last search for pairs.
2. Review Task 7 (`fc432cdb62..31e06db021`) against `task-7-brief.md` and `task-7-dispatch.md`. Then one docs commit with its findings and ruling 22 (about six of the 62 held-back real cases are close to the starter examples).
3. Full gates: both builds, Clients strict i18n audit and affected tests, Servers suites, `it.sh` with and without `rls`, Semgrep 1.178.0.
4. Whole-branch review (`references/final-review.md` in the skill), one fix wave, then report every ruling to the user.
5. Give the user the command for measuring. Tell them the number of calls first (312 to 624 today; the dry run prints it). They set `COPILOT_USAGE_EVAL_PROVIDER`, `_MODEL` and `_KEY` in their own terminal and run `npm run eval:copilot-usage` in `Servers`. Not before round 3 is done.

**When the user reports the uploads of the file test:** they send a start time with time zone and the skipped tests. Source `env3.sh` (see the previous handover), then `node read.js <start time in UTC>` in the kit's folder. Read again after a day. Build "name and type" only if file names appear on the prompt itself. The tests must happen before the Microsoft trial ends on January 12, 2027.

## Decisions already made, do not reopen
- User: local only. "Sensitive uses" instead of "Purposes" on screen, and the tab is hidden until prompts are checked against the list (part 3).
- User: customers asked for checks of uploaded files. The goal is to find risky uses, not to block. No decision to build yet; it waits for the test.
- The tab shows only with `COPILOT_USAGE_PROMPT_PREVIEW=true` (ruling 17). The page needs `extension.admin` until part 3, which must restore access for `organization.admin` alone.
- Code, routes, table, `?tab=purposes` and the stored value `prohibited` keep their names; the screen says "Not allowed" (rulings 18, 20).
- A `likely` on an "unclear" prompt counts as wrong. No held-back prompt checked means "Not measured", exit 2 (ruling 21).
- Prompts close to the starter examples stay in the set (ruling 22).

## Traps
- zsh does not split `$F` into words: `jest --runTestsByPath $F` ran nothing, and a pipe into `tail` hid it behind exit 0. Use `xargs` or an array, and look for the "Tests:" line.
- Pairs in the prompt set also hide inside one language. Two rounds missed some; compare a new prompt with every one of the same purpose.
- A builder's `npm run build` rewrites `Servers/dist` under the running preview API; restart the API for server changes. Check `DB_NAME` first.
- Never run integration tests on `verifywise_it_copilot_usage`; `it.sh` uses the `_p2` database. Never `npx jest` in Servers.
- Opening Overview or Prompts in the preview reads real prompts and writes an audit log entry. `?tab=purposes` does neither.
- "Custom" model providers cannot be measured: the script has no variable for an address.

## Open items
- **Blocks measuring:** round 3. **Blocks accuracy claims:** the measurement itself.
- **Blocks a pilot:** fluent check of German and French, prompts included; lawyer's sign-off and privacy review; certificate storage on hosted deployments.
- **Date:** cancel the Microsoft trial by January 12, 2027, or it becomes a paid one-year plan.
- Limits of the measurement, for any result: this set only; nearly half its prompts are real cases (161 of 357), real use has far fewer; long prompts are only in the open part; conversations over 20 prompts are not measured.
- Not blocking: no user guide article (due in the pull request that opens the tab); the audit log shows "rule: prohibited"; "No owner" also shows for an owner who left; `canOpenSettings` is always true until part 3; deletion-race tests use a 500 ms window.
