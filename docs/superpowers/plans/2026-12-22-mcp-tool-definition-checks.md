# MCP Tool Definition Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The AI Gateway notices when an MCP server changes a tool's definition or adds a tool, holds it until an Admin approves it (or, per server, alerts and keeps the approved definition), and records every change and decision in the sealed Agent Control log.

**Architecture:** A pure module decides hashes and states. Discovery (`store_discovered_tools`) writes definitions, states and log rows in one transaction. The proxy reads the state on `tools/list` and `tools/call`. A BullMQ job calls a new internal gateway route every 10 minutes. Two client pages get review screens.

**Tech Stack:** FastAPI + SQLAlchemy text queries + Alembic (AIGateway), Express + BullMQ (Servers), React 19 + MUI 7 + house components (Clients), pytest, Jest, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-22-mcp-tool-definition-checks-design.md`. Read it first; it is the authority. This plan adds the names, files and tests.

## Global Constraints

- Work only in `/Users/gorkemcetin/verifywise-manifest` (branch `feat/mcp-tool-manifest-checks`).
- Commit format `type(scope): description` with a body. **Never add a "Co-Authored-By" line or any AI attribution.** No customer, prospect or competitor names anywhere.
- Every SQL statement on an `ai_gateway_mcp_*` table filters on `organization_id`.
- Compared fields: `name`, `title`, `description`, `inputSchema`, `outputSchema`, `annotations`. Ignored: icons, `_meta`, tool order.
- States: `approved`, `changed`, `new`, `rejected`. Server modes: `hold` (default), `alert`.
- Log statuses: `tool_new`, `tool_changed`, `tool_restored`, `tool_approved`, `tool_rejected`. Rows have no agent key. Summaries and `metadata` never contain definition text.
- Agent-facing refusal: JSON-RPC `-32003`, message `Tool not available: its definition is waiting for review` or `Tool not available: its definition was rejected`.
- Definition text comes from outside: the client renders it as plain text only (no HTML, no Markdown).
- UI: sentence case; house components (`StandardModal`, `CustomizableButton`, `SearchBox`, chips already used on these pages); colours and radii from tokens; pixel-string spacing; new strings in en, de, fr, es in the i18n modules the two routes already load (`aiGateway`, `mcpServers`).
- New gateway test files go in `AIGateway/tests/unit/` (CI runs that folder; top-level files need an allowlist entry in `.github/workflows/aigateway-checks.yml`). Gateway tests use fake databases as in `tests/test_19_mcp_discovery.py` (`_fake_db`); there is no live database in CI.
- Run gateway tests with `/Users/gorkemcetin/verifywise/AIGateway/venv/bin/python -m pytest <files> -q` from `AIGateway/`, with env `DB_USER=test DB_PASSWORD=test DB_HOST=localhost DB_PORT=5432 DB_NAME=verifywise_test AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real ENCRYPTION_KEY=default-key-change-this-in-production-32chars!! OPENAI_API_KEY=sk-test`.
- Servers tests: `cd Servers && TZ=UTC ./node_modules/.bin/jest --maxWorkers=2 --runTestsByPath <files>` (never `npx jest <pattern>`, never the sequelize CLI). Clients tests: `cd Clients && npx vitest run --maxWorkers=2 <files>`.
- Never run prettier on `shared/`.

## Review Focus

1. A server lists the same tool name twice with different definitions: one row, last entry wins, as today; no flapping between states inside one discovery.
2. A tool definition with a field of the wrong type (`description: 5`, `inputSchema: "x"`, `annotations: []`): it is hashed and stored as sent, discovery does not fail, and the review drawer shows it as text.
3. Two discoveries of one server at once (job and Admin): the second waits on the row lock and writes no duplicate log rows or notices.
4. An Admin approves while the server changes again: the approval answers 409 and nothing is approved.
5. A very large definition (1 MB description): stored and hashed; the drawer stays usable (text is shown in a scrolling box, not truncated silently in the comparison).

---

### Task 1: Hashes and state rules (pure module)

**Files:**
- Create: `AIGateway/src/services/mcp_tool_definitions.py`
- Test: `AIGateway/tests/unit/test_unit_mcp_tool_definitions.py`

**Interfaces (produced):**

```python
COMPARED_FIELDS = ("name", "title", "description", "inputSchema", "outputSchema", "annotations")
APPROVED, CHANGED, NEW, REJECTED = "approved", "changed", "new", "rejected"
HOLD, ALERT = "hold", "alert"
ON_TOOL_CHANGE = (HOLD, ALERT)

