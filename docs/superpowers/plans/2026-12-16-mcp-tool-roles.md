# Agent Control tool roles, argument checks, tool names, server approval: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give agent keys reusable tool roles with a risk ceiling, check every proxied call's arguments against the tool's schema, list tools as `<server slug>-<tool>`, and hold Editor-submitted MCP servers for Admin approval.

**Architecture:** Two pure modules decide names (`services/mcp_tool_names.py`) and access (`services/mcp_tool_access.py`); `tools/list` and `tools/call` in `routers/mcp_proxy.py` both use them, so listing and calling cannot disagree. Roles live in two new tables (migration `a0023`) with their own CRUD router; server approval is three new columns' worth of state on `ai_gateway_mcp_servers` plus submit/approve/reject routes. The frontend adds a Tool roles page and extends the Agent keys, Servers and Tool catalog pages.

**Tech stack:** FastAPI + SQLAlchemy `text()` + Alembic (AIGateway, Python 3.12), `jsonschema` 4.26.0 / `referencing` 0.37.0, React 19 + MUI 7 (Clients), Express (Servers, notification text only).

**Spec:** `docs/superpowers/specs/2026-12-16-mcp-tool-roles-design.md` (approved 2026-12-16). Read it with this plan; where this plan is silent, the spec decides.

**Worktree / branch:** `~/verifywise-d2`, `feature/mcp-tool-roles`. Never touch `~/verifywise` (the user demos from it).

## Global constraints

- Every new table has `organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`; every query filters on `organization_id`.
- A new column referencing `users(id)` is `ON DELETE SET NULL` (`tests/test_config_change_notifications.py` fails on a bare one).
- Risk levels, lowest first: `low`, `medium`, `high`, `critical`. A stored tool `risk_level` outside that list counts as `critical` (fails closed).
- Tool-name separator `-`; prefixed names longer than 64 characters become `<first 55 chars>_<first 8 hex of sha256(full name)>`.
- The hook path (`routers/mcp_hook.py`, `tool_acl_violation`) is not changed.
- A key with no roles, a unique bare tool name and existing allow/block lists keep working (anti-goal: breaking connected agents).
- Audit rows, approvals, rate-limit keys, guardrail scans and the upstream call use the bare tool name plus `server_id`.
- No UI or doc text calls this "RBAC for users"; roles are for agents.
- UI: sentence case, palette tokens only, house components (`StandardModal`, `CustomizableButton` with `text=`, `Field`, `Select`, `MultiSelect`, `MCPTable`, `Chip`), 34px defaults, pixel-string spacing. Every new string in `Clients/src/i18n/modules/aiGateway.ts` for de, fr and es.
- No competitor or prospect names in code, commits or docs (LiteLLM may be named: it is our dependency).
- Python tests that CI must run are added to the list in `.github/workflows/aigateway-checks.yml`. Tests needing a real database are skipped without `TOOL_ROLES_TEST_DB_NAME`, like `test_log_seals_db.py`.
- Run AIGateway tests from `AIGateway/tests` with `~/verifywise/AIGateway/venv/bin/python -m pytest <files> -q` and the env from the CI job (`DB_USER=test DB_PASSWORD=test DB_HOST=localhost DB_PORT=5432 DB_NAME=verifywise_test AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!' OPENAI_API_KEY=sk-test`).

## Review focus

1. **Slug/tool collision in prefixed names.** Server `a-b` tool `c` and server `a` tool `b-c` both print `a-b-c`. Expected: the longer slug owns `a-b-c` (spec: longest slug first); the other tool is still callable by its bare name when that is unique, and is listed under its bare name only when no listed tool already uses it. Tests: Task 2 `test_collision_longer_slug_wins`, Task 6 `test_list_and_call_agree_on_collision`.
2. **Bare name on two reachable servers.** Expected: refused with both prefixed names in the message, never silently routed. Task 6 `test_bare_name_ambiguous_is_refused`.
3. **Role deleted while a key's only role.** Expected: key returns to no ceiling at once (no cached grant). Task 4 `test_delete_role_reports_keys` and Task 6 `test_key_without_roles_unchanged`.
4. **Hostile `input_schema` from an untrusted server** (remote `$ref`, invalid schema, huge recursion). Expected: never fetched, invalid schema means unchecked + one warning, never a 500. Task 5 tests.
5. **Approval reused across servers.** An approval for `search` on server 1 must not let `search` on server 2 through. Task 6 `test_approval_does_not_cross_servers`.

---

### Task 1: Migration a0023 and the jsonschema pin

**Files:**
- Create: `AIGateway/src/database/migrations/versions/a0023_mcp_tool_roles_and_server_approval.py`
- Modify: `AIGateway/requirements.txt` (add `jsonschema==4.26.0` next to litellm with a one-line comment: used directly for MCP argument checks)
- Test: `AIGateway/tests/test_tool_roles_db.py` (new; skipped without `TOOL_ROLES_TEST_DB_NAME`)

