# LLM Evals on LiteLLM — design and plan (2026-10-19)

Branch `feat/llm-evals-litellm` (worktree `../verifywise-evals-litellm`), stacked on
`fix/evals-key-check-and-unscored-runs` (PR #5044). Scope approved by the user: handover
`docs/session-handover-2026-10-19-latenight.md` §6, items 1–6 plus a searchable model picker.

## Facts this plan rests on (verified 2026-10-19)

- Gateway already serves the catalog: `AIGateway/src/routers/models.py:96` `/v1/models/catalog`
  (id, provider, mode, context, $/1M in/out, capability flags), tenant wrapper
  `routers/tenant_chat.py:126` `/models/catalog`. Clients reach `/internal/*` through
  `/api/ai-gateway/*` (`Servers/routes/aiGateway.route.ts:29`). It drops LiteLLM's
  `deprecation_date`.
- `/v1/models/{model}/validate` only looks the id up in LiteLLM's map — it never calls the
  provider, so it cannot catch "model not served to this key" (the 2026-10-19 Gemini 404s).
- The gateway's internal completion (`routers/completions.py:48` → `services/llm_service.py:9`)
  already returns `usage` and `cost_usd` (litellm.completion_cost). EvalServer's
  `gateway_chat_completion_*` (`EvalServer/src/utils/gateway_litellm_client.py`, and a copy in
  `EvaluationModule/src/deepeval_engine/gateway_litellm_client.py`) keep only the text.
- No exception mapping on the internal completion route: any LiteLLM error is a bare 500.
  The public proxy collapses them to 502. EvalServer then guesses with string patterns
  (`EvalServer/src/utils/error_detection.py:13` FATAL_ERROR_PATTERNS).
- Clients: `evalModelsService.getGatewayModelsForProvider` (5-min cache, ids only, from
  `/ai-gateway/v1/models`); static `presentation/utils/providers/*/models.json` (6 providers);
  OpenRouter "popular" list copied 5× (`providerConfig.ts:38`, `ModelSelector:532`,
  `NewExperimentModal.tsx:~1735`, `ModelsPage.tsx:603`, `CreateScorerModal.tsx:749`);
  `gpt-4o` judge defaults in `ArenaPage.tsx:197,421` and `useModelPreferences.ts:103,111`;
  duplicate `LLM_PROVIDERS` (`EvalsDashboard.tsx:136`, `OrgSettings.tsx:36`).
- House `Inputs/Autocomplete` wraps MUI Autocomplete generically (freeSolo, groupBy,
  renderOption pass through).
- Wizard pre-run check: EvalServer `POST /deepeval/models/validate`
  (`routers/evaluation_logs.py:190`) only checks that some key exists.

- `deprecation_date` is per LiteLLM entry and per provider: 837 entries carry one, many in
  the future. Unprefixed `gemini-2.5-flash` is Vertex AI (retires 2026-10-20) while
  `gemini/gemini-2.5-flash` (AI Studio, what evals call) has none. Filter by
  `litellm_provider`, hide only past dates, flag upcoming ones. A missing date does NOT
  mean "served": AI Studio's `gemini/gemini-2.5-pro` has no date yet 404s for new keys.
  Only the live probe (task 4) catches that. `litellm.get_model_info` drops the field;
  read `litellm.model_cost[model]` directly.

## Design

1. **One catalog.** Gateway catalog adds `deprecation_date`. Clients get a
   `modelCatalogService` + React Query hook `useModelCatalog(provider)` returning chat-mode,
   non-deprecated models with price and context; static `models.json` is the fallback when the
   gateway is unreachable. One `ModelPicker` (house Autocomplete, freeSolo, saved models
   grouped on top, price + context on each row) replaces the wizard's model/judge selects,
   the OpenRouter chips, and `ModelSelector`'s static list. Hardcoded `gpt-4o` defaults read
   the catalog/preferences instead. `LLM_PROVIDERS` lives in one module.
   A script regenerates `models.json` from `litellm.model_cost` (fallback data only).
2. **Real tokens and cost.** Gateway client functions return `{text, usage, cost_usd}`;
   scorers and the tested-model call store them; `run_evaluation` sums real tokens instead
   of `len(response.split())`.
3. **Pre-run probe.** `/deepeval/models/validate` adds an optional live probe: a 1-token
   completion through the gateway with the org's saved key. A typed refusal (auth / not
   found) returns `valid: false` with a specific message; anything else stays valid (an
   outage must not block a run). Cost: one tiny call per run start.
4. **Typed errors.** Internal completion route maps LiteLLM exceptions to their status
   code and `{"error": {"type": "<ClassName>", "message": "..."}}`. EvalServer reads the
   type first; FATAL_ERROR_PATTERNS stay as the fallback for non-gateway text.
5. **Report-summary defaults** checked against the catalog; dead ids replaced.
6. **Gateway only.** Remove direct-SDK fallbacks (model_runner per-provider branches and
   `_retry_with_backoff`, run_custom_scorer / report_summarizer / deepeval_arena direct
   paths, `EvaluationModule/scorers/judge_runner.py`) and the `anthropic`, `google-genai`,
   `mistralai` requirements. EvalServer requires `AI_GATEWAY_INTERNAL_KEY` (docker-compose
   already does).

## Tasks (each: implement → tests → gates → commit → /code-review → fix)

1. Gateway: `deprecation_date` in catalog (+ tenant wrapper); contract test.
2. Gateway: typed LiteLLM errors on `/internal/v1/chat/completions`; tests.
3. EvalServer + EvaluationModule: gateway client returns usage/cost; scorers and
   run_evaluation use real tokens/cost; error_detection reads the typed error first.
4. EvalServer: live probe in `/deepeval/models/validate`; wizard message.
5. Clients: `modelCatalogService` + `useModelCatalog`; `ModelPicker`; wire into
   ProviderModelFields (model + judge), ModelSelector (Arena, CreateScorerModal); drop the
   5 OpenRouter lists; Arena/preferences judge defaults; i18n.
6. Clients: single `LLM_PROVIDERS`; `models.json` generator script + regenerated files.
7. EvalServer: report-summary `DEFAULT_MODELS` against the catalog.
8. Remove non-gateway fallbacks and SDK deps; startup error when the gateway key is unset.
9. Full gates (Clients typecheck/i18n/format/full vitest; EvalServer + AIGateway pytest;
   Semgrep), push, PR (base: the fix branch until #5044 merges, then develop).

## Status (2026-10-20, end of session)

Tasks 1–9 DONE. PR #5047 open (base `fix/evals-key-check-and-unscored-runs`), HEAD 761dee0d1.
Beyond plan: run pass-through fixes (top_p, dropped_params, scorer params), gateway-only with
custom_api/self-hosted fixed, outbound URL policy + no-redirect clients, "Local" provider removed,
bundled lists refreshed. Handover: `../verifywise/docs/session-handover-2026-10-20-litellm-pr.md`.
