# Session handover — 2026-11-18 (Use cases + Models audit, PR G), fourth

Replaces `docs/session-handover-2026-11-17-ucm-3.md`. Ledger: memory file `use-cases-models-audit-2026-11-17.md` (+ MEMORY.md line).

## Status

Safe to stop. PR G is committed but NOT pushed and has no PR. Code review round 2 FINISHED just before stopping. Its 10 findings, with triage (8 fix, 1 fix-if-simple, 1 dismissed), are in `~/verifywise-ucm-g/.superpowers/ucm-g/review-round2.md`. None are fixed yet. Next action: merge origin/develop into `~/verifywise-ucm-g` (one conflict, below), then fix the round-2 items.

## Verified state (2026-11-18)

| Item | State |
|---|---|
| Audit PRs A–F | ALL MERGED: #5424 A, #5425 B, #5426 C (which includes F #5433), #5427 D, #5429 E. Also merged: #5428 (demo loader), #5432, #5436 (CI), #5434 (picomatch waiver) |
| PR G branch | `fix/model-governance-rules`, worktree `~/verifywise-ucm-g`, HEAD e051c858a8. Tree clean. **Not on origin.** Upstream still points at the merged `fix/model-data-integrity`: ignore it and push with `git push -u origin fix/model-governance-rules` |
| PR G vs develop | **Conflicts** in `Servers/advisor/functions/useCaseFunctions.ts` only (`git merge-tree` against origin/develop 034de97230). Locales and backend-checks.yml auto-merge |
| PR G gates (agent, at e051c858a8, before develop gained B and D) | build 0; i18n:check-en OK; api-drift 997/997; format clean; full unit 740/740 suites, 12250 passed, 5 skipped; IT `modelWriteRules\|modelDataIntegrity\|modelTenantChecks\|advisor` 140/140; Clients typecheck 0, i18n strict 0 gaps, vitest 10 files 43 tests; Semgrep 0 (`--baseline-commit origin/develop`) |
| PR G gates (mine, at fd29c78664, before round-1 fixes) | full unit 736/736, 12224 passed; IT 3 model suites 82/82; tenant-isolation 59/59 suites, 329/329 |
| Not verified | My own full unit + IT at e051c858a8 (only the agent ran them). Tenant-isolation after round 1. Anything after merging current develop |
| Running | Nothing of mine. Peer sessions verifywise-95, civicdesk-08, mp-* are not mine |
| Scratch DBs | `verifywise_it_ucm_a`…`_g` and `verifywise_it_pmm` still exist (mine). Other `verifywise_it_*` DBs are not from this audit; owners unknown, keep them |
| Website | `~/website/verifywise/content/user-guide/content/ai-governance/model-inventory.ts` = PR G version (uncommitted, as required) |
| #5431 (teammate's i18n PR) | I merged develop into it (2de4facd78, pushed). Its CI result after that is not checked |

## What is done

- PR G commits (21, on top of the F base): c6001ae3de … e051c858a8 (`git log --no-merges origin/develop..HEAD` in the worktree). Merge of develop: fd29c78664.
- Scope delivered in G:
  - M-M7 / M-M10 / M-L1.
  - Decision 9: approval rule `Servers/utils/modelApproval.utils.ts`, with R1, R2, R2b and R3.
  - Decision 12: model risk owner notices.
  - M-M5 in full, including the **advisor half**, now that #5424 has merged:
    - The advisor model and model-risk tools write through `services/modelInventory.service.ts` and `services/modelRisk.service.ts`.
    - Retire sets Retired.
    - The lifecycle tool refuses, because models have no phase field.
  - Plus fixes from 3 security-review findings and round-1 review (10 items).
- Merge conflicts resolved and pushed today (all merged since): B ×4, C ×1, D ×2, plus test-mock fixes for cross-PR breaks.

## What is next

