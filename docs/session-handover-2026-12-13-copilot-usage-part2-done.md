# Handover: Copilot usage extension, part 2 built and reviewed (2026-12-13, night)

Follows `session-handover-2026-12-13-copilot-usage-part2-c.md`. Its "Status", "Verified state" and "What is next" no longer hold; its decisions and traps do.

## Status
Safe to stop: part 2 is complete, reviewed and committed locally; nothing is pushed. Next action is the user's: run the measurement (command below), or say what to do with the branch.

## Verified state
| Item | Value |
|---|---|
| Worktree, branch | `/Users/gorkemcetin/verifywise-copilot-usage`, `feature/copilot-usage` |
| HEAD | `760e40ee31`, 55 commits above base `0c47a50bf0`, tree clean |
| Pushed | Nothing; no such branch on origin. **Never push, open a PR or merge until the user says so** |
| Semgrep 1.178.0 | 0 new findings against `0c47a50bf0` |
| Servers | build, `tsconfig.copilot.json`, format, both translation checks pass; unit suite 36,930 passed, 5 skipped |
| Clients | typecheck, build, format, strict translation audit pass; 14,401 passed, 5 skipped |
| Database tests, row-level security off | 123 of 123 in 5 files |
| Database tests, row-level security on | 123 of 123 in 5 files on the last run (80 s). The first run had 121 of 123: two setup timeouts, see Traps and ruling 29 |
| Preview | API `localhost:3055`, web `localhost:5190`, both 200. They belong to this Claude process and stop when it is closed. **The API still runs the server code from before the final fix wave**; the web side is current |
| Preview database | `verifywise_it_copilot_usage`: 6 purposes, 1 approval, connection active; not changed in this session |
| Recognition quality | **Not measured.** No model has been called |
| Not checked | Merge with today's develop (the branch base is older); full tenant-isolation folder; a fluent reader for German, French and Spanish |

## What is done in this session
- `884f8cd993` Task 6 round 3: five repeated prompts replaced; held-back part unchanged.
- `a000f28271` Task 7 follow-up: eight minor points of the docs review and ruling 22.
- `32f53e52a6` final fix wave: the second ask keeps the context between failed prompts; a UTC note under the approval dates (seen in Chrome, form and table); additions and deletions are logged as Create and Delete; French "évaluateur".
- `760e40ee31` de-180 asks for a review of a contract template again.
- Whole-branch review of `670dc9b0d5..a000f28271`: 0 critical, 0 important, 7 minor. Re-review of the fix wave: all six items fixed, nothing new.

## What is next
1. **Measure (user).** 312 conversations, 356 prompts: 312 to 624 model calls, paid with the user's key. In their own terminal, in `/Users/gorkemcetin/verifywise-copilot-usage/Servers`, set `COPILOT_USAGE_EVAL_PROVIDER`, `COPILOT_USAGE_EVAL_MODEL` and `COPILOT_USAGE_EVAL_KEY`, then `npm run eval:copilot-usage`. Without them it is a dry run. Never ask for the key in the chat. Targets, on the held-back part: 90% of `likely` results right, 80% of real cases found. Watch the share of "not checked": the second ask can repeat the first one's content.
2. **Branch (user):** keep it local, or push and open a pull request. Before a pull request: bring in develop and run the gates again (`gates.sh`, see below).
3. **Part 3** (reading prompts on a schedule and checking them) needs its own plan. It must: show the Sensitive uses tab again; restore the page for people with only `organization.admin`; follow the notes for the sync in `extensions.md`; bring the recognition code into the build's type check; correct the catalog sentence "does not read prompts yet"; share the two similar helpers.
4. **File test (user):** when the uploads of `~/verifywise-private/copilot-test/file-test/CHECKLIST.md` are done, follow the paragraph about it in the previous handover. Before January 12, 2027.

Workspace W = `.superpowers/sdd/2026-12-13-copilot-usage-2-purposes/` in the worktree: `progress.md` (ledger with 29 rulings), `final-review.md` (all deferred points, with reasons), `gates.sh` and `gate-logs/`. `gates.sh` uses this session's scratch paths for Semgrep and the clone; change them first. W is kept because part 3 needs its notes.

## Decisions already made, do not reopen
- Those of the previous handover: local only, "Sensitive uses", tab hidden until prompts are checked, find and not block, no file checks before the test.
- Ruling 23: no more search for pairs in the prompts. Similar ones that are left touch 3 of the 62 held-back real cases.
- Ruling 25: the final review covered part 2 only; part 1 had its own.
- Ruling 28: three minor points wait for part 3 (type check of the recognition code, catalog sentence, similar helpers).
- Ruling 29: the two timeouts with row-level security on are judged slow test cleanup, not a fault of the code.

## Traps
- **Do not close the lid during database tests.** One run lost 31 minutes to sleep and reported 4 failures. `pmset -g log` shows it.
- `cleanupDatabase` took up to 21 s on the loaded machine, close enough to the 60 s limit of a hook. After a timeout, Jest starts the next test while the old cleanup runs, so the errors that follow look like lock problems. Run the file alone before looking for a bug.
- `npm run test:unit` uses `--detectOpenHandles` and crawls. Use the form without it, as in `gates.sh`.
- Other sessions load this machine too; check `uptime` before trusting a timeout, and do not stop their processes.
- Run Semgrep on a scratch clone, not in the worktree.

## Open items
- **Blocks accuracy claims and part 3's launch:** the measurement.
- **Blocks a pilot:** fluent check of German and French; lawyer's sign-off and privacy review; certificate storage on hosted deployments.
- **Date:** cancel the Microsoft trial by January 12, 2027, or it becomes a paid one-year plan.
- Not blocking: the rest of the deferred points in `final-review.md`; the user guide article is due in the pull request that opens the tab.