**Interfaces:**
- Produces tables `ai_gateway_mcp_tool_roles(id SERIAL PK, organization_id, name VARCHAR(255) NOT NULL, description TEXT, max_risk_level VARCHAR(20) NOT NULL CHECK IN ('low','medium','high','critical'), allowed_server_ids INTEGER[] NOT NULL DEFAULT '{}', allowed_tools TEXT[] NOT NULL DEFAULT '{}', created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at, updated_at, UNIQUE(organization_id, name))` and `ai_gateway_mcp_agent_key_roles(organization_id, agent_key_id INTEGER NOT NULL REFERENCES ai_gateway_mcp_agent_keys(id) ON DELETE CASCADE, role_id INTEGER NOT NULL REFERENCES ai_gateway_mcp_tool_roles(id) ON DELETE CASCADE, PRIMARY KEY(agent_key_id, role_id))`, index on `(role_id)`.
- Produces columns on `ai_gateway_mcp_servers`: `approval_status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK IN ('active','pending_review','rejected')`, `submitted_by`, `reviewed_by` (both `INTEGER REFERENCES users(id) ON DELETE SET NULL`), `submitted_at`, `reviewed_at` (`TIMESTAMPTZ`), `review_notes TEXT`.
- `revision = "a0023"`, `down_revision = "a0022"`. Downgrade drops both tables and the six columns.

- [ ] **Step 1: Write the DB test** (fixture copied from `test_log_seals_db.py`: transaction rolled back, own organization). Tests:
  - `test_existing_servers_stay_active`: insert a server without `approval_status` → reads back `'active'`.
  - `test_bad_approval_status_refused`: insert `approval_status='maybe'` → `asyncpg.CheckViolationError`.
  - `test_bad_risk_ceiling_refused`: role with `max_risk_level='extreme'` → `CheckViolationError`.
  - `test_role_name_unique_per_org`: two roles named `ops` in one org → `UniqueViolationError`; same name in a second org succeeds.
  - `test_deleting_role_or_key_cascades`: link key↔role; delete role → link gone; relink, delete key → link gone.
- [ ] **Step 2: Run it without the env var** → all skipped. Create a scratch DB (`createdb vw_d2_scratch` from a `pg_dump --schema-only` of the dev DB at a0022, or `alembic upgrade head` on an empty one with the backend schema), run with `TOOL_ROLES_TEST_DB_NAME=vw_d2_scratch` → FAIL (tables missing).
- [ ] **Step 3: Write the migration** in the a0020 style (`SET search_path TO verifywise`, `IF NOT EXISTS`, module docstring saying what each table is for).
- [ ] **Step 4: `cd AIGateway/src && DB_NAME=vw_d2_scratch alembic upgrade head`, then `alembic downgrade -1 && alembic upgrade head`**, then rerun the DB test → PASS. Also run `tests/test_config_change_notifications.py` → PASS (no bare users FK).
- [ ] **Step 5: Commit** `feat(agent-control): tables for tool roles and server approval (a0023)`.

### Task 2: Tool names

**Files:**
- Create: `AIGateway/src/services/mcp_tool_names.py`
- Test: `AIGateway/tests/unit/test_unit_mcp_tool_names.py`

**Interfaces:**
- Produces:
  - `SEPARATOR = "-"`, `MAX_TOOL_NAME = 64`
  - `exposed_name(slug: str, tool_name: str) -> str`: `f"{slug}-{tool_name}"`, shortened per Global constraints when over 64.
  - `entry_matches(entry: str, slug: str, tool_name: str) -> bool`: `matches_acl(tool_name, [entry])` or, when `entry` starts with `slug + "-"`, `matches_acl(tool_name, [entry[len(slug)+1:]])`. Trailing `*` works in both forms.
  - `matches_any(entries: list[str], slug: str, tool_name: str) -> bool`
  - `name_map(tools: list[dict]) -> dict[str, dict]`: exposed name → tool row (rows carry `server_slug`, `tool_name`). On a duplicate exposed name the row with the longer `server_slug` wins and a warning is logged once with both server ids.

- [ ] **Step 1: Write tests:**
  - `test_prefixes_with_slug`: `exposed_name("github", "search") == "github-search"`.
  - `test_long_name_shortened`: slug `"s"*40`, tool `"t"*40` → length 64, starts with the first 55 chars of the full name, ends `_` + `hashlib.sha256(full.encode()).hexdigest()[:8]`; same input twice → same output.
  - `test_exactly_64_not_shortened`.
  - `test_bare_entry_matches_every_server`: `entry_matches("search", "a", "search")` and `("search", "b", "search")` True.
  - `test_prefixed_entry_targets_one_server`: `entry_matches("a-search", "a", "search")` True, `("a-search", "b", "search")` False.
  - `test_wildcards`: `entry_matches("a-se*", "a", "search")` True; `entry_matches("se*", "b", "search")` True.
  - `test_collision_longer_slug_wins`: rows `{server_slug:"a-b", tool_name:"c", server_id:2}`, `{server_slug:"a", tool_name:"b-c", server_id:1}` → `name_map(...)["a-b-c"]["server_id"] == 2`.