1. In `~/verifywise-ucm-g`: `git fetch origin && git merge origin/develop`. Resolve `Servers/advisor/functions/useCaseFunctions.ts`. G moved `refuseUseCaseWrite` from that file to `advisor/functions/useCaseScope.ts`, while D (#5427) edited the file's imports and `actingRequesterId` usage. Keep D's last_updated changes and import the helper from useCaseScope. Locale conflicts, if any: session-scratchpad script `resolve_locale.py` (keeps both sides, adds the trailing comma mid-file, validates JSON). Rewrite it if the scratchpad is gone.
2. Build, then fix the round-2 findings in `.superpowers/ucm-g/review-round2.md` with one agent, giving it that file and `.superpowers/ucm-g/brief.md`. The most important are: model delete has no approval guard (#1), and three model write paths skip the services (#2: the advisor createModelRisk action, registerModel, and intake approval). Then run round 3, the last round: `/code-review high fix/model-governance-rules`. Never run it while tests run in that worktree.
3. Then MY OWN gates, one at a time:
   - `cd Servers && npx jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --maxWorkers=2 --forceExit`
   - `zsh ~/verifywise-ucm-g/.superpowers/ucm-g/it-ucm-g.sh "modelWriteRules|modelDataIntegrity|modelTenantChecks|advisor"`
   - then the same wrapper with `"tenant-isolation"`
   - Clients typecheck, i18n:audit:strict, format-check
   - Semgrep (venv `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/a6f78139-c25f-485a-a2aa-f5a6fdb9568f/scratchpad/semgrep-venv/bin`, baseline origin/develop)
4. Push (run_in_background) and open the PR **against develop** without asking (standing rule). Body:
   - findings M-M5, M-M7, M-M10, M-L1 and decisions 9 and 12;
   - the R2/R2b approval rule and why it is stricter than risks;
   - "a model with no approver can still be decided by any editor, as today";
   - the legacy behaviour changes: GET missing model 404 (was 204), malformed id 400, update status ""/null 400, approver "00"/"-1"/"1e3" 400, approver 0 still means none;
   - follow-ups (below);
   - no Test plan section, no AI mention.
   Use `gh api -X PATCH` for body edits.
5. Then PR G2, decision 10: the model risk level from the likelihood × severity formula (`Servers/utils/riskLevel.utils.ts`).
   - Plan: likelihood and severity become lists.
   - Map the formula's levels onto the model risk enum: No/Low → Low, Medium → Medium, High → High, Very high → Critical. Keep the 4-value enum.
   - Needs a migration and model risk form fields.
   - Stack on G or wait for its merge.
   Then PR H (U-L3–U-L9, U-L11, U-L12, M-M8, M-L3, M-L4, M-L8; decisions 3, 4, 6) and E2 (U-M6, advisor use case create/update through the service; unblocked since #5424 merged). Finding text: audit page https://claude.ai/artifact/TAkSqENNQuFK7viiQhBMNq (Artifact `read`; also session 07f78310 scratchpad `ucm-audit/page/index.html`, `F` array).
6. After G is open: remove the worktrees `~/verifywise-ucm-a`, `-b`, `-d`, `-e`, `-f`, `~/verifywise-pr5431`, `~/verifywise-pmm-fix` and the scratch DBs `verifywise_it_ucm_a`…`_f` and `_pmm`, after checking that nothing runs from them. Keep `~/verifywise-ucm-c`: ucm-g's node_modules symlinks to it.

## Decisions already made — do not relitigate

- All 13 audit decisions accepted as written (user, 2026-11-17).
- PR G scope is my call, reported to the user. G2 = decision 10 alone. The advisor half of M-M5 moved INTO G, because #5424 merged mid-session.
- Model approval R2 is stricter than risks: changing or clearing a saved approver needs that approver or an Admin, whatever the status. Models have no "Not required" fallback. R2b: a decided model with no approver gets one from a non-Admin only in a save that leaves the decision (security review). A model that never had an approver stays decidable by editors.
- Risk approvals (#5418) checked by me: no two-step bypass. Rule R4 means a risk with no approver can only be "Not required". No risk follow-up.
- M-L1 404 on legacy GET stays (accepted bug fix). Legacy approver 0 keeps meaning none; v1 strict.
- Open PRs without asking once reviewed + gates green + pushed. Never merge. No Test plan. Never git stash. One test runner at a time.

## Traps and hard-won facts

- **Every develop merge broke a test that mocks a module without a new export.** Each case below passed locally and failed only in CI:
  - `agentUpdateUseCase.test.ts` needed A's `getProjectAccessQuery`/`getUserRoleInOrganization`.
  - `frameworkBuild.test.ts` needed B's `getUsableUseCaseWorkflow`.
  After any develop merge, run the full unit suite, not just the build.
- **CI frontend shards fail without naming the test.** They use the blob reporter, and the failed shard's blob isn't uploaded. Shards 3 and 4 were flaky and passed on `gh run rerun <run> --failed`. Rerun once before digging.
- **The CI "Coverage Gate" job is the backend unit run.** When it fails, read its log: the failures are listed as `●` lines and the summary as `Test Suites:`.
- **GitHub "conflicting" flags go stale** right after a merge to develop (#5431). Check with `git merge-tree --write-tree --name-only origin/develop origin/<branch>` before resolving anything.
- **The agent ran two integration jobs against one scratch DB once**, which spoiled a run. One wrapper run at a time.
- **The tenant-isolation run stalled** (no output after 55 min) while the machine swapped ~14 GB. Run it alone with no other heavy process.
- **Item 9 (passing the locked row) caused a cross-org approver bug.** `get({plain:true})` without includes returns the live data object. Fixed in e051c858a8 by passing a copy. Integration tests caught it; unit tests didn't.
- **The automated security reviewer was right 4 times**, including on my own item-6 instruction (dropping the legacy clause). Treat its findings on approval logic as real.
- **"Already up to date" from `git merge --ff-only origin/<branch>`** in old worktrees is normal: those worktrees already held the user's merge commits.
- **`gh pr edit` fails on this repo.** Use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.

## Open items

- PR G round-2 findings: 9 to fix, in `review-round2.md`. **BLOCKING the PR.** Round 3 is still to run after them.
- PR G develop conflict (`useCaseFunctions.ts`). **BLOCKING the push.**
- My own gate rerun on PR G after the round-1 fixes and the develop merge. **BLOCKING.**
- Follow-ups for the PR G body (not blocking):
  - `agent_restore_model_risk` still raw SQL (no service restore).
  - Remove the unused `utils/validations/modelInventoryValidation.utils.ts` and `modelRiskValidation.utils.ts`.
  - The model form has no Rejected option.
  - `riskApproval.utils.ts` `toApproverId` uses `Number()`: accepts "1e3" and [5].
  - The Keep/Delete check downloads all live risks (from F).
- 5 known integration failures in risk-link suites (dismissals, recomputeEngine, vendorRelated, debugSweep ×2) exist before G. Not blocking.
- #5431 CI after my develop merge: not checked. It's the teammate's PR. Not blocking.
- Release notes / What's new for the audit PRs:
  - F's model risk FK migration.
  - E's bundled-framework backfill.
  - G's legacy 404/400 changes.
  Not blocking G.
- Website guide commits for ~7 guide files from this audit: the user commits them. Not blocking.
