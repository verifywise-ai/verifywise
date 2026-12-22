# Session handover — 2026-10-20 (evals fix PR #5044 open; LiteLLM follow-up tasks 1–6 done, not PR'd)

**Status:** Safe to stop. Tree clean, everything pushed. Next action: apply the 5 unstarted review fixes (a–e below) in `/Users/gorkemcetin/verifywise-evals-litellm`, commit, `/code-review`, then plan tasks 7–9.

## Verified state (checked at stop, 2026-10-20 ~06:30)

| Item | Value |
|---|---|
| Fix PR | **#5044 OPEN, MERGEABLE**. Branch `fix/evals-key-check-and-unscored-runs` @ `2ee641310` in `../verifywise-evals-health` (clean). Local branch still **tracks origin/develop** → push only with explicit refspec |
| LiteLLM branch | `feat/llm-evals-litellm` @ `fb50c73d3` in `../verifywise-evals-litellm`, 15 commits on top of the fix branch, **0 unpushed**, tree clean (1 untracked: the plan doc). **No PR** |
| Clients typecheck / format-check / i18n:audit:strict | 0 errors / clean / 0 gaps de, fr, es (on fb50c73d3) |
| Clients vitest | Affected dirs (EvalsDashboard, components/Inputs, application, infrastructure/api): 321 files, 3841 passed / 1 skipped; `src/presentation`: 5303 passed. **Full suite NOT run on the LiteLLM branch** |
| EvalServer pytest (full `tests/`) | 324 passed, 5 skipped (fb50c73d3) |
| EvaluationModule pytest (full `tests/`) | 96 passed (fb50c73d3) |
| AIGateway pytest (api_key_saved_verify, 20_mcp_servers_router, model_catalog_contract, internal_completion_errors, redaction, proxy_tool_calling; CI env vars) | 142 passed |
| Semgrep 1.178.0 | 0 findings on fix branch 2ee641310. **NOT run on the LiteLLM branch** |
| Processes | 3000 (404 on /), 5173 (200), 8000 (200), 8100 (404 on /): all answering; started in earlier sessions from `../verifywise-evals-guide`, not from either branch |
| Dev DB | Not changed this session |

venvs: EvalServer + EvaluationModule tests use `/Users/gorkemcetin/verifywise/EvalServer/venv/bin/python`; AIGateway uses `/Users/gorkemcetin/verifywise/AIGateway/venv/bin/python` with the CI env vars from `.github/workflows/aigateway-checks.yml`. Semgrep venv: this session's scratchpad (`pip install semgrep==1.178.0`; `--version` prints 1.156.0, that's the bundled core, package is 1.178.0).

## What is done

Fix PR #5044 (rounds 4–9 this session): `c5ab3d9a0`, `d722f81b4`, `31ec65557`, `db0bfa60a`, `2ee641310`. Gemini 403 = refused only with Google JSON `error.status == PERMISSION_DENIED`; wizard loads keys + saved models together on open, late `orgId` reloads only models; full vitest 8953 green on 2ee641310.

LiteLLM branch (plan: `../verifywise-evals-litellm/docs/plans/2026-10-19-llm-evals-litellm.md`, untracked):
- Task 1 catalog `deprecation_date` (+validate): `79f30d612`, `6d750b264`
- Task 2 typed gateway errors (502 + `{error:{type,status_code,message}}`), redaction: `cfca25eb1`, `5310e833f`, `70155d928`, `44dc681fe`
- Task 3 one gateway client (EvaluationModule; EvalServer re-exports), real tokens/cost, typed error detection: `51935b68a`, `13c90f3ff` (Docker `/app` path fix, lazy `deepeval_engine/__init__`), `2f560b035` (dev compose mounts deepeval_engine, rate-limit retry)
- Task 4 pre-run 1-token probe in `/deepeval/models/validate`: `8504380be`, `6ddd37835`, `a005612a8`
- Task 5 ModelPicker + catalog everywhere: `ab56574c8`, `c2e0dd834` (shared ModelSelector w/ self-hosted, CreateScorerModal local copy deleted, ModelsPage, judge step, `DEFAULT_JUDGE`, `llmProviders.tsx`)
- Task 6 `AIGateway/scripts/refresh_eval_model_lists.py` + refreshed lists: `fb50c73d3`

