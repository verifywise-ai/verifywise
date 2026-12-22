# Handover: 2026-10-18 (early hours)

This supersedes `docs/session-handover-2026-10-17-latenight.md`. The source of truth for LL 144 is the ledger at `.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/progress.md`. That folder is excluded from git. There are two identical copies, one in the main checkout and one in `../verifywise-ll144-12b`, and both end with the new "Task 13 (2026-10-17 late, controller)" entry. The ledger has the details; this file only summarises them.

## Status

Not quite safe to stop. A subagent may still be running round 8 of the Task 13 fixes in `/Users/gorkemcetin/verifywise-ll144-12b`, with an uncommitted edit in `ProfileWizard.tsx` at handover. **The single next action:** look for a "Review fixes (round 8)" section in `task-13-report.md`. If it is there, re-run the gates and review the diff of round 8 only. If it is not, the agent died: decide from `git status` and `git diff` whether to finish the work or discard it.

## Verified state (checked at handover)

| Item | Value |
|---|---|
| PR #5015 (log fix) | **MERGED** 2026-10-18T02:34:20Z, merge commit `02d371e0a`, head `1fabd5b2d` |
| Log-fix worktree `/Users/gorkemcetin/verifywise-logs-admin` | `fix/logger-logs-admin-only` level with origin, clean. Can be removed once the user agrees. Local backup branch `backup/port-widening-b2e7c935b` (the token-level widening that was rejected) |
| Task 13 worktree `/Users/gorkemcetin/verifywise-ll144-12b` | `feat/ll144-task-13`, HEAD `584273194`, **no upstream (never pushed)**, 0 commits after `584273194`. **Uncommitted: ` M Clients/src/presentation/pages/BiasAudit/ProfileWizard.tsx`** (round 8 in progress) |
| Task 13 gates, last verified by me on `584273194` | Clients: vitest (BiasAudit + `src/application` + `src/presentation/utils`) 291 files **3435/3435**; typecheck 0; `i18n:audit:strict` 0 gaps de/fr/es; format-check 0; lint 0 errors / 4533 warnings (all were there before). Servers: build 0; jest `services/biasAudit` + `biasAudit.ctrl.test.ts` 24 suites **585/585**; api-drift 857/857 |
| Gates on the round-8 work | **NOT RUN** (the subagent was still writing) |
| Main checkout `/Users/gorkemcetin/verifywise` | `feat/ll144-self-service-module`, 37 commits behind origin; only `.claude/*` modified (never commit those) |
| Processes | **None listening** on :3000, :5173, :8000 or :8100 (curl to 127.0.0.1 returned 000 and lsof found no listener). The dev stack is down |
| Database | No dev-DB changes this session. Every Servers jest run excluded integration tests |

## What is done

- PR #5015 log fix, merged. This session's commits on it:
  - `e84a208ec` ports are checked by a plain scan, which clears CodeQL alert #1566.
  - `edb9076a8` tests pin the strict port boundary.
  - `718c5361d`, `3c987dbaa`, `1fabd5b2d` tests pin today's output for passwords that contain whitespace (a known gap).
- Task 13 (LL 144 pages), all local on `feat/ll144-task-13`:
  - Implementation `32988ac85..3358508ee`.
  - Fix rounds 1–7: `81fe05684..2e5e306c2`, `3359d6552..13c4bad33`, `fc129a33c..30169a1d7`, `e0b518d81..223bca055`, `a321f9d95..e8ed55ab5`, `cd494c85a..02d95649b`, `609d1a59b..584273194`. The ledger has what each round changed.
  - Server changes in those rounds:
    - The profile view returns `attestedDecision`.
    - `GET /questions` returns the full question set.
    - `runService` refuses out of scope and an open cutoff with 409 (was 400).
    - Swagger for `POST /runs` is updated.

## What is next

1. **Round 8 result.** Read the end of `/Users/gorkemcetin/verifywise-ll144-12b/.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/task-13-report.md`.
   - **Round 8 should fix:**
     - the wizard key no longer contains version, project or framework;
     - the sent keys are dropped from `edits` when a save succeeds, and any edit equal to the saved answer is pruned;
     - the "No score yet" / no-"null%" test is restored;
     - new flow tests: a 409 keeps the user's edits, and a colleague's answer shows after a refetch;
     - the reload notice moves to page level, with a "Try again" button, and clears itself;
     - `update()` builds from `prev[key]`;
     - the reason Save is blocked is shown;
     - the `blocked` variant is removed from `StancePanel`.
   - **Then run the gates** from the worktree:
     - `cd Clients`: `npx vitest run src/presentation/pages/BiasAudit src/application src/presentation/utils`, then `npm run typecheck`, `npm run i18n:audit:strict`, `npm run format-check`, `npm run lint`.
     - `cd Servers`: `npm run build`, then `npx jest --testPathIgnorePatterns=/tests/integration/ --forceExit services/biasAudit controllers/__tests__/biasAudit.ctrl.test.ts`, then `npm run check:api-drift`.
   - **Then review:** `/code-review 584273194..<new head>`. Act **only** on regressions and on data loss. Then stop fixing Task 13.
