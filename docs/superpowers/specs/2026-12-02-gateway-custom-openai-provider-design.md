# AI Gateway: custom OpenAI-compatible provider

Date: 2026-12-02. Status: draft for approval.

## Intent

A self-hosted customer runs VerifyWise inside their network and serves an internal LLM
behind an OpenAI-compatible API. They want to route it through the AI Gateway so virtual
keys, guardrails, role-based endpoint access and request logs apply to it. Today the
gateway only accepts keys for 8 hosted providers (`VALID_PROVIDERS`,
`AIGateway/src/routers/api_keys.py:38`) and has nowhere to store a base URL. We promised
the customer this for the week of 2026-12-07.

## Goals

- An org Admin (or whoever holds the LLM keys write permission today) can add a provider
  key of type **Custom (OpenAI-compatible)** with a **base URL** and an **optional** API key.
- Endpoints can be created on that key with a **typed** model name (no catalog).
- Through those endpoints, the gateway serves `/v1/chat/completions` (streaming and not)
  and `/v1/embeddings`, plus the Playground (tenant chat) and prompt testing paths.
- Guardrails, virtual key ACLs, rate limits and request logs work exactly as for other
  providers. Token counts are logged; cost is logged as $0 (existing fallback for models
  LiteLLM cannot price, `services/llm_service.py:60-64`, `services/cost_service.py`).

## Non-goals

- Azure OpenAI, AWS Bedrock, Vertex AI (they need more than a URL).
- Per-model pricing for custom models.
- The internal `/internal/v1/...` completions route used by EvalServer
  (`routers/completions.py`); LLM Evals already has its own custom endpoint support.
- Adding the custom provider to the Spend dashboard onboarding overlay key form
  (`SpendDashboard/OnboardingOverlay.tsx`). It keeps the hosted providers only.
- Model discovery dropdown from the server's `/models` list (typed names only for now).

## Other readers of `ai_gateway_api_keys`

- `EvalServer/src/controllers/reports.py` `_get_best_api_key` falls back to any active row;
  it must exclude `custom_openai` (it would get a key without a URL, or no key).
- `EvalServer/src/routers/evaluation_logs.py` and `Servers/utils/aiGatewayEvalKey.utils.ts`
  filter by a named provider: no change.

## Anti-goals

- Accepting a URL that reaches cloud metadata services, uses non-http(s) schemes, or embeds
  credentials. Any URL check that blocks private addresses would make the feature useless
  for this customer.
- Echoing the stored URL or key in error messages or logs.
- Breaking any existing provider's model naming or stored endpoints.

## Approaches considered

1. **Custom provider on the provider key, base URL stored on the key row (chosen).** One
   key row = one model server. Several endpoints (a chat model, an embedding model) share
   its URL and credentials. Every call path already joins the key row
   (`proxy_service.resolve_endpoint_for_key`, `resolve_endpoint_by_id`, `tenant_proxy`
   resolvers), so the URL arrives with the decrypted key.
2. Base URL on each endpoint. Rejected: the URL and key would be re-entered per model, and
   the key row would be meaningless for custom servers.
3. Store models with an `openai/` prefix at save time. Rejected: vLLM serves models under
   names that contain slashes, including `openai/gpt-oss-20b`; prefixing on save makes
   such names ambiguous and repeated PATCHes could double the prefix.

## Design decisions

### Data

- Alembic migration `a0019` (down_revision `a0018`) on `ai_gateway_api_keys`:
  - add `api_base TEXT NULL`;
  - `encrypted_key` becomes nullable (custom servers may have no key).
  - Downgrade: delete or reject rows with NULL key? **Builder's call**, but downgrade must not
    fail silently; dropping `api_base` and restoring NOT NULL after filling NULL keys with an
    encrypted empty string is acceptable.
- Provider id: `custom_openai`. Display name: "Custom (OpenAI-compatible)". All custom
  servers share this id; `key_name` tells them apart.

### Key API (`routers/api_keys.py`, `crud/api_keys.py`)

- Add `custom_openai` to `VALID_PROVIDERS`; update the comment above it.
- Create: for `custom_openai`, `api_base` is required and `api_key` is optional. For every
  other provider, `api_base` must be absent/empty (400 if given) and `api_key` stays
  required.
- `api_base` is validated with `assert_safe_outbound_url` (`utils/safe_outbound_url.py`),
  wrapped like `_safe_url` in `routers/mcp_servers.py:105-109` (400 on failure, message
  never echoes the URL). Private addresses and localhost are allowed (same policy as MCP
  servers). The normalized URL is stored. A trailing slash is stripped.
- Update: `api_base` can be changed for a `custom_openai` row (same validation). Changing
  the provider of an existing row to or from `custom_openai` is refused (400); delete and
  re-add instead. Clearing the key of a custom row is allowed.
- All SELECT / RETURNING lists in `crud/api_keys.py` include `api_base`. List responses
  include `api_base` (not secret: credentials in URLs are rejected). Masked key for a row
  with no key: empty/"None" display, builder's call.
