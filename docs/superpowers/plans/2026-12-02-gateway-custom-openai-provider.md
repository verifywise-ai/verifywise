# AI Gateway custom OpenAI-compatible provider: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an org route an internal OpenAI-compatible model server (base URL, optional key) through the AI Gateway for chat completions and embeddings.

**Architecture:** New provider id `custom_openai` on `ai_gateway_api_keys`, with a new nullable `api_base` column. Resolvers already join the key row, so `api_base` travels with the decrypted key to `services/llm_service.py`, which alone adds LiteLLM's `openai/` prefix and passes `api_base`. The UI gets a base URL field on the key form and a typed model field on the endpoint form.

**Tech Stack:** FastAPI + SQLAlchemy text SQL + Alembic + LiteLLM 1.111.0 (AIGateway), React 19 + MUI + house components + i18next (Clients), Python (EvalServer).

**Spec:** `docs/superpowers/specs/2026-12-02-gateway-custom-openai-provider-design.md`. Read it before any task.

## Global Constraints

- Worktree `~/verifywise-gw-custom`, branch `feat/gateway-custom-openai-provider`. Never touch `~/verifywise` (shared demo checkout).
- Provider id `custom_openai`; display name `Custom (OpenAI-compatible)`.
- URL validation only through `assert_safe_outbound_url` (`AIGateway/src/utils/safe_outbound_url.py`); private addresses and localhost allowed; errors never echo the URL or key.
- When `api_base` is unset, every existing call path is byte-for-byte unchanged (same LiteLLM kwargs).
- The stored endpoint model is exactly what the user typed (trimmed); `openai/` is added only inside `llm_service`.
- Frontend: house components (`Field`, `Select`, `CustomizableButton`), theme tokens, pixel-string spacing, sentence case, 34px defaults; new strings in en/de/fr/es.
- Python tests: `cd AIGateway && python -m pytest tests/<file>.py -c tests/pytest.ini -q`. Never run jest/vitest without `--maxWorkers=2`. Never `npx jest` in Servers.
- Commit format `type(scope): description` with a body. No competitor names, no customer info.

## Review Focus

1. Base URL entered with a trailing `/` or with `/v1/` → stored without the trailing slash; chat still reaches `<base>/chat/completions`. (Task 2 test `test_create_custom_strips_trailing_slash`.)
2. vLLM model names with slashes, including one starting with `openai/` (`openai/gpt-oss-20b`) → stored unchanged, sent to LiteLLM as `openai/openai/gpt-oss-20b`. (Task 3 tests.)
3. Keyless custom server → calls send `api_key="none"`, the saved-key verify probes without Authorization and the key list renders without crashing. (Tasks 2, 3, 4.)
4. A hosted-provider key (OpenAI) must never receive `api_base`, even if a client sends `api_base` on create or update. (Task 2 `test_hosted_provider_rejects_api_base`, Task 3 `test_no_api_base_kwargs_unchanged`.)
5. Endpoint whose provider disagrees with its key's provider (`custom_openai` key with `openai` provider or the reverse) → 400 on create and update. (Task 3 tests.)

---

### Task 1: Schema and key CRUD carry `api_base`

**Files:**
- Create: `AIGateway/src/database/migrations/versions/a0019_api_key_api_base.py` (`revision = "a0019"`, `down_revision = "a0018"`; header style as `a0018_guardrail_log_masked_action.py`)
- Modify: `AIGateway/src/crud/api_keys.py` (every SELECT/RETURNING, `create_api_key`, `update_api_key`, masked list)
- Test: `AIGateway/tests/test_api_key_custom_base.py` (new; crud-level tests mock `get_db`)

**Interfaces:**
- Produces: `create_api_key(organization_id: int, provider: str, key_name: str, api_key: str | None, api_base: str | None = None) -> dict`; `update_api_key(...)` accepts `api_base` in its data dict (set only when key present); list and get return `"api_base"` (None for hosted rows). A NULL `encrypted_key` gives `masked_key: ""` in the list.

