# Agent Control: tool roles, argument checks, tool names, server approval

Date: 2026-12-16 · Status: design approved by the user 2026-12-16; builder check done; ONE open question (tool-name prefixing, section 3) before the plan

## Why

Enterprise buyers ask MCP gateways for "tool-level RBAC", "schema/argument
validation" and a governed server registry. Agent Control today limits tools
one agent key at a time, never checks arguments, lets `risk_level` do nothing,
resolves a duplicate tool name silently (active server first, then one the key allows, then lowest id), and puts a
newly added server live at once. This change closes those gaps so the product
can answer those questions truthfully.

Reference point: LiteLLM's MCP gateway. Where a buyer requirement says
nothing, we behave as LiteLLM does; where it asks for more (argument checks on
every call), we go further.

## Goals

1. **Tool roles for agents.** Reusable, named tool sets with a risk ceiling,
   assigned to agent keys. This is also how `risk_level` gets enforced.
2. **Argument checks.** Every proxied `tools/call` is checked against the
   tool's stored `input_schema` before it reaches the server.
3. **Tool names that cannot collide.** Tools are listed as `<server slug>-<tool>`.
4. **Server approval.** Editors can submit a server; it stays unused until an
   Admin approves it.

## Non-goals

- Roles for humans (SSO/IdP groups, per-user checks). The gateway does not
  know which person is behind a call; that needs per-user credentials (a
  separate task). Nothing here should make it harder to add later: a role is
  a stand-alone record, so it can later be granted to a group as well.
- Approval as the outcome of a risk ceiling. Above the ceiling means blocked
  (as LiteLLM: static allow/deny). Time-limited elevation is a separate
  just-in-time access task.
- Changing the Claude Code / Cursor hook path. It keeps using the key's own
  allow/block lists (`applies_tool_lists_to_hook`).
- Tool definition pinning / drift approval, output guardrails.

## Anti-goals

- Breaking agents that are connected today. A key with no role, a bare tool
  name that is unique, and existing allow/block lists must keep working.
- An agent seeing a tool in `tools/list` that `tools/call` then refuses (or the
  reverse). Listing and calling must use one access check.
- Any UI or doc wording that calls this "RBAC for users".

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| Roles for agents: reusable tool sets + risk ceiling on agent keys | Enforceable today (calls carry only the agent key); matches the key/team model of LiteLLM and most MCP gateways | **Chosen** |
| Roles from the key owner's VerifyWise role | The owner is not who runs the agent; misleading | Rejected |
| Roles for the human caller (agent asserts the user) | Unverifiable until per-user credentials exist | Deferred |

Risk ceiling outcome: blocked (chosen, LiteLLM behaviour) vs needs approval vs
per-role choice. Tool names: always prefixed (chosen, LiteLLM) plus accepting a
unique bare name for compatibility.

## Design

### 1. Tool roles

Data (new, org-scoped, AI Gateway migration `a0023`):

- `ai_gateway_mcp_tool_roles`: `id`, `organization_id`, `name` (unique per
  org), `description`, `max_risk_level` (`low|medium|high|critical`, required),
  `allowed_server_ids INTEGER[]` (empty = every server), `allowed_tools TEXT[]`
  (empty = every tool on the allowed servers; same entry syntax as the key's
  `allowed_tools`), `created_by`, timestamps.
- `ai_gateway_mcp_agent_key_roles`: (`agent_key_id`, `role_id`), both FKs
  `ON DELETE CASCADE`, plus `organization_id`.

Rules:

- A key may hold several roles. A tool is granted by the key's roles when
  **any** role grants it: the tool's server is in the role's servers, its name
  matches the role's tools, and `tool.risk_level <= role.max_risk_level`.
