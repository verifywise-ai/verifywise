# Google Vertex AI provider: implementation plan

> For agentic workers: use superpowers:subagent-driven-development. Read the spec first:
> `docs/superpowers/specs/2026-12-21-gateway-vertex-provider-design.md`. It decides behaviour and exact
> error texts; this plan decides files, names and order.

**Goal:** Gemini, Claude and Google embeddings on Vertex AI as a native AI Gateway provider.
**Architecture:** the provider key row gains a project and region; one pure module validates input; the
resolvers attach a `vertex` dict; `llm_service` turns it into LiteLLM arguments.
**Stack:** FastAPI, SQLAlchemy, Alembic, LiteLLM 1.113.2, google-auth, React, Vitest.

## Global constraints

- Worktree `~/verifywise-vertex`, branch `feat/gateway-vertex-provider`. Never touch `~/verifywise` or its
  dev database. No PR, no merge.
- Test first: write the test, see it fail, implement, see it pass, commit (`feat(ai-gateway): ...`).
- For providers other than Vertex, LiteLLM arguments must not change.
- Never log or return the private key. Every query stays scoped by `organization_id`.
- UI: house components, theme tokens, pixel strings, sentence case, de/fr/es for new strings.
- No customer, prospect or competitor names in code, commits or docs.

## Shared names

```python
# AIGateway/src/utils/vertex.py
VERTEX_PROVIDER = "vertex_ai"
class VertexConfigError(ValueError): ...            # message is safe to show
def clean_service_account(raw: str) -> str          # canonical JSON
def service_account_email(stored: str) -> str
def clean_project(raw) -> str
def clean_location(raw) -> str
def is_vertex_model(model: str) -> bool             # the spec's model rule
def region_problem(model: str, location: str) -> str | None   # from litellm.model_cost
def resolves_to_vertex(model: str) -> bool          # via litellm.get_llm_provider
# resolved endpoint: endpoint["vertex"] = None | {"project", "location", "credentials": str | None}
# config.py: vertex_server_identity_enabled: bool = False   (VERTEX_SERVER_IDENTITY_ENABLED)
```

API body and columns: `vertex_project`, `vertex_location`.

### Task 1: Gateway backend

**Create:** `src/utils/vertex.py`, `src/services/vertex_auth.py` (token check for verify),
`src/database/migrations/versions/a0026_api_key_vertex.py`, `tests/test_vertex_config.py`,
`tests/test_api_key_vertex_router.py`, `tests/test_llm_service_vertex.py`,
`tests/test_endpoint_vertex_provider.py`.
**Modify:** `requirements.txt`, `src/config.py`, `src/crud/api_keys.py`, `src/routers/api_keys.py`,
`src/routers/endpoints.py`, `src/services/proxy_service.py`, `src/services/tenant_proxy.py`,
`src/services/llm_service.py`, `src/routers/proxy.py`, `src/routers/prompts.py`,
`.github/workflows/aigateway-checks.yml`.

- [ ] 1.1 `utils/vertex.py` with its tests: every rule in the spec's Validation section, `re.fullmatch`,
      and hostile inputs (`external_account`, a file path, a foreign `token_uri`, `evil.com/`, `us\n`).
- [ ] 1.2 Migration `a0026`, modelled on `a0019`. Run up, down, up on a scratch database.
- [ ] 1.3 `google-auth[requests]` in `requirements.txt` with a lower bound at the installed version;
      the config switch.
- [ ] 1.4 CRUD: the two columns in every SELECT, INSERT, UPDATE and RETURNING; masked email in the list.
- [ ] 1.5 Router: create, patch, verify, roles and switch, as in the spec's Key API section.
      `vertex_auth.check_credentials(stored: str | None) -> dict` returns `{"valid", "message"}`, runs in a
      thread, is bounded to 10 seconds and gives each HTTP request a timeout.
- [ ] 1.6 Resolvers: one helper `provider_access(row) -> {"decrypted_key", "vertex"}` in
      `proxy_service.py`, used by all four. NULL key + switch off: `resolve_endpoint_for_key` raises
      `ValueError`, `tenant_proxy.resolve_endpoint` raises HTTP 400, both `resolve_endpoint_by_id` return
      `None`.
- [ ] 1.7 `llm_service`: `vertex` parameter on the three calls, the region refusal, the guard (chat,
      stream, embedding, `fallback_models`), cost with an explicit model name.
- [ ] 1.8 Callers: seven places pass `vertex=endpoint.get("vertex")`.
- [ ] 1.9 Endpoint rules: extend `_check_key_provider_match`, check effective provider, model and key.
- [ ] 1.10 Real-LiteLLM test: `httpx.AsyncClient.send` and the google-auth refresh are replaced, a key is
      generated in the test; assert host, project, region, bearer token and cost for Gemini, Claude,
      dated Claude and an embedding, plain and streamed.
- [ ] 1.11 Add the new files to the workflow list; run the workflow's full test list.

### Task 2: Frontend

**Modify:** in `Clients/src`: `presentation/pages/AIGateway/shared.ts`, `Settings/index.tsx`,
`Endpoints/index.tsx`, `SpendDashboard/OnboardingOverlay.tsx`, `application/utils/apiKeyValidation.ts`,
`i18n/modules/aiGateway.ts`, and the test beside each.

- [ ] 2.1 `shared.ts`: `VERTEX_PROVIDER`, `VERTEX_PROVIDER_NAME = "Google Vertex AI"`,
      `gatewayProviderId(catalogProvider)` mapping the Vertex groups to `vertex_ai`, the merged and
      filtered model list (chat and embedding, same model rule as the backend).
- [ ] 2.2 `validateApiKeyFormat("vertex_ai", ...)`: empty is valid, else JSON of type `service_account`.
- [ ] 2.3 Settings form and key list, as in the spec. Vertex notices shown after saving when Google could
      not be reached.
- [ ] 2.4 Endpoints: "Add" link maps the provider; onboarding overlay excludes Vertex.
- [ ] 2.5 de/fr/es strings; vitest for the touched files; typecheck, build, format, strict i18n audit.

### Task 3: Deployment, LLM Evals and docs

**Modify:** `EvalServer/src/controllers/reports.py` and `tests/test_report_key_skips_custom.py`;
`docker-compose.yml`; Helm `values.yaml`, `templates/ai-gateway-deployment.yaml`; `AIGateway/CLAUDE.md`;
`docs/deployment/CONFIGURATION_REFERENCE.md`, `PRODUCTION_DEPLOYMENT_GUIDE.md`; user guide
`ai-gateway/endpoints.ts`, `settings.ts`, `models.ts`.

- [ ] 3.1 EvalServer excludes `vertex_ai`, test extended.
- [ ] 3.2 Compose and Helm settings; `helm lint` and `helm template` with defaults and with both values set.
- [ ] 3.3 Docs as in the spec. Do not run prettier on `shared/`.

### Task 4: Integration and review

- [ ] 4.1 End to end on a scratch database: create a Vertex key and endpoint through the routers, call
      `/v1/chat/completions` with a virtual key against intercepted Google responses, check the spend row.
- [ ] 4.2 Push the branch, then `/code-review` on the full commit range. Fix findings, re-review the fixes
      (two rounds at most).

Tasks 1 and 3 touch no common files, and neither do 2 and 3. Task 2 needs only the shared names above.