def canonical_definition(tool: dict) -> dict          # the six fields, missing -> None, nothing else
def definition_hash(definition: dict) -> str          # sha256 hex of canonical JSON
def changed_fields(old: dict | None, new: dict) -> list[str]   # names from COMPARED_FIELDS that differ, in that order
def matches_legacy(approved: dict, offered: dict) -> bool      # description and inputSchema equal ("" == None, {} == None)
def review_state(approved_hash: str | None, offered_hash: str, offered_decision: str | None) -> str
def block_reason(state: str, hold_on_change: bool, on_tool_change: str) -> str | None   # None = runs; else "new" | "changed" | "rejected"
def short_hash(h: str | None) -> str                  # first 12 characters, "none" for None
def is_example_host(url: str) -> bool
```

Rules:
- Canonical JSON: `json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)` after walking the value and sorting every list that sits under a key named `required` and holds only strings. Empty string, empty dict and missing all stay distinct from each other **except** that a missing key equals `None`.
- `review_state`: equal hashes → `approved`; else `offered_decision == "rejected"` → `rejected`; else no approved hash → `new`; else `changed`.
- `block_reason`: `approved` → None; `changed` → None only when `on_tool_change == "alert"` and not `hold_on_change`; otherwise the state name.
- `is_example_host`: host is `example.com`, `example.org`, `example.net`, or ends with `.example.com`, `.example.org`, `.example.net`, `.example`, `.invalid`. Unparseable URL → False.

- [ ] **Step 1: Write the failing tests**

```python
import services.mcp_tool_definitions as d

A = {"name": "read", "description": "Reads", "inputSchema": {"type": "object", "required": ["b", "a"], "properties": {"a": {}, "b": {}}}}

def test_hash_is_fixed():            # a change to the rules must fail here
    assert d.definition_hash(d.canonical_definition(A)) == "<fill in after first run, then keep>"
def test_key_order_and_required_order_do_not_matter():
    b = {"inputSchema": {"properties": {"b": {}, "a": {}}, "required": ["a", "b"], "type": "object"}, "description": "Reads", "name": "read"}
    assert d.definition_hash(d.canonical_definition(A)) == d.definition_hash(d.canonical_definition(b))
def test_missing_equals_null():
    assert d.definition_hash(d.canonical_definition({**A, "title": None})) == d.definition_hash(d.canonical_definition(A))
def test_ignored_fields():
    assert d.canonical_definition({**A, "_meta": {"x": 1}, "icons": [1]}) == d.canonical_definition(A)
def test_each_compared_field_changes_the_hash():
    base = d.definition_hash(d.canonical_definition(A))
    for field, value in [("title", "T"), ("description", "Reads."), ("inputSchema", {}), ("outputSchema", {"type": "string"}), ("annotations", {"destructiveHint": True})]:
        assert d.definition_hash(d.canonical_definition({**A, field: value})) != base
def test_enum_order_matters():       # only "required" lists are sorted
    s = lambda e: d.definition_hash(d.canonical_definition({"name": "x", "inputSchema": {"enum": e}}))
    assert s(["a", "b"]) != s(["b", "a"])
def test_wrong_types_are_hashed_not_rejected():
    d.definition_hash(d.canonical_definition({"name": "x", "description": 5, "inputSchema": "x", "annotations": []}))
def test_changed_fields():
    assert d.changed_fields(d.canonical_definition(A), d.canonical_definition({**A, "description": "x", "annotations": {}})) == ["description", "annotations"]
    assert d.changed_fields(None, d.canonical_definition(A)) == list(d.COMPARED_FIELDS)
def test_matches_legacy():
    legacy = {"name": "read", "description": "Reads", "inputSchema": A["inputSchema"]}
    assert d.matches_legacy(legacy, d.canonical_definition({**A, "title": "T"}))
    assert not d.matches_legacy(legacy, d.canonical_definition({**A, "description": "Other"}))
    assert d.matches_legacy({"name": "x", "description": "", "inputSchema": {}}, d.canonical_definition({"name": "x"}))
@pytest.mark.parametrize("approved,offered,decision,want", [
    ("h1", "h1", None, "approved"), ("h1", "h1", "rejected", "approved"),
    ("h1", "h2", None, "changed"), ("h1", "h2", "approved", "changed"),
    ("h1", "h2", "rejected", "rejected"), (None, "h2", None, "new"), (None, "h2", "rejected", "rejected")])
def test_review_state(approved, offered, decision, want): assert d.review_state(approved, offered, decision) == want
@pytest.mark.parametrize("state,hold,mode,want", [
    ("approved", True, "hold", None), ("changed", False, "hold", "changed"), ("changed", False, "alert", None),
    ("changed", True, "alert", "changed"), ("new", False, "alert", "new"), ("rejected", False, "alert", "rejected")])
def test_block_reason(state, hold, mode, want): assert d.block_reason(state, hold, mode) == want
def test_example_hosts():
    for u in ["https://internal.example.com/mcp", "https://example.org", "http://a.b.example", "https://x.invalid/"]: assert d.is_example_host(u)
    for u in ["https://examplexcom.io", "https://notexample.com", "not a url"]: assert not d.is_example_host(u)