- [ ] Step 1: Write migration: `ADD COLUMN api_base TEXT NULL`; `ALTER COLUMN encrypted_key DROP NOT NULL`. Downgrade: `UPDATE ... SET encrypted_key = '' WHERE encrypted_key IS NULL`, restore NOT NULL, drop `api_base`.
- [ ] Step 2: Failing tests: `test_list_includes_api_base_and_blank_mask_for_keyless_row` (row with `encrypted_key=None`, `api_base="http://10.0.0.5:8000/v1"` → `masked_key == ""`, `api_base` equal); `test_create_passes_api_base_and_null_key` (asserts the INSERT params carry `api_base` and `encrypted_key is None` when `api_key` is None).
- [ ] Step 3: Run, expect FAIL.
- [ ] Step 4: Implement. `encrypt` only when a key is given.
- [ ] Step 5: Run, expect PASS. Run `alembic upgrade head` then `alembic downgrade -1` then `alembic upgrade head` in `AIGateway/src` against the local dev DB (`.env` in AIGateway); all three succeed.
- [ ] Step 6: Commit `feat(ai-gateway): store a base URL on provider keys`.

### Task 2: Key router accepts and verifies custom servers; EvalServer reports skip them

**Files:**
- Modify: `AIGateway/src/routers/api_keys.py` (`VALID_PROVIDERS` + comment at :33-38, create :195-227, update :229+, verify :141-190, `_check_provider_key` :114)
- Modify: `EvalServer/src/controllers/reports.py:89-95` (`_get_best_api_key` SQL adds `AND LOWER(provider) <> 'custom_openai'`)
- Test: `AIGateway/tests/test_api_key_custom_base.py`; EvalServer: extend the nearest existing reports test or add `EvalServer/tests/test_report_key_skips_custom.py`

