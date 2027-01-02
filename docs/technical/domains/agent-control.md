# Agent Control — native tool-call governance

> **Status:** Shipped to `develop`. Core governance (PRs #4078, #4083, #4084); tool result
> capture + events timeline + invocation drawer (PR #4103); run correlation, multi-agent
> wiring (Claude Code + Cursor) and the developer guide (PR #4112); per-agent rules, decision
> provenance and the agent activity drawer (#4320, restored after the #4265 revert);
> per-key monitor-only enforcement mode (migration `a0014`); per-key opt-in for tool lists on
> native calls (migration `a0015`).
> Last updated 2026-12-27 (one name of a tool everywhere, every way the hook script can end).

Agent Control gates a coding agent's tool calls through the AI Gateway's guardrails,
human-approval and audit machinery. It covers two entry paths that share one governance
layer:

- **MCP proxy** (`POST /v1/mcp`) — the agent calls a tool *through* the gateway, which
  forwards the JSON-RPC call to a registered MCP server.
- **Native hook** (`POST /v1/mcp/hook`) — the agent runs its *own* built-in tool (Bash,
  Edit, Write, MultiEdit, NotebookEdit). The gateway **adjudicates** (allow / deny /
  approval_required / rate_limited) and **never forwards or executes** the call. A
  dev-machine adapter (`scripts/vw-tool-hook.sh`, a Claude Code `PreToolUse` hook) calls
  this endpoint before the tool runs.

"Agent Control" is the UI name for this section (renamed from "MCP Gateway"). Mental model:
the **AI Gateway** governs what the AI *says* (model calls, spend); **Agent Control** governs
what the AI *does* (tool calls).

## Request flow (the hook, `AIGateway/src/routers/mcp_hook.py`)

```
extract_agent_key (sk-mcp-*)                    -- shared with the proxy
  → malformed_call                              -- body, field types, tool name, argument names, numbers → deny
  → tool lists (only if apply_tool_lists_to_hook) -- key's allowed_tools / blocked_tools; violation → deny
  → scan_tool_input(field_aware=True)           -- guardrail scan; block/mask → deny
  → check_require_approval                      -- hook-only; match → create/reuse approval
  → enforce_mcp_rate_limits                     -- LAST, and skipped on an approved re-call; over the limit → deny or rate_limited
  → allow
```

**Over the rate limit** the key's `block_over_rate_limit` decides (migration `a0029`). True: the
hook answers `{"decision": "deny", "reason": "rate limit exceeded"}`, which every adapter obeys.
False: it answers `rate_limited`, and the adapter's fail mode decides (open by default, so the
command runs). The audit row has status `rate_limited` in both cases; its summary and `decided`
event tell which answer was given. Keys that existed when `a0029` ran have it off; the column
default is true, so every key created afterwards has it on, also one inserted without naming the
column. A row read without the column counts as off. A monitor-only key gets `rate_limited`
whatever the switch says. An approved re-call skips the limiter, so it cannot lose its approval.
The MCP proxy does not read the switch: it refuses every call over the limit with HTTP 429. Create
and PATCH take the field (a boolean, Admin only); in the UI it is "Block calls over the rate limit"
in the create modal and the row's "Enforcement settings" modal. Downgrading `a0029` drops the
column, so upgrading again turns it off for every key there is.

**When the rate limit cannot be checked** (Redis down), the hook answers
`{"decision": "deny", "reason": "rate limiter unavailable"}` and audits the call as an error,
for enforce and monitor keys alike, whatever `RATE_LIMIT_FAIL_MODE` says (it calls
`enforce_mcp_rate_limits(..., fail_open=False)`). It must not answer `rate_limited` or a
non-200: adapters let the command run on both.

**When a check fails** for any other reason (an error while the call is evaluated, approved or
answered), the hook answers `{"decision": "deny", "reason": "internal error during adjudication"}`
with HTTP 200 and writes an `error` row without the arguments. If that row fails as well, the
answer stays a deny and only the type of the error is logged. A monitor-only key's failed check is
recorded as `would_block` and the call goes on. The proxy answers -32603 for either kind of key,
audits `error` and does not forward the call.

**When the audit row cannot be written**, the hook tries once more without the arguments. If that
fails too, an enforce key's call may not run: `allow`, `approval_required` and `rate_limited`
become a deny with the same reason, since adapters can run the command on each of them. A deny
keeps its own reason, and a monitor-only key's call goes on. Each failed try logs a line with the
type of the error, never its text. `log_tool_call` hands the error to the hook only (`raise_errors=True`); its other callers get
None and a line in the log, so on the proxy a call can still run without a row.

For a **monitor-only** key (see *Monitor-only mode* below) the flow is different: the tool
lists (when opted in), the guardrail scan and `check_require_approval` all run (no early
return), no approval request is
looked up, created or notified, the rate limit is still enforced, and the answer is always
`allow` (or `rate_limited`, never a deny for being over the limit, or `deny` when the rate limit cannot be checked).

**Tool lists on the hook are opt-in per key.** A key's `allowed_tools` / `blocked_tools` were
written for MCP proxy tools; applying them to native calls unconditionally would deny Bash, Edit
and friends for every key shared with Claude Code or Cursor. So the hook checks them only when
the key's `apply_tool_lists_to_hook` is true (migration `a0015`: `BOOLEAN NOT NULL DEFAULT
FALSE` on `ai_gateway_mcp_agent_keys`; Admin-only on create / PATCH, boolean or 400; returned by
list / create / PATCH and selected by `authenticate_agent_key`; a missing value means off).
When on, the check is the first `PolicyHit` (kind `tool_acl`) in `evaluate_hook_policies(...,
agent_key=)` and applies to every hook client (the shell hook and the Python SDK alike). An
enforce key gets `{"decision": "deny", "reason": "Tool '<name>' is not allowed for this agent
key"}` and an audit row `result_status='blocked'` whose summary names the key's lists. A monitor
key gets a `would_block` outcome with source `tool_acl` and the call is allowed. Matching uses
`utils/acl.py` (exact name or trailing `*` wildcard), the same as the MCP proxy. UI: the
"Also apply tool lists to native tool calls (hooks and SDK)" toggle in the create modal and
the row's "Enforcement settings" modal; the Tools column says "MCP proxy only" or "MCP proxy
and native calls".

**Server scope on the proxy.** A key's `allowed_server_ids` (`INTEGER[]`, `a0004`; empty or
null = every server) limits which registered MCP servers it can reach through `/v1/mcp`. It is
read by `authenticate_agent_key` and checked by `server_scope_violation`
(`services/mcp_proxy_service.py`) against the server `resolve_tool` picked. When a tool name is
on several servers, `resolve_tool(..., prefer_server_ids=)` picks an active server first, then one
of the key's own servers, then the lowest id, so a scoped key reaches its own copy of a shared
tool. An enforce key's `tools/list` shows only tools of its servers, and a call to a tool on
another server is refused like a tool-list violation (JSON-RPC -32602, audited as `error` with
"Agent key does not allow the server hosting tool: <name>"). A monitor key sees every tool and
gets a `would_block` outcome with source `tool_acl`. The native hook is not affected: native
tools have no server. Create and PATCH (`_validated_server_ids` in `routers/mcp_agent_keys.py`) accept only a
list of integers (not booleans) that are all servers of the caller's organization
(`get_existing_server_ids`), stored once each; anything else is a 400 naming the unknown ids,
since a stored id the proxy can never match would quietly lock the key out. A server deleted
later stays in the list on purpose: dropping it could empty the list, which would widen the key
to every server. PATCH therefore accepts ids the key already holds without looking them up
(`get_agent_key_server_ids`), so a client can send back the list it read with a change; only
ids new to the key must be servers. Keys written before this check may hold ids that match no
server of their organization; the proxy now enforces them as stored (fail closed), and an Admin
fixes such a key by PATCHing its list. Before this check existed the column was stored and validated but never
enforced; the key form in the UI does not set it, so only keys created or edited through the API
can carry a scope.

Every path writes an audit row (`log_tool_call`), seeded with a `received` + `decided` event
and the call's `tool_use_id`. Audit and the approval argument-hash use the **full** arguments;
only the guardrail scan uses the field-aware subset.

## Field-aware scanning (`AIGateway/src/utils/mcp_tool_content.py`)

`extract_scannable_content(tool_name, arguments)` returns the subset to scan:

| Tool | Scanned field(s) |
|---|---|
| `Write` | `content` |
| `Edit` | `new_string` |
| `MultiEdit` | each `edits[].new_string`, joined raw |
| `NotebookEdit` | `new_source` |
| Bash / MCP / unknown | full `arguments` |

Only **written** content is scanned, not `old_string` (removed text) or `file_path`. So
*deleting* a line containing PII is allowed; *writing* PII is denied. A pure deletion (no
written content) returns `{}` and is allowed.

**Critical:** this is **opt-in** via `scan_tool_input(..., field_aware=True)`. The hook passes
`True`; the **MCP proxy passes the default `False`** (full-args scan). Without this, a proxied
MCP tool that happens to be named `Write`/`Edit` would have its args narrowed and bypass
guardrails. (Closed in review.)

## Human approval (`require_approval` rule type)

A guardrail rule with `rule_type = "require_approval"` (regex/keyword on the command, matched
in `services/mcp_approval_match.py`) routes a matching call through the existing approval flow
instead of denying it. The adapter blocks and polls `GET /v1/mcp/approvals/{id}/status`;
approved → run, denied → block, timeout → `VW_APPROVAL_FAIL_MODE` (default deny).

- Approvals are **argument-scoped** (SHA-256 of full args) — approving one call doesn't
  authorize a different one.
- Native approvals carry `tool_id IS NULL`; proxy approvals carry a `tool_id`. Lookups are
  scoped by `native=True/False` so a native-hook approval can never authorize a proxy call of
  the same name+args. (Migration `a0006` made `tool_id` nullable.)
- An already-approved re-call **skips** the rate limiter so an approval is never wasted.
- A person's decision is logged. `decide_approval` (`crud/mcp_approvals.py`) writes one Agent Control
  log row in the same transaction as the status change: `result_status` `approval_approved` or
  `approval_denied`, `result_summary` `Approved by <full name>` / `Denied by <full name>` plus
  `: <reason>` when one was given, and `metadata` `{approval_id, decided_by, decision_reason}`. The row is
  sealed with the rest of the log (`ai_gateway_mcp_audit_logs`), so the decision cannot be edited
  afterwards, unlike the approval request row. It has no run or tool-call id and is not a tool call:
  `DECISION_STATUSES` (`crud/mcp_audit.py`) keeps it out of the stats and per-agent activity counts.

## Tool result capture & events timeline (PR #4103)

The PreToolUse hook records that a call happened and how it was adjudicated, but not what the
tool *did*. A second, post-execution call captures the result, and every invocation carries an
events timeline.

**Correlation.** One audit row per invocation, keyed by
`(organization_id, session_id, tool_use_id)`. All three are present in both the Claude Code
PreToolUse and PostToolUse hook payloads, so nothing is minted or persisted between the two
separate hook processes. The row is updated in place.

```
PreToolUse  → POST /v1/mcp/hook         -- INSERT row, store tool_use_id,
                                           events: [received, decided:<outcome>]
[allow → the tool runs; approval_required → adapter polls, then runs]
PostToolUse → POST /v1/mcp/hook/result  -- find row by (org, session_id, tool_use_id),
                                           cap + mask the result, append outcome event
```

- **`POST /v1/mcp/hook/result`** (`mcp_hook.py`): serializes the tool's `tool_response`, caps
  masks its first `MCP_RESULT_CAP_BYTES` + `RESULT_MASK_MARGIN_CHARS` (1,000) characters with
  `mask_result_text` and cuts the masked text to `MCP_RESULT_CAP_BYTES` (default 10240) at the
  last whitespace or placeholder end (`clean_cut`), so a value straddling the cap is neither kept
  in part nor left unmasked. When the window is shorter than the serialized result
  (`was_cut`), the masked text is cut back like this even when it fits the cap, since the
  window's own end can split a value. The last 1,000 characters of a cut window, counted in the
  stored text, are left out first, so NULs or long masked values before them do not bring the
  split value into the row. The result is serialized with `ensure_ascii=False`, so
  rules see non-ASCII text as written. Then it calls `update_tool_result` (synchronously, before the reply). When the
  masking fails, `result_response` is stored as JSON null and the outcome event gets
  `detail: "Result not stored: it could not be masked"` (`RESULT_NOT_STORED_DETAIL`), with
  " (PII scanner unavailable)" added when Presidio is not available. Returns `forbidden` → 403,
  `error` → 500, and `ok`/`no_match` → 200. A missing row (deny, rate-limited, or an old
  adapter that never sends the result) is a benign `no_match`, not an error.
  `sealed` → 200 as well: the row was sealed for tamper evidence (24 hours after it was
  written) before the result arrived, so the result is not stored.
- **Per-tool outcome event.** `tool_response` shape differs per tool and has no exit code, so
  the result is stored as a generic `result_response` JSONB and the outcome event is derived:
  a dict with a non-null `"error"` key → `failed` for any tool (how the SDKs report a raised
  tool); Bash `interrupted` → `interrupted`; Write/Edit `success === false` → `failed`;
  otherwise `completed`.
- **Approval flow stays one row.** When an approval-gated call is approved and re-runs, its
  PostToolUse result updates the original `approval_required` row in place
  (`update_tool_result` flips it to `success`).
- **`GET /mcp/audit/logs/{id}`** returns a single audit row (with `result_response` and
  `events`) for the invocation drawer; envelope `{"status": "success", "data": row}`.

### Masking the result (`mask_result_text`, `mcp_guardrail_service.py`)

`mask_result_text(org_id, blob, *, agent_key_id)` runs the org's PII / content-filter
guardrails that apply to the calling agent (see *Per-agent rules* below; `_load_result_rules`)
over the flat serialized result and returns the masked string. Tool scope is not applied here:
the result's tool name comes from the client, while the agent key is the caller's own
credential. A tool result has already executed, so **every** rule and detected entity is forced
to `mask`. The scan is strict (`mask_text` → `detect_text(strict=True)`), so it fails closed:
whatever `pii_on_error` / `content_filter_on_error` say, a rule that could not be checked
(Presidio unavailable or raising, an invalid pattern, a regex error) or a database error raises,
and the caller stores no result rather than the raw one. It replaced `scan_result_blob`, which
failed open: on any error, and with `pii_on_error = 'block'` and Presidio down, it stored the
unmasked blob.

### Schema (migration `a0007`, additive)

`ai_gateway_mcp_audit_logs` gains `tool_use_id VARCHAR(128)`, `result_response JSONB`,
`result_truncated BOOLEAN`, `events JSONB DEFAULT '[]'`, plus an index on
`(organization_id, session_id, tool_use_id)`. All nullable/defaulted, so old rows and old
adapters keep working.

## Adapter (`scripts/vw-tool-hook.sh` + README)

Two Claude Code hooks point at the same script:

- **PreToolUse** (matcher `Bash|Edit|Write|MultiEdit|NotebookEdit`) adjudicates the call and
  blocks on approval polling.
- **PostToolUse** (matcher `Bash|Edit|Write`) captures the result, best-effort: it POSTs the
  `tool_response` to `/v1/mcp/hook/result` and always exits 0 — the tool has already run, so
  result capture never blocks. (`MultiEdit`/`NotebookEdit` aren't confirmed as PostToolUse
  matchers in the Claude Code docs; test before adding them.)

Env: `VW_GATEWAY_URL`, `VW_AGENT_KEY` (sk-mcp-*), `VW_FAIL_MODE` (open|closed, default open —
for outages and missing setup), `VW_TIMEOUT` (default 3 s, at most 60), `VW_APPROVAL_WAIT`
(whole seconds, default and maximum 120), `VW_APPROVAL_FAIL_MODE` (default closed). A fail mode that is
neither word counts as closed, an unusable number gives the default, and both leave a note on stderr.

**Claude Desktop (tasks, chats, local Code sessions)** runs the same script from Claude Code's managed
settings on the device; the setup is in the README. Its shell tool is `mcp__workspace__bash`, which the
matcher `Bash` covers. The gateway scans all arguments of that tool, as it does for `Bash`, and takes
`interrupted` in the result of either for an interrupted command (`SHELL_TOOLS` in
`routers/mcp_hook.py`). The setup follows the vendor's documentation. The tests run the script and the
gateway with that tool name, not the desktop app.

**A call runs only on a clear allow**: a 200 whose body is one JSON object with a known decision that
allows it. The fail mode covers outages and nothing else: no connection to the gateway,
`rate_limited`, a 5xx other than 504, and missing setup (URL or key not set or
blank, no `jq` or `curl`), which no call can cause. Every other answer is a deny (exit 2) in both fail modes: an empty body, HTML, an unknown
decision, `approval_required` without its id and poll path, any other 2xx, a 3xx (never followed) and
any other 4xx, 429 included, since an agent can cause that itself with too many requests. The message names the status or says "unreadable answer", never the body. The script
exits 2 as well when it ends without a choice of its own, or on any signal that would end it, during
a check (bash acts on one when the running request has ended). It cannot answer after a KILL, or when
the system cannot start it at all. A choice stands even when its message cannot be written (a closed
or full output, a file size limit). A closed standard input is a call that cannot be read. A `curl`
that prints no status was stopped or could not start, so that is a deny and no outage.

What the call itself can cause is a deny too, since the agent chooses its arguments: input
that `jq` cannot read (half a surrogate pair, more levels than this version of `jq` takes, about
256) or that is not one JSON object, and an answer of 400, 413 (over 10 MB through VerifyWise) or
422. The script cannot know the mode of its key, so this holds for a monitor-only key too, and the
gateway has no row of a call that was never sent. PostToolUse still never blocks.

**A rejected key and an unfinished check are denied too**, in both fail modes:

- 401 and 403: the agent key was rejected. **Revoking a key stops the tool calls of every agent that
  uses it**, also of one that is waiting for an approval.
- 408, 504, a timeout or a lost connection after the connection was made. A call can be made slow to
  send or to check, so this is no outage. curl's `time_pretransfer` tells the cases apart: it is 0
  until the connection stands, TLS included. Connecting may take 3 s (`VW_TIMEOUT` when that is shorter).
- A check may take `VW_TIMEOUT` plus 1 s per 10 KB of the body, up to 60 s in all.
- While waiting for an approval, a poll without a clear answer is repeated until `VW_APPROVAL_WAIT` is
  over. `VW_APPROVAL_FAIL_MODE` applies only when the last poll clearly said "pending" or "expired". After
  any other last poll, no connection, 429 and 5xx included, the call is denied, since somebody may have
  decided. A wait of 0 asks nobody, so it is a deny.

**The hook entry needs a `timeout` longer than the script can take.** Claude Code (600 s by default)
and Cursor stop a hook that takes longer, and both then let the tool run. The longest run is 60 s
for the check, `VW_APPROVAL_WAIT`, and one last poll of at most 60 s. The documented entries set 300,
which is enough for the longest wait the script takes (120 s).

**What proxies answer.** `routes/virtualKeyProxy.route.ts` answers 503 when it could not connect to the
gateway, and 504 when the connection was lost or timed out after that, on all of `/v1`. The nginx
configurations in this repository pass both on. When the Express server itself goes away in the middle
of a request, nginx takes that for a 502 and answers 503, which follows the fail mode. So does the
502 of any other proxy.

The body goes to `jq` and `curl` through standard input. It is never an argument (Linux allows
128 KB for one, so larger writes used to go unchecked in open mode) and never a file. The script's
messages quote neither the call nor the gateway's answer, except the reason of a deny. The agent key
is no argument either, since every local user can list those: `curl` reads it as a config on standard
input. A key with anything but letters, digits, `-` and `_` is denied, so it cannot add curl options. A
`tool_input` that is no object is sent as `{"input": ...}`, as the Python SDK does.

**Installed copies do not update themselves.** Whoever copied the script into a repository or a
home directory, for Claude Code or for Cursor, has to replace it to get these denies; an older copy
lets such calls run in open mode, and those of a revoked key.

## Adapters: Python SDK (`sdks/python/verifywise-agent-control/`)

An MIT-licensed Python package that calls the same two endpoints as the shell hook
(`POST /v1/mcp/hook` before, `POST /v1/mcp/hook/result` after), with the same `VW_*` env vars
and defaults. Installed from GitHub by tag (`sdk-py-vX.Y.Z`, `#subdirectory=`), not PyPI.
CI: `.github/workflows/python-sdk-checks.yml` (ruff + pytest, real frameworks, no network).
Each adapter uses the framework's own agent-level interception point, so no tool is missed:

| Framework | Interception | Refusal reaches the model as | `on_deny="raise"` |
|---|---|---|---|
| LangChain v1 | `AgentMiddleware.wrap_tool_call` / `awrap_tool_call` | `ToolMessage(status="error")` | raises `VerifyWiseDenied` |
| CrewAI (≥1.15.28) | process-wide `pre_tool_call` / `post_tool_call` hooks (+ `execution_start/end` for per-kickoff run ids) | pre hook blocks; post hook replaces CrewAI's fixed "blocked by hook" text with the refusal | post hook raises a `VerifyWiseDenied` that is also CrewAI's `HookAborted` (passed through, no retry) |
| Microsoft Agent Framework (core ≥1.21) | `FunctionMiddleware.process` | `context.result` set, `call_next` skipped | raises a `VerifyWiseDenied` that is also `MiddlewareFailure` |
| Plain Python, Google ADK function tools | `@governed` / `govern_tool()` | the refusal string is returned | raises `VerifyWiseDenied` |

Run id: explicit `vw_session` → framework id (LangGraph `thread_id`, CrewAI per-kickoff id,
Agent Framework `AgentSession.session_id`, Google ADK `ToolContext.session.id`) →
per-invocation/per-client uuid.

Google ADK has no adapter of its own: `@governed` covers function tools, the MCP proxy covers
`McpToolset` and the model gateway covers `LiteLlm`. `governed.py` leaves the context object ADK
injects out of the checked arguments. It is recognised by class (`ReadonlyContext` in a
`google.adk.` module), never by parameter name, so a value the model sent is never dropped. Tools
that ADK or the model provides (Google Search, BigQuery toolset, ...) are not covered.
Guide: `shared/user-guide-content/content/developers/connect-google-adk.ts`.

Fail behaviour and integrity rules (`client.py`, `_core.py`):

- `VW_FAIL_MODE` covers only gateway outages: no connection (`NO_CONNECTION` in `client.py`),
  5xx other than 504, `rate_limited`, missing config. Always refused regardless: every other
  answer that is no clear decision (`unclear_answer`, "unreadable answer from the gateway" or "the
  gateway answered HTTP ..., which is no decision"), any other httpx error and HTTP 408 or 504
  (`check_unfinished`, "the check did not finish in time or lost its connection"; the time limits are those of the script, and a call
  waits up to 60 s for one of the 100 connections of the pool), HTTP 401/403
  (`auth_rejected`, "VerifyWise rejected the agent key (revoked, expired or invalid)"), HTTP
  400/413/422 (`call_rejected`, "the gateway could not read the tool call (HTTP ...)"), an
  exception inside the SDK (`sdk_error`), arguments JSON can't represent exactly
  (`arguments_unsendable`, "arguments could not be sent to VerifyWise for checking"; nothing
  is ever converted, so the guardrails scan exactly what runs) and arguments that changed
  between the check and the run (`arguments_changed`; CrewAI can only record it, the tool has
  run). All logged at ERROR.
- `VW_APPROVAL_FAIL_MODE` applies only when the last poll clearly said "pending" or "expired", as in the
  script. `VW_APPROVAL_WAIT` has no upper bound here, since no hook timeout stops the SDK.
- Only `/v1/mcp/approvals/<same id>/status` is polled; requests never follow redirects.
- The result envelope (`{"output"|"error": ...}` + `"truncated": true`) is cut to 9216 bytes as
  the gateway measures it (`len(json.dumps(tool_response))`), under `MCP_RESULT_CAP_BYTES`, so
  the gateway never re-slices.
- `AsyncAgentControlClient` keeps one httpx pool per running event loop; middlewares without an
  explicit client share `_core.default_client()` / `default_async_client()`.

Spec:
`docs/superpowers/specs/2026-10-15-agent-control-python-sdk-design.md`.

## Log retention

Each organization can set its own period for Agent Control logs in **Settings → Data retention**. It defaults to the deployment value `MCP_AUDIT_RETENTION_DAYS`. See `docs/technical/domains/data-retention.md`.

## UI

No bespoke screens for governance: rules are authored in **Guardrails**, decisions made in
**Approvals**, and every call appears in **Activity** (the renamed Audit Log) — all under the
**Agent Control** sidebar group. Servers/Tools keep "MCP" in their labels (genuinely
MCP-protocol concepts).

**Invocation drawer** (PR #4103): Activity rows are clickable and open a right-side drawer
(`MCPInvocationDrawer.tsx`) showing the call's status, `tool_use_id`, agent key + session,
arguments, the captured result (or "no result captured"), the events timeline, and a raw-JSON
toggle. It reads `GET /ai-gateway/mcp/audit/logs/{id}`. A blocked or approval-gated call also
shows the rule that decided it.

**Export** (`GET /internal/mcp/audit/export?format=csv|json`, reachable as
`/ai-gateway/mcp/audit/export`; route in `routers/mcp_audit.py`, query
`iter_audit_log_export` in `crud/mcp_audit.py`). Admins and Auditors only
(`require_admin_or_auditor` in `utils/auth.py`, shared with Log integrity); other roles get 403
"Admin or Auditor access required", and Activity hides its Export button for them. Takes the
filters of `GET /mcp/audit/logs` (`agent_key_id`, `tool_name`, `result_status`, `start_date`,
`end_date`; one WHERE builder, `_audit_logs_where`, serves both, so the list and the export pick
the same rows). Activity sends its table's tool and status filters, not the stats period.
Rows come oldest first in batches of 1,000, keyset paged on `id` (each batch its own session),
streamed as `agent-control-audit-YYYY-MM-DD.csv|json`. Columns: `id, created_at, agent_key_id,
agent_key_name, server_id, tool_name, tool_use_id, result_status, result_summary,
matched_rule_name, is_error, latency_ms, session_id, arguments, seal_seq, seal_hash`. `arguments`
is the stored (masked) copy; tool results (`result_response`) are never exported. CSV: UTF-8 BOM,
every field quoted, CRLF, formula-looking text prefixed with `'` (`utils/csv_export.py`, same
rule as `Servers/utils/csv.utils.ts`), `arguments` as compact JSON text. JSON: one array,
`arguments` as a JSON value, timestamps ISO 8601. The first batch is read before the response
starts, so a failure there is an ordinary JSON error. A failure in a later batch is logged and raised
again (`_abort_on_error`), so the server drops the connection without the final chunk and the
client sees a broken download, never a clean but short file; the backend proxy's error handler
destroys a response that has already started instead of writing a status, and never gives the
export its empty-JSON fallback for a stopped gateway (`isGatewayDownload` in
`Servers/routes/aiGateway.route.ts`; it gets the 502). `start_date` / `end_date` (list and export)
take an ISO 8601 date or date-time and are parsed to timezone-aware datetimes (`_parse_when`;
no offset means UTC, a bare end date covers its whole day); anything else is 422. `seal_seq` / `seal_hash` name the seal
covering the row (the seal join looks only at seals overlapping the batch's id range), empty
until the row is sealed (24 hours). This is how an auditor takes a range out and checks it
against Log integrity: `seal_seq` / `seal_hash` are the `seq` / `seal_hash` of
`ai_gateway_log_seals`, the seals `POST /log-integrity/verify` recomputes, and the newest one is
the latest seal hash on the Log integrity card (AI Gateway settings, Guardrail settings tab).
Tests: `tests/test_mcp_audit_export.py` (CI).

**Agent activity drawer** (`AgentActivityDrawer.tsx`): the activity icon on an Agent keys row
opens one agent's last 30 days: tool calls (with last active), runs, denied, approvals,
errors, average latency, calls per tool, and recent calls with the rule that decided each.

## Run correlation

The two halves of an agent turn live in separate tables: the **model call** (the conversation
the agent had with the LLM) lands in `ai_gateway_spend_logs`; the **tool call** (the action it
took) lands in `ai_gateway_mcp_audit_logs`. Run correlation joins them into one reconstructable
**run** — what the agent said, then what it did.

**The key.** `agent_run_id` is the correlation key.

- The **native hook** reuses its existing `session_id` as the `agent_run_id`, set at insert in
  `log_tool_call`. No new identifier is minted.
- The **model proxy** reads a request header `x-vw-agent-run-id` (accepted aliases:
  `x-session-id`, `helicone-session-id`, `x-litellm-session-id`, `x-claude-code-session-id`;
  `utils/agent_run_id.py`) and
  persists it on the spend log.
- The **MCP proxy** reads the same headers on `tools/call` and falls back to `Mcp-Session-Id`.
  Only `agent_run_id` changes; `session_id` stays the MCP session.
- Ids over 128 characters (the width of `session_id`) or with control characters are stored as
  their SHA-256 (`storable_run_id`), since a row PostgreSQL refuses is a lost log entry. That
  covers `tool_use_id` too. The Python SDK does the same (`session.safe_run_id`), so both sides
  agree on the run. `get_run` finds a run by the id as sent, which includes rows written
  before with the whole id, and by its SHA-256, which does not: the list shows those rows as a run
  of their own. For tool names see *Tool name of a call*.

**Storage.** `agent_run_id` (nullable `TEXT`) is added to both `ai_gateway_spend_logs` and
`ai_gateway_mcp_audit_logs` in migration `a0008`. A reserved nullable `agent_run_path` column
is added alongside it: which agent made the call (see *Agent-to-agent calls*). Runs are ordered by
`created_at`.

**Conversation capture.** The proxy persists `request_messages` / `response_text` on
`ai_gateway_spend_logs`, gated by the org-level guardrail settings flags `log_request_body` /
`log_response_body` (both default `false`). Stored content is the **post-guardrails**
(scanned/masked) messages — never the raw request/response. When a flag is off, the column is
null and the UI shows "(body logging disabled)".

**Endpoints.**

- `GET /internal/mcp/runs` — lists runs, one row per run with model/tool counts, denied count,
  total tokens and cost.
- `GET /internal/mcp/runs/{run_id}` — the run detail: model and tool entries interleaved,
  ordered by `created_at`.

Both are reachable through the Express proxy under `/ai-gateway/mcp/runs`.

**Graceful degradation.** A call with no run id — a plain OpenAI client, or an un-instrumented
agent — is still logged and still enforced exactly as before. It simply won't appear inside a
correlated run. Zero regression.

**UI.** A **Runs** page in Agent Control lists runs; clicking one opens a detail drawer that
shows the conversation and the tool calls interleaved.

### Agent-to-agent calls

The log shows which agent made a call, and which agent it handed work to. This is logging only:
the client states both, so **no rule, limit or permission may read them** (`utils/agent_path.py`).

- `agent_run_path` holds the agents from the first to the one that made the call,
  `planner/Explore:a4d2c8`: a name, then `:` and an id when there is one. `%`, `/` and `:` in a name
  are percent-encoded. A name is cut at 100 characters and a path at 16 agents (the first, `...`, the
  last 14). Null means the client did not say, which is also how the main agent of Claude Code looks.
- `metadata.called_agent` marks a call that hands work to an agent, with that agent's name.

| Source | Path | Called agent |
|---|---|---|
| `vw-tool-hook.sh` | `agent_type` and `agent_id` of the hook input: one step, the parent is not known | `subagent_type` of the `Agent` / `Task` tool |
| Python SDK | `vw_agent("name")`, which nests | `@governed(calls_agent="name")`, which also opens a `vw_agent` block |
| Other hook clients | `agent_path` in the body of `/v1/mcp/hook` | `called_agent` in the same body |
| `/v1` model calls and `/v1/mcp` | header `x-vw-agent-path`, never forwarded; without it the `x-claude-code-agent-type` and `x-claude-code-agent-id` that Claude Code sends to a gateway | not supported |

A field that cannot be read is left out; it never denies the call. `subagent_type` is read from the masked arguments, and left
out when those could not be masked. Names that the client states are stored as sent, like the tool name and
the session id. The message and the answer are the
arguments and the result of the call, so guardrails, masking, size limits and access are those of any
tool call. A sub-agent that works in the background gets the event `started` instead of `completed`,
since its answer never reaches the hook. The run detail returns `agent_path`, `called_agent` and, for
such a call, `answer`.

An agent's answer is stored without the `prompt` that Claude Code repeats in it. When it is over the size
limit, the start of its text is stored in place of cut JSON, and the run detail returns `answer_cut`. A path
over 20,000 characters is cut in its middle before it is read.

The Agent2Agent (A2A) protocol is not proxied, and there are no rules about which agent may call which.

## Per-agent rules and decision provenance

**Scope.** A guardrail or `require_approval` rule has `agent_scope` (`'all'` | `'selected'`,
default `'all'`, migration `a0010`) and `applies_to_agent_keys INTEGER[]` (`a0009`). Every rule
query (`load_input_rules` / `scan_tool_input`, `check_require_approval`, `mask_result_text`) matches
`agent_scope = 'all' OR :agent_key_id = ANY(applies_to_agent_keys)`, and each takes
`agent_key_id` as a required keyword argument so no path (hook or MCP proxy) can skip it.

- A `'selected'` rule with no keys left applies to **no** agent. It never widens to every agent;
  that is why the scope is an explicit column rather than "empty list means everyone".
- Revoking a key removes it from every rule's list in the same transaction (revoked keys can't
  be reactivated, and only revoked keys can be deleted). The revoke dialog says so.
- Create/update (`routers/mcp_guardrails.py`, `_resolved_agent_scope`) take both fields
  together: ids must be active keys of the org, `'selected'` needs at least one, `'all'` takes
  none, and keys sent without a scope mean `'selected'`. A PATCH that only toggles `is_active`
  leaves the scope alone.
- The Guardrails page offers "All agents / Selected agents", lists only active keys, and treats
  ids that are no longer active keys as gone (a rule with none left shows "No agents").
- When several prompt-injection rules apply, a `block` rule wins over a `mask` one.

**Provenance.** `ai_gateway_mcp_audit_logs.matched_rule_id` / `matched_rule_name` (`a0009`)
record the rule behind a block or approval. `blocking_rule()` picks the first blocking detection
(on the hook, a mask hit counts, since the hook escalates it to a deny), and `block_reason`
describes that same detection. On the proxy, a call blocked because its arguments could not be
fully masked records the mask rule whose match was left (see *Mask rules* under the proxy
protocol).

**PII rules without an entities config.** For an Agent Control (MCP) guardrail rule, a match of
an entity the rule's `config.entities` does not list (every entity, when there is no entities
config) takes the rule's own action; an entity's own `block` / `mask` still overrides it. Before,
such matches were always masked, so a Block PII rule without entities masked instead of
blocking. `_text_scan_rules` sets `"unlisted_entity_action": "rule"` on the MCP rules it passes
to `_scan_pii`; LLM gateway rules (chat completions) do not set it and keep masking unlisted
entities, unchanged.

**Malformed calls** (`malformed_call`, `utils/pg_text.py`) are refused before the rules, the
approval and the tool, because an approver would see something else than the tool gets:

- the tool name holds a NUL or half of a surrogate pair (PostgreSQL stores neither, and without
  the character it could be another name). The audit row has the converted name (see *Tool name of
  a call* below);
- an argument name, at any depth, holds such a character. The answer and the row say how many
  names, not which, and the row has no arguments;
- an argument, at any depth, is `NaN`, `Infinity` or a number too large for 64 bit readers
  (`1e999`): it would be shown as null. The row has no arguments;
- on the hook, the call cannot be read at all: nested deeper than the JSON parser goes (about
  10,000 levels), a number of more than 4,300 digits, or a body that is empty, not JSON, not
  UTF-8 or no object. The row's tool is `unknown`;
- on the hook, a field has the wrong type: no `tool_name` or an empty one, `arguments` that are
  no object, a `session_id` or `tool_use_id` that is no string. The reason names the field, never
  its content. The row keeps the fields that are right; the tool is `unknown` when its name is not.

The hook answers `deny` (HTTP 200) and the proxy -32003, both audited as `blocked`. A monitor-only
key records `would_block` and the call goes on, except on the proxy for a malformed tool name,
which no tool can have, and for `NaN`, `Infinity` or `1e999`, which cannot be sent on: that call
ends as -32602 "Invalid params" with an `error` row. The hook answers no 400 for a call; a missing
or bad agent key is a 401 before the body is read, and `/v1/mcp/hook/result` still answers 400,
since its tool has already run. The hook takes half a surrogate pair from the body itself:
`InvalidUnicodeMiddleware`, whose 400 would let adapters run the command, leaves its path out. On
`/v1/mcp` it lets only a call with one in the tool name through, to be audited; one elsewhere gets
the JSON-RPC parse error.

**Tool name of a call** (`shown_tool_name`, `utils/agent_run_id.py`). A name that is over 255
characters, holds such a character or already looks converted becomes its first 180 characters,
`... (` and the SHA-256 of the whole name. The hook and the proxy convert it once, when the call
comes in, and the approval, the audit row, the notification and every message use the result: two
different names never share an approval. Nothing converts it again, because that would give another
name. `applies_to_tools` and `blocked_tools` match the name as sent and as shown;
`allowed_tools` do not take a sent name that looks converted. The log's `tool_name` filter finds
both. The proxy forwards the registered name.

**NUL and half a surrogate pair in a value.** The rules check the text as sent and as stored
(`scanned_forms`, `_detect_in_both`); a match in either counts, and a masked value goes on to
the tool as it is stored. The approval request shows the character as `<U+0000>` or `<U+D83D>`,
also next to a masked value (`CallMasking.arguments_to_review`), and its hash is of the original
arguments. In a tool result, names that become the same one are numbered (`distinct_names`).

**Stored arguments on the hook.** The hook never forwards a call, but its audit rows and approval
requests store the arguments masked with the same `CallMasking` as the proxy (null when they
cannot be fully masked). When a `require_approval` rule matches and the arguments cannot be fully
masked, no approval request is created: the hook answers `deny` with the reason
(`UNREVIEWABLE_REASON`, `TOO_LARGE_REASON` or `UNCHECKED_REASON`) and audits `blocked`.

**Per-agent activity.** `GET /internal/mcp/audit/agent/{agent_key_id}?days=30` (1 to 365,
reachable as `/ai-gateway/mcp/audit/agent/{id}`) returns `summary`, `by_tool` and the 50 most
recent calls. "Denied" excludes circuit-breaker outages, which the proxy logs as `blocked` with
a fixed summary (`CIRCUIT_BREAKER_SUMMARY`).

## Monitor-only mode (per agent key)

An Admin can set an agent key's `enforcement_mode` to `'monitor'` (default `'enforce'`, the
behaviour described everywhere else in this doc). A monitor key is evaluated against the same
policies as an enforce key on the same path, but its calls are never blocked or paused: they go
through, and the audit row records what would have happened. It lets an organization roll out
rules against real agent traffic before enforcing them.

What is evaluated depends on the path, exactly as in enforce mode:

| Path | Evaluated |
|---|---|
| Native hook (`/v1/mcp/hook`) | the key's `allowed_tools` / `blocked_tools` **only when** `apply_tool_lists_to_hook` is on, then guardrail rules (block, and mask escalated to deny) and `require_approval` rules |
| MCP proxy (`tools/call`) | the key's `allowed_tools` / `blocked_tools`, its `allowed_server_ids`, the tool's `requires_approval` flag, and guardrail rules |

**Data model** (migration `a0014`, on `ai_gateway_mcp_agent_keys`):

| Column | Type | Notes |
|---|---|---|
| `enforcement_mode` | `VARCHAR(20) NOT NULL DEFAULT 'enforce'` | CHECK `ai_gateway_mcp_agent_keys_enforcement_mode_check`: `'enforce'` or `'monitor'` |
| `enforcement_mode_changed_at` | `TIMESTAMPTZ NULL` | when the mode last changed |
| `enforcement_mode_changed_by` | `INTEGER NULL REFERENCES users(id) ON DELETE SET NULL` | VerifyWise user who changed it. Deleting that user clears the column instead of blocking the delete. Since `a0016`, `created_by` and every other gateway reference to `users` are `ON DELETE SET NULL` too. |

**API** (`routers/mcp_agent_keys.py`, Admin only): `enforcement_mode` is accepted on create and
PATCH; anything other than the two values is a 400. List, create and PATCH responses return all
three fields; the list also returns `enforcement_mode_changed_by_name` (a `LEFT JOIN users`, like
`created_by_name`), so the keys page needs no separate users request. The change stamp is set on
create only for a non-default mode, and on PATCH only when the stored value actually changes
(compared in the same `UPDATE`); a same-value PATCH keeps the previous stamp.
`authenticate_agent_key` reads `enforcement_mode`, so both entry paths see it; a missing value is
treated as `'enforce'`.

**Notification.** When a PATCH actually changes the mode (`update_agent_key` returns
`enforcement_mode_changed`, true only when that `UPDATE` stamped `enforcement_mode_changed_at`),
the router sends a config-change event with `action: "enforcement_mode_changed"`, `oldMode`,
`newMode` and the camelCase fields the backend's `notifyConfigChange`
(`Servers/services/aiGateway/aiGatewayNotifications.ts`) reads. Other admins get "Agent key mode
changed": *Agent key "x" switched to monitor only by Jane Doe.* A relative `actionUrl` is
prefixed with `frontendBaseUrl()` (`Servers/utils/frontendUrl.utils.ts`: `FRONTEND_URL`, else
`http://localhost:5173`) there. A PATCH that also changes other fields sends the generic
`updated` event as well; a same-value PATCH sends only `updated`.

**New audit statuses.** `would_block` (a guardrail block or mask hit on the hook; a guardrail
block or a tool-list violation on the proxy) and `would_need_approval` (a `require_approval` rule
on the hook, a tool flagged `requires_approval` on the proxy). When several apply, the row's
`result_status` is the most severe (`would_block` > `would_need_approval`, first of that kind)
and `matched_rule_id` / `matched_rule_name` name the rule behind it (null for a tool-list
violation or a tool-level approval flag). **Every** outcome is added to the row's `events` as an
entry of type `would_block` / `would_need_approval` with `detail`, `rule_id`, `rule_name`, `at`
(when that policy was evaluated, not when the row was written) and `source`:

| `source` | Produced by |
|---|---|
| `guardrail` | a guardrail rule (hook and proxy) |
| `approval_rule` | a `require_approval` rule (hook) |
| `tool_acl` | the key's allowed / blocked tool lists (proxy; hook when the key opted in) |
| `tool_requires_approval` | a tool flagged `requires_approval` (proxy) |

The invocation drawer reads `source` from the first event matching the row's status to explain a
row with no rule ("Would have been blocked by this key's tool list" only for `tool_acl`; "Would
have been blocked by a guardrail" / "Would have needed approval" when there is no rule and no
such source).

Hook rows have the usual `received` and `decided` (`allow`) events around the `would_*` entries.
Proxy rows have no `received` / `decided` events (the proxy audit never wrote events); a
monitored proxy row's `events` holds only the `would_*` entries. `result_summary` stays what an
unmonitored call would record (the upstream result text on the proxy, `Hook allow` on the hook),
so the would-outcome is only in the status, the matched rule and the events.
`update_tool_result` leaves `would_*` statuses as they are (it only flips `approval_required`).
The shared helpers are in `services/mcp_monitor.py`.

**Policy evaluation is shared.** On the hook, `evaluate_hook_policies(..., first_only=)` in
`routers/mcp_hook.py` runs the opted-in tool-list check, the guardrail scan and then the
`require_approval` match and returns the hits. Enforce mode passes `first_only=True` (a guardrail deny returns before the approval
check, then creates or reuses the approval request and notifies, as before); monitor mode passes
`first_only=False` and records every hit. The helper itself creates nothing and sends nothing.
On the proxy the checks are interleaved with the rate limit and the approval lookups, so each
check branches on the mode in place rather than through one helper.

**Native hook.** Response is `{"decision": "allow"}` when nothing matched, otherwise:

```json
{"decision": "allow",
 "monitored": {"would": "deny" | "approval_required", "reason": "...", "source": "guardrail",
               "rule": {"id": 11, "name": "No emails"} | null,
               "outcomes": [{"would": "...", "reason": "...", "source": "...", "rule": {...} | null}]}}
```

`scripts/vw-tool-hook.sh` ignores the extra field (allow exits 0).

**MCP proxy.** `tools/list` is not filtered by the key's `allowed_tools` / `blocked_tools`
or `allowed_server_ids`. `tools/call` evaluates
the tool lists, the server scope, the tool's `requires_approval` flag, the guardrail scan and the mask rules,
records them, then forwards the call with its original arguments (see *Mask rules* under the
proxy). The JSON-RPC result carries the same `monitored` object under
`result._meta["verifywise.ai/monitored"]` when something matched.

**Still enforced for a monitor key:** the per-key rate limit (both paths) and the circuit
breaker (proxy). On the hook the answer is always `rate_limited`, never the deny of `block_over_rate_limit`. They protect the gateway and upstream servers rather than express policy.
Anomaly detection is unchanged (warn-only). Enforce mode is unchanged, including the proxy
logging an ACL denial as `error`.

**Counts.** `would_*` rows never count as denied or as approvals. They are counted separately:
`GET /internal/mcp/audit/agent/{id}` returns `summary.would_block_count`,
`summary.would_need_approval_count`, and `by_tool[].would_block_count` /
`by_tool[].would_need_approval_count`; `GET /internal/mcp/runs` returns `would_block_count` and
`would_need_approval_count` per run. The Activity list's `result_status` filter accepts the new
values.

**UI.** Agent keys: a Mode select on create and a Change mode action per active key (switching
to monitor only asks for confirmation; the confirm button is disabled while the request runs), a
"Monitor only" chip and "Monitor only since <date> · by <name>". Activity: "Would block" / "Would
need approval" status chips and the same labels in the events timeline. Runs: "Would block" and
"Would need approval" columns. Agent activity drawer: a Would block card (would need approval in
its subtitle) and per-tool chips for both counts.

## MCP server registration and discovery

Servers are registered in the UI (Admin only; Editors submit them for approval, see *Tool roles, tool names, argument checks and server approval*) and stored in the gateway's MCP server table.
Registration is what feeds the proxy's tool catalog.

- **Auth config** (`auth_config`, migration `a0013`): `{}` for none, `{"token_enc"}` for bearer,
  `{"header", "key_enc"}` for API key (header defaults to `X-API-Key`). Secrets are AES-256-GCM
  encrypted via `utils/encryption.py`; `utils/mcp_credentials.py` handles encrypt, decrypt and the
  masked hint (shown to Admins only). A blank credential on edit keeps the stored one. Transport is
  Streamable HTTP; tools only (no resources or prompts).
- **OAuth and AWS IAM auth** (`auth_type` `oauth` / `aws_iam`, no migration; `auth_type` is
  `VARCHAR(20)`). Shapes: `oauth` is `{"client_id", "client_secret_enc", "token_url",
  "token_url_source": "manual"|"discovered", "scope"?, "resource"?, "auth_method":
  "client_secret_basic"|"client_secret_post"}`; `aws_iam` is `{"region", "access_key_id",
  "secret_access_key_enc", "resource"}` (resource defaults to `aws-mcp.amazonaws.com`).
  `services/mcp_token_service.py` gets the access token (OAuth client credentials, or boto3
  `signin.create_oauth2_token_with_iam` built only from the stored keys, never the default
  credential chain; no session tokens or AssumeRole) and sends it as a bearer token on discovery
  and `tools/call`. Tokens are cached per config until 60 s before expiry (`expires_in` missing
  means 3600; 60 s or less is used once, not cached) with one in-flight fetch per config.
  `services/mcp_oauth_discovery.py` backs `POST /mcp/servers/discover-oauth` (Admin): protected
  resource metadata (RFC 9728), then authorization server metadata (RFC 8414); the form fills the
  token URL from it and the Admin sees it before saving. Every outbound URL goes through
  `assert_safe_outbound_url`, and the request through `create_outbound_client`. A token failure raises `TokenError` (not a `ValueError`); the agent
  sees a generic -32603 "Internal error", the breaker is not charged, and the server's health and
  `last_discovery_error` are written only when the outcome changes. Messages never contain
  secrets. The authorization-code (Connect) flow is not built.
- **Outbound URL policy** (`utils/safe_outbound_url.py`, a port of `Servers/utils/safeOutboundUrl.ts`):
  http or https only, no embedded username or password, and cloud metadata (169.254.169.254) and
  `0.0.0.0` are refused. Private network addresses are allowed (on-prem).
- **Discovery** (`services/mcp_proxy_service.py`): `fetch_server_tools` (bounded, sends
  `notifications/initialized`, follows `nextCursor`, at most 20 pages), `store_discovered_tools`,
  `run_discovery`. It runs on create, on an edit that changes the URL, auth type or credentials,
  when a server is approved and when it is switched on, with a 10-second budget. The Discover
  tools button (Admin) reruns it with a 25-second budget. The upstream session is closed (DELETE)
  in the background afterwards. The regular check runs it every 10
  minutes (see *Tool definition checks*). The server is always saved even if discovery fails.
  Discovery never overwrites an approved description or input schema.
- **Health** is the result of the last discovery, the regular check included. Failures are stored
  in `last_discovery_error` and shown on hover over "Unhealthy". Unhealthy servers are not
  bypassed by the proxy.
- **Tool lifecycle:** tools a server no longer offers are deactivated on the next discovery, with
  a `tool_removed` log row;
  risk level and approval settings are kept and apply again if the tool returns.
- **Disabled servers:** proxy `tools/list` passes `active_servers_only=True`, so agents do not see
  tools of disabled servers (or of servers that are not approved), and calls to them are rejected. The admin MCP tools page still lists them (they are active tools of an inactive server). Tools deactivated by discovery are neither listed nor counted in `tool_count`.

## Tool definition checks

Migration `a0027`, spec `docs/superpowers/specs/2026-12-22-mcp-tool-definition-checks-design.md`.
User text: guide articles `ai-gateway/mcp-tools`, `mcp-servers` and `mcp-audit`. A tool an agent
calls through the gateway has a definition an Admin accepted (or one accepted at the upgrade).
The code is in `services/mcp_tool_definitions.py` (hash and state rules, no database),
`services/mcp_tool_review.py` (what a discovery means), `crud/mcp_tool_definitions.py` and
`services/mcp_tool_check.py` (regular check and notices).

### What is compared

Six fields: `name`, `title`, `description`, `inputSchema`, `outputSchema`, `annotations`. Icons,
`_meta` and the order of tools are ignored. The hash is SHA-256 over JSON with sorted keys, no
extra whitespace and non-ASCII characters as they are; a list of strings under a `required` key
is sorted first, and a missing field equals a null one. It is computed from what the server sent.
The stored copy leaves out NUL, has "?" for half of a surrogate pair (PostgreSQL holds neither) and
NaN or infinity with null. Changing the hash rules would mark every tool as changed.

Each distinct definition a tool has offered is a row in `ai_gateway_mcp_tool_definitions` with
the decision on it. The tool row points at the approved definition (`approved_definition_id`) and
the offered one (`offered_definition_id`); `description` and `input_schema` on the tool stay the
approved ones, and are empty for a tool never approved. Per tool the approved, the offered, every
rejected definition and the 20 newest others are kept (`prune_definitions`).

### States

| `review_state` | Meaning | Server on `hold` | Server on `alert` |
|---|---|---|---|
| `approved` | The server offers the approved definition | Runs | Runs |
| `changed` | It offers another definition nobody has decided on | Refused: "waiting for review" | Runs on the approved definition; refused like `hold` if a rejection came after the last approval |
| `new` | No definition was ever approved | Refused: "waiting for review" | Refused: "waiting for review" |
| `rejected` | It offers a definition an Admin rejected | Refused: "was rejected" | Refused: "was rejected" |

`ai_gateway_mcp_servers.on_tool_change` is `hold` (default, existing servers too) or `alert`.
A rejection belongs to the definition: if the server goes back to the approved one the tool runs
again, and the refused one is `rejected` the next time it is offered. It also sets
`hold_on_change`, which only the next approval clears, so after a rejection every change holds,
also on an `alert` server. A tool the server stops offering is deactivated; when it returns its
state follows from what it offers then. Risk level and approval flag are kept throughout.

An `approved` tool whose approved definition has `from_upgrade` is returned with
`accepted_at_upgrade` and shown as "Accepted at upgrade" (see below).

### Baseline and upgrade

The first discovery an Admin starts that finds at least one tool on a server without `baseline_at`
approves the tools as found, in that Admin's name. One that finds none only sets
`last_tool_check_at`. The regular check never sets a baseline and skips servers without one.

`a0027` accepts the tools a server already has: each gets one approved definition with no hash
and no `decided_by`, and servers with tools get `baseline_at`. The migration sets
`ai_gateway_mcp_tool_definitions.from_upgrade` on these rows; only an Admin's approval of that
definition clears it. A server with no tools gets no baseline and waits for an Admin's discovery. Only description and input schema were stored, so on
the first discovery after the upgrade a tool whose description and input schema match (empty
equals missing) has the hash and other fields filled in without a review or a log row. Otherwise
it is `changed`. A downgrade deactivates tools that are held or blocked before it drops the
columns.

### Regular check

The backend job `ai_gateway_mcp_tool_check` (`automationProducer.ts`, every 10 minutes) calls
`POST /internal/mcp/tool-check` (`require_internal_job`) and waits up to 300 s. The gateway checks
every server that is active, approved and has a baseline, in all organizations, longest untried
first (`last_tool_check_attempt_at`), 5 at a time with 25 s each, and starts none after 220 s.
Servers left over are first in the next run. One run at a time: a PostgreSQL session advisory lock
on a dedicated connection, so a transaction-mode pooler between the gateway and PostgreSQL breaks
it; a second run answers `busy`. Hosts `example.com`, `example.org`, `example.net`, their
subdomains, `.example` and `.invalid` are skipped (`is_example_host`; the demo servers).

Saving one server's tools, the wait for the lock included, may take 30 s in this check
(`CHECK_STORE_SECONDS`); after that the transaction is rolled back and the server counts as failed.
Recording the attempt before it may take 5 s (`CHECK_START_SECONDS`). Recording the outcome and the notice have 10 s more (`CHECK_RECORD_SECONDS`), so a run ends after
290 s at most.

A discovery an Admin starts has 28 s in all (`ADMIN_RUN_SECONDS`), as Express stops waiting after
30 s: 25 s (Discover tools) or 10 s (create, edit, approve) to read the tools, and what is left, at
least 3 s, to save them. After that nothing is stored and the error is "Saving the discovered tools
took too long. Try again." Recording the outcome and the notice have 1 s more.

Every discovery refuses a list above these limits (constants in `services/mcp_tool_definitions.py`):

| Limit | Value |
|---|---|
| `MAX_TOOL_LIST_BYTES` | 5 MB for all `tools/list` replies of one discovery, JSON or event stream, both as received and unpacked |
| `MAX_TOOLS_PER_SERVER` | 1000 tools |
| `MAX_DEFINITION_BYTES` | 256 KB for the canonical form of one definition |
| `MAX_TOOL_NAME_LENGTH` | 255 characters; a tool without a name is refused too |
| `MAX_TOOL_PAGES` (`services/mcp_proxy_service.py`) | at most 20 pages |

Discovery asks for uncompressed replies. gzip and deflate are still accepted and unpacked only up
to the limit; any other compression is refused. Replies are read as UTF-8 whatever charset the
server declares, and one that is not valid UTF-8 is refused.

A reply without a tool list is a failed discovery, not an empty list. A valid empty list while the
server has active tools fails the regular check ("The server listed no tools; run Discover tools to
confirm"); in a discovery an Admin starts it is accepted and the tools are deactivated.

A failed discovery stores nothing, leaves tool states alone and marks the server unhealthy.
`last_tool_check_at` is the last success. The store step locks the server row and discards the result if URL, auth
settings or approval changed since the fetch.

### Calls and lists

- `tools/list` leaves out every tool the key could not run because of its state.
- `tools/call` checks the state after the access check and before rate limits, argument checks and
  approval requests. An enforce key gets JSON-RPC `-32003` `Tool not available: its definition is
  waiting for review` or `... was rejected`; the audit row is `blocked` with summary
  `Tool definition: new|changed|rejected`. Arguments are checked against the approved schema.
- **Name lookup.** A held or blocked tool that was approved before keeps its exposed name, so a
  call by `<slug>-<tool>` is refused and never goes to another server's tool. For a bare name,
  tools the key could run come first. A tool never approved owns no name.
- **Monitor-only keys** see and call a held or blocked tool that has an approved definition, on
  that definition; the row records `would_block` with source `tool_definition` where an enforce
  key would have been refused. A tool never approved is refused for these keys too.
- Approving a definition ends the pending and approved-but-unexpired approval requests for calls
  to that tool (`end_open_requests`). If that happens while a call is being checked, no request is
  stored for the call and it is refused like a call to a held tool (`DefinitionChanged`).
  `GET /v1/mcp/approvals/{id}/status` then reports `expired`, as for every pending or approved
  request after its `expires_at`.
- The native hook (`POST /v1/mcp/hook`) does not check definitions.

### Review API

Under `/api/ai-gateway` through the proxy. Of the routes below, writes are Admin only, except
`POST /mcp/servers/submissions`, which Editors may call too.

| Route | Purpose |
|---|---|
| `GET /mcp/tools`, `GET /mcp/tools/server/{id}` | Add `review_state`, `available`, `needs_review`, `accepted_at_upgrade`, `offered_hash`; Admins also get `approved_definition` and `offered_definition` |
| `POST /mcp/tools/{id}/approve-definition` | Body `offered_hash`, optional `risk_level`, `requires_approval` |
| `POST /mcp/tools/{id}/reject-definition` | Body `offered_hash`; also stops a changed tool running on an `alert` server |
| `POST /mcp/servers/{id}/approve-definitions` | Body `tools: [{tool_id, offered_hash}]`, all or nothing |
| `POST /mcp/servers`, `PATCH /mcp/servers/{id}` | Accept `on_tool_change`; a submission (`POST /mcp/servers/submissions`) ignores it |
| `GET /mcp/servers` | Each server has `on_tool_change`, `baseline_at`, `last_tool_check_at`, `tools_to_review` (new and changed, not rejected) |
| `POST /mcp/servers/{id}/discover` | Returns `changes` (`added`, `removed`, `changed`, `unchanged`) and `review` |

A decision answers 409, with `tools` naming them, when the offered definition is no longer the
reviewed one, the server stopped offering the tool, or there is nothing to decide. Definition text
comes from outside: the client renders it as plain text and shows hidden characters as codes.

### Log rows

Written to `ai_gateway_mcp_audit_logs` in the same transaction as the state, sealed like other
rows, with no agent key and no arguments.

| `result_status` | Written when |
|---|---|
| `tool_new` | A tool never approved is first seen, or offers another definition |
| `tool_changed` | A tool offers a definition other than the approved one, a rejected one included |
| `tool_restored` | The approved definition is offered again |
| `tool_approved` | An Admin approved, or a baseline ("First approval by ...", one row per tool) |
| `tool_rejected` | An Admin rejected |
| `tool_removed` | The server stopped listing an active tool, which is deactivated. No notice is sent |

A discovery writes at most one row per tool in 24 hours for each state the tool comes into and for
its removal (`claim_log_row`; the times are in `ai_gateway_mcp_tools.logged_at`). The first time in
a state is always logged. A server that changes a tool at every check therefore does not fill the
log: state, offered definition and hold are still updated, only the row is left out. When the 24
hours are over, the next check writes one row for the state the tool is in then, so the log does not
end on an older state (`note_skipped_log_row`). A removal row that was left out is not made up for: a
tool that is dropped, comes back and is dropped again within 24 hours has one removal row. An Admin's
decision clears the times.

What the summary carries (`log_entry` and `decision_log_entry` in `services/mcp_tool_review.py`;
hashes are cut to 12 characters):

| Status | Summary |
|---|---|
| `tool_changed` | `Definition changed: <tool>: <fields> (<approved> -> <offered>)`, then `held`, `running on the approved definition` or `rejected before`. The approved hash is `none` when there is no approved hash (a tool never approved, or accepted at the upgrade); `no visible difference` stands for fields when the stored copies are alike |
| `tool_new` | `New tool offered: <tool> (<hash>)` |
| `tool_approved`, baseline | `First approval by <name>: <tool> (<hash>)` |
| `tool_approved`, decision | `Definition approved by <name>: <tool> (<hash>)` |
| `tool_rejected` | `Definition rejected by <name>: <tool> (<hash>)` |
| `tool_restored` | `Approved definition is back: <tool>`, no hash |
| `tool_removed` | `Tool no longer offered by <server>: <tool>`, no hash |

The CSV and JSON export leaves out `metadata`, which holds the full hashes (and, for checks, the
changed field names). Neither holds definition text. These rows are not
tool calls: `NON_CALL_STATUSES` (`crud/mcp_audit.py`) keeps them out of totals and activity
counts. The SIEM export sends `tool_new`, `tool_changed`, `tool_rejected` and `tool_removed` as
`WARNING`. The client shows hidden characters in these summaries as codes, as tool and server names
are in them.

### Notices

After any discovery, the organization's Admins, except the one who started it, get one in-app
notice and one email per server naming up to 10 new or changed tools and whether they are held
(`announce` in `services/mcp_tool_check.py`; `tool_definitions_changed` on the backend). A
definition is announced once, and again only after the tool has been approved since. After a
notice, further ones about the server wait 24 hours, unless an Admin's decision leaves none of
its active tools `new` or `changed`. A discovery an Admin starts does not start the quiet period:
its notice leaves that Admin out and may reach nobody, so it must not silence the regular check.
What waited is sent by a later discovery. Approvals and
rejections are in-app config notices (one for Approve all); switching `on_tool_change` also
emails.

### Limits

- A server that behaves differently behind an unchanged definition is not detected.
- A change is seen at the next check (up to about 10 minutes; longer when the server cannot be
  reached or a run has more servers than it can finish), not when it happens. Until then agents
  still get the approved text, and calls go to the server as it is now.
- Only tools called through the gateway are covered. MCP servers connected directly to a client,
  and native tools reported by the hook, are not.
- The review screen parses the values, so it cannot show a difference such as `1` and `1.0`; it
  says so and opens the raw schema, but the raw view prints the parsed values too and looks the
  same on both sides.
- Hosts under the example domains are skipped by the regular check.
- A server above the size limits in *Regular check* cannot be used until it lists less: its
  discovery fails and its tools stay as they were.
- `title`, `annotations` and `outputSchema` are compared and shown to Admins, not passed to agents.

## MCP proxy protocol (`POST /v1/mcp`, `routers/mcp_proxy.py`)

What off-the-shelf clients (Claude custom connectors, `mcp-remote` in Claude Desktop, the MCP
SDKs) depend on. Client setup for users is in the guide (`ai-gateway/mcp-agent-keys.ts`,
"Connect an MCP client").

- **Methods:** `initialize`, `ping`, `tools/list`, `tools/call`. A message without an `id`
  (notifications) or a client response gets 202 with no body. A batch (JSON array) is -32600.
  `GET /v1/mcp` (keep-alive SSE) needs the agent key like POST.
- **Sessions and Redis:** `initialize` returns `Mcp-Session-Id`; the session maps to cached
  backend session ids in Redis (`services/mcp_session.py`). Sessions, the breaker and anomaly
  detection fail open, so a lost Redis degrades them but never fails a client. The per-key rate
  limit fails closed unless `RATE_LIMIT_FAIL_MODE=open`: a call to a key with an RPM limit gets
  HTTP 503 (`Retry-After: 10`) while Redis is down (on the hook: `deny`, see above). `utils/redis.py` keeps an outage cheap: 2 s connect and 5 s socket
  timeouts, and after a failed connect Redis is marked down for 10 s, during which `get_redis()`
  raises `RedisUnavailableError` at once (callers log it via `log_fail_open` or `log_fail_closed`, which stay quiet
  while marked down; the down and up transitions are logged once each). The gateway needs `REDIS_URL`; Docker Compose sets it since the
  `initialize` 500 on Compose installs, where it had fallen back to `localhost`.
- **Upstream replies:** `_parse_response` reads JSON or SSE. In SSE the response is the first
  message answering the request id, so log or progress notifications sent before it are skipped
  (the old parser returned the first `data:` line, which made the result empty). Multi-line data
  and `data:` without a space are handled.
- **Backend sessions:** each forwarded call gets a process-unique JSON-RPC id (parallel calls of
  one client share the cached backend session, and the reply is matched by id). A session opened
  for a call is cached at once through `on_new_session`, even if the call then fails; "" marks a
  stateless upstream. Without a client session id nobody reuses it, so it is closed with DELETE.
- **Stale backend session:** a 404 or 400 to `tools/call` on a cached session that is not a
  JSON-RPC response to the call (no body, or an error with a null or other id, e.g. "Session not
  found", "Server not initialized") means the upstream forgot the session and did not run the
  call; the gateway opens a new session and sends the call once more. A reply that answers the
  call's own id is never retried, whatever its status: the tool ran, and a resend would run it twice.
- **Errors to the agent:** an upstream JSON-RPC error (`UpstreamToolError`) keeps its code and
  message, except the gateway's own codes (-32001, -32003, -32004) which become -32603. The message
  is masked with `_request_secrets` (auth header values, URL user, password, query values and
  secret-looking path segments, raw and percent-encoded; auth tokens and the URL password at any
  length). An unreadable reply's text is masked the same way before it is audited. A 4xx carries the tool's error only when
  it is 400/422 or answers the call's id; other 4xx replies count as upstream failures. HTTP,
  timeout, connection and unreadable-reply failures are -32603 "Upstream MCP server error: …"
  with the secret-free reason from `describe_discovery_error`; they count against the breaker.
  The audit row records the same reason and the error type, never `str(e)` of an httpx error
  (it carries the request URL, which may hold a credential).
- **Mask rules:** the proxy forwards the call, so a mask match is applied, not escalated to a
  deny as on the hook. Per call, `CallMasking` (`mcp_guardrail_service.py`, shared with the hook)
  loads the rule set once (`load_input_rules` → `InputRules`) and masks the arguments once, on
  first use; the input scan (`scan_tool_input(..., input_rules=)`), the forwarded arguments and
  every stored copy use that one rule set and result (`MaskOutcome`).
  - **What masks.** `mask_tool_arguments(arguments, input_rules)` uses only the rules that can
    mask (`InputRules.mask_rules`: `action = 'mask'`, or a PII rule with an entity set to
    `mask`); block-only rules stay with `scan_tool_input` and its `*_on_error` settings. With no
    such rule it returns the arguments unchanged without a scan. It runs whenever such a rule
    applies to the call, not only when the input scan (first `REDOS_SCAN_CAP` characters) saw a
    match.
  - **How (`_MaskWalk`, one pass, on the scan thread).** Each string value is masked on its own
    (`detect_text(strict=True)` plus, for a `mask` prompt-injection rule, the injection phrases;
    `apply_mask_with_spans` records the exact spans of the placeholders it writes) and, when
    changed, re-checked; a match inside a recorded placeholder span is exempt, nothing else is.
    The whole string is scanned, regexes included (no `REDOS_SCAN_CAP` window). There is no
    check across values: a rule that only matches across two values (the input scan joins
    top-level strings with newlines) does not stop the call. `masked_by` records the first rule
    that replaced something.
  - **Object keys.** Every key at any depth is checked against the mask rules. A key cannot be
    masked without breaking the tool call, so a match raises `ArgumentNameMatch` (status
    `key_match`) and the call is refused with `KEY_MATCH_REASON` ("an argument name matches a
    mask rule") followed by the rule's name. The native hook does not check names for its
    decision (its scan reads only each native tool's content fields, and Bash or Write names
    are fixed); its stored copy is null when a name matches.
  - **Numbers.** A number cannot be masked without changing its type, so a mask match in a
    number at any depth is a leftover and refuses the call on the proxy. The input scan (both
    paths) does not read top-level numbers, as before; the hook's decision does not scan them
    (a Bash `timeout` is not scanned), and its stored copy is null when one matches.
  - **Bounds.** Because each string is masked and re-checked whole on the shared scan thread, the
    work is capped: arguments whose JSON is longer than `MCP_MASK_MAX_CHARS` (env, default
    200,000) or with more than `MCP_MASK_MAX_LEAVES` (env, default 1,000) strings and numbers
    raise `MaskLimitExceeded`. User-written regexes still have no timeout; the length cap is the
    only bound on them, as elsewhere.
  - **Refusals (enforce keys).** Arguments that cannot be fully masked are never forwarded or
    stored. The call gets `-32003` and an audit row `blocked` with `arguments` null and the
    reason as summary: `INCOMPLETE_MASK_REASON` with the rule whose match is left;
    `KEY_MATCH_REASON` with the rule a key matches; `TOO_LARGE_REASON` ("arguments too large to
    check against mask rules"); `UNCHECKED_REASON` ("a mask rule could not be checked") when a
    mask rule could not be checked (strict scans raise `GuardrailScanError` whatever
    `pii_on_error` / `content_filter_on_error` say: Presidio unavailable or raising, an invalid
    pattern, a regex error) or the rules could not be loaded. The audit summary adds "(PII
    scanner unavailable)" when Presidio is not available (the agent's message does not).
  - **Monitor-only keys** are never altered or blocked: the call is forwarded with its original
    arguments. `MaskOutcome.monitor_problem()` names what an enforce key would have met, recorded
    as one `would_block` outcome (source `guardrail`): any of the refusal reasons above, or
    `WOULD_MASK_REASON` with `masked_by` when the arguments would have been masked. Nothing is
    recorded when nothing matches. The audit row still stores the masked copy, or null when it
    cannot be masked. On the native hook (which never forwards) a mask match is already a
    would-deny through the scan; `_monitor_hook` adds a `would_block` with `UNREVIEWABLE_REASON`
    (or the other refusal reasons) when a require_approval rule matches and the arguments cannot
    be masked for review, the only case where an enforce key's hook call is denied for that.
  - **Zero-length matches** are kept for every "does it match" check (require_approval rules,
    block rules, so a lookahead-only pattern such as `^(?=.*\bprod\b)(?=.*\bdelete\b)` still
    matches) and ignored by masking (`apply_mask_with_spans` and the re-check), which has nothing
    to replace in them.
  - **Startup.** `app.py` logs one warning when active PII rules (MCP or LLM) exist but Presidio
    or its spaCy model is not installed.
- **Stored arguments:** every audit row (ACL denial, scan exception, block, approval, upstream
  error, success) stores `CallMasking.stored_arguments()`: the masked arguments, or null when
  they could not be fully masked or were too large to check.
- **Approval requests:** on a tool flagged `requires_approval` the approval runs before the
  guardrails. A new approval request and its `approval_required` audit row store the masked copy.
  When the arguments cannot be fully masked, no approval request is created: the call is refused
  as above, with `UNREVIEWABLE_REASON` ("arguments could not be masked for review") for a match
  left, so an approver never approves arguments they cannot see. `arguments_hash` stays on the
  original arguments, so the approved re-call matches, and is then scanned and masked before
  forwarding like any call.
- **Audit row timing.** The row of a forwarded call (masked arguments, status, latency) is
  written before the reply. Only its summary is filled in after the reply
  (`update_tool_call_summary`, from a `BackgroundTask`, shielded from cancellation, failures
  logged; `log_tool_call` returns the row id): the first `RESULT_SUMMARY_MASK_CHARS` (2000)
  characters of the result text masked with `mask_result_text`, then cut to
  `RESULT_SUMMARY_CHARS` (500) at the last whitespace or placeholder end (`clean_cut`), so no
  part of a value is kept. When masking fails the summary is null, or "Not stored: PII scanner
  unavailable" when Presidio is not available. Error summaries (upstream tool errors, unreadable
  replies, invalid params, unexpected errors) are masked and cut the same way before the row is
  written. The agent gets the upstream result and error unchanged.
- **Tool-reported failures:** a result with `isError: true` is audited as `error` with
  `is_error = true` (a monitor-only key keeps its would_* status and sets `is_error`). The
  upstream is healthy, so the breaker still records a success.

## Tool roles, tool names, argument checks and server approval

Added together (migration `a0023`, spec `docs/superpowers/specs/2026-12-16-mcp-tool-roles-design.md`).
User text: guide article `ai-gateway/mcp-tool-roles`.

- **Tool roles** (`crud/mcp_tool_roles.py`, `routers/mcp_tool_roles.py` at `/mcp/tool-roles`;
  tables `ai_gateway_mcp_tool_roles` and `ai_gateway_mcp_agent_key_roles`, both with
  `organization_id`). A role is `name` (unique per organization), `max_risk_level`
  (`low|medium|high|critical`), `allowed_server_ids` (empty = every server) and `allowed_tools`
  (empty = every tool on those servers). Roles are for agent keys, not people: a call carries
  only the agent key, so there is no per-user check. Everyone signed in can read roles; create,
  edit and delete are Admin only. Deleting a role removes it from its keys and answers with the
  keys that lost it. Role events go through `notify_config_change`; a change to a key's roles is
  named in the key's notification.
- **One access check** (`services/mcp_tool_access.py`, `tool_access_denial`), used by both
  `tools/list` and `tools/call`, so a listed tool is a callable tool. Order: the key's
  `blocked_tools` (blocked always wins), its `allowed_tools`, its `allowed_server_ids` (source
  `tool_acl`), then the roles (source `tool_role`). With no roles there is no ceiling. Any one
  role grants: its servers include the tool's server, its tool entries match, and the tool's risk
  level is at or below its `max_risk_level`. The key's lists can only narrow what roles grant.
  A stored `risk_level` outside the four levels counts as `critical`; a role with an unknown
  ceiling grants nothing. Above the ceiling is blocked, never sent for approval; a tool flagged
  `requires_approval` goes to approval after the role grants it. The hook path
  (`routers/mcp_hook.py`) is unchanged.
- **Refusals.** An enforce key's refusal is JSON-RPC `-32003` `Tool not allowed: <reason>` (this
  now covers the key's own lists too) and an audit row `blocked`. When the tool was resolved from
  its bare name (the agent did not send the prefixed one), the message is `Tool not allowed:
  <requested name>` with no reason, since the reason names the server's slug; the audit row keeps
  the reason. A monitor key sees every tool,
  the call goes through, and a `would_block` outcome is recorded with source `tool_role` or
  `tool_acl`.
- **Tool names** (`services/mcp_tool_names.py`, `resolve_tool` in `services/mcp_proxy_service.py`).
  `tools/list` returns `<server slug>-<tool>` (separator `-`). A prefixed name over 64 characters
  becomes `<first 55 characters>_<first 8 hex of sha256(full name)>`. `tools/call` resolves an
  exposed name first (on a collision the longer slug wins, as in the list), then a bare name: it
  is accepted when exactly one reachable server has the tool, refused with the prefixed names to
  choose from when several do (`AmbiguousToolName`), and not found otherwise (the agent gets
  `-32602` "Invalid params"; the audit row says `Tool not found: <name>`).
  When only one server carries a bare name but the key cannot reach it, the call resolves and the
  access check refuses with its reason; several unreachable carriers answer "not found", so
  slugs are not disclosed. Audit rows, approvals, rate-limit keys, guardrail scans and the call
  to the upstream use the bare name plus `server_id`. Key and role entries may be bare or
  `<slug>-<tool>`, always the full name: the shortened form of a long name does not match in a
  list. An entry ending in `*` also matches prefixed names, so `search-*` matches every tool on a
  server whose slug is `search`; check lists after adding or renaming servers. Discovered tools
  start at risk `low` (column default), so a role with no server list reaches a newly approved
  server's low-risk tools. Client-side permission lists (Claude Code `mcp__verifywise__<tool>`) must use
  the prefixed name.
- **Argument checks** (`services/mcp_argument_schema.py`, `services/mcp_argument_worker.py` on the shared
  `services/worker_pool.py`). Every
  proxied `tools/call` is checked against the tool's stored `input_schema` after the access check
  and before approval, guardrails and the upstream call, on the original (unmasked) arguments.
  A failure is `-32602` `Invalid arguments: <path>: <what failed>`, audit status `blocked`; on
  a monitor key a `would_block` outcome with source `schema`. The message is built from the schema
  side only and never contains argument values; the stored summary (audit row and `would_block`
  reason) is masked like an error text, since the path can carry property names the agent chose.
  A missing or null `arguments` is checked and forwarded as `{}`. Checks run in worker processes
  with a hard 2 s limit each. These refuse the call: arguments over 1 MiB, nesting deeper than 64 levels, a check
  that times out (also a regex that exceeds its own budget), recursion too deep, and no free
  worker within 10 s (logged as an error, at most once a minute). After a check for a tool times
  out, that tool's calls are refused at once with "timed out" for 30 s (`COOLDOWN_SECONDS`)
  without taking a worker. The pool is shared by every organization: one organization holds at
  most pool size - 1 workers at a time (a per-organization semaphore; its waiting counts toward
  the same 10 s), so other organizations still get one. With one worker no fairness is possible,
  so run at least two. "Unavailable" is a gateway problem, not bad input: an enforce key gets
  `-32603` "Argument check unavailable, try again later" and an audit row `error` with summary
  `Schema: $: argument check unavailable` (monitor keys record `would_block` as for other schema
  failures). Every other check failure, "timed out" included, stays `-32602`. A missing, empty or invalid
  schema, a pattern that cannot be compiled and a reference that cannot be resolved offline are
  not checked; a warning is logged once per tool. Remote `$ref`s are never fetched. The number of
  worker processes per gateway process is `MCP_ARGUMENT_CHECK_WORKERS` (default 2; a value that is
  not a whole number of at least 1 falls back to 2). Each worker uses about 25 MB of memory.
- **Server approval** (`routers/mcp_servers.py`, `approval_status` `active|pending_review|rejected`,
  plus `submitted_by`, `submitted_at`, `reviewed_by`, `reviewed_at`, `review_notes`). Existing
  servers are `active`; an Admin's `POST /mcp/servers` is `active` at once. An Admin or Editor
  submits with `POST /mcp/servers/submissions` (stored `pending_review`; not discovered, listed or
  callable). Admins approve (`POST /{id}/approve`, then discovery runs as for a new server) or
  reject (`POST /{id}/reject`, optional notes up to 1000 characters; rejecting an active server
  takes its tools out of use at once). A rejected server can be approved again. The submitter
  withdraws a submission while it is `pending_review` with `DELETE /mcp/servers/submissions/{id}`
  (404 "Pending submission not found" otherwise); a rejected submission stays until an Admin
  deletes it. A slug edit to a slug another server has answers 409 "Slug '<slug>' already exists". `GET /mcp/servers`
  shows Admins every server and other roles approved servers plus their own submissions. Tool
  queries for agents (`resolve_tool`, `get_all_tools`) filter on `approval_status = 'active'`
  as well as `is_active`; discovery on an unapproved server answers 409.
- **Slug edits** (`PATCH /mcp/servers/{id}`) are refused with 409 while a tool role's tool list or
  an agent key's allowed or blocked list holds an entry written `<old slug>-<tool>`
  (`prefixed_references`), since those entries would stop matching.
- **Risk level** is now enforced through the role ceiling; Admins still edit it in the tool catalog.
- **Rollback.** Downgrading `a0023` first sets `is_active = false` on every server whose
  `approval_status` is not `active`, so no pending or rejected server opens to agents, then drops
  the approval columns and the tool-role tables: keys keep only their own lists, with no role
  ceiling.

## Not yet built (Phase 4+)

- **Path-based gating** — block/approve writes by *destination* (`~/.ssh`, `.env`, outside the
  repo). Genuinely new matching logic.
- **"Create rule from this"** on an Activity row, and Server/Decision columns on Activity
  (the recorded rule is there to build on; see *Per-agent rules and decision provenance*).
- An Agent Control overview/landing page; a priority rule engine;
  metering MCP calls into the existing budgets; an LLM "summarize" for captured results.
- Adapters for terminal agents without a pre-tool hook (Codex CLI, Aider, Gemini CLI). The
  integration contract is documented (see the developer guide) so users can wire these
  themselves; no bundled adapter ships yet. Cursor and Claude Code work via
  `scripts/vw-tool-hook.sh`; Python agents (LangChain, CrewAI, Microsoft Agent Framework,
  plain Python) via the Python SDK (see *Adapters: Python SDK*).

## Design history

The spec/plan trail for each increment lives under `docs/superpowers/`:
`2026-06-15-mcp-bash-hook-*` (Phase 1), `2026-06-15-mcp-hook-approval-*` (Phase 2),
`2026-06-16-mcp-hook-filewrite-*` (Phase 3), `2026-06-16-agent-control-rename-*` (rename),
`2026-06-16-agent-control-tool-results-*` (result capture + events + drawer),
`2026-06-17-agent-run-correlation-*` (run correlation),
`2026-06-17-agent-control-developer-docs-*` (developer guide + multi-agent support).

## Integrator-facing docs

Customer developers connecting their own agent use the **Developer guide** collection in the
in-app user guide (`shared/user-guide-content/content/developers/`): overview, connect your
agent (Claude Code + Cursor wiring), connect Python agents (the Python SDK), connect any agent
(the generic hook contract + MCP proxy + bring-your-own), governing tool calls, and an API reference. Keep that collection in sync when
the hook request/response shape, the `x-vw-agent-run-id` header, or the endpoints change.