```

- [ ] **Step 2: Run** — expect import failure.
- [ ] **Step 3: Implement the module.** Run once, paste the printed hash into `test_hash_is_fixed`.
- [ ] **Step 4: Run** — all pass.
- [ ] **Step 5: Commit** `feat(ai-gateway): add tool definition hashing and review state rules`

---

### Task 2: Migration `a0027`

**Files:**
- Create: `AIGateway/src/database/migrations/versions/a0027_mcp_tool_definitions.py` (`revision = "a0027"`, `down_revision = "a0026"`; copy the style of `a0023_mcp_tool_roles_and_server_approval.py`, including how it handles row-level security and grants if it does)
- Modify: `Servers/scripts/orgScope/orgScopedTables.json` (add `ai_gateway_mcp_tool_definitions`, keeping the list sorted)
- Modify: `docs/technical/architecture/database-schema.md` if it lists gateway tables
- Test: `AIGateway/tests/unit/test_unit_mcp_tool_definitions_migration.py`

**Interfaces (produced), exact names:**

`ai_gateway_mcp_servers`: `on_tool_change VARCHAR(10) NOT NULL DEFAULT 'hold'` with CHECK in (`hold`,`alert`); `baseline_at TIMESTAMPTZ`; `last_tool_check_at TIMESTAMPTZ`; `last_tool_check_attempt_at TIMESTAMPTZ`; `last_tool_notice_at TIMESTAMPTZ`.

`ai_gateway_mcp_tool_definitions`: `id SERIAL PK`; `organization_id INTEGER NOT NULL`; `tool_id INTEGER NOT NULL REFERENCES ai_gateway_mcp_tools(id) ON DELETE CASCADE`; `definition_hash VARCHAR(64)` (NULL only for upgraded rows); `definition JSONB NOT NULL`; `first_offered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`; `announced_at TIMESTAMPTZ`; `decision VARCHAR(10)` CHECK in (`approved`,`rejected`) or NULL; `decided_by INTEGER`; `decided_at TIMESTAMPTZ`; `UNIQUE (tool_id, definition_hash)`; index on `(organization_id, tool_id)`.

`ai_gateway_mcp_tools`: `review_state VARCHAR(10) NOT NULL DEFAULT 'approved'` CHECK in the four states; `approved_definition_id INTEGER REFERENCES ai_gateway_mcp_tool_definitions(id) ON DELETE SET NULL`; `offered_definition_id` (same); `hold_on_change BOOLEAN NOT NULL DEFAULT false`; `description` becomes nullable if it is not.

Upgrade data step: for every tool row, insert one definition row (`definition = {"name": tool_name, "description": description, "inputSchema": input_schema}`, hash NULL, `decision = 'approved'`, `decided_at = NOW()`, `decided_by` NULL) and point both `approved_definition_id` and `offered_definition_id` at it. Set `baseline_at = NOW()` on every server that has at least one tool.

Downgrade: `UPDATE ai_gateway_mcp_tools SET is_active = false WHERE review_state IN ('new','rejected') OR (review_state = 'changed' AND (hold_on_change OR server is not on 'alert'))`, then drop columns and table.

- [ ] **Step 1: Write a test** that imports the migration module by path, and asserts `revision == "a0027"`, `down_revision == "a0026"`, and that the upgrade SQL text (collect it by monkeypatching `op.execute` / `op.add_column` to record calls) names every column above and that the downgrade's first statement deactivates held tools before any `DROP`.
- [ ] **Step 2: Run** — fails (no file).
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run the test**, then apply for real on a scratch database: `createdb verifywise_g2_scratch` is **not** enough (the gateway shares the Servers schema); instead run `cd AIGateway/src && alembic upgrade head --sql | tail -120` and read the generated SQL for `a0027` for errors. Then `cd Servers && npm run check:org-scope` passes.
- [ ] **Step 5: Commit** `feat(ai-gateway): add tool definition tables and review columns`

---

### Task 3: Discovery compares, sets states and writes log rows

**Files:**
- Create: `AIGateway/src/crud/mcp_tool_definitions.py` (SQL for definitions; every function takes the open `db` so the caller owns the transaction)
- Modify: `AIGateway/src/services/mcp_proxy_service.py` (`store_discovered_tools` ~551, `run_discovery` ~683; delete `diff_discovered_tools` only if nothing else uses its counts — the servers page shows `changes`, so keep the counts)
- Modify: `AIGateway/src/routers/mcp_servers.py` (four `run_discovery` call sites: 186, 276, 396, 438 pass the Admin)
- Modify: `AIGateway/src/crud/mcp_tools.py` (`upsert_tools`, `deactivate_stale_tools`: delete if unused after this task)
- Test: `AIGateway/tests/unit/test_unit_mcp_tool_review_store.py`; update `AIGateway/tests/test_19_mcp_discovery.py`, `tests/test_20_mcp_servers_router.py`

**Interfaces:**
- Consumes: Task 1 functions; Task 2 columns.
- Produces:

```python
class StaleDiscovery(Exception): ...   # server changed between fetch and store

