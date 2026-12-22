# Handover: Copilot usage extension, part 2, Tasks 2 to 5 done (2026-12-13, afternoon)

Follows `session-handover-2026-12-13-copilot-usage-part2.md`. Its decisions and traps still hold; its "Status", "Verified state" and "What is next" do not.

## Status
Safe to stop: no agent is running, everything is committed, nothing is pushed. Next action: build part 2 Task 6 (labelled prompts, scoring, script). It is not started; its instructions are written.

## Verified state
| Item | Value |
|---|---|
| Worktree, branch | `/Users/gorkemcetin/verifywise-copilot-usage`, `feature/copilot-usage` |
| HEAD | `fbb06239ee`, 45 commits above base `0c47a50bf0`, tree clean |
| Pushed | Nothing; no such branch on origin. **Never push, open a PR or merge until the user says so** |
| Servers gates on HEAD | `tsc --noEmit` exit 0; `tsconfig.copilot.json` check exit 0; format clean; 898 unit and route tests in 15 suites |
| Integration on HEAD | 94 passed in the 4 `copilotUsage.*` files, row-level security on |
| Clients gates on HEAD | typecheck exit 0; format clean; 963 tests in 53 files (ShadowAI, Extensions, both sidebars, Inputs) |
| Reported by the builder, not rerun | Clients build and strict i18n audit on HEAD |
| Not run on HEAD | Isolation test file, integration with row-level security off, full Servers and Clients suites, Semgrep (Task 7) |
| Preview | API `localhost:3055` and web `localhost:5190` both 200. Started from this session; check them after a restart. The API was started on `d625ce00b9`; later commits are client only |
| Preview database | `verifywise_it_copilot_usage`: part 2 migration applied, Microsoft connection active, 2 teams, 6 purposes (1 on), 1 approval |

## What is done
- Task 2, approvals: `53fd794b47`, review fixes `81736af463` (a real deadlock, reproduced, then fixed)
- Task 3, fixed rules: `ead9510f07`, `8700da9477`
- Task 4, recognition: `eeaabafc00`, review fixes `4ae91f2e86`
- Task 4b, asked for by the user: period choice 24 hours, 7 days, 30 days, all time: `b4fa7078c9`, fixes `d625ce00b9`
- Task 5, Purposes tab: `fdb74a54f0`, fixes `fbb06239ee`

All five are reviewed, with no critical or important finding open. Seen in Chrome against the preview server: all four periods, starter purposes, switching on with and without an owner, adding and editing an approval. Not seen in a browser: the Task 5 fixes.

## What is next
1. Task 6: dispatch one builder with `task-6-brief.md` and `task-6-dispatch.md` (11 rulings, they win over the brief), base `fbb06239ee`. Then `review-package` and a separate reviewer.
2. Measuring (Task 6 step 6) needs a key the user sets in their own terminal. Tell them the number of calls first. Without it, report "not measured".
3. Task 7: `task-7-brief.md`, docs and full gates, then the whole-branch review (`references/final-review.md` in the skill).

Source of truth: `progress.md` in `.superpowers/sdd/2026-12-13-copilot-usage-2-purposes/` of the worktree (git-ignored), with 16 rulings, briefs, findings and reports. Plan: `docs/superpowers/plans/2026-12-13-copilot-usage-2-purposes.md`. Use superpowers:subagent-driven-development; one build or test process at a time.

## Decisions already made, do not reopen
- User: local only. Copilot page offers last 24 hours, 7 days, 30 days and all time.
- Default period stays 7 days and the choice is remembered in the browser. "All time" starts 2023-01-01, meaning what Microsoft still keeps.
- When our 30-second limit ends a read, the message says only that it took too long. Partial numbers are never shown.
- Saving an approval, edits included, links the use case again. If it cannot be linked, the approval can only be deleted.
- A person removed while saving gets 403 `not_a_member`.
- `about_real_people`: criteria to be applied to real applicants or employees count as "yes"; "no" is tests, fiction and general questions.
- `recognizePrompts` refuses repeated ids and does not use an answer wrapped in prose (`noSalvage`), because an employee could have written it.
- Approvals are managed in an expandable row of the purpose.

## Traps
- `npm run build` and `tsc --noEmit` do not type-check `outcome.ts`, `recognition.ts` and `recognitionPrompt.ts`: nothing imports them yet. From `Servers` also run `node_modules/.bin/tsc -p <workspace>/tsconfig.copilot.json`.
- Never run integration tests on `verifywise_it_copilot_usage`. Use `it.sh [rls] <files>` from the workspace. Never `npx jest` in Servers.
- The preview API loads `Servers/dist` at start: server changes need a build and a restart. Start: source `/private/tmp/claude-501/s/972601992509/scratchpad/preview/env3.sh`, check `DB_NAME`, then run `serve.js` from that folder, in `Servers`. It sources `env2.sh` and `../env.sh` there. `~/verifywise-private/copilot-test/preview/` has copies of all but `env.sh`.
- Each read of the Copilot page is written to the audit log, also one made by a test script. `previewPrompts` takes `{ period: "24h" }`, not a string.
- Charts look empty for about a second while the bars animate.
- On the test tenant every period shows the same 2 prompts. 3 of 4 people are not readable, probably for lack of a licence.

## Open items
- **Blocks accuracy claims:** recognition has never run with a real model. Watch the "not checked" share: a model that wraps its JSON in prose gives only that.
- **Blocks a pilot:** fluent check of German and French texts; lawyer's sign-off and privacy review; certificate storage on hosted deployments.
- **Date:** cancel the Microsoft trial by January 12, 2027, or it becomes a paid one-year plan.
- For part 3's sync: call `recognizePrompts` once per person and drop repeated interactions first; pass stored (normalized) group ids to `decideOutcome`; oversized groups fail twice; a late `json_schema` rejection can outlive the deadline.
- For Task 7: `extensions.md` still says every Copilot route needs `extension.admin`; correct the spec's sentence on `callModelOnce`.
- Not blocking: "All time" with many people is untested; deletion-race tests use a 500 ms window and could be flaky in CI; Purposes depends on the settings request for someone with both permissions; line breaks inside an example are split on editing; German at 390 px is 91 px too wide because of the shared header button.
- Preview leftovers from testing: use case "Performance review drafts", Copilot app chosen in settings, one approval. The user was told.
