# Handover: LLM Evals UX audit + fixes (2026-11-12, session verifywise-d6)

Supersedes `docs/session-handover-2026-11-11-llm-evals.md` for the LLM Evals work. Every PR it listed (#5324–#5327) is merged.

## Status
Safe to stop. Nothing uncommitted, nothing unpushed. **Next action:** `gh pr checks 5334 --repo verifywise-ai/verifywise`. When it's green, start the "results" batch (see What is next).

## Verified state (checked at handover)
| Item | Value |
|---|---|
| `fix/llm-evals-wizard-polish` (`~/verifywise-evals-wizard-polish`) → **PR #5334 OPEN** | HEAD `4e51886cf`, 0 unpushed, tracked tree clean. Ignored `Clients/.env` points the frontend at :3001 (local only) |
| PR #5334 CI at handover | 6 pass, 15 pending, 3 skipping, 0 fail. The earlier Semgrep fail (f-string in `sa.text`) is fixed in `4e51886cf`; CI on that commit was still running |
| Gates on #5334 after merging develop (before `4e51886cf`, which only touched the migration) | Clients: typecheck 0, i18n:audit:strict 0 gaps (de/fr/es), format-check 0, build 0, `npx vitest run` 962 files / 10128 passed / 5 skipped / 0 failed. Semgrep (5 rulesets, baseline develop) 0 after the fix. EvalServer pytest: 67 failed / 283 passed, **all 67 are 401 Unauthorized** in test_api_experiments (27), test_api_request_schemas (22), test_arena_setting (17), test_auth_dependency (1). Same environmental failure on the base branch; CI's test client has the right key. Local runs skip `tests/test_gateway_litellm_client.py` (venv lacks `respx`) |
| PR #5330 (modal polish) | MERGED. Worktree `~/verifywise-evals-modal-polish` still exists and the audit stack runs from it |
| PR #5333 (Arena org setting) | MERGED. Worktree `~/verifywise-arena-setting` clean, removable |
| Main checkout `~/verifywise` | `develop` @ `152fcbe1b` (someone pulled after #5333). Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified (pre-existing, not ours) |
| Dev DB `verifywise` | EvalServer alembic `i20261111233000` (Arena migration applied). #5334's `j20261112061013` is NOT applied; it applies after #5334 merges and someone runs `alembic upgrade head` |
| Scratch DB `verifywise_ux_audit` | Copy of dev, alembic `h20261111220035`. Mutated: experiment `exp_20261019_202838_660670` judge set to anthropic/claude-sonnet-4-6 (judge-memory test), plus one failed test run. Droppable |
| Processes started by this session (they STOP when it ends) | :3001 backend (`node dist/index.js` from `~/verifywise-evals-modal-polish/Servers`, Redis DB 5), :5174 frontend (same worktree), :8001 EvalServer (same worktree), :5175 frontend from `~/verifywise-evals-wizard-polish`, and a background `gh pr checks 5334 --watch`. All disposable |
| User's stack (not ours) | :3000 404 (alive), :5173 200, :8000 200 (pid 95644), :8100 404 (alive) |
| Subagents | none running (Arena and code-sweep agents finished). `verifywise-76` is a separate peer session |
| Settings change | `~/.claude/settings.json`: `"context-mode@context-mode": false`, set at user request so subagent launches stop being rewritten by its hook. Applies to the NEXT session. Re-enable by setting `true` |

## What is done
- Findings page (private artifact): https://claude.ai/artifact/Xrs2EzogbsGxVtf73JnwpA (v2; source `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/f1dc9d66-b07d-4267-b294-878f6f02fab1/scratchpad/ux-audit/index.html`, may be gone after reboot).
- #5330 MERGED: house Select for the inventory link, dedup of saved models, step 3 defaults to the standard judge, readable overview stat cards, demo seeder saves each model once.
- #5333 MERGED (subagent-built): Arena is an org setting, off by default; on for orgs that already have comparisons. Alembic `i20261111233000`.
- #5334 OPEN (`fix/llm-evals-wizard-polish`):
  - `ef1fc59d9` no default dataset; 4 failing conversational metrics off on multi-turn; no auto "Judge:" scorers (wizard + EvalServer `_upsert_judge_scorer` removed)
  - `fafa4424d` mechanical px spacing in wizard files (2px unit, no visual change)
  - `26886aa9b` wizard polish: SectionLabel, ModelPicker for local providers, CustomizableButton, StepperModal `width`/`fixedHeight` + `role="dialog"`, sentence case + de/fr/es, `countLabel()` helper (`Clients/src/presentation/tools/countLabel.ts`)
  - `343d8606c` guide: configuring-scorers callout (mirrored to `~/website/verifywise/content/user-guide/content/llm-evals/configuring-scorers.ts`, uncommitted by rule)
  - `7f8e5de5e` review fixes: judge memory = org's 20 newest **completed** experiments (`getExperiments({status:"completed", limit:20})`); one effect sets metric defaults from task type + multi-turn
  - `aa6eaa836` Alembic `j20261112061013` deletes leftover auto "Judge:" scorers (strict fingerprint, user-edited kept, downgrade no-op). Tested on a scratch copy: 4 deleted, 1 edited kept, 12 untouched, downgrade + re-upgrade OK
  - `4e51886cf` Semgrep fix: literal SQL string

## What is next
1. `gh pr checks 5334 --repo verifywise-ai/verifywise`. Fix any red in `~/verifywise-evals-wizard-polish`, then push.
2. **Results batch** (new branch off develop, or stacked on #5334 for `countLabel`): `ExperimentDetailContent.tsx`, `ProjectExperiments.tsx`, `ProjectOverview.tsx`, `components/PerformanceChart.tsx`, `components/Table/ExperimentTable/*`. Items:
   - metric reason text in text.disabled (`ExperimentDetailContent.tsx:2106`)
   - 9px header status text (:832/858/884/930)
   - missing score shown as a red cell → neutral "Not scored"
   - single-run chart/sparklines → "Run this again to see a trend"
   - running/failed rows lose the experiment name → name + status chip
   - experiments table overflows at 1440px
   - monospace metric values
   - plurals ("1 experiments" `ProjectOverview.tsx:297`, "1 logs" :268, :805, :896)
   - a shared metric-label map with sentence-case names
   - mechanical px spacing in those files
   - **run-error message names the provider and links to Settings** (EvalServer `src/utils/error_detection.py`; my run failed on Gemini "prepayment credits are depleted" but the UI showed "API credit balance is too low")
3. **Lists batch**: DatasetEditorPage (6 raw TextField, 2 raw Button), BuiltInDatasetsPage (Chip-as-tabs, raw Select 34px), ReportConfigModal (raw Radio/Checkbox/Chip, 13 hex), Arena chips title-casing model IDs (`components/Table/ArenaTable/ArenaTableBody.tsx`), Arena hand-rolled search (`ArenaPage.tsx:680`), dataset chips orange "Medium" / "Single-Turn", align Bias audits + Reports headers/toolbars with the list pattern.
4. **Sidebar/settings batch** (Arena is merged, so `EvalsDashboard.tsx`, `OrgSettings.tsx` and `EvalsSidebar.tsx` are free):
   - Evals sidebar collapses below 1024px
   - stale sidebar experiment count
   - Settings empty state says "Add local provider" but the button is "Add provider" (`EvalsDashboard.tsx:1643`)
   - raw Dialog + hardcoded hex in `OrgSettings.tsx:345–355, 522`
   - `/evals/settings` still gates on role name (`useIsAdmin`): switch to `useCan("organization.admin")`
5. The full code-sweep list (file:line for every finding) is in this session's context only, not on disk. The findings page has the summary. If needed, re-run a read-only sweep over `Clients/src/presentation/pages/EvalsDashboard/`.
6. Release: What's new entry for #5330/#5333/#5334, de/fr/es title. Migrations `i20261111233000` and `j20261112061013` run via `alembic upgrade head`. Note in the release that j deletes auto "Judge:" scorer rows.

## Decisions already made — do not relitigate
- The user approved all 6 audit recommendations:
  1. no default dataset;
  2. stop auto "Judge:" scorers;
  3. sentence-case metric names from one map;
  4. spacing = mechanical n×2px first, then deliberate fixes;
  5. Evals sidebar collapses below 1024px;
  6. align Bias audits/Reports with the list pattern (Playground stays header-less).
- Judge memory = the organization's newest **completed** experiment that used a judge (not project-scoped, not failed runs). Verified on the scratch DB: scorers said Gemini, the experiment said Anthropic, the wizard opened on Anthropic.
- Old "Judge:" rows are **deleted** (not disabled): they have no templates, so they fail at `run_custom_scorer.py:378`; nothing references them; disabled rows would still clutter the list. The user was told it is irreversible; one-line switch to disable if they change their mind before merge.
- Task completion is NOT unticked on single-turn (it works there; the baseline run scored 98.3%). Only multi-turn drops the 4 failing metrics.
- Old title-case i18n keys stay alongside the new sentence-case ones until other Evals pages stop using them.
- Arena: running comparisons are not cancelled when Arena is turned off (agreed default).
- PRs need explicit user go-ahead per PR (auto mode blocks `gh pr create` otherwise). Force-push is blocked: merge develop in instead of rebasing.

## Traps and hard-won facts
- **Theme spacing unit is 2px** (`Clients/src/presentation/themes/light.ts:17`): `p: 2` = 4px. The converter script was in scratch (`px_spacing.py`); the rule is `n → "${n*2}px"`, 0 stays 0, skip `borderRadius`.
- **StepperModal `flex: 1` overrides `height`** (flex-basis). `fixedHeight` sets `flex: "none"` plus height and maxHeight.
- **The git stash is shared by every worktree.** A failed `git stash -- path ; git stash pop` popped the user's stash `43c1c058` ("restored after accidental pop (ai-trust-index.md)") into the wizard worktree; restored with `git stash store`. Never use stash to swap files (memory `feedback_never_chain_stash_pop.md`).
- Semgrep flags `sa.text(f"...")` in migrations. Run Semgrep after the LAST commit, not before.
- The Playwright MCP browser was busy (another session). Screenshots used a node script with Clients' `@playwright/test` (scratch `ux/shot.cjs`; `BASE=http://localhost:5175`, login state per port). Wizard click targets: `[role=dialog] >> text=…`.
- `createdb -T` fails while servers hold connections; use `pg_dump -Fc` + `pg_restore --no-owner`.
- Agent launches in auto mode were rejected because the context-mode hook rewrote the prompt after the check. Disabled the plugin; needs a new session to take effect.
- EvalServer local pytest needs CI env vars (`DB_USER=test … ENCRYPTION_KEY=default-key-change-this-in-production-32chars!! AI_GATEWAY_INTERNAL_KEY=… EVAL_SERVER_INTERNAL_KEY=… OPENAI_API_KEY=sk-test`); the API tests still 401 locally.
- The first review of #5330 wrongly assumed the saved-model duplicates came only from the seeder; they can also come from the Models page. Dedup is in the modal (`ModelStep.tsx`).
- Findings page v1 wrongly said the judge "is already remembered as a preference" (it was read from the "Judge:" scorers). Corrected in v2.

## Open items
| Item | Blocking? |
|---|---|
| #5334 CI still running at handover | Yes, for merge |
| Judge fields duplicated between `NewExperimentModal.tsx` (~1650–1850) and `NewExperiment/ProviderModelFields.tsx`; reviewer suggested rendering `<ProviderModelFields mode="judge">` (~150 lines) | No |
| `{TASK_TYPE_LABEL[taskType]} templates` renders as two text nodes, so domTranslator can't translate it (pre-existing) | No |
| Experiments table, results, lists, sidebar batches (above) not started | No |
| Website guide mirror (`configuring-scorers.ts`) uncommitted in `~/website/verifywise` by rule | No |
| Earlier LLM Evals spec items #2 (wizard/evaluator turn-type mismatch; conversational G-Eval missing `evaluation_params`), #3, #7 in `docs/plans/2026-11-11-llm-evals-demo-findings-spec.md`; #5334 only works around #2b in the UI | No |
| Scratch DB `verifywise_ux_audit` and worktrees `~/verifywise-evals-modal-polish`, `~/verifywise-arena-setting` can be removed (check no process runs there first) | No |