async def store_discovered_tools(org_id: int, server_id: int, tools: list[dict], *,
    actor_user_id: int | None, fetched_for: dict) -> tuple[list[dict], dict, dict]
# fetched_for = {"url", "auth_type", "auth_config", "approval_status"} as used for the fetch
# returns (stored, changes, review)
# review = {"baseline": bool, "new": [names], "changed": [names], "rejected": [names],
#           "restored": [names], "needs_review": int, "to_announce": [{"tool_name","state","held"}]}

async def run_discovery(org_id, server, budget_seconds, transport=None, *, actor_user_id: int | None = None) -> dict
# result gains "review": <review dict> (None on failure) ; status "skipped_no_baseline" is not produced here
```

Behaviour of the store step, inside the existing row lock:
1. Re-read `url, auth_type, auth_config, approval_status, baseline_at, on_tool_change`. Any of the first four differs from `fetched_for` → raise `StaleDiscovery`; `run_discovery` returns failed with error `The server changed while its tools were being read. Run discovery again`.
2. `baseline = baseline_at IS NULL and actor_user_id is not None`. If `baseline_at IS NULL` and no actor: store nothing, return empty review (the regular check never sets a baseline).
3. Per advertised tool (one per name, last wins): canonical definition and hash; find or insert the definition row (`ON CONFLICT (tool_id, definition_hash) DO NOTHING`); for an upgraded approved row (hash NULL) use `matches_legacy`: match → set that row's `definition` and `definition_hash` to the offered ones (state stays approved, no log row); no match → normal comparison with approved hash treated as different.
4. Baseline: every tool's offered row gets `decision='approved'`, `decided_by=actor`, state `approved`, tool `description`/`input_schema` set, one `tool_approved` log row each with summary `First approval by <name>: <tool> (<short hash>)`. Set `baseline_at = NOW()`.
5. Otherwise state = `review_state(...)`. Tool `description`/`input_schema` are **not** touched unless the tool has no approved definition (then both stay NULL / `{}`). New tool rows start with `risk_level` default and `requires_approval` default as today.
6. Log rows only on a state transition or a different offered hash than before: `tool_new` (`New tool offered: <tool> (<hash>)`), `tool_changed` (`Definition changed: <tool>: <fields joined by ", "> (<old> -> <new>)`, plus ` held` or ` running on the approved definition`), `tool_restored` (`Approved definition is back: <tool>`). A rejected definition offered again after a restore writes `tool_changed` with ` rejected before`. `metadata = {"tool_id", "approved_hash", "offered_hash", "changed_fields", "state"}`. `agent_key_id` NULL, `server_id` set, `arguments` NULL, `is_error` false.
7. Tools not advertised: `is_active = false` as today; state untouched.
8. Keep per tool the approved row, the offered row and the 20 newest others; delete the rest.
9. `to_announce`: offered rows with `decision IS NULL`, `announced_at IS NULL`, state `new` or `changed`. Not marked here (Task 6 marks them when it sends).
10. `last_tool_check_at = NOW()` on success. `changes` counts keep their meaning (`changed` = offered hash differs from approved).

- [ ] **Step 1: Write failing tests** with a recording fake `db` (extend `_fake_db` from `test_19`) for: baseline with actor approves all and writes one `tool_approved` each; no baseline and no actor stores nothing; changed description → state `changed`, tool `description` unchanged, one `tool_changed` row whose summary lists `description` and contains no definition text; same discovery twice → no second log row; back to approved → `tool_restored`; rejected hash offered again → `rejected`; new tool after baseline → `new` with NULL description; legacy match fills the hash silently; legacy mismatch → `changed`; duplicate names stored once (Review Focus 1); wrong-typed fields do not raise (Review Focus 2); `fetched_for` mismatch raises `StaleDiscovery`.
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement.** Router call sites pass `actor_user_id=get_user_id(request)`; `fetched_for` is built in `run_discovery` from the `server` dict it was given.
- [ ] **Step 4: Run** the new file plus `tests/test_19_mcp_discovery.py tests/test_20_mcp_servers_router.py` — pass.
- [ ] **Step 5: Commit** `feat(ai-gateway): compare discovered tools with their approved definitions`

---

### Task 4: Lists and calls honour the state

**Files:**
- Modify: `AIGateway/src/crud/mcp_tools.py` (`get_all_tools`, `get_tool_by_name`, `get_tools_by_server` select `t.review_state, t.hold_on_change, t.approved_definition_id, t.offered_definition_id, s.on_tool_change`)
- Modify: `AIGateway/src/services/mcp_proxy_service.py` (`resolve_tool` 154: same columns; preference rule below)
- Modify: `AIGateway/src/routers/mcp_proxy.py` (`tools/list` ~232, `tools/call` ~355)
- Modify: `AIGateway/src/services/mcp_monitor.py` (add `SOURCE_TOOL_DEFINITION = "tool_definition"`)
- Modify: `Clients/src/presentation/pages/AIGateway/shared.ts` (`MonitorOutcomeSource` and `describeMcpDecision` learn `tool_definition`: "Tool definition waiting for review")
- Test: `AIGateway/tests/unit/test_unit_mcp_tool_review_proxy.py`; `Clients/src/presentation/pages/AIGateway/shared.test.ts`

**Interfaces:**
- Consumes: `block_reason` (Task 1).
- Produces: `def definition_block(tool: dict) -> str | None` in `services/mcp_tool_definitions.py` = `block_reason(tool["review_state"], tool["hold_on_change"], tool["on_tool_change"])` with defaults `approved`/False/`hold` for missing keys.

Rules:
- `tools/list`: enforce key → hide tools with a block. Monitor key → hide only tools with `approved_definition_id IS NULL`.
- `resolve_tool`: `reachable` candidates first exclude tools with a block (for a monitor key: only never-approved ones). A blocked tool is returned only when no usable tool matches the name; exposed-name collisions follow the same preference.
- `tools/call`, right after the access check and before `enforce_mcp_rate_limits`: block and enforce key → `_audit("blocked", "Tool definition: <new|changed|rejected>", False)` and the `-32003` message from Global Constraints (`rejected` → "was rejected", otherwise "waiting for review"). Block and monitor key with an approved definition → `outcomes.append(outcome(WOULD_BLOCK, "Tool definition: <state>", SOURCE_TOOL_DEFINITION))` and continue. Monitor key and never approved → refused exactly like an enforce key.

- [ ] **Step 1: Failing tests** (drive the router with mocked `resolve_tool`/`get_all_tools`, as `tests/test_22_monitor_mode.py` does): held tool absent from an enforce key's list; changed tool on an `alert` server listed; changed + `hold_on_change` on `alert` hidden; call to held tool → `-32003` waiting for review, audit status `blocked`, upstream not called, rate limit not consumed; rejected → "was rejected"; monitor key + changed → forwarded with `would_block` source `tool_definition`; monitor key + changed on `alert` → no `would_block`; monitor key + new → refused and unlisted; bare name carried by an approved tool on server A and a new tool on server B resolves to A without `AmbiguousToolName`; bare name carried only by a held tool resolves to it and is refused with the definition message.
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** new file + `tests/test_22_monitor_mode.py tests/test_26_mcp_client_compat.py tests/unit/test_unit_mcp_tool_names.py tests/unit/test_unit_mcp_tool_access.py` + the Clients `shared.test.ts`.
- [ ] **Step 5: Commit** `feat(ai-gateway): hold tools whose definition is not approved`

---

### Task 5: Review API

**Files:**
- Modify: `AIGateway/src/routers/mcp_tools.py` (GET fields; `POST /{tool_id}/approve-definition`, `POST /{tool_id}/reject-definition`)
- Modify: `AIGateway/src/routers/mcp_servers.py` (`POST /{server_id}/approve-definitions`; `on_tool_change` on POST and PATCH; `_present` returns `on_tool_change`, `baseline_at`, `last_tool_check_at`, `tools_to_review`)
- Modify: `AIGateway/src/crud/mcp_tool_definitions.py` (`decide_definition`), `AIGateway/src/crud/mcp_servers.py` (allowed columns; `tools_to_review` count), `AIGateway/src/crud/mcp_audit.py`
- Modify: `AIGateway/src/utils/notifications.py` (`_CONFIG_ENTITIES["mcp_tool"] = ("MCP tool", "/ai-gateway/mcp/tools", "View MCP tools")`)
- Test: `AIGateway/tests/unit/test_unit_mcp_tool_review_api.py`; update `tests/test_mcp_approval_decision_audit.py` if the constant moves

**Interfaces (produced):**

```python
# crud/mcp_audit.py
DEFINITION_STATUSES = ("tool_new", "tool_changed", "tool_restored", "tool_approved", "tool_rejected")
NON_CALL_STATUSES = DECISION_STATUSES + DEFINITION_STATUSES    # every stats/activity query uses this instead of DECISION_STATUSES

