# AI Gateway: Google Vertex AI provider

Date: 2026-12-21. Status: approved by the user 2026-12-21 (design), revised after a design review.
Branch: `feat/gateway-vertex-provider`, stacked on `feat/siem-export` (PR #5817, migration `a0025`).

## Intent

Organizations that run on Google Cloud use Gemini and Claude through Vertex AI, not through the
providers' own APIs. The gateway cannot serve them natively: a Vertex call needs a project, a region
and Google credentials that expire hourly, while a provider key row holds one fixed string. The custom
provider is no substitute: no token renewal, no Claude, and cost is always $0.

## Goals

- A provider key of type **Google Vertex AI**: project ID, region, service account key (JSON).
- Endpoints on that key for Gemini, Claude and Google text embedding models, picked from the catalog.
- `/v1/chat/completions` (streamed or not), `/v1/embeddings`, the Playground and prompt tests work.
- Real costs, so budgets, spend limits and spend reports count Vertex calls.
- Guardrails, ACLs, rate limits, logs and endpoint fallback behave as for other providers.
- Optional: use the gateway's own Google Cloud identity instead of a stored key. Off by default,
  switched on per deployment.

## Non-goals

- AWS Bedrock, Azure OpenAI.
- Vertex for LLM Evals and its report summaries.
- Other Vertex models (Grok, Llama, Mistral, Gemma, tuned models and self-deployed endpoints).
- Vertex in the onboarding overlay. Keys are added in Settings, like custom servers.
- Workload Identity Federation config files, user credentials, file upload.
- Regional price differences (see Cost).

## Anti-goals

- Sending a request to a region other than the one on the key.
- Passing LiteLLM credentials we did not validate. Its loader also accepts file paths and
  `external_account` configs, which can run a program or call any URL.
- Falling back to the server's identity because a stored key is missing or unreadable, or because a
  Vertex model name was typed on another provider's endpoint.
- Showing or logging any part of the private key.

## Approaches

1. **Vertex as a provider on the key row, called through LiteLLM (chosen).** Every call path already
   joins the key row, and LiteLLM handles Vertex requests, token renewal and prices.
2. The existing custom provider against Google's OpenAI-compatible endpoint. Rejected: the token
   expires hourly, Google documents Gemini but not Claude there, cost is $0.
3. A separate LiteLLM proxy as a custom server. Rejected: a second gateway to run, cost still $0.

## Verified facts (throwaway test, LiteLLM 1.113.2, network intercepted, made-up key)

- With `vertex_project`, `vertex_location` and `vertex_credentials`, LiteLLM calls
  `<region>-aiplatform.googleapis.com` (`global`: `aiplatform.googleapis.com`; `us`/`eu`:
  `aiplatform.<geo>.rep.googleapis.com`) for Gemini, Claude and embeddings, plain and streamed, with a
  bearer token it caches and renews.
- It needs `google-auth` (with `requests`), which `requirements.txt` does not list. The Google Cloud
  SDK and the `anthropic` package are not needed for these models.
- `VertexBase.get_vertex_region` silently replaces the region when the model's `supported_regions`
  excludes it. Today no Gemini or Claude chat entry has that field, but the model list can change.
- `litellm.completion_cost(completion_response=...)` raises for a dated Claude model
  (`claude-haiku-4-5@20251001`), and `llm_service` turns that into $0.
- Vertex models are spread over catalog providers (`vertex_ai`, `vertex_ai-language-models`,
  `vertex_ai-anthropic_models`, `vertex_ai-embedding-models`), some ids without the `vertex_ai/` prefix.

- Without `vertex_credentials`, LiteLLM uses the host's Google identity. A bare `gemini-2.5-flash`
  resolves to Vertex too, not to the Gemini API.

## Design

### Data

Migration `a0026` (down_revision `a0025`): add nullable `vertex_project TEXT` and
`vertex_location TEXT` to `ai_gateway_api_keys`. The service account JSON goes in `encrypted_key`;
NULL there on a Vertex row means "the gateway's own identity". Downgrade deletes Vertex endpoints and
keys first (as `a0019` does), because the old code would route them wrongly, then drops the columns.

### Validation (`utils/vertex.py`, new, no database or router imports)

- `VERTEX_PROVIDER = "vertex_ai"`.
- **Service account key.** Must be a JSON object with `type == "service_account"` and non-empty string
  `client_email` and `private_key`. At most 20,000 characters. The stored JSON is rebuilt from an
  allowlist (`type`, `project_id`, `private_key_id`, `private_key`, `client_email`, `client_id`) plus
  `token_uri` fixed to `https://oauth2.googleapis.com/token`; everything else is dropped, including
  `universe_domain`. The private key must load. Error messages never quote the input.
- **Project.** `^(?:[a-z0-9.-]+:)?[a-z][a-z0-9-]{4,28}[a-z0-9]$`, matched in full.
- **Region.** `^[a-z]+(?:-[a-z]+)*[0-9]*$`, matched in full, at most 40 characters: `global`, `us`,
  `eu`, `northamerica-northeast1`. It becomes part of a hostname.
- **Model.** `vertex_ai/` followed by a name starting `gemini-`, `claude-`, `text-embedding-` or
  `text-multilingual-embedding-` and containing only `a-z 0-9 . @ -`.

### Key API (`routers/api_keys.py`, `crud/api_keys.py`)

- `vertex_ai` joins `VALID_PROVIDERS`. Body fields `vertex_project` and `vertex_location` are required
  for it and refused (400) for every other provider. `api_base` is refused for it.
- `api_key` holds the JSON. Empty means server identity: allowed only when
  `VERTEX_SERVER_IDENTITY_ENABLED` is on, else 400 "Enter a service account key. This deployment does
  not allow the gateway's own Google Cloud identity." Server identity needs the Admin check
  (`require_llm_keys_admin`), as custom servers do; a pasted key needs the writer check, as hosted keys do.
- PATCH: project and region can change without re-entering the key (the token only ever goes to
  Google). A row cannot switch to or from Vertex. Clearing the key means server identity, same rule.
- List: `masked_key` is the key's `client_email` (not a secret), and `vertex_project` and
  `vertex_location` are returned. Other responses strip `encrypted_key` as today.
- Verify, saved and unsaved: validate, then exchange the credentials for a token, in a thread, bounded
  to 10 seconds. Google refuses the key: invalid. Google unreachable: valid, with "Could not reach
  Google. The key was not checked." Success: "Google accepted the key. Access to the project and models
  is checked on the first request." It says no more than was checked. For server identity, failing to
  find an identity is invalid: "The gateway has no Google Cloud identity." Verifying server identity is
  Admin only and needs the switch.

### Calls

- All four resolver queries (`proxy_service` ×2, `tenant_proxy` ×2) also select `k.provider AS
  key_provider`, `k.vertex_project`, `k.vertex_location`. The key row decides routing, not the endpoint.
- One helper builds the credentials part of a resolved endpoint: `decrypted_key`, and `vertex`, which
  is `None` for other providers, else `{project, location, credentials}` with `credentials` `None` only
  for server identity. Only a NULL `encrypted_key` means server identity; an empty or unreadable value
  is an error. Server identity with the switch off fails when the endpoint is resolved, so
  turning the switch off stops existing keys. A fallback endpoint in that state is skipped.
- `llm_service.chat_completion`, `stream_chat_completion` and `embedding` take `vertex`. When set, they
  send `vertex_project`, `vertex_location` and (unless server identity) `vertex_credentials`, and no
  `api_key`. When not set, the LiteLLM arguments are unchanged.
- **Guard.** When `vertex` and `api_base` are both absent and LiteLLM would resolve the model (or a
  `fallback_models` entry) to a `vertex_ai*` provider, `llm_service` refuses the call. This covers
  endpoints on other providers' keys and the internal `/v1/...` completions routes used by LLM Evals.
  Such calls fail today as well, because `google-auth` is not installed.
- Before the call, if LiteLLM's entry for the model has `supported_regions` without the key's region,
  the call is refused with an error naming the model and region. Nothing is sent.
- **Cloud Storage links.** Google opens a `gs://` link with the project's own access, not the caller's, so
  chat messages and embedding input that hold one in any field are refused (400), and so are file IDs
  that LiteLLM would decode into another address. Text may mention a link. There is no opt-in. Nothing is
  sent, no budget is held and no fallback endpoint is tried.
- **Gemini embeddings.** `gemini-embedding*` models take one input per call, so a request with several
  becomes one call per input: at most five at a time, under one provider timeout, and the first failure
  cancels the rest and fails the request. Vectors keep the input order; tokens and cost are summed. More
  than 100 inputs are refused (400). Other embedding models keep one batch call. Token IDs are refused on
  all Vertex embedding models, which take text only.
- Every caller passes `vertex=endpoint.get("vertex")`: `routers/proxy.py` (three places),
  `routers/prompts.py`, `services/tenant_proxy.py` (chat, stream, embedding).
- LiteLLM keeps the credentials object in process memory (a bounded cache) to reuse its token. A deleted
  key can no longer be reached through an endpoint, but its object can stay in memory until it is evicted.
- `/v1` callers cannot set project, region or credentials: the request model already passes on only
  known parameters. A test pins this.

### Endpoints

Create and update refuse (400) an endpoint where exactly one of the endpoint and its key is Vertex, and
a Vertex endpoint whose model fails the model rule or is not offered in the key's region according to
LiteLLM's model list. A later region change on the key is caught at call time. The effective values are checked, so changing only
the model is covered.

### Cost

For Vertex calls the cost is computed with the endpoint's model name passed explicitly. If a price is
still missing, the existing $0 fallback applies and a warning is logged. Prices are LiteLLM's list
prices. Google charges more for some models in regional and multi-region locations; the guide says the
logged cost can be lower than the invoice there.

### Frontend

- `shared.ts`: provider "Google Vertex AI". `useGatewayModels` merges the Vertex catalog groups into one
  `vertex_ai` provider, keeps only models matching the model rule, and includes embedding models for it.
  "Add" on the Models page maps those groups to `vertex_ai`.
- Settings form: **Project ID**, **Region**, **Service account key (JSON)** (multi-line). Pasting a key
  fills an empty Project ID from the JSON. Helper text on the key: "Leave empty to use the gateway's own
  Google Cloud identity, if your deployment allows it." The key list shows project, region and the
  service account's email, or "Gateway identity".
- Client-side check: valid JSON of type `service_account`, or empty.
- The onboarding overlay leaves Vertex out. New strings in de, fr and es.

### Deployment

- `google-auth[requests]` in `AIGateway/requirements.txt`.
- `VERTEX_SERVER_IDENTITY_ENABLED` (default false) in `config.py`, Compose and Helm
  (`aiGateway.vertexServerIdentity`), and `aiGateway.serviceAccountName` for the gateway pod (needed for
  GKE Workload Identity; empty leaves the pod as it is today).
- The docs warn: with the switch on, Admins of every organization on the deployment can call Vertex as
  the gateway. Use it for single-organization deployments.

### Other readers of the key table

`EvalServer/src/controllers/reports.py` `_get_best_api_key` falls back to any active key: exclude
`vertex_ai`. The other readers filter by a named provider.

### Docs

User guide `ai-gateway/endpoints.ts`, `settings.ts`, `models.ts`; `AIGateway/CLAUDE.md`;
`CONFIGURATION_REFERENCE.md`; `PRODUCTION_DEPLOYMENT_GUIDE.md` (Workload Identity steps). The guide says
which role the service account needs (Vertex AI User), that Claude must be enabled in Model Garden, and
that not every model is offered in every region.

## Tests

- Unit: validation (wrong types, `external_account`, file path, foreign `token_uri`, hostile regions
  such as `evil.com/`, trailing newline), key routes and roles, switch on and off, masked list, PATCH.
- Guard: `vertex_ai/...`, `vertex_ai_beta/...` and bare `gemini-...` on another provider's key are
  refused with no LiteLLM call; `gemini/...` still works.
- A failed credential exchange leaves no part of the private key in the response or the logs.
- `llm_service`: arguments with and without `vertex`, no `api_key`, region refusal, cost of a dated
  Claude model plain and streamed, embeddings.
- One test runs real LiteLLM with the network intercepted and checks host, project, region, bearer
  token and cost for Gemini and Claude.
- Resolvers, endpoint rules, fallback to and from Vertex, EvalServer exclusion, frontend form and picker.
- Migration up, down and up again on a scratch database.
- New gateway test files are added to the list in `.github/workflows/aigateway-checks.yml`.

**Not covered:** a live Google Cloud call. It needs a project with Gemini and Claude enabled. Until
then the feature is tested only against intercepted responses, and the PR says so.
