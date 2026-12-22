# Session handover — 2026-11-12 (night 2): DeepEval 4.3.4 live check, GEval fix, simulated-mode review

Supersedes `docs/session-handover-2026-11-12-night.md`.

## Status
Safe to stop. Nothing of this session is running. Next action: pull develop in the main checkout (when no demo is on), restart EvalServer :8000, and rerun the simulated live check to confirm the conversational metrics now score.

## Verified state (checked at handover)
| Item | Value |
|---|---|
| Main checkout `~/verifywise` | `develop` @ `92823d7f4`, **9 behind origin/develop** (not pulled: demo rule). Tracked edits only `.claude/scheduled_tasks.lock`, `.claude/settings.json` (pre-existing, not ours) |
| PR #5342 simulated mode | **MERGED** at `3a419de07`. CI before merge: 23 pass, 2 skipping |
| PR #5343 conversational GEval | **MERGED** at `c6f3dc879`. CI before merge: 8 pass, 1 skipping (incl. EvaluationModule + Python pytest) |
| Worktrees | `verifywise-simulated-mode`, `verifywise-conv-geval` removed with their branches (no processes in them). `verifywise-evals-results-polish` already gone (removed elsewhere) |
| Local gates (last run, on the branches) | #5342: EvalServer pytest 374 passed / 5 skipped; EvalsDashboard vitest 20 files / 299 tests; typecheck 0; i18n strict 0 gaps; prettier clean; eslint 0 errors (11 warnings, pre-existing); Semgrep exit 0. #5343: EvaluationModule 100 passed; EvalServer 356 passed / 5 skipped; Semgrep exit 0. All pytest runs used `--ignore=tests/test_gateway_litellm_client.py` (`respx` missing from the shared venv) |
| Ports | 3000 backend (pid 83434), 5173 frontend, 8000 EvalServer (pid 85038, still on PRE-merge code), 8100 gateway: all from `~/verifywise`. 5174/5175/8001 now free |
| Dev DB | Org 1: the 2 failed live-check experiments deleted (via API, DB count 0). Org 2 (Meridian): 2 completed live-check experiments left, `exp_20261112_114446_302955` (single-turn), `exp_20261112_114446_585945` (simulated), "Safe to delete" |
| Subagents / background tasks | None running (ListAgents: one old completed subagent) |

## What is done
- #5336 live check, in Meridian per user: single-turn bias/toxicity 0.0 on 3/3 prompts, no metric errors, gate passed; simulated bias/toxicity 0.0. Model haiku-4-5-20251001, judge claude-sonnet-4-6 (Meridian's Anthropic key works; its OpenAI key untested).
- #5343: conversational GEval metrics get ROLE/CONTENT `8fa8cf806`; factory + Task completion reads expected outcome as a field `c6f3dc879`.
- #5342 extra commits: scenario/expected_outcome reach the evaluator `769e4c9f6`; review fixes (simulated logs, row order, one scenario-row rule `EvalServer/src/utils/scenario_rows.py`, upload rejects non-scenario rows, wizard judge guard + estimate) `d6471fbaa`; judge env cleared per run `3a419de07`.
- Guide `llm-evals/managing-datasets.ts` mirrored to `~/website/verifywise/content/user-guide/` (not committed there).

## What is next
1. When no demo is running: in `~/verifywise`, `git pull` on develop, `cd EvalServer && uv pip install --python venv/bin/python -r requirements.txt` (only if requirements changed), restart EvalServer on :8000 (`cd src && alembic upgrade head && uvicorn app:app --port 8000 --workers 4`). Check whether a Servers `npm install` is needed.
2. Rerun the simulated check in Meridian: login `demo-admin@verifywise.local` / `DemoAdmin#1` (seed default), POST `/api/deepeval/experiments` with project `proj_support`, model `{name: "claude-haiku-4-5-20251001", provider/accessMethod: "anthropic"}`, judgeLlm `{provider: "anthropic", model: "claude-sonnet-4-6"}`, dataset `{prompts: [{scenario, expected_outcome}]}`. Script from this session: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/4035b259-5397-4aa8-aff2-4b6d720229a8/scratchpad/livecheck.mjs` (may be gone; it read payloads from the previous session's scratchpad). Expect Conversation coherence/helpfulness/safety and Task completion with scores (no "GEval requires evaluation_params"), `results.detailed_results[].expected_outcome` filled, and one log per conversation.
3. Then delete the Meridian live-check experiments (old 2 + new) via `DELETE /api/deepeval/experiments/{id}` as demo-admin.
4. Next release What's new: #5322, #5323, #5328, #5332, #5335, #5336, #5338, #5341, #5342, #5343.

## Decisions already made — do not relitigate
- Live check runs in Meridian (org 2), user's choice this session. Anthropic pair chosen because Meridian's Anthropic key is proven.
- Org 1's failed live-check experiments: user said delete; done.
- A simulated dataset contains only scenario rows (scenario set, no prompt, no turns); upload rejects anything else, blank scenarios included. One rule in `utils/scenario_rows.py`, mirrored in `simulatedScenarios.ts`. Reason: a mixed file was run as plain prompts.
- Simulated runs need a judge (it plays the user); "custom scorers only" is blocked in the wizard and fails in the runner.
- The `TurnParams` import fallback stays (keeps #5336's 4.1.3 support), though requirements pin 4.3.4.
- Not done, by choice: per-group simulations run sequentially; multi-turn metrics rebuilt per conversation and `metrics_config` ignored for multi-turn (pre-existing).
- Earlier decisions in `docs/session-handover-2026-11-12-night.md` still stand.

## Traps and hard-won facts
- DeepEval 4.3: `ConversationalGEval(evaluation_params=None)` constructs fine and fails only at `measure()`. Constructor-only tests miss it.
- DeepEval 4.3 renamed `TurnParams` → `MultiTurnParams`, `LLMTestCaseParams` → `SingleTurnParams`.
- `G_EVAL_PROVIDER/MODEL/MAX_TOKENS` used to be set only when the judge config had an API key; keyless judges inherited the previous run's judge. Now cleared and set every run (`run_evaluation.py`).
- Evals provider keys come from `verifywise.ai_gateway_api_keys`, not `llm_evals_api_keys` (empty for both orgs).
- `gorkem.cetin@verifywise.ai` is not a Meridian member; use the demo admin.
- `cmd | tail; echo $?` reports tail's exit code: run Semgrep to a file to get its real exit.
- `git branch -d` warns "not yet merged to HEAD" for merged PR branches while main is behind develop; harmless.
- The `/code-review` run on #5342 re-reviewed the whole PR and found 10 new issues the first pass missed; the automated security review then caught a gap in my own fix. Re-review after fix commits.

## Open items
| Item | Blocking? |
|---|---|
| Post-merge simulated rerun not done (EvalServer :8000 runs pre-merge code) | No (merged; verification owed) |
| Wizard changes (judge guard, estimate text) not checked in a browser; covered by typecheck/vitest only | No |
| Meridian has 2 live-check experiments visible in the demo org | No |
| `test_gateway_litellm_client.py` unrunnable locally (no `respx`) | No |
| Meridian OpenAI key untested; org 1 OpenAI 401 / Gemini 402 still dead | No |
| Memory index `MEMORY.md` near the read limit; needs compacting | No |