# crud/mcp_tool_definitions.py
class StaleOffer(Exception):
    def __init__(self, tool_names: list[str]): ...
async def decide_definitions(org_id: int, user_id: int, decisions: list[dict], *, approve: bool,
                             overrides: dict | None = None) -> list[dict]
# decisions = [{"tool_id", "offered_hash"}]; one transaction; locks the tool rows FOR UPDATE;
# raises StaleOffer(names) if any tool's current offered hash differs or it has nothing to decide; returns updated tools
```

Rules:
- Approve: offered row `decision='approved'`, `decided_by/at`; every other row of the tool with `decision='approved'` → NULL; every undecided row's `announced_at` → NULL; tool `approved_definition_id = offered`, `review_state='approved'`, `hold_on_change=false`, `description`/`input_schema` from the definition (`description` as text only if it is a string, else `""`; `input_schema` only if it is a dict, else `{}`); optional `risk_level` and `requires_approval` validated as in `patch_tool`. Open approvals end: `UPDATE ai_gateway_mcp_approval_requests SET status='expired' WHERE organization_id=:org AND tool_id=:tool AND status IN ('pending','approved')` — first check in `crud/mcp_approvals.py` which statuses exist and how a used approval is marked; only unused ones are ended, and if there is no `expired` status set `expires_at = NOW()` instead.
- Reject: offered row `decision='rejected'`; tool `review_state='rejected'`, `hold_on_change=true`. Allowed in state `new` or `changed` (including a changed tool that is running on an alert server).
- Log row per decision in the same transaction: `tool_approved` / `tool_rejected`, summary `Definition approved by <name>: <tool> (<short hash>)` / `Definition rejected by ...` (name lookup as in `decide_approval`), metadata `{tool_id, approved_hash|rejected_hash, previous_hash, decided_by}`.
- 409 body: `{"detail": "The definition changed. Reload and review it again", "tools": [names]}`. 404 for a tool of another organization. All three POSTs `require_admin`.
- `GET /mcp/tools` adds per tool `review_state`, `available` (bool, from `definition_block`), `needs_review` (state `new` or `changed`), `offered_hash`, and for Admins `approved_definition` and `offered_definition` (JSON); it now also returns active tools in state `new` (they have no description). Non-Admins get no `offered_definition`.
- `on_tool_change`: validated against `ON_TOOL_CHANGE` (400 otherwise); accepted on `POST /mcp/servers` and PATCH; `submit_mcp_server` pops it. A change writes the usual `config_event("mcp_server", "updated", ...)` with `detail="When a tool changes: <hold|alert>"`.
- `notify_config_change` after approve/reject with `config_event("mcp_tool", "definition_approved"|"definition_rejected", tool_name, tool_id)`.

- [ ] **Step 1: Failing tests:** approve happy path (state, columns, approvals ended, log row, hold flag cleared); approve with stale hash → 409 and nothing written (Review Focus 4); approve-all with one stale → 409 naming it, none approved; reject → `rejected` + `hold_on_change`; reject of a tool in state `approved` → 409; Editor → 403; non-Admin GET has no `offered_definition`; `on_tool_change: "x"` → 400; Editor submission with `alert` stored as `hold`; `get_audit_stats` SQL excludes the five statuses.
- [ ] **Step 2: Run** — fail. **Step 3: Implement.** **Step 4: Run** new file + `tests/test_20_mcp_servers_router.py tests/test_mcp_approval_decision_audit.py`.
- [ ] **Step 5: Commit** `feat(ai-gateway): approve and reject tool definitions`

---

### Task 6: Regular check, notices, job

**Files:**
- Create: `AIGateway/src/services/mcp_tool_check.py`
- Modify: `AIGateway/src/routers/mcp_servers.py` or the router that holds `/internal/mcp/audit/cleanup` (find it with `grep -rn "audit/cleanup" AIGateway/src`); add `POST /internal/mcp/tool-check` beside it with `require_internal_job`
- Modify: `AIGateway/src/utils/notifications.py` (`notify_tool_definitions`), `AIGateway/src/services/mcp_proxy_service.py` (`run_discovery` calls `announce` after a successful store)
- Modify: `Servers/routes/internal.route.ts` (case `tool_definitions_changed`), `Servers/services/aiGateway/aiGatewayNotifications.ts` (`notifyToolDefinitionsChanged`, modelled on the approval-pending notice: in-app and email to the organization's Admins except `exclude_user_id`)
- Modify: `Servers/services/automations/automationProducer.ts` (`scheduleAiGatewayMcpToolCheck`, scheduler id and job name `ai_gateway_mcp_tool_check`, pattern `*/10 * * * *`, copy `scheduleAiGatewayLogSeal` at 528), `Servers/jobs/producer.ts` (`safeSchedule("ai-gateway-mcp-tool-check", ...)`), `Servers/services/automations/automationWorker.ts` (branch beside `ai_gateway_log_seal` at 717; `const AI_GATEWAY_TOOL_CHECK_TIMEOUT_MS = 300_000` passed to `aiGatewayRequest` directly)
- Test: `AIGateway/tests/unit/test_unit_mcp_tool_check.py`; `Servers/services/automations/tests/automationProducer.spec.ts`; a Jest test beside `aiGatewayNotifications.ts` following its existing tests

**Interfaces (produced):**

```python
CHECK_CONCURRENCY = 5; CHECK_SERVER_SECONDS = 10; CHECK_RUN_SECONDS = 240; NOTICE_QUIET_SECONDS = 86_400
TOOL_CHECK_LOCK_KEY = <a fixed bigint, unique among pg_advisory locks in AIGateway/src>