## What is next

1. **Review fixes from `/code-review ab56574c8..a005612a8` (none started):**
   - (a) One Gemini rate-limit rule. `EvaluationModule/src/deepeval_engine/model_runner.py` `_is_passing_rate_limit` (~line 22) + `_generate_gateway` retry (~line 397): passing = per-minute wording or a "retry in Ns" hint, or no quota/insufficient/billing/credit words; "per day" never passes. Sleep = max(backoff, hinted seconds), cap 60 s. `EvalServer/src/utils/error_detection.py`: add `"per minute"`, `"retry in"` to `TRANSIENT_ERROR_PATTERNS` (checked before fatal) so Gemini per-minute isn't fatal while daily "quota exceeded" stays fatal. Update tests in `EvaluationModule/tests/test_model_runner.py` (`test_passing_rate_limit_rule`) + `EvalServer/tests/test_error_detection.py`.
   - (b) `Clients/src/application/hooks/useProviderModels.ts`: queryFn throws when the catalog is `[]` (so React Query doesn't cache the fallback for 5 min).
   - (c) `Clients/src/presentation/pages/EvalsDashboard/CreateScorerModal.tsx` `handleProviderChange` and the initial-provider default (both use `getModelsForProvider(...)[0]`): set model `""`.
   - (d) EvalServer test: `RUN_KEY_PROVIDERS` (`EvalServer/src/routers/evaluation_logs.py`) equals `VALID_PROVIDERS` in `Servers/domain.layer/models/evaluationLlmApiKey/evaluationLlmApiKey.model.ts` (read TS file, like `test_query_secret_rule_matches_the_gateway_copy`).
   - (e) `ModelPicker` gets a `loading` prop (pass to Autocomplete); `ModelsPage.tsx` passes `isLoading` from `useProviderModels`.
2. Commit, `/code-review`, fix.
3. Plan task 7: `EvalServer/src/controllers/reports.py` `DEFAULT_MODELS` vs catalog (Anthropic `claude-3-5-haiku-20241022` and xAI `grok-2` are not in LiteLLM 1.102.1's map).
4. Plan task 8: remove direct-SDK fallbacks (`model_runner.py` per-provider branches, `run_custom_scorer.py`, `report_summarizer.py`, `deepeval_arena.py`, `EvaluationModule/scorers/judge_runner.py`) and `anthropic`/`google-genai`/`mistralai` from `EvalServer/requirements.txt`; startup error when `AI_GATEWAY_INTERNAL_KEY` unset.
5. Task 9: full Clients vitest (`cd Clients && npx vitest run > <scratchpad>/vitest.log 2>&1`, read the Tests line), Semgrep (CI command in `.github/workflows/semgrep.yml`, `--baseline-commit origin/develop`), push with explicit refspec, then ask/open PR (base: fix branch until #5044 merges, else develop; summary only, no test plan, no assignee).

## Decisions already made — do not relitigate

- All PR #5044 decisions in `docs/session-handover-2026-10-19-latenight.md` stand (keep gemini-2.5-pro/flash-lite; scorer judge keys not checked in wizard; outage = key valid; etc.).
- Stopped the #5044 review loop after round 9: rounds 8–9 found only edge cases and contradicted each other (load models with keys vs separately). Current design: keys + models together on open; late orgId reloads only models.
- Gateway provider failures return **HTTP 502** with the typed body, never the provider's 401/429: Express forwards the status to the browser and a 401 would read as session expiry.
- Typed error messages leave the gateway only for LiteLLM exceptions (`type(exc).__module__ == litellm.exceptions.__name__`), always redacted; logs carry the redacted message, no traceback (security review).
- One gateway client lives in EvaluationModule; EvalServer re-exports it. `deepeval_engine/__init__` is lazy (keeps torch out of web workers).
- Gateway path in ModelRunner does not use `_retry_with_backoff` (its `"429"` text check also waited out quota errors); it has its own typed retry.
- Gateway `cost_usd == 0` = unknown (gateway sends 0.0 for unpriced models), stored as null.
- Pre-run probe: only with a saved key, only for providers Servers injects (`RUN_KEY_PROVIDERS`), typed refusals only, 8 s timeout, anything else = valid. Not for judge/scorer models (follow-up).
- Bundled `models.json` lists stay curated; the refresh script updates prices/context, drops retired, reports unknown IDs rather than replacing them.
- `ModelSelector` self-hosted form shows only when the caller passes `onEndpointUrlChange` (Arena no longer lists Self-Hosted).
- `_decrypt_api_key` is imported from `controllers/reports.py`, not moved: it has a `nosemgrep` CBC branch and GitHub Semgrep ignores `nosemgrep`.

## Traps and hard-won facts

- **Auto mode blocks the Agent tool** (classifier "Instruction Poisoning"). Work inline; `/code-review` (Skill) still runs as a fork.
- **Docker `/app` layout**: `EvalServer/src` → `/app`, so `Path(__file__).parents[3]` raises IndexError. Walk up parents instead. Dev compose (`docker-compose.override.yml`) builds `Dockerfile.dev` with context `./EvalServer` and had NO deepeval_engine; now mounted.
- **LiteLLM `deprecation_date` is per entry/provider**: unprefixed `gemini-2.5-flash` is Vertex (retires 2026-10-20), `gemini/gemini-2.5-flash` (what evals call) has none. Missing date ≠ served. `litellm.get_model_info` drops the field and resolves keys (`anthropic/claude-x` → `claude-x`); read `litellm.model_cost[info["key"]]`.
- **LiteLLM exceptions share no base class**: AuthenticationError derives from the `openai` package's error, not `litellm.exceptions.OpenAIError`. `BudgetExceededError.status_code` is 429.
- **LiteLLM `num_retries` retries any `openai.APIError`** (auth and 404 included); don't use it as a rate-limit-only retry.
- **Gemini per-minute 429 says "Quota exceeded … per minute. Please retry in 30s"**; the word "quota" alone does not mean exhausted.
- **Express injects saved keys only for `VALID_PROVIDERS`** (has `google`, not `gemini`; case-sensitive).
- `listModels` (Clients `evalModelsService`) never rejects; returns [] on error.
- The Clients i18n audit does not extract every string (ternaries, group labels, placeholders in props); add dictionary entries anyway (DOM translator keys on English text). Interpolated text can't be translated.
- `rm -rf` is denied by a hook; use new dir names in scratchpad.
- zsh: quote `--include='*.py'` in grep.
- First test importing torch (EvaluationModule `test_generate_dispatches_to_correct_provider[openai…]`) takes ~10 s now that `__init__` is lazy; not a sleep.
- Reviews were confidently wrong twice: round-6 #5 vs round-7 #1 (pop-in vs spinner, opposite asks); round-8 #2 asked to remove the `.catch` that round 7 asked to add. Weigh contradictions, don't flip-flop.

## Open items

- **Blocking for LiteLLM PR:** fixes (a)–(e); full Clients vitest and Semgrep on the branch; plan tasks 7–9.
- **Needs user decision (not blocking code):** bundled lists with IDs unknown to LiteLLM 1.102.1: 5 anthropic, 6 mistral, 7 xai, all 11 openrouter (`AIGateway/venv/bin/python AIGateway/scripts/refresh_eval_model_lists.py --check` lists them). Replace with current models (needs curated names) or leave.
- **Security, pre-existing, not this feature:** tenant/virtual-key proxy (`AIGateway/src/services/tenant_proxy.py` ~536/654/736, `routers/proxy.py` ~364) return/store raw provider exception text (can echo `?key=`). Tell the user; separate fix.
- Not blocking follow-ups: two chooser components (ModelSelector vs ModelPicker); wizard keeps its own catalog state instead of `useProviderModels`; `Use “<id>”` row untranslatable; redaction rules copied in AIGateway + EvalServer (parity test only for `_QUERY_SECRET`); probe judge/scorer models; `ModelRunner.generate` is sync inside async code (blocks event loop, incl. retry sleeps); typed errors not on gateway embeddings/streaming/fallback paths; React Query refactor of wizard key checks; PR #5044 follow-ups listed in its body.
- Ask before cleanup: worktrees `../verifywise-evals-guide` (**its Clients/node_modules is the symlink target for both other worktrees**), `../verifywise-evals-health`, `../verifywise-evals-litellm`; gateway key id 6; demo evals project.