**Interfaces:**
- Consumes: Task 1 crud signatures.
- Produces: `CUSTOM_PROVIDER = "custom_openai"` constant in `routers/api_keys.py`; `_safe_api_base(raw: str) -> str` (validate with `assert_safe_outbound_url`, 400 with the helper's message on `UnsafeOutboundUrlError`, `rstrip("/")`). `_check_provider_key(provider, api_key, forbidden_rejects=True, api_base: str | None = None) -> dict`.

Rules (from spec): custom needs `api_base`, key optional; other providers refuse a non-empty `api_base` (400); provider change to/from custom on update → 400; verify for custom GETs `{api_base}/models`, Bearer only when key non-empty, timeout 10s, `follow_redirects=False`; 401/403 → `valid: False`; network error/timeout → `valid: True` with message `"Could not reach the server at this address. The key was not checked."`; other replies → `valid: True, "Key is valid"`. Both empty-key exits (:150, :165-166) skip custom.

- [ ] Step 1: Failing tests: `test_create_custom_requires_api_base`, `test_create_custom_without_key_ok`, `test_create_custom_strips_trailing_slash` (`"http://10.0.0.5:8000/v1/"` stored as `"http://10.0.0.5:8000/v1"`), `test_create_custom_rejects_metadata_url` (`http://169.254.169.254/v1` → 400, detail does not contain `169.254`), `test_create_custom_allows_private_and_localhost` (`http://localhost:11434/v1`), `test_hosted_provider_rejects_api_base`, `test_update_refuses_provider_switch_to_custom`, `test_verify_custom_401_invalid`, `test_verify_custom_unreachable_valid_with_message` (httpx.ConnectError), `test_verify_custom_keyless_saved_row_probes_without_auth` (asserts no Authorization header and URL `http://10.0.0.5:8000/v1/models`). Use the `_provider_replies` monkeypatch style from `tests/test_api_key_saved_verify.py`.
- [ ] Step 2: Run, expect FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: Run new file plus `tests/test_api_key_saved_verify.py`, expect PASS. EvalServer test: `_get_best_api_key` SQL text contains the exclusion (or a fake DB returns only non-custom rows); run with EvalServer's pytest config.
- [ ] Step 5: Commit `feat(ai-gateway): accept custom OpenAI-compatible servers as provider keys`.

### Task 3: Calls route to the custom server

**Files:**
- Modify: `AIGateway/src/services/llm_service.py` (`chat_completion` :17, `embedding` :78, `stream_chat_completion` :110)
- Modify: `AIGateway/src/services/proxy_service.py` (resolvers :123-166: SELECT `k.api_base`, tolerate NULL key → `""`)
- Modify: `AIGateway/src/services/tenant_proxy.py` (resolvers :61-115; calls :482, :583, :703)
- Modify: `AIGateway/src/routers/proxy.py` (:287, :387, :601 and endpoint-based fallbacks around :354)
- Modify: `AIGateway/src/routers/prompts.py` (:400)
- Modify: `AIGateway/src/utils/endpoint_model.py` (skip `custom_openai` in both functions)
- Modify: `AIGateway/src/routers/endpoints.py` (create :82-89, update :126: provider/key mismatch check; trim model)
- Test: `AIGateway/tests/test_llm_service_api_base.py` (new), `AIGateway/tests/test_endpoint_model_prefix.py` (extend), `AIGateway/tests/test_endpoint_custom_provider.py` (new)

**Interfaces:**
- Consumes: Task 1 `api_base` column; Task 2 `CUSTOM_PROVIDER`.
- Produces: all three llm_service functions take keyword `api_base: str | None = None`. When set: `model=f"openai/{model}"`, `api_base=api_base`, `api_key=api_key or "none"`; `chat_completion` fallbacks entries also get `api_base`. Resolved endpoint dicts contain `"api_base"`. Endpoint save helper `_check_key_provider_match(org_id: int, provider: str, api_key_id: int | None) -> None` (400 `"The endpoint's provider must match its API key's provider"` when exactly one side is `custom_openai`).

- [ ] Step 1: Failing tests: `test_no_api_base_kwargs_unchanged` (mock `litellm.acompletion`; kwargs have no `api_base` key and model unchanged), `test_api_base_prefixes_model_and_passes_base` (`"meta-llama/Llama-3.1-8B-Instruct"` → `"openai/meta-llama/Llama-3.1-8B-Instruct"`), `test_api_base_keeps_openai_named_model` (`"openai/gpt-oss-20b"` → `"openai/openai/gpt-oss-20b"`), `test_keyless_sends_none`, `test_stream_passes_api_base`, `test_embedding_passes_api_base`, `test_embedding_unknown_model_cost_zero`; `test_custom_model_not_collapsed` (`normalize_endpoint_model("custom_openai", "custom_openai/custom_openai/x")` unchanged) and ACL equivalent; `test_endpoint_create_rejects_provider_key_mismatch` both directions, `test_endpoint_create_custom_trims_model`.
- [ ] Step 2: Run, expect FAIL.
- [ ] Step 3: Implement. Every caller passes `api_base=endpoint.get("api_base")`.
- [ ] Step 4: Run new files plus `test_proxy_tool_calling.py test_proxy_auth.py test_cost_service.py test_internal_completion_errors.py test_endpoint_model_prefix.py test_endpoint_role_visibility.py`, expect PASS. Then the whole unit set: `python -m pytest tests -c tests/pytest.ini -q --ignore-glob='tests/test_0*' --ignore-glob='tests/test_1*' --ignore-glob='tests/test_2*'` (the numbered files are E2E needing live services); no new failures vs `origin/develop` (run the same command there first if any fail).
- [ ] Step 5: Commit `feat(ai-gateway): route custom provider endpoints to their base URL`.

### Task 4: UI for custom servers

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/shared.ts` (`API_KEY_PROVIDERS` :258-267; `useGatewayModels` provider filter :300-311 so `custom_openai` is offered with an empty model list)
- Modify: `Clients/src/presentation/pages/AIGateway/Settings/index.tsx` (`keyForm` :153 gains `api_base`; resets :327, :615; submit :298-327 sends `api_base` to verify and create, skips `validateApiKeyFormat` and the key requirement for custom; form :1415-1450 adds Base URL `Field`; key list shows the base URL for custom rows; if an edit form exists, base URL editable)
- Modify: `Clients/src/application/utils/apiKeyValidation.ts` (custom → valid)
- Modify: `Clients/src/presentation/pages/AIGateway/Endpoints/index.tsx` (model `Select` :492-499 becomes a text `Field` labelled "Model name" when provider is `custom_openai`; helper "The model id your server expects, for example meta-llama/Llama-3.1-8B-Instruct")
- Modify: locale files for en/de/fr/es used by these pages (follow the surrounding style: literal vs `t()`; if the forms use literals, use literals and keep i18n audit green)
- Test: `Settings/index.test.tsx`, `Endpoints/index.test.tsx`, `shared.test.ts`, `application/utils/__tests__/apiKeyValidation.test.ts`

**Interfaces:**
- Consumes: API from Tasks 1-3 (`api_base` on POST/PATCH `/ai-gateway/keys` and `/ai-gateway/keys/verify`, `api_base` in list rows).

Copy: Base URL label "Base URL", placeholder `http://10.0.0.5:8000/v1`, helper "Address of an OpenAI-compatible server, usually ending in /v1". API key label for custom: "API key (optional)".

- [ ] Step 1: Failing tests: Settings `shows base URL field and optional key for custom provider` (select custom → base URL field present, submit without key posts `{provider: "custom_openai", api_base, ...}`); Settings `hides base URL for hosted providers`; Endpoints `custom provider shows a typed model field` (typing `openai/gpt-oss-20b` submits model exactly that); `shared.test.ts` custom provider offered with no catalog models; `apiKeyValidation` custom accepts empty.
- [ ] Step 2: Run `cd Clients && npx vitest run --maxWorkers=2 src/presentation/pages/AIGateway src/application/utils/__tests__/apiKeyValidation.test.ts`, expect FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: Run tests, expect PASS; then `npm run typecheck && npm run i18n:audit:strict && npm run format-check` in Clients, all clean.
- [ ] Step 5: Commit `feat(ai-gateway): add custom OpenAI-compatible provider to settings and endpoints`.

### Task 5: Docs

**Files:**
- Modify: `shared/user-guide-content/content/ai-gateway/endpoints.ts` (:114-128), `shared/user-guide-content/content/ai-gateway/settings.ts` (:36), `AIGateway/CLAUDE.md` (note `api_base`, the call-time `openai/` rule, `custom_openai` in `VALID_PROVIDERS`), `docs/technical/...` AI Gateway doc if one lists providers (grep `together_ai`).

Content: how to add a custom server (base URL ending in `/v1`, optional key, the gateway must be able to reach the address), typed model names, embeddings supported, cost shows $0 and budgets do not limit custom traffic (rate limits apply), Bedrock/Azure/Vertex remain not supported. Sentence case, plain sentences, humanized.

- [ ] Step 1: Edit files. Run `cd Clients && npm run typecheck` (guide content is TS).
- [ ] Step 2: Commit `docs(ai-gateway): document custom OpenAI-compatible servers`.

### Task 6 (controller, not a subagent): end-to-end check

- [ ] Run a stub OpenAI-compatible server from the scratchpad (FastAPI with `/v1/models`, `/v1/chat/completions` stream and non-stream, `/v1/embeddings`), or Ollama if installed. Through the worktree's gateway on a spare port: create a custom key, an endpoint for a chat model and one for an embedding model, a virtual key; call `/v1/chat/completions` (both modes) and `/v1/embeddings`; confirm request logs show tokens and $0. Pre-PR gates: Servers `build && format-check` (untouched but required), Clients gates, Semgrep with `--baseline-commit origin/develop`, then `/code-review`.
