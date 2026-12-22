# Handover: LLM Evals UX audit, part 2 (2026-11-12 PM, session verifywise-d6)

Supersedes `docs/session-handover-2026-11-12-llm-evals-ux.md`. The background (audit findings, decisions, traps) still applies and is repeated below in short form.

## Status
Safe to stop. Everything is committed and pushed. **Next action:** ask the user "Should I open the results PR against develop?". On a yes, run:
`gh pr create --repo verifywise-ai/verifywise --base develop --head fix/llm-evals-results-polish` (body: see "What is done → results batch"). Then start the lists batch.

## Verified state (checked at handover)
| Item | Value |
|---|---|
| `fix/llm-evals-results-polish` (`~/verifywise-evals-results-polish`) | HEAD `aff1e6fe2` (develop merged in), 0 unpushed, tracked tree clean. 5 commits ahead of develop. **No PR opened**, waiting for the user. Ignored `Clients/.env` points the frontend at :3001 (local only) |
| Gates on `72663baeb` (the merge changed no files vs it) | Clients: typecheck 0, i18n:audit:strict 0 gaps, format-check 0, lint 0 errors / 6510 warnings (pre-existing backlog), build 0, `npx vitest run` 964 files / 10137 passed / 5 skipped / 0 failed. Semgrep (5 rulesets, baseline `origin/fix/llm-evals-wizard-polish`) 0. EvalServer pytest 67 failed / 289 passed, **all 67 are 401 Unauthorized** in test_api_experiments, test_api_request_schemas, test_arena_setting, test_auth_dependency: the local env lacks the key the CI test client has. Same on the base branch |
| PRs | #5330, #5333, #5334 all MERGED. develop / main checkout `~/verifywise` at `9309d4331` (merge of #5334) |
| Dev DB `verifywise` | EvalServer alembic `j20261112061013` (the user ran the upgrade, so the auto "Judge:" scorers are deleted in dev) |
| Scratch DB `verifywise_ux_audit` | alembic `h20261111220035`; one experiment's judge set to anthropic/claude-sonnet-4-6 for a test; one failed run. Droppable |
| Processes started by this session (STOP when it ends, all disposable) | :3001 backend + :5174 frontend + :8001 EvalServer (from `~/verifywise-evals-modal-polish`, Redis DB 5, DB `verifywise_ux_audit`); :5175 frontend from `~/verifywise-evals-results-polish` |
| User's stack | :3000 404 (alive), :5173 200, :8000 200, :8100 404 (alive) |
| Subagents / background tasks of this session | none besides the servers above (code-review runs finished) |
| Settings | `~/.claude/settings.json` has `"context-mode@context-mode": false` (user-approved), so the next session can launch subagents without the hook rewriting prompts. Re-enable later by setting `true` |

## What is done
- Findings page (private): https://claude.ai/artifact/Xrs2EzogbsGxVtf73JnwpA (v2, with the judge-memory correction).
- MERGED: #5330 (modal polish), #5333 (Arena org setting, Alembic `i20261111233000`), #5334 (wizard defaults + polish; judge remembered from the org's latest completed experiment; Alembic `j20261112061013` deletes the leftover auto "Judge:" scorers).
- **Results batch**, `fix/llm-evals-results-polish`, pushed, no PR:
  - `3a826c0ac` mechanical px spacing in the results files
  - `185ec17b3` the main polish:
    - shared `metricLabels.ts` (METRIC_LABELS, METRIC_KEY_BY_DISPLAY_NAME, `metricLabel`, `stripGEvalPrefix`)
    - samples table cells: "Error" / "Failed" / "Not scored"
    - metric reason 13px text.secondary; text.disabled → tertiary; fonts under 12px raised to 12px; no monospace on card values
    - failed run: settings link (key/credit/quota/access failures only) and no empty samples table
    - "Copy results" label; `countLabel` plurals
    - experiments table: name always shown with a status label; fixed layout + truncation (no overflow at 1440px)
    - chart: one-run message; house Select for the range; palette tokens
    - EvalServer `error_detection.provider_from_error` names the provider in fatal-run messages (not OpenAI, which LiteLLM uses for any OpenAI-compatible endpoint)
  - `f3da602af` the wizard's metric names read from METRIC_LABELS
  - `72663baeb` review fixes (10/10). Review findings 1–10 are listed in that commit's body.
- PR body draft for the results PR: reuse the `185ec17b3` and `72663baeb` commit bodies (summary only, no test plan, never mention AI).

## What is next
1. Ask the user about opening the results PR (see Status). After it opens, watch CI: `gh pr checks <n> --repo verifywise-ai/verifywise`.
2. **Lists batch** (new branch off develop; subagents work now that the plugin is off):
   - DatasetEditorPage: 6 raw TextField, 2 raw Button
   - BuiltInDatasetsPage: Chip-as-tabs → TabBar; raw Select at 34px; 6 raw Button
   - ReportConfigModal: raw Radio/Checkbox/Chip; 13 hex values; "Generate Evaluation Report"
   - Arena chips title-case model IDs (`components/Table/ArenaTable/ArenaTableBody.tsx`); Arena hand-rolled search (`ArenaPage.tsx:680`) → SearchBox
   - dataset chips: orange "Medium" / "Single-Turn" (`components/Table/DatasetsTable/DatasetsTableBody.tsx`, `TemplatesTable/TemplatesList.tsx` colour maps)
   - align the Bias audits + Reports headers and toolbars with the list pattern
   - mechanical px spacing in each touched file (rule `n → "${n*2}px"`, 0 stays 0, skip borderRadius)
