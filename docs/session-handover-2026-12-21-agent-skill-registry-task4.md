# Handover 2026-12-21 (night): agent skill registry, Tasks 1-3 done, Task 4 next

**Status:** safe to stop. Next action: dispatch Task 4 (Skills tab and form). Replaces `session-handover-2026-12-21-agent-skill-registry.md`, whose RFI open items still hold.

## Verified state
| Item | Value |
|---|---|
| Worktree | `~/verifywise-registry`, branch `feat/agent-skill-registry`, HEAD `42fa3ac341`, clean |
| Remote | Branch NOT on origin. 11 commits ahead of `origin/develop` (5 docs, 6 code), 0 behind at the last fetch |
| Static checks | `node scripts/claude/check.mjs`: 7 of 7 PASS (prettier, types, eslint in both packages; strict i18n audit in Clients) |
| Skill integration tests | 84/84 with RLS off and 84/84 with RLS on (implementer's report, not rerun by the controller) |
| Full Servers unit suite, Node 22.21.1 | 37,976 passed, 12 FAILED, 5 skipped; 1,200 of 1,206 suites; 2,456 s |
| The 6 failing files alone | Node 24.19.0: 888/888 pass. Node 22.21.1: 886 pass, 2 fail (`fda.test.ts`, `ftcCompetition.test.ts`, windows-1252 decoding) |
| Same suite, Node 24.19.0 | crashed with exit 139 before any result |
| NOT run | full Clients suite, full integration suite, Semgrep, CI, a comparison run of the 12 failures on `develop` |
| Databases | dev database has no `agent_skills` table (not migrated). Scratch `verifywise_it_registry` is migrated |
| Ports, agents | 3000, 5173, 8000, 8100 down. No subagents or background commands of this session |

The branch changes none of the 6 failing test files. The other 10 failures did not recur alone: at least two were 5 s timeouts, one a stack overflow in a 5 MB regex test, and `user.ctrl` had mock mismatches. Load is the likely cause; it is not proven.

## What is done
- Task 1, tables, permissions, switch: `df6757c1f1`, `17c74376f5` (same-organization foreign keys)
- Task 2, rules and API: `265314245c`, `2be3918b15` (organization feature settings now save)
- Task 3, Home count and notices: `efe45671b4`, `42fa3ac341` (stored notice test)
- Each task had an independent review and a clean re-review.

## What is next
1. Use `superpowers:subagent-driven-development` from `~/verifywise-registry`. Read the ledger first; it is the source of truth: `.superpowers/sdd/2026-12-21-agent-skill-registry-skills/progress.md` (rulings 1-16, deferred minors). Briefs and reports are beside it.
2. Dispatch Task 4 with BASE `42fa3ac341` and `task-4-brief.md`. API response shapes are in `task-2-report.md`; the screens are in spec section 6 (lines 222-261).
3. Task 5 (skill page, review drawer, agent card, settings switch), then Task 6 (docs, full gates).
4. `/code-review` on the full range, fix, Semgrep, push, open the PR. Merge only when the user asks.
5. Then the audit ledger PR (below), then the plan for part 2 (teams, Agent Control key links, agent page cards).

## Decisions: do not relitigate
- User, 2026-12-21: turning the audit ledger off or on is always recorded in the ledger with who did it. Separate small PR after the skills PR, in the same release. The "off" entry must be written before the ledger stops accepting entries.
- Settings row is inserted when missing under a per-organization lock, with no unique index: that would mean deleting duplicate rows in a migration (Ruling 12).
- An organization's audit retention period also prunes skill history; version rows stay (Ruling 3). Deleting an account clears who approved (Ruling 5).
- Home label is "Skills waiting for review" (Ruling 14). Admins may create skills without the write permission (Ruling 7).
- Earlier user decisions stand: self-approval allowed, second-person switch off by default, no group sharing, Auditors read only.

## Traps
- Never run the sequelize CLI or plain `npx jest <pattern>` in `Servers`: both can hit the dev database. Integration command and environment: `task-2-report.md`, `DB_NAME=verifywise_it_registry`.
- `npm run test -- --maxWorkers=2` in `Servers` did not pass the flag to jest: npm took it as its own config. Call `node_modules/jest/bin/jest.js` directly, with both ignore patterns.
- The local default is Node 24, CI uses Node 22. The two windows-1252 tests fail only on 22.21.1 here; check CI before touching them.
- The full unit suite took 41 minutes. Use `--shard` parts.
- `logExport` and `siemExport` integration tests fail locally (28 tests): the scratch database has no AI Gateway tables. Not caused by this branch.
- PATCH /feature-settings used to answer 200 while saving nothing. A test that inserted the row itself hid it.

## Open items
- PR text must say: the audit ledger off switch now works; `lifecycle_enabled` now saves too, but nothing was found that reads it. Not blocking.
- Task 6: correct the spec's "history always stays", document the account-deletion effect, and check the docs for retention.
- Deferred minors for the final review: 753-line service; `GET /agent-skills/:id` returns the full text of every version; decisions wait for the email; "No comment." shown in quotes and an empty line in the shared email templates; a notice link can answer 404.
- The 12 unit failures: confirm they also occur on `develop`, or that CI is green. **Blocking for the merge, not for Task 4.**
- RFI due 2026-12-31 17:00 MST, no draft yet. Needed from the user: pricing, references, contacts, 6.5-6.8. Blocking for the RFI.