- The key's own `allowed_tools`, `blocked_tools` and `allowed_server_ids` still
  apply on top and can only narrow (intersection, as LiteLLM key vs team).
  *(Builder call, from review)* A tool must be granted by a role AND pass the
  key's own lists; `blocked_tools` always wins; an empty key list adds no
  limit of its own (the roles' servers apply).
- *(Builder call)* Role `allowed_tools` entries match the bare tool name with
  the existing `matches_acl` (`utils/acl.py`); a bare entry grants that tool on
  every server the role reaches; a `<slug>-<tool>` entry targets one server.
- A key with **no** roles behaves exactly as today (no ceiling).
- Enforce keys: a tool not granted is left out of `tools/list` and refused on
  `tools/call` with a clear reason (source: tool role). Monitor keys: see every
  tool, and the call records a would-block outcome, as the existing ACLs do.
- One function decides access for a key and a tool, used by both `tools/list`
  and `tools/call` (today the list filter in `routers/mcp_proxy.py` and
  `enforce_tool_acls` / `server_scope_violation` in
  `services/mcp_proxy_service.py` are separate; fold them together).
- A tool's `requires_approval` flag still applies after the role check.
  *(Builder call)* Stored approvals are matched on `tool_id` as well as
  `(agent_key, tool_name, args_hash)`, so an approval on one server never
  satisfies a same-named tool on another (`tool_id` is already stored on
  approval requests; no migration).
- Admins manage roles (create, edit, delete) and assign them to keys. Deleting
  a role removes it from its keys; a key left with none goes back to no
  ceiling, so the delete dialog says which keys lose the role.
- Role changes are written to the Agent Control change history like other key
  changes.

### 2. Argument checks

- On `tools/call` (proxy path), after the access check and before
  approval/guardrails/forwarding, validate `arguments` against the tool's
  stored `input_schema` with a JSON Schema validator (`jsonschema`, Draft
  2020-12, falling back to the schema's own `$schema`).
- Failure on an enforce key: JSON-RPC error `-32602` "Invalid arguments: …"
  naming the first failing field path, audit status blocked, source "schema".
  Monitor key: the call goes through and records a would-block outcome.
- A tool whose stored schema is missing, empty, or not a valid schema is not
  checked (logged once per tool at warning level). Validation must not change
  the arguments.
- *(Builder call)* Validate the original arguments, before masking. Never
  resolve remote `$ref` (schemas come from untrusted servers). `jsonschema` is
  installed via LiteLLM; add it to `AIGateway/requirements.txt` explicitly.
- *(Builder call)* Monitor keys log a would-block with a new source "schema".

### 3. Tool names

> **OPEN — waiting on the user.** Prefixing renames every tool connected
> clients see, so client-side permission lists (e.g. Claude Code
> `mcp__verifywise__search_issues`) stop matching. Options put to the user:
> (1) always prefix, LiteLLM behaviour (recommended); (2) prefix only when two
> servers share a name; (3) always prefix with a per-server "keep original
> names" switch (proposed in LiteLLM issue #46692, not built there). The text
> below assumes option 1.

- `tools/list` returns `<server slug>-<tool name>`. The server's existing
  `slug` (unique per org) is the prefix; the separator is `-`.
- `tools/call` accepts the prefixed name, resolved by matching known slugs of
  the org longest first (a slug may itself contain `-`), and also a bare name
  when exactly one active server the key can reach has that tool. A bare name
  found on more than one reachable server is refused with the prefixed names
  to choose from. The old lowest-server-id fallback in `resolve_tool` goes.
- The upstream server is always called with the bare tool name.
- Audit rows, approvals and key allow/block lists keep the bare tool name plus
  `server_id`, so existing data and lists stay valid. Allow/block entries may
  also be written in prefixed form to target one server.
- *(Builder call)* Monitor keys see the prefixed names too.
- *(Builder call)* A slug edit is refused while any role or key list holds a
  `<slug>-<tool>` entry for that server; otherwise the edit dialog warns that
  the tool names agents see will change.
- MCP tool names are limited to 64 characters by some model APIs; if a
  prefixed name would exceed 64, shorten as `<first 55 chars>_<8 hex of
  sha256(full name)>` and resolve that form too.

### 4. Server approval

- New column on `ai_gateway_mcp_servers`: `approval_status`
  (`active|pending_review|rejected`, default `active` so existing servers are
  unchanged), plus `submitted_by`, `submitted_at`, `reviewed_by`,
  `reviewed_at`, `review_notes`.
- Editors may submit a server (new route, `require_admin_or_editor`); it is
  stored `pending_review` and is not discovered, listed or callable. Admins
  adding a server keep today's route and go live at once.
- Admins approve (`active`, then discovery runs as for a new server) or reject
  with optional notes. Rejecting an active server takes its tools out of use
  at once. Re-approving a rejected server is allowed.
- Every query that serves tools to agents filters on `approval_status =
  'active'` in addition to `is_active` (`resolve_tool`, `get_all_tools`).
  *(Builder call)* Pending/rejected servers are never discovered, so they have
  no tools in the catalog. Editors use the same form as Admins, credentials
  included (encrypted, masked on read), and can see and withdraw their own
  submissions. The hook path is untouched.
- Servers page: a "Pending review" filter/badge and Approve / Reject actions
  for Admins; a Submit button for Editors.

### 5. Risk level

Enforced through the role ceiling (section 1). Tool `risk_level` stays editable
by Admins in the tool catalog; the catalog should say that it limits which
roles can reach the tool.

## Constraints

- Multi-tenancy: every new table carries `organization_id`, every query is
  scoped by it, and new tables are registered for tenant isolation per
  `AIGateway/CLAUDE.md` / `Servers/CLAUDE.md`.
- Frontend calls go through the existing `/api/ai-gateway/*` pass-through.
- House UI rules (sentence case, tokens, 34px controls, `StandardModal`).
  New strings in en/de/fr/es.
- In-app guide (`shared/user-guide-content/.../ai-gateway/`) and
  `docs/technical/domains/agent-control.md` updated in the same PR.
- The hook path is untouched.

## Left to the builder

- UI layout of the roles page/tab and the role picker on the key form.
- Exact error message wording, within the rules above.
- Whether to cache role grants per request.
- Test layout (unit tests for the access function, schema checks and name
  resolution; integration tests for list/call parity and server approval).