3. **Sidebar/settings batch**:
   - Evals sidebar collapses below 1024px
   - stale sidebar experiment count after a run starts
   - `EvalsDashboard.tsx:~1643` says "Add local provider" but the button is "Add provider"
   - `OrgSettings.tsx` raw Dialog (:522) + hardcoded warning hex (:345–355)
   - `/evals/settings` gates on the role name (`useIsAdmin`) → `useCan("organization.admin")`
4. Release (whenever one is cut): What's new entry (de/fr/es title) for #5330/#5333/#5334 + results. Migrations `i`/`j` run via `alembic upgrade head`; note that `j` deletes the auto "Judge:" scorer rows.

## Decisions already made — do not relitigate
- **The user approved all 6 audit recommendations:**
  1. no default dataset;
  2. stop auto "Judge:" scorers;
  3. sentence-case metric names from one map;
  4. spacing = mechanical n×2px first, then deliberate fixes;
  5. Evals sidebar collapses below 1024px;
  6. Bias audits/Reports follow the list pattern (Playground stays header-less).
- **Judge memory** = the org's newest completed experiment with a judge. Verified on the scratch DB.
- **Old "Judge:" rows are deleted, not disabled** (no templates, fail at `run_custom_scorer.py:378`, nothing references them). The user was told it's irreversible and didn't object; #5334 is merged.
- **Errored metric cells stay red and count as failures** (existing rule, test-backed). Only the text changed: "Error" / "Failed" / "Not scored".
- **Provider naming leaves out OpenAI** (LiteLLM's OpenAIException covers every OpenAI-compatible endpoint).
- **Two audit findings were wrong and were dropped:** the "flat sparklines" are per-sample scores in one run; "Copy" copies the results JSON (now labelled "Copy results").
- **Old title-case i18n keys stay** next to the new sentence-case ones until nothing uses them.
- **PRs need explicit per-PR user approval.** Force-push is blocked in auto mode: merge develop in instead of rebasing.

## Traps and hard-won facts
- **Theme spacing unit is 2px** (`Clients/src/presentation/themes/light.ts:17`). Converter: scratch `px_spacing.py` (may be gone after reboot; the rule above is all it does).
- **i18n:** strings in ternaries, `title` attributes and metric maps are NOT seen by `i18n:audit:strict`; grep the dictionaries yourself. Helper used: scratch `add_i18n.py` (COPY old-key values / NEW translations into `Clients/src/i18n/modules/evals.ts`, all three language sections).
- **The git stash is shared by all worktrees.** Never stash to swap files; copy aside instead (memory `feedback_never_chain_stash_pop.md`).
- **Semgrep** flags `sa.text(f"...")`; run it after the last commit.
- **Playwright MCP browser** may be held by another session. Use scratch `ux/shot.cjs` (`BASE=http://localhost:5175 node shot.cjs steps.json`); clicks inside the wizard: `[role=dialog] >> text=…`; table rows sometimes need coordinate clicks (`{"at":[x,y]}`).
- **StepperModal:** `flex: 1` overrides `height`; `fixedHeight` handles it.
- **`createdb -T`** fails while servers are connected; use `pg_dump -Fc` + `pg_restore --no-owner`.
- **EvalServer local pytest** needs CI-style env vars (`DB_USER=test … ENCRYPTION_KEY=default-key-change-this-in-production-32chars!! AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real EVAL_SERVER_INTERNAL_KEY=test OPENAI_API_KEY=sk-test`). The API tests still 401 locally; compare failure counts against the base branch.

## Open items
| Item | Blocking? |
|---|---|
| Results PR not opened (waiting for the user) | Yes, for the results work landing |
| Lists and sidebar/settings batches not started | No |
| Judge fields duplicated between `NewExperimentModal.tsx` and `NewExperiment/ProviderModelFields.tsx` (~150 lines; reviewer suggests rendering `<ProviderModelFields mode="judge">`) | No |
| `{TASK_TYPE_LABEL[taskType]} templates` renders as two text nodes, so domTranslator can't translate it (pre-existing) | No |
| ExperimentDetailContent markdown code colours are still hex (`#0f766e`, `#1e293b`, `#e2e8f0`); ProjectOverview hand-rolled empty state | No |
| Spec items #2/#3/#7 in `docs/plans/2026-11-11-llm-evals-demo-findings-spec.md` (conversational G-Eval `evaluation_params` is the real fix behind the unticked metrics) | No |
| Removable worktrees once nothing runs there: `~/verifywise-evals-modal-polish`, `~/verifywise-evals-wizard-polish`, `~/verifywise-arena-setting` (all merged); scratch DB `verifywise_ux_audit` | No |
| Website guide mirror (`configuring-scorers.ts`) uncommitted in `~/website/verifywise` by rule | No |