async def run_tool_check() -> dict
# {"status": "ok"|"busy", "checked": n, "failed": n, "skipped_example": n, "remaining": n, "notices": n}
async def announce(org_id: int, server: dict, review: dict, *, exclude_user_id: int | None) -> bool
async def notify_tool_definitions(organization_id: int, exclude_user_id: int | None, payload: dict) -> None
# payload = {"server_id", "server_name", "tools": [{"name","state","held"}] (max 10), "more": int}
```

Rules:
- `run_tool_check`: `pg_try_advisory_lock` on a dedicated connection held for the run; not acquired → `{"status": "busy", ...}`. Candidates across all organizations: `is_active`, `approval_status = 'active'`, `baseline_at IS NOT NULL`, ordered by `last_tool_check_attempt_at NULLS FIRST, id`. Example hosts are counted in `skipped_example` and never fetched. Set `last_tool_check_attempt_at = NOW()` when a server is started. A semaphore of 5; no new server starts after 240 s; each runs `run_discovery(org_id, server, CHECK_SERVER_SECONDS, actor_user_id=None)` inside the organization context the gateway uses for its other cross-organization jobs (copy from the log seal or audit cleanup job). One server's exception never stops the run.
- `announce`: nothing in `review["to_announce"]` → False. If the server has announced, undecided, currently offered definitions and `last_tool_notice_at` is within 24 h → False (rows stay unannounced). Otherwise mark those rows `announced_at = NOW()`, set `last_tool_notice_at`, send, return True. Called from `run_discovery` with `exclude_user_id=actor_user_id`.
- Notice text (Servers): title `Tools changed on <server name>`; body lists up to 10 lines `<tool>: new, waiting for approval` / `<tool>: changed, held until approved` / `<tool>: changed, still running on the approved version`, then `and <n> more` ; link `/ai-gateway/mcp/tools?server=<id>&review=1`, label `Review tools`. Follow the email template pattern of the approval-pending notice; update `docs/technical/domains/notifications.md` in Task 9.

- [ ] **Step 1: Failing tests:** lock busy → `busy`, nothing fetched; servers without baseline, inactive, unapproved and example hosts are not fetched; order is oldest attempt first; no start after the 240 s mark (inject the clock); at most 5 concurrent (count in a fake `run_discovery`); one failing server does not stop the others; `announce` sends once for the same definition, respects the 24 h rule, and excludes the acting Admin; Servers: scheduler registered with the 10 minute pattern, worker calls `/internal/mcp/tool-check` with the 300 000 ms timeout, notice goes to Admins except the excluded one. Review Focus 3: two `store` calls for the same server in sequence produce one notice.
- [ ] **Step 2: Run** — fail. **Step 3: Implement.** **Step 4: Run** the new files and the two Servers test files.
- [ ] **Step 5: Commit** `feat(ai-gateway): check MCP tool definitions every 10 minutes`

---

### Task 7: MCP tools page: states and review

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/MCPToolCatalog/index.tsx` (512 lines)
- Create: `Clients/src/presentation/pages/AIGateway/MCPToolCatalog/ToolReviewDrawer.tsx`, `definitionDiff.ts` (pure helpers), `ApproveAllModal.tsx`
- Modify: the i18n module files for `aiGateway` in en, de, fr, es
- Test: `MCPToolCatalog/index.test.tsx`, `MCPToolCatalog/ToolReviewDrawer.test.tsx`, `MCPToolCatalog/definitionDiff.test.ts`

