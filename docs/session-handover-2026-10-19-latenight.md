# Session handover — 2026-10-19 latenight (evals fix PR: 3 review rounds done, not pushed; guide PDF done)

**Status:** Safe to stop. Next action: `/code-review` of the round-3 commit (`70260251d..827d2ec05`) in `/Users/gorkemcetin/verifywise-evals-health`, fix anything real, then push with an explicit refspec and open the PR. After that, start the LiteLLM follow-up branch (plan below).

## Verified state (checked at stop)

| Item | Value |
|---|---|
| Fix worktree | `/Users/gorkemcetin/verifywise-evals-health`, branch `fix/evals-key-check-and-unscored-runs`, HEAD `827d2ec05`, tree clean |
| Push state | **Never pushed** (no remote branch). 5 commits on `origin/develop`. Upstream is **`origin/develop`**, so a bare `git push` targets develop. Use `git push -u origin fix/evals-key-check-and-unscored-runs` |
| AIGateway pytest (`test_api_key_saved_verify.py` + `test_20_mcp_servers_router.py`, CI env vars) | 42 passed (on 827d2ec05) |
| EvalServer pytest (full `tests/`) | 293 passed, 5 skipped (on 827d2ec05) |
| Clients typecheck / i18n:audit:strict / format-check | 0 errors / 0 gaps de/fr/es / clean (on 827d2ec05) |
| Clients vitest `src/presentation/pages/EvalsDashboard` | 16 files, 264 passed (on 827d2ec05) |
| Clients full vitest | 884 files, 8950 passed / 5 skipped on **9b5cad174**. **NOT re-run on 70260251d or 827d2ec05** |
| Semgrep 1.178.0 (CI rulesets, `--baseline-commit origin/develop`) | 0 findings on 827d2ec05. Pinned binary: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/9810fa32-62b9-4839-a870-3e3d49b429db/scratchpad/semgrep-venv/bin/semgrep` (scratchpad, may vanish; reinstall with `pip install semgrep==1.178.0` in a venv) |
| `/code-review` | Round 1 on full branch, round 2 on `bca012ebe..9b5cad174`, round 3 on `9b5cad174..70260251d`, all handled. **Round-3 fixes (`827d2ec05`) not reviewed yet** |
| Processes | 3000 backend, 5173 Vite, 8000 EvalServer, 8100 AI Gateway answering. Started last session **from `../verifywise-evals-guide`**, not from the fix worktree |
| Dev DB | Not changed this session (read-only queries only). Earlier state as in `docs/session-handover-2026-10-19-late.md` |

## What is done

- `623e8899f` fix(llm-evals): check saved provider keys and fail runs with no scores (previous session)
- `bca012ebe` fix(llm-evals): refresh the Gemini model list. Removed 5 dead ids, added `gemini-3.1-pro-preview` ($2/$12), `gemini-3.8-flash` ($0.75/$3.75), `gemini-3.1-flash-lite` ($0.25/$1.50). Report-summary Google default `gemini-2.0-flash` → `gemini-2.5-flash` (`EvalServer/src/controllers/reports.py:31`)
- `9b5cad174` review round 1 fixes: OpenAI-safe 403, decrypt errors, provider normalising, per-open reset, scorer errors into metric_scores, skipped metrics don't fail runs, hint copy, shared `apiKeyHelperText`
- `70260251d` review round 2 fixes: `ScorerResult.error` (run_custom_scorer catches and returns ERROR/0.0, it never raises), errored calls store `score: None`, `_scorer_summary` helper, open generation counter
- `827d2ec05` review round 3 fixes: load and reset merged into one effect, stale or failed loads handled, 403 counts as refused only when the body contains `API_KEY`, errored scorer calls count as failed in the pass rate but stay out of the average, test-scorer endpoint returns `error`. **Reverted** round-2 scorer-key checking; `stepValidation.ts` is back to develop
- Guide PDF finished: `~/Desktop/VerifyWise - Intro to LLM evals.pdf` (9 pages, 848 KB). Source `pdf-templates/llm-evals-intro.tsx` (untracked); new image `images/llm-evals-intro/08-sample-top.png` (cropped above the drawer's "0./1./2." numbering bug)

## What is next

1. `/code-review` on `70260251d..827d2ec05` (worktree above). Fix, commit, re-review until clean.
2. Full Clients vitest: `cd /Users/gorkemcetin/verifywise-evals-health/Clients && npx vitest run > <scratchpad>/vitest.log 2>&1` (do not pipe through `tail`; read the "Tests" line).
3. Semgrep again (command in the table above, run from the worktree root).
4. `git push -u origin fix/evals-key-check-and-unscored-runs` (background).
5. `gh pr create --base develop`: summary only, no test plan, no assignee, no AI mention. PR permission was given ("fix those and create a PR"). Include the follow-ups listed under Open items.
6. LiteLLM follow-up. The user approved "implement 1-5" plus the model picker. Branch `feat/llm-evals-litellm` in a new worktree stacked on the fix branch (same wizard files). Scope, in order:
   1. One model catalog from gateway `/v1/models/catalog` (LiteLLM map with prices, context, mode). Add a `useModelCatalog(provider)` hook, filtered to `mode: chat`. Build one searchable picker on the house `Inputs/Autocomplete`, used by the wizard model and judge fields (`NewExperiment/ProviderModelFields.tsx`, `NewExperimentModal.tsx:1062` `getProviderModels`), `components/Inputs/ModelSelector` (Arena, CreateScorerModal; currently static `PROVIDERS` only), and Arena's hardcoded `gpt-4o` judge default (`ArenaPage.tsx:197,421`). Show prices; keep saved models on top; allow free-typed ids. Replace `OPENROUTER_POPULAR_MODELS` (`providerConfig.ts:38`). Merge the duplicate `LLM_PROVIDERS` (`EvalsDashboard.tsx:136`, `OrgSettings.tsx:36`). Generate `providers/*/models.json` from `litellm.model_cost` with a script (offline fallback only).
   2. Real tokens and cost. The gateway call's usage is discarded: scorers set `usage = None` in gateway mode (`run_custom_scorer.py`), and the tested model's tokens are `len(response.split())` (`run_evaluation.py` ~844). Pass usage back from `gateway_litellm_client` and price it with `litellm.completion_cost` (gateway side).
   3. Pre-run model check via gateway `/v1/models/{model}/validate` in the wizard.
   4. Typed errors: the gateway returns LiteLLM's exception type (auth / not found / rate limit / budget), replacing the string patterns in `EvalServer/src/utils/error_detection.py` `FATAL_ERROR_PATTERNS`.
   5. Report-summary defaults (`reports.py` `DEFAULT_MODELS`: `claude-3-5-haiku-20241022`, `grok-2` likely dead) checked against LiteLLM's map.
   6. Remove the non-gateway fallbacks (`EvaluationModule/src/deepeval_engine/model_runner.py` per-provider branches and `_retry_with_backoff`, the direct-SDK paths in `run_custom_scorer.py`, `report_summarizer.py` and `deepeval_arena.py`, and the `anthropic`, `google-genai` and `mistralai` dependencies in `EvalServer/requirements.txt`). The user approved: EvalServer will require the AI Gateway, which docker-compose already requires (`AI_GATEWAY_INTERNAL_KEY` is mandatory).
   Per memory: run subagent-driven, design → plan → build → PR without per-step check-ins; `/code-review` after each task.
7. Ask before cleanup: worktrees `../verifywise-evals-guide`, `../verifywise-evals-health`; gateway key id 6; demo evals project.

## Decisions already made — do not relitigate

- **Keep `gemini-2.5-pro` and `gemini-2.5-flash-lite`** in the static list. They 404 only for new keys. Reviewers flagged this twice; the decision stands.
- **Drop the deprecated `gemini-3.5-flash`; add `gemini-3.8-flash` instead.** Google routes 3.5 to 3.6, and 3.8 is the current Flash. Prices come from Google's pricing page and match LiteLLM 1.102.1 exactly. Google doubles 3.8 Flash's price on 2027-01-01.
- **The AI Gateway Models page and `model-inventory.json` Gemini lists are out of scope** for this PR.
- **The saved-key check counts a failed check (network, 5xx, permission-type 403) as valid**: an outage must not hide a working key. Only 401, Gemini 400 `API_KEY_INVALID`, a 403 whose body contains `API_KEY`, and an undecryptable key mark it refused. The manual `/keys/verify` still treats every 403 as refused (that predates this PR).
- **Scorer judge keys are not checked in the wizard** in this PR. That was reverted in round 3 because a refused scorer key needs its own message and a place to fix it.
- **No-score rule:** a run fails only when no metric scored and at least one tried and failed. Skipped (`skipped: True`) or absent entries don't fail the run (develop behaviour).
- **Scorer stats:** errored calls count as failed in the pass rate and stay out of the average, matching built-in metrics and the guide PDF's explanation of the red dash.
- **Key-check replies don't block Next**: a slow provider must not block the wizard.
- **A rejected key is replaced by adding a new key** (the newest per provider wins). The hint says an Admin can remove the old one; Editors cannot delete keys (`require_admin`).
- **LiteLLM follow-up is a separate stacked PR**, not folded into the fix PR.
- Guide PDF: run took ~15 min; sample 4's 50% Instruction following is because the prompt asked for "a" one-liner and the model gave 12; sample 3's dash is a judge timeout (`G-Eval error: 504 Deadline Exceeded`).

## Traps and hard-won facts

- **Fix branch tracks `origin/develop`.** Never push bare.
- **`run_custom_scorer` never raises on judge failure**; it returns `label="ERROR", score=0.0`. A test that mocks it to raise misses the real path (round-1 fix passed tests and did nothing). Both shapes are now parametrized in `test_evaluation_modes.py`.
- **I overstated the LiteLLM gaps at first.** Every LLM Evals path (tested model, DeepEval judge, scorers, report summaries, Arena) already goes through the gateway's LiteLLM when `AI_GATEWAY_INTERNAL_KEY` is set. The direct-SDK code is fallback only. Check `gateway_mode_enabled()` before claiming a path bypasses LiteLLM.
- **The wizard's live list uses `/ai-gateway/v1/models` (ids only, no prices)** and shows `models.json` while it loads. That's the "hardcoded list" the user sees.
- **Semgrep flags log messages containing "API key"** (`python-logger-credential-disclosure`). Reworded to "Saved provider entry %s…".
- **The context-mode hook blocks `curl` and WebFetch in Bash.** Use `ctx_execute` with `fetch`. A Bash curl probe with the Gemini key returned 404 for everything (key passed wrongly); the same probe in `ctx_execute` was correct.
- **Google's pricing page has no `gemini-3.5-flash`**: it's deprecated. The models page says so; the pricing page silently omits it.
- **The UI sample order differs from DB `id` / timestamp order.** Find samples by content, not row number.
- **Some stored judge reasons are raw JSON fragments** (`{"score": 0.5, "reason": "The model…`): a judge-response parsing glitch. Not investigated.
- Reviews 2 and 3 partly found bugs in my own earlier fixes. Expect round 4 to find something; keep fixes minimal.

## Open items

- Blocking for PR: `/code-review` of `827d2ec05`; full vitest on HEAD.
- Not blocking (put in PR body as follow-ups): wizard doesn't check scorer judge keys; a rejected key leaves its old row active (in-place PATCH needs an admin-role decision); a scorer named like a built-in metric overwrites it (predates this PR); prompts with no metric entries at all complete with no scores (develop behaviour); manual `/keys/verify` rejects OpenAI restricted keys on 403.
- Not blocking: sample drawer renders list items 10+ as "0.", "1.", "2."; raw-JSON judge reasons; other providers' static model lists likely stale; report-summary Anthropic/xAI defaults likely dead (in LiteLLM follow-up item 5).
- Not blocking, older (from the 10-19 night/late handovers): Rerun double-submit while `validateModel` is in flight; detail view never polls; simulated runs show 0 prompts; CI/SDK send `metric_thresholds` but `run_evaluation` reads `thresholds`; drop throwaway DB `verifywise_ll144_t5`; MCP user-guide example URL lacks `/mcp`; data migration vs rerun for pre-#5038 runs.