- [ ] **Step 2: Run** `pytest unit/test_unit_mcp_tool_names.py -q` → FAIL (module missing).
- [ ] **Step 3: Implement** the module (imports `matches_acl` from `utils.acl`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(agent-control): server-prefixed MCP tool names`.

### Task 3: The access check (and the risk scale)

**Files:**
- Create: `AIGateway/src/services/mcp_tool_access.py`
- Modify: `AIGateway/src/services/mcp_monitor.py` (add `SOURCE_TOOL_ROLE = "tool_role"`, `SOURCE_SCHEMA = "schema"` with comments)
- Modify: `AIGateway/src/routers/mcp_tools.py:13` (`VALID_RISK_LEVELS` gains `"critical"`; import the tuple from `mcp_tool_access`)
- Test: `AIGateway/tests/unit/test_unit_mcp_tool_access.py`

**Interfaces:**
- Consumes: `entry_matches`, `matches_any`, `exposed_name` (Task 2).
- Produces:
  - `RISK_LEVELS = ("low", "medium", "high", "critical")`; `risk_rank(level: str | None) -> int` (unknown → rank of `critical`).
  - `@dataclass(frozen=True) class AccessDenial: reason: str; source: str`
  - `tool_access_denial(agent_key: dict, roles: list[dict], tool: dict) -> AccessDenial | None`. `tool` needs `tool_name`, `server_id`, `server_slug`, `risk_level`. Order, first hit returned:
    1. key `blocked_tools` matches (`matches_any`) → `"Agent key blocks tool: {name}"`, `SOURCE_TOOL_ACL`
    2. key `allowed_tools` non-empty and no match → `"Agent key does not allow tool: {name}"`, `SOURCE_TOOL_ACL`
    3. key `allowed_server_ids` non-empty and server not in it → `"Agent key does not allow the server hosting tool: {name}"`, `SOURCE_TOOL_ACL`
    4. `roles` non-empty and no role grants it. A role grants when (`allowed_server_ids` empty or contains the server) and (`allowed_tools` empty or `matches_any`) and `risk_rank(tool) <= risk_rank(role.max_risk_level)`. If some role matched server and name but every such role's ceiling is too low → `"Tool {name} is {risk} risk; this key's tool roles allow up to {highest ceiling among those roles}"`, else `"No tool role of this key grants tool: {name}"`; both `SOURCE_TOOL_ROLE`.
    `{name}` is `exposed_name(slug, tool_name)`.
  - `reachable(agent_key: dict, roles: list[dict], tool: dict) -> bool`: `tool_access_denial(...) is None`.

- [ ] **Step 1: Write tests:**
  - `test_no_roles_matches_todays_acls`: for each of the three key-list cases, reason and source equal today's `tool_acl_violation` / `server_scope_violation` text.
  - `test_blocked_wins_over_role_grant`.
  - `test_any_role_grants` (two roles, second grants → None).
  - `test_role_server_limit`, `test_role_tool_list_bare_and_prefixed` (prefixed entry `a-search` grants on server `a` only).
  - `test_ceiling`: tool `high`, role `medium` → source `tool_role`, reason contains `"high"` and `"medium"`; role `high` → None; role `critical` with tool `critical` → None.
  - `test_unknown_tool_risk_is_critical`: tool `risk_level="weird"`, role `high` → denied.
  - `test_key_lists_narrow_roles`: role grants everything, key `allowed_tools=["x"]`, tool `y` → `tool_acl` denial.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; update `routers/mcp_tools.py` to accept `critical`.
- [ ] **Step 4: Run** the new file plus `tests/test_mcp_hook_tool_acls.py` (hook unchanged) → PASS.
- [ ] **Step 5: Commit** `feat(agent-control): one access check for tool roles and key lists`.

### Task 4: Tool roles API and key assignments

**Files:**
- Create: `AIGateway/src/crud/mcp_tool_roles.py`, `AIGateway/src/routers/mcp_tool_roles.py`
- Modify: `AIGateway/src/app.py` (`include_internal_router(app, mcp_tool_roles_router, tags=["MCP CRUD"])`)
- Modify: `AIGateway/src/routers/mcp_agent_keys.py` (accept `role_ids` on POST and PATCH; move `_validated_server_ids` to `utils/mcp_validation.py` as `validated_server_ids` and import it in both routers)
- Modify: `AIGateway/src/crud/mcp_agent_keys.py` (`get_all_agent_keys` returns `role_ids INTEGER[]` via `ARRAY(SELECT role_id … ORDER BY role_id)`)
- Modify: `AIGateway/src/services/mcp_proxy_service.py:49` (`authenticate_agent_key` selects the same `role_ids` subquery; the hook ignores it)
- Modify: `AIGateway/src/utils/notifications.py` (`_CONFIG_ENTITIES["mcp_tool_role"] = ("Tool role", "/ai-gateway/mcp/tool-roles", "View tool roles")`; `_EMAIL_EVENTS` gains `("mcp_tool_role", "deleted")`)
- Test: `AIGateway/tests/test_mcp_tool_roles_router.py` (mocked DB/CRUD, added to CI list); extend `test_tool_roles_db.py` with CRUD round-trips

**Interfaces:**
- Produces (CRUD, all `org_id`-scoped):
  - `list_tool_roles(org_id) -> list[dict]` (each with `agent_keys: [{id, name}]`)
  - `get_tool_role(org_id, role_id) -> dict | None`
  - `create_tool_role(org_id, data: dict) -> dict` (raises `IntegrityError` on duplicate name)
  - `update_tool_role(org_id, role_id, data: dict) -> dict | None`
  - `delete_tool_role(org_id, role_id) -> dict | None` (returns the deleted row plus the `agent_keys` it was on, read in the same transaction)
  - `get_roles_by_ids(org_id, role_ids: list[int]) -> list[dict]` (used by the proxy)
  - `existing_role_ids(org_id, ids: list[int]) -> set[int]`
  - `set_key_roles(org_id, key_id, role_ids: list[int]) -> None` (replace the set in one transaction)
- Routes under `/mcp/tool-roles`: `GET ""` (any role), `GET /{id}`, `POST ""`, `PATCH /{id}`, `DELETE /{id}` (Admin, `require_admin`). Body validation: `name` 1–255 chars; `description` ≤1000; `max_risk_level` in `RISK_LEVELS` (required on POST); `allowed_server_ids` via `validated_server_ids`; `allowed_tools` list of strings, each 1–255, at most 500. Duplicate name → 409 `"A tool role named '{name}' already exists"`. DELETE returns `{"deleted": true, "agent_keys": [...]}`.
- Every write calls `notify_config_change(config_event("mcp_tool_role", <created|updated|deleted>, name, id))`. Key role changes are reported as the key's `updated` event with `detail="Tool roles: {old names} to {new names}"`.
- Agent keys: `role_ids` (list of ints, unique, each in `existing_role_ids`, else 400 `"role_ids contains unknown tool roles: [..]"`).

- [ ] **Step 1: Write router tests** (`TestClient` with `x-internal-key`, `x-organization-id`, `x-user-id`, `x-role` headers as in `test_20_mcp_servers_router.py`; CRUD functions monkeypatched):
  - `test_editor_cannot_write_roles` (POST/PATCH/DELETE as `Editor` → 403); `test_reader_can_list`.
  - `test_create_validates` (missing `max_risk_level`, `"extreme"`, non-list tools, 256-char name → 400 each).
  - `test_duplicate_name_409`.
  - `test_delete_role_reports_keys` (response lists the keys; one `deleted` event with email true).
  - `test_key_role_ids_validated` (unknown id → 400; booleans refused) and `test_key_role_change_detail` (event detail names old and new roles).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** CRUD, router, key changes, notifications entry.
- [ ] **Step 4: Run** the new tests, `test_20_mcp_servers_router.py`, `test_config_change_notifications.py`, and the DB test with the scratch DB → PASS.
- [ ] **Step 5: Add** `tests/test_mcp_tool_roles_router.py` to the CI list; **commit** `feat(agent-control): tool roles API and role assignment on agent keys`.

### Task 5: Argument checks

**Files:**
- Create: `AIGateway/src/services/mcp_argument_schema.py`
- Test: `AIGateway/tests/unit/test_unit_mcp_argument_schema.py`

**Interfaces:**
- Produces: `argument_problem(tool_id: int, schema: Any, arguments: Any) -> str | None`. `None` means valid or not checked. A problem string is `"{path}: {what failed}"` where path is `$` or dotted/indexed (`$.items[2].id`) and what failed is built from the schema side only (`error.validator`, `error.validator_value`), cut to 200 chars, never from the argument values.
- Approach: validator class from `jsonschema.validators.validator_for(schema, default=Draft202012Validator)`; `check_schema` first (a `SchemaError`, a non-dict or empty schema → not checked, warning logged once per `tool_id` via a module-level set); `registry=referencing.Registry(retrieve=<function raising referencing.exceptions.NoSuchResource>)` so no remote `$ref` is fetched; the error picked with `jsonschema.exceptions.best_match`. A `RecursionError` or `referencing` error while validating → not checked, warning once. Arguments are never modified (validate a reference to the original object; the test proves it).

- [ ] **Step 1: Write tests:**
  - `test_valid_arguments_pass`; `test_missing_required_names_field` (`"$: required"` style path, message contains the field name from `validator_value`); `test_wrong_type_path` (`{"limit": "x"}` against integer → starts `"$.limit"`, does not contain `"x"`).
  - `test_nested_path` (`$.items[1].id`).
  - `test_empty_or_missing_schema_not_checked` (`None`, `{}`, `"str"` → None).
  - `test_invalid_schema_not_checked_and_logged_once` (`{"type": 5}` twice → None; `caplog` has one warning).
  - `test_remote_ref_never_fetched` (`{"$ref": "https://example.com/s.json"}` with `httpx`/`urllib` patched to raise if called → None, nothing fetched).
  - `test_draft_from_schema_keyword` (a draft-07 schema with `"$schema"` uses Draft7 rules, e.g. `dependencies`).
  - `test_arguments_not_mutated` (deep copy equal after the call).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(agent-control): check MCP tool arguments against the tool schema`.

### Task 6: Proxy wiring (list, resolve, call, approvals)

**Files:**
- Modify: `AIGateway/src/services/mcp_proxy_service.py:151-188` (replace `resolve_tool`; remove `enforce_tool_acls` and `server_scope_violation`, keep `tool_acl_violation` and `allowed_servers` for the hook)
- Modify: `AIGateway/src/routers/mcp_proxy.py:197-345` (tools/list and tools/call)
- Modify: `AIGateway/src/crud/mcp_approvals.py:140-210` (`tool_id` filter)
- Modify: `AIGateway/src/routers/mcp_tools.py:25` (`agent_name` on catalog rows)
- Modify existing tests that fake tools or `resolve_tool`: `test_20_mcp_servers_router.py` (`TestResolveToolOrdering` rewritten for the new SQL), `test_22_monitor_mode.py`, `test_25_mcp_token_proxy.py`, `test_26_mcp_client_compat.py`, `test_mcp_proxy_guardrail_mask.py` (fake tools gain `server_slug`; listed names become prefixed; fakes accept the new signature). Change a fixture's arguments only where they broke the fixture's own schema; never loosen a check to make a test pass.
- Test: `AIGateway/tests/test_mcp_tool_roles_proxy.py` (new, mocked, added to CI list)

**Interfaces:**
- Consumes: Tasks 2, 3, 4 (`get_roles_by_ids`), 5.
- Produces:
  - `resolve_tool(org_id: int, requested: str, *, reachable: Callable[[dict], bool]) -> dict`. One query: tools on servers with `s.is_active AND s.approval_status = 'active'` and `t.is_active`, `t.organization_id = :org_id`, where `t.tool_name = :name OR s.slug || '-' || t.tool_name = :name OR (:short IS NOT NULL AND LEFT(s.slug || '-' || t.tool_name, 55) = :short)` (`:short` = first 55 chars when `requested` matches `^.{55}_[0-9a-f]{8}$`, else NULL). Rows carry `server_slug`. In Python: `name_map(rows).get(requested)` wins; else bare matches (`tool_name == requested`): the reachable ones if any, else all; exactly one → it; none → `ValueError("Tool not found: {requested}")`; several → `AmbiguousToolName(requested, [exposed names, sorted])` (a `ValueError` subclass).
  - `crud.mcp_approvals.get_pending_request(..., native=False, tool_id: int | None = None)` and `get_approved_request(...)` the same: when not native and `tool_id` is given, add `AND tool_id = :tool_id`.
- Behaviour:
  - Roles load once per request: `roles = await get_roles_by_ids(org_id, key["role_ids"]) if key.get("role_ids") else []`.
  - tools/list: `get_all_tools(org_id, active_servers_only=True)` (Task 7 adds the approval filter there), keep `reachable` tools (monitor keys: all), emit `name_map(...)` keys as `name`. A tool that lost the collision is listed under its bare name only if no other listed tool has that bare name.
  - tools/call: `requested = params["name"]`; resolve with `reachable=lambda t: monitor or reachable(key, roles, t)`; then `tool_name = tool["tool_name"]` (bare) and rebuild `masking = CallMasking(org_id, tool_name, …)`. Audit rows for a call that never resolved keep `requested`.
  - Access: `denial = tool_access_denial(key, roles, tool)`. Monitor → `outcomes.append(outcome(WOULD_BLOCK, denial.reason, denial.source))`. Enforce → audit `"blocked"` with summary `denial.reason`, JSON-RPC `-32003` `"Tool not allowed: {denial.reason}"`. (This replaces today's `-32602 "Invalid params"` for key-list refusals; say so in the PR and agent-control doc.)
  - Ambiguous name → `-32602` `"Tool name '{requested}' is on more than one server; call one of: {names}"`, audit `"error"`.
  - Argument check right after access and the rate limit, before approval: `problem = argument_problem(tool["id"], tool.get("input_schema"), arguments)`. Monitor → `outcome(WOULD_BLOCK, f"Schema: {problem}", SOURCE_SCHEMA)`. Enforce → audit `"blocked"` summary `f"Schema: {problem}"`, `-32602` `f"Invalid arguments: {problem}"`.
  - Approvals pass `tool_id=tool["id"]` to both lookups.
  - `forward_tool_call(tool_name=tool_name)` (bare).
  - Admin catalog (`routers/mcp_tools.py`, `GET`): each tool gains `agent_name = exposed_name(server_slug, tool_name)`, so the UI never re-implements the naming rule.

- [ ] **Step 1: Write tests** (drive `proxy.mcp_jsonrpc` with the fakes from `proxy_test_support.py`; `get_all_tools`, `resolve_tool` internals via a fake `get_db` or direct `resolve_tool` with `_capture_db_for`):
  - `test_list_uses_prefixed_names`; `test_long_name_listed_short_and_callable`.
  - `test_list_and_call_agree` (parametrised over: no roles, role grants, role ceiling too low, key blocked list, server scope; for each enforce key, the tool is listed iff the call is not refused with `-32003`).
  - `test_list_and_call_agree_on_collision`.
  - `test_monitor_sees_all_and_records_role_would_block` (`_meta` carries source `tool_role`).
  - `test_bare_name_unique_still_works`; `test_bare_name_ambiguous_is_refused` (message has both prefixed names); `test_bare_name_resolves_to_only_reachable_server`.
  - `test_key_without_roles_unchanged` (no `role_ids` → `get_roles_by_ids` never awaited).
  - `test_schema_failure_enforce` (`-32602`, message starts `Invalid arguments: $.`, audit status `blocked`, upstream never called) and `test_schema_failure_monitor_forwards` (upstream called with the original arguments, would_block source `schema`).
  - `test_upstream_gets_bare_name`; `test_audit_row_has_bare_name_and_server`; `test_catalog_has_agent_name`.
  - `test_approval_does_not_cross_servers` (`get_approved_request` awaited with `tool_id` of the resolved tool).
  - `TestResolveToolOrdering` rewrite: SQL contains `s.approval_status = 'active'`, `organization_id = :org_id`, the three name conditions; no `ORDER BY s.id ASC` fallback.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; update the existing tests listed above.
- [ ] **Step 4: Run the whole CI list from `aigateway-checks.yml` plus the new files** → PASS.
- [ ] **Step 5: Add** the new test file to the CI list; **commit** `feat(agent-control): enforce tool roles, argument checks and prefixed names on the MCP proxy`.

### Task 7: Server approval (backend)

**Files:**
- Modify: `AIGateway/src/crud/mcp_servers.py` (select the six approval columns plus `submitted_by_name`/`reviewed_by_name` via `LEFT JOIN users`; `create_mcp_server` accepts `approval_status`, `submitted_by`, `submitted_at`; new functions below)
- Modify: `AIGateway/src/crud/mcp_tools.py:38` (`AND (:active_servers_only = false OR (s.is_active = true AND s.approval_status = 'active'))`)
- Modify: `AIGateway/src/routers/mcp_servers.py` (new routes; guards; slug-edit refusal; `discover-oauth` → `require_admin_or_editor`)
- Modify: `Servers/services/aiGateway/aiGatewayNotifications.ts:313` (descriptions `submitted: "${changedByName} submitted ${target} for review."`, `rejected: "${changedByName} rejected ${target}."`, `withdrawn: "${changedByName} withdrew ${target}."`) and its spec `Servers/services/aiGateway/tests/aiGatewayNotifications.spec.ts`
- Test: `AIGateway/tests/test_mcp_server_approval.py` (new, mocked, CI list)

**Interfaces:**
- Produces (CRUD): `set_server_approval(org_id, server_id, status: str, reviewer_id: int, notes: str | None) -> dict | None`; `withdraw_submission(org_id, server_id, user_id) -> dict | None` (deletes only when `submitted_by = user_id AND approval_status <> 'active'`); `prefixed_references(org_id, slug) -> list[str]` (names of roles and keys whose `allowed_tools`/`blocked_tools` hold an entry starting `slug || '-'`).
- Routes under `/mcp/servers`:
  - `POST /submissions` (`require_admin_or_editor`): same validation as `POST ""`, stored `pending_review` with `submitted_by/at`; no discovery; event `("mcp_server", "submitted")` with email.
  - `POST /{id}/approve` (Admin): `active`, `reviewed_by/at`; discovery runs when `is_active` (as on create); event `approved`. Allowed from `pending_review` and `rejected`; on an active server → 409.
  - `POST /{id}/reject` (Admin, body `{notes?: string ≤1000}`): `rejected`; event `rejected` with email. Allowed from `pending_review` and `active`.
  - `DELETE /submissions/{id}` (Editor or Admin): `withdraw_submission`; 404 when not theirs or already active; event `withdrawn`.
  - `POST /{id}/discover` and the discovery in `PATCH` run only when `approval_status == 'active'` (manual discover on a non-active server → 409 `"This server is not approved"`).
  - `PATCH` with a changed slug while `prefixed_references` is non-empty → 409 `"Tool lists still name tools as '{old}-…': {names}. Update them first."`
  - `GET` responses include the approval fields; `_present` unchanged otherwise.

- [ ] **Step 1: Write tests:** `test_editor_submits_pending_no_discovery`; `test_editor_cannot_use_admin_create` (403 on `POST ""`); `test_admin_approves_runs_discovery`; `test_reject_active_server_takes_tools_out` (asserts `get_all_tools` SQL filter, and `resolve_tool` SQL from Task 6); `test_approve_active_is_409`; `test_editor_withdraws_only_own`; `test_discover_refused_when_not_approved`; `test_slug_change_refused_with_prefixed_refs` and `test_slug_change_allowed_without_refs`; `test_submit_event_emails`. Backend jest: `submitted`, `rejected` and `withdrawn` render their sentences.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the new file + `test_20_mcp_servers_router.py` + `test_19_mcp_discovery.py`; `cd Servers && ./node_modules/.bin/jest services/aiGateway/tests/aiGatewayNotifications.spec.ts --runTestsByPath` (never `npx jest <pattern>`: it can wipe the dev DB) → PASS.
- [ ] **Step 5: Add** to CI list; **commit** `feat(agent-control): Editors submit MCP servers for Admin approval`.

### Task 8: Tool roles page (frontend)

**Files:**
- Create: `Clients/src/presentation/pages/AIGateway/MCPToolRoles/index.tsx`, `.../MCPToolRoles/index.test.tsx`
- Modify: `Clients/src/application/config/routes.tsx` (lazy route `/ai-gateway/mcp/tool-roles`), `presentation/components/UnifiedSidebar/navConfig.ts:304` (after Agent keys: `{ id: "tool-roles", label: "Tool roles", path: "/ai-gateway/mcp/tool-roles" }`), `presentation/pages/AIGateway/AIGatewaySidebar.tsx:138` (matching entry), `presentation/components/breadcrumbs/routeMapping.ts:176,366` (label and Lucide `ShieldCheck` 14px), `presentation/components/ContextSidebar/index.tsx:209`, `presentation/components/UserGuide/guideRouteMap.ts:76` (→ `ai-gateway/mcp-tool-roles`)
- Modify: `Clients/src/i18n/modules/aiGateway.ts` (de/fr/es)

**Interfaces:**
- Consumes: `GET/POST/PATCH/DELETE /ai-gateway/mcp/tool-roles`, `GET /ai-gateway/mcp/servers` (for the server picker).
- Page: `PageHeaderExtended` title "Tool roles", one-line description "Reusable tool sets for agent keys. A tool is allowed when any of a key's roles grants it." `MCPTable` columns: name, highest risk level, servers ("All servers" when empty), tools ("All tools" when empty), agent keys (count), actions (Admin only: edit, delete). Create/edit `StandardModal`: `Field` name, `Field` description, `Select` highest risk level (Low/Medium/High/Critical), `MultiSelect` servers, `Field` tools (comma-separated, same parsing as the key form; helper "Bare names apply on every server; server-slug-tool targets one server; * at the end matches a prefix"). Delete `StandardModal` lists the keys that lose the role and says a key left with no role has no risk ceiling. Non-Admins see the list without actions (`useIsAdmin`). Empty state via `EmptyState`.

- [ ] **Step 1: Write tests** (Vitest + Testing Library, `apiServices` mocked as in `MCPAgentKeys/index.test.tsx`): renders rows; Admin sees "Add tool role", Editor does not; create posts `{name, max_risk_level, allowed_server_ids, allowed_tools}` with tools split and trimmed; delete dialog names the affected keys; 409 shows the server's message.
- [ ] **Step 2: Run** `cd Clients && npx vitest run src/presentation/pages/AIGateway/MCPToolRoles` → FAIL.
- [ ] **Step 3: Implement** page, route, nav, breadcrumbs, guide map, translations.
- [ ] **Step 4: Run** the tests, `npm run typecheck`, `npm run i18n:audit:strict` → PASS.
- [ ] **Step 5: Commit** `feat(agent-control): tool roles page`.

### Task 9: Agent keys, tool catalog and monitor labels (frontend)

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/MCPAgentKeys/index.tsx` (+ test), `.../MCPToolCatalog/index.tsx` (+ test), `.../shared.ts:70-100` (+ `shared.test.ts`), `Clients/src/i18n/modules/aiGateway.ts`

**Interfaces:**
- Agent keys: create/edit forms gain a `MultiSelect` "Tool roles" (from `GET /ai-gateway/mcp/tool-roles`) sending `role_ids`; helper "No role: the key's own tool lists apply with no risk ceiling." Table gains a "Tool roles" column of `Chip`s (or "None").
- Tool catalog: risk options add Critical; the edit modal shows "Tool roles reach this tool only when their highest risk level is at or above this one."; each row shows the name agents see, from the `agent_name` field the catalog API returns (Task 6), as secondary text under the tool name.
- `MonitorOutcomeSource` adds `"tool_role" | "schema"`; `describeMcpDecision` would_block texts: `tool_role` → "Would have been blocked by this key's tool roles"; `schema` → "Would have been blocked: arguments did not match the tool's schema".

- [ ] **Step 1: Write tests:** key form sends `role_ids`; roles column renders chips; catalog offers Critical, shows the helper and renders `agent_name`; `describeMcpDecision("would_block", null, "tool_role")` and `"schema"` return the new templates.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the three test files, `npm run typecheck`, `npm run i18n:audit:strict` → PASS.
- [ ] **Step 5: Commit** `feat(agent-control): tool roles on agent keys, critical risk level, monitor labels`.

### Task 10: Server approval UI (frontend)

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/MCPServers/index.tsx` (+ `index.test.tsx`), `Clients/src/i18n/modules/aiGateway.ts`

**Interfaces:**
- Consumes: Task 7 routes; `useIsAdmin`, `useAuth().userRoleName`.
- Admin: the existing "Add server" button and form, unchanged. Editor: the same form opened from "Submit server" posts to `/ai-gateway/mcp/servers/submissions`; success toast "Submitted for review. An Admin must approve it before agents can use it."
- Status column shows a `Chip` "Pending review" / "Rejected" next to the existing health status; a filter `Select` "Approval" (All, Pending review, Rejected, Active). Row actions: Admin on pending/rejected → Approve; Admin on pending/active → Reject (modal with optional notes `Field`, max 1000). Editor on own non-active row → Withdraw. Rejected rows show `review_notes` in the row detail/tooltip.
- Edit dialog: when the slug field changes, inline warning "Agents see this server's tools as {slug}-<tool>. Changing the slug renames them for every connected agent." A 409 from the save shows the server's message.

- [ ] **Step 1: Write tests:** Editor sees "Submit server" and not "Add server"; submit posts to `/submissions`; Admin sees Approve on a pending row and posts to `/approve`; reject sends notes; slug warning appears only after the slug changes; withdraw only on the Editor's own row.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** tests, `npm run typecheck`, `npm run i18n:audit:strict` → PASS.
- [ ] **Step 5: Commit** `feat(agent-control): submit, approve and reject MCP servers`.

### Task 11: Docs, guide and gates

**Files:**
- Create: `shared/user-guide-content/content/ai-gateway/mcp-tool-roles.ts`; register in `shared/user-guide-content/content/index.ts` and `shared/user-guide-content/userGuideConfig.ts` (next to `mcp-agent-keys`)
- Modify: `shared/user-guide-content/content/ai-gateway/mcp-agent-keys.ts`, `mcp-servers.ts`, `mcp-tools.ts`, `mcp-overview.ts`; `docs/technical/domains/agent-control.md`; `AIGateway/CLAUDE.md` (Key files row for the two new services; date)
- Do not prettier the `shared/` guide files.

**Content that must be stated (truthful, checked against the code):** tool names are now `<server slug>-<tool>` and client-side permission lists (example `mcp__verifywise__search_issues`) must be updated; a unique bare name still works; roles are for agent keys, not people (per-user checks come later); any role grants, key lists only narrow, blocked always wins, no role = no ceiling; above the ceiling is blocked, not sent for approval; argument checks run on every proxied call, monitor keys record them; key-list refusals now answer `-32003` "Tool not allowed"; Editors submit servers and Admins approve or reject; risk level Critical. Run the humanizer skill over the new guide text.

- [ ] **Step 1: Write** the guide article and doc updates.
- [ ] **Step 2: Run the full gates** in the worktree: `cd Servers && npm run build && npm run format-check`; `cd Clients && npm run typecheck && npm run build && npm run format-check && npm run i18n:audit:strict && npx vitest run src/presentation/pages/AIGateway --maxWorkers=2`; the full AIGateway CI list; the DB test against the scratch DB; Semgrep 1.178.0 per `feedback_semgrep_before_push.md`. Expected: all green; report any failure with output.
- [ ] **Step 3: Grep the staged set** for competitor and prospect names → none.
- [ ] **Step 4: Commit** `docs(agent-control): tool roles, argument checks, prefixed tool names, server approval`.