**Interfaces:**
- Consumes: `GET /ai-gateway/mcp/tools` fields from Task 5; `POST /ai-gateway/mcp/tools/{id}/approve-definition` `{offered_hash, risk_level?, requires_approval?}`; `.../reject-definition` `{offered_hash}`; `POST /ai-gateway/mcp/servers/{id}/approve-definitions` `{tools: [{tool_id, offered_hash}]}`.
- Produces:

```ts
// definitionDiff.ts
export type ParamChange = { name: string; kind: "added" | "removed" | "changed"; before?: string; after?: string };
export function paramChanges(before: unknown, after: unknown): ParamChange[];   // top-level properties of two input schemas; non-object schema => []
export function showHidden(text: string): string;   // control, zero-width and bidi characters become visible codes like <U+200B>
export function asText(value: unknown): string;     // string as is; anything else JSON.stringify(value, null, 2); undefined/null => ""
```

Behaviour (spec "Screens"): chip per tool that is not approved (`New`, `Changed`, `Rejected`; a changed tool that still runs shows `Changed, running`); banner `<n> tools need review` with a `Review` filter toggle, also set by `?review=1`; tools needing review sort first; clicking a chip or `Review` opens the drawer; drawer shows approved and offered side by side (one column for a new tool), each changed field marked with a text label (`Changed`, `Added`, `Removed`), not colour alone; text boxes scroll, `white-space: pre-wrap`, rendered as text nodes; new tool shows risk level and approval fields; buttons `Approve` and `Reject`; 409 → alert `The definition changed. Reload and review it again` and reload; `Approve all` per server (when the server filter is set and more than one tool needs review) opens a confirmation listing each tool and state, excluding rejected ones; non-Admins see chips and banner, no buttons and no drawer actions.