2. Ask the user: (a) should the summary's open items follow the attested version or the draft? (Today: the draft.) (b) Push `feat/ll144-task-13`? (c) Fix the two stance-PDF leaks (open items 1 and 2) as a separate task?
3. LL 144 Task 13b (`task-13b-brief.md`), then Task 14 (`task-14-brief.md`), then plan 3 (10 tasks, not started).

## Decisions already made: do not relitigate

- **Strict URL ports in redaction** (user, 2026-10-17): a port ends only at `/` or at the end of the token. Five review rounds of widening each leaked a password. At the token level, JSON structure after a closing quote looks the same as a password containing those characters. The JSON over-redaction is accepted. The real fix is a follow-up: redact JSON log lines field by field.
- **Task 13 "simplify and stop"** (user): don't reconcile on-screen state after "save OK, reload failed". Show a reload notice instead, and lock the inputs while a write is pending. Stop fixing after round 8, except for regressions or data loss.
- **The server decides how vetoes are counted**: every `VETO_KEYS` entry is unconditional and the client mirrors that. The hidden-conditional-veto deadlock can't happen today, because no veto has an `appliesWhen`.
- Runs are refused with 409 for out of scope and for an open cutoff. Upload and mapping faults stay 400.
- The audit-ledger CSV export stays unredacted, because its rows have to match `entry_hash`. The server log stays Admin-only.
- Task 13 creates `aedtBiasAuditService.ts`. Never touch the Evals `biasAuditService.ts`. No claims about past clients anywhere.
- Accepted and not fixed in Task 13: raw question keys in the rare 409 attest refusal, and the presentation import in `mrm.repository` (MRM code, pre-existing).
- `/code-review` runs after every task and before every push, fix commits included (standing order).

## Traps and hard-won facts

- **Fixing one review finding at a time doesn't converge here.**
  - **Redaction:** 5 rounds. Each widening of the port rule leaked a new password.
  - **Task 13:** 8 rounds. Each fix round added state-handling code, and the next review found bugs in it.
  - **What ended both:** the user picking a simpler design, and fixes that remove code instead of adding it.
  - **For the next review:** give it the settled list and ask only for regressions.
- **I wrote two wrong fix instructions myself.**
  - Round 2: "filter vetoes like the server". The server doesn't filter vetoes.
  - Round 3: "refetch on 409/422". `createRun` actually sent 400 for a stale profile, and the tests passed only because they faked statuses the server never sends.
  - **Lesson:** check the server's real statuses and behaviour in code before writing an instruction.
- **The page tests mocked React Query mutations out of order**, calling the per-call `onSuccess` before the hook's `onSettled`. That hid two bugs in round 6. Round 7 added flow tests that use a real QueryClient; keep using them.
- **`/code-review <hash>..HEAD` from the main checkout resolves `HEAD` in the main checkout**, which is a different branch. Always pass explicit hashes for work in a worktree.
- **The log-fix worktree's `Servers/node_modules` is a symlink to the 12b worktree's.** Its jest workers therefore show up in `ps` under the 12b path. `Clients/node_modules` lives in `../verifywise-vk-chips2`.
- **The machine was heavily loaded.** One redaction run took 289 s. A `user.ctrl` test failed once under load and passed on its own. Rerun a suspicious failure alone before you believe it.
- **Never write probe `.ts` files in the main checkout**, because tsc-watch restarts the backend. Probes go inside a package's jest roots in a worktree, and you delete them afterwards.
- **Never run `npx jest <pattern>` in Servers without `--testPathIgnorePatterns=/tests/integration/`.** It can TRUNCATE the dev database. Never use the sequelize CLI.

## Open items

1. **Leak, not fixed, separate task:** `Servers/services/policies/policyExporter.ts:41-56` reads files through the unfiltered `getFileById`. A stance PDF can end up embedded in a policy DOCX exported by any org member: file ids are sequential and the policy routes only check the login token. Not tested end to end. *Not blocking Task 13. Should be fixed before the LL 144 module ships.*
2. **Leak, not fixed:** the advisor tools in `Servers/advisor/functions/fileManagementFunctions.ts:25-89` (the list, the `entity_type` branch and `getFileDetail`) list stance PDFs without `VISIBLE_FILE_SQL`. *Not blocking Task 13. Should be fixed before the module ships.*
3. **Task 13 round 8:** uncommitted, gates not run, not reviewed. *Blocks Task 13b.*
4. **Known limitation of round 7:** "write OK, reload failed" detection relies on React Query v5 running the awaited `onSettled` before the per-call `onSuccess`. The flow tests pin that order. *Not blocking.*
5. **Untranslated-by-a-human strings:** the de/fr/es strings added in Task 13 were written by the agent and no native speaker has checked them. *Not blocking.*
6. **Redaction follow-ups, none started:**
   - redact JSON log lines field by field;
   - passwords containing whitespace leak (tests pin the current output);
   - IPv6 hosts like `[::1]:3000` are over-redacted.
   *Not blocking.*
7. **Still open from older handovers:**
   - the DailyRotateFile `'error'` event has no listener;
   - `getLogsQuery` reads files synchronously and misses rotated logs;
   - the gateway follow-ups;
   - the evidence-AI work-in-progress in `../verifywise-evidence-ai`;
   - PRs #5014 and #4198.
   *Not blocking.*
8. **Cleanup the user should approve:** remove the `../verifywise-logs-admin` worktree and the `backup/port-widening-b2e7c935b` branch. *Not blocking.*
