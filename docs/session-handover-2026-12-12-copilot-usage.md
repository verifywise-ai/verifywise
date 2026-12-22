# Handover: Microsoft 365 Copilot usage extension (2026-12-12)

## Status

Safe to stop. Part 1 of 4 is under way: Task 1 of 7 is built and reviewed, Task 2 is not started. **Next action: dispatch Task 2 (Microsoft sign-in and Graph client).**

## Verified state

| Item | Value |
|---|---|
| Worktree | `/Users/gorkemcetin/verifywise-copilot-usage`, branch `feature/copilot-usage` |
| HEAD | `1163c64a43`, 7 commits ahead of `origin/develop` |
| Pushed | Nothing. No remote branch, upstream unset on purpose |
| Tree | Clean |
| Servers build | exit 0 |
| Servers format-check | exit 0 |
| Unit tests, re-run at handover | 3 suites, 69 tests passed (availability and gate 24, extensionService 45) |
| Integration, from the Task 1 report, not re-run | 2 suites, 86 tests passed on scratch DB `verifywise_it_copilot_usage`; migration up, down, up ran there |
| Not run | Full Servers unit suite, Clients gates (no client code yet, only an SVG), Semgrep |
| Dev database | Not migrated by this work. The scratch DB still exists |
| Processes | None from this work. Postgres 5432 and Redis 6379 are up; nothing listens on 3000, 5173, 8000 or 8100 |
| Subagents | None running |

## Source of truth

- Spec (approved): `docs/superpowers/specs/2026-12-12-copilot-usage-design.md` in the worktree
- Plan, part 1: `docs/superpowers/plans/2026-12-12-copilot-usage-1-connection.md`
- Ledger, briefs, reports: `.superpowers/sdd/2026-12-12-copilot-usage-1-connection/` (git-ignored; `git clean -fdx` deletes it)
- Input: `~/Desktop/VerifyWise-Copilot-Feasibility.pdf`

## What is done

- Spec and fixes: `41821c2418`, `6eeef64f9d`, `637914d8ba`, `ce063ed275`, `1163c64a43`
- Plan for part 1: `c3c67d0dbe`
- Task 1, tables, catalog row and pilot availability: `04de0abe8a`. Review: 0 critical, 0 important, 4 minor

## What is next

1. Use superpowers:subagent-driven-development on the part 1 plan, from the worktree. Read the ledger first; do not redo Task 1.
2. Record `git rev-parse HEAD` as BASE, run the skill's `scripts/task-brief <plan> 2`, dispatch one implementer, then one reviewer. Copy the constraints from the plan's Global Constraints.
3. Tasks 3 to 7 in order, then the whole-branch review. Parts 2 (purposes, approvals, recognition), 3 (sync, findings, coverage, retention) and 4 (screens, employee pages, View prompt, guide) each need their own plan.

## Decisions already made, do not relitigate

User decisions:
- Copilot only. No ChatGPT or Claude connector. A customer uses Copilot.
- VerifyWise cloud only. One multi-tenant Microsoft app.
- **Local only for now.** The GitHub repo is public and this shows roadmap. No push, no PR.
- Findings name employees, and there is a page per employee.
- Only purposes on the customer's list are flagged. Suggesting unlisted ones comes later.
- The customer's own LLM key reads the prompts.
- New prompts only, no backfill.
- A lawyer's sign-off is enough to start the pilot if Microsoft does not reply.
- The user does not want to read specs. Ask questions one at a time, in plain words.

Settled by evidence:
- Scheduled export, not change notifications: Microsoft labels notifications preview.
- The tenant comes from the verified ID token, never from the consent callback's `tenant` value. Microsoft warns against trusting it, and it would let one customer attach another's data.
- Prompt text is never stored. The model returns only ids and fixed codes; fixed rules decide.

My calls, shown to the user without objection: employee pages need a separate reviewer setting and visits are logged; no scores or rankings; a switch turns names off; 90-day default retention; 5,000 prompts a day.

## Traps and hard-won facts

- Never `npx jest` in Servers: it can wipe the dev DB. Use `./node_modules/.bin/jest --maxWorkers=2 --runTestsByPath <files>`. Integration tests only on the scratch DB.
- `git worktree add -b <branch> origin/develop` set `origin/develop` as upstream. It is now unset. Keep it so.
- `scripts/migrationConfig.ts` is a legacy copy list. New tables do not belong there, although the extensions doc and the plan say so.
- The tenant registry's coverage test needs the isolation test file to exist. A minimal one does; Task 5 extends it.
- `callModelOnce` logs provider error text, which could carry prompt text. Part 2 must add a fixed-code option.
- An approved use case must be linked to the Copilot app before it can cover anything; pending and organizational ones cannot be linked (`aiAppProject.utils.ts`).
- My earlier advice that Microsoft's written answer was required was too strict. Its API overview names compliance monitoring as a purpose, and no contact for terms questions was found.
- The `wids` claim as proof of the administrator role is an assumption until checked in a test tenant.

## Open items

Blocking real customer data, not the build:
- Lawyer reviews terms section 3(b)(18) "human directed" and 5(a) consent.
- Privacy review: data processing agreement, subprocessors, DPIA template, works councils, EU AI Act Annex III point 4(b).
- Microsoft 365 test tenant with a Copilot licence. The spec lists what to confirm there.

Not blocking:
- The user has a draft message to Microsoft from this chat. Not known to be sent. Questions: which terms govern the export API; is this "human directed"; is admin consent enough if employees are informed; may the customer's AI provider process prompts; is certification needed.
- Task 5: check that `updateConfiguration` cannot be reached for an organization taken off the pilot list.
- Task 7: the catalog `documentation_url` may point at a page that does not exist.
- For the Gartner briefing: policy clauses are on `develop` but not in v2.8.0, so do not present them as released. The local Chrome monitor copy has no Microsoft 365 Copilot addresses.