- Verify (`POST /keys/verify` and `POST /keys/{id}/verify`): for `custom_openai`, GET
  `{api_base}/models` with `Authorization: Bearer <key>` when a key is set, timeout 10s,
  redirects not followed. 401/403 → invalid key. Network error or timeout → `valid: true`
  with a message saying the server could not be reached and the key was not checked (the
  same contract as hosted providers, so Settings still saves it: the server may not be up
  yet). Other responses → valid. Both key-emptiness exits are waived for custom rows: the
  400 for an empty key (`api_keys.py:150`) and the saved-key "No key is stored" early
  return (`api_keys.py:165-166`); a keyless custom row still probes `{api_base}/models`
  without an Authorization header.

### Call paths

- `services/llm_service.py`: `chat_completion`, `stream_chat_completion` and `embedding`
  take `api_base: str | None = None`. When `api_base` is set they call LiteLLM with
  `model=f"openai/{model}"`, `api_base=api_base`, and `api_key=key or "none"` (the
  OpenAI client requires a non-empty string). When unset, behaviour is byte-for-byte
  unchanged. The prefix is added only here, so the stored model is exactly what the user
  typed and logs show the typed name.
- Resolver SELECTs in `services/proxy_service.py` (both) and `services/tenant_proxy.py`
  (both) add `k.api_base`; decryption tolerates a NULL key (gives `""`).
- Every caller passes `api_base=endpoint.get("api_base")`: `routers/proxy.py` (non-stream,
  stream, embeddings, and endpoint-based fallbacks, which carry their own endpoint),
  `routers/prompts.py` prompt test, `services/tenant_proxy.py` (chat, stream, embedding).
- The **key row decides** routing: when the endpoint's key row has `api_base`, the call
  gets `openai/` + `api_base`. Endpoint create/update refuses (400) a pair where exactly one
  of the endpoint provider and its key's provider is `custom_openai`, so they cannot
  disagree.
- `normalize_endpoint_model` and `normalize_acl_models` (`utils/endpoint_model.py`) must
  explicitly skip `custom_openai` (adding it to `VALID_PROVIDERS` would otherwise opt it into
  prefix collapsing). Model is trimmed; empty is refused as today.
- Budgets: custom calls cost $0, so org budgets never stop them; rate limits and every other
  control apply. This is intended (internal model, no spend) and is stated in the guide.
- Cost: custom calls are always $0, even when the server exposes a model under a name
  LiteLLM can price (`gpt-4o-mini`): `llm_service` forces cost 0 when `api_base` is set, and
  the pre-call budget estimate returns 0 for an endpoint whose key has `api_base`.

### Frontend

- `shared.ts`: add `{ _id: "custom_openai", name: "Custom (OpenAI-compatible)" }` to
  `API_KEY_PROVIDERS`. `useGatewayModels` must offer `custom_openai` as a provider in the
  Endpoints provider select even though the catalog has no models for it.
- Settings key form (`Settings/index.tsx`): when the provider is custom, show a required
  **Base URL** field (placeholder `http://10.0.0.5:8000/v1`, helper text: the address of an
  OpenAI-compatible server, usually ending in `/v1`) and mark API key optional.
  `validateApiKeyFormat` skips custom. The existing verify-then-save flow is kept. The key
  list shows the base URL for custom rows (where the list already shows provider info;
  exact placement builder's call). If the page supports editing a key, base URL is editable.
- Endpoints page (`Endpoints/index.tsx`): when the provider is custom, the model Select is
  replaced by a text `Field` ("Model name", helper: the model id your server expects, e.g.
  `meta-llama/Llama-3.1-8B-Instruct`). Editing an existing custom endpoint shows the stored
  name unchanged.
- House components only (`Field`, `Select`, `CustomizableButton`), 34px defaults, theme
  tokens, sentence case. All new strings in en/de/fr/es following the surrounding i18n
  style; `i18n:audit:strict` must pass.

### Docs

- `shared/user-guide-content/content/ai-gateway/endpoints.ts` (supported providers, model
  format) and `settings.ts` (provider list): add the custom provider, how to fill base URL,
  that the key is optional, that cost shows $0, and keep Bedrock/Azure/Vertex as "not
  supported yet". Mirror to `~/website/verifywise/content/user-guide/`.
- `AIGateway/CLAUDE.md`: note the `api_base` column and the call-time `openai/` prefix rule.

## Tests (required)

- Gateway pytest (unit style like `tests/test_api_key_saved_verify.py`): create/update
  validation (custom needs base URL, others refuse it, unsafe URLs refused, provider switch
  refused), verify behaviour for custom (401, unreachable, ok), `llm_service` passes
  `openai/<model>` + `api_base` only when set (mock litellm), embedding path, resolver
  returns `api_base`, `normalize_endpoint_model` leaves custom models alone.
- Frontend vitest: Settings form shows base URL for custom and does not require a key;
  Endpoints page shows a text model field for custom.
- Manual: run a tiny local OpenAI-compatible stub (or Ollama if available) and hit
  `/v1/chat/completions` (stream + non-stream) and `/v1/embeddings` through a virtual key.

## Left to the builder

Exact migration downgrade, masked-key display for keyless rows, key list placement of the
URL, verify message wording, test file names, and how the local stub is run.