- [ ] **Step 1: Failing tests:** `showHidden("a\u200Bb\u202E")` shows codes; `paramChanges` added/removed/changed and non-object input; `asText(5)`; page shows chips and banner count; `?review=1` filters; Admin approves → POST with the `offered_hash` from the list and reload; 409 path; a description containing `<img src=x onerror=...>` appears as literal text and no `img` element exists; non-Admin has no Approve button; approve all sends every listed tool; 1 MB description renders inside a scroll box (assert `overflow` style on the container; Review Focus 5).
- [ ] **Step 2: Run** — fail. **Step 3: Implement.** **Step 4:** `npx vitest run --maxWorkers=2 src/presentation/pages/AIGateway/MCPToolCatalog` then `npm run typecheck` and `npm run i18n:audit:strict` (or the script name in `Clients/package.json`).
- [ ] **Step 5: Commit** `feat(ai-gateway): review changed and new MCP tools`

---

### Task 8: MCP servers page and log labels

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/MCPServers/index.tsx` (1015 lines), its `index.test.tsx`
- Modify: `Clients/src/presentation/pages/AIGateway/shared.ts` (`MCP_STATUS_LABELS`, `MCP_STATUS_COLORS` for the five statuses: `tool_new` "New tool", `tool_changed` "Tool changed", `tool_restored` "Tool restored", `tool_approved` "Tool approved", `tool_rejected` "Tool rejected"), `shared.test.ts`
- Modify: `Clients/src/presentation/pages/AIGateway/MCPAuditLog/index.tsx` (status filter lists the five; a row without agent key shows "System" or the existing placeholder) and its test
- Modify: i18n modules `mcpServers`/`aiGateway` in four languages

Behaviour: form field `When a tool changes` (house `Select`): `Hold the tool until it is approved` (default) / `Alert and keep the approved version`, helper text `New tools always wait for approval.`; sent as `on_tool_change` on create and edit by Admins, hidden in the Editor submission form. Row shows `<n> to review` linking to `/ai-gateway/mcp/tools?server=<id>&review=1` when `tools_to_review > 0`, and `Tools checked <relative time>` from `last_tool_check_at` (`Never checked` when null and `baseline_at` is null: `Run Discover tools to approve this server's tools`). After Discover tools and after save, the message adds `<n> tools need review` when `discovery.review.needs_review > 0`.

- [ ] **Step 1: Failing tests** for each sentence above, plus `formatMcpStatus("tool_changed") === "Tool changed"`.
- [ ] **Step 2–4:** run, implement, run the three test files, typecheck, i18n audit.
- [ ] **Step 5: Commit** `feat(ai-gateway): choose what happens when an MCP tool changes`

---

### Task 9: Documentation, exports, guide

**Files:**
- Modify: `docs/technical/domains/agent-control.md` (new section "Tool definition checks": states table, baseline, job, statuses, limits: behaviour behind an unchanged definition is not detected; changes are seen at the next check; only tools called through the gateway are covered)
- Modify: `AIGateway/CLAUDE.md` (key files row for `mcp_tool_definitions.py` and `mcp_tool_check.py`; statuses sentence beside the `approval_approved` one; date)
- Modify: `docs/technical/domains/notifications.md`, `docs/technical/domains/data-retention.md` only if it lists log statuses
- Modify: `Servers/services/siemExport/events.ts` `severityOf`: `tool_changed`, `tool_new`, `tool_rejected` → `WARNING`; add cases to its test
- Modify: `shared/user-guide-content/content/ai-gateway/mcp-tools.ts`, `mcp-servers.ts`, `mcp-audit.ts` (plain, task-first; no prettier)
- Modify: `Servers/swagger.yaml` + `docs/api-docs/src/config/endpoints.ts` only if `npm run check:api-drift` reports drift (gateway routes are proxied; do not hand-edit otherwise)
- Modify: root `CLAUDE.md` "Last Updated" only if a rule changed there (it should not)

- [ ] **Step 1:** SIEM test first (failing), then the change.
- [ ] **Step 2:** Write the docs and guide text. State the default in the guide: existing servers start on hold after the upgrade.
- [ ] **Step 3:** `cd Servers && npm run build && npm run check:api-drift && npm run check:org-scope`; `cd Clients && npm run typecheck`; `node scripts/claude/check.mjs`.
- [ ] **Step 4: Commit** `docs(ai-gateway): describe MCP tool definition checks`
