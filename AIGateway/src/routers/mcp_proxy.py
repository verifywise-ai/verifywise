"""
Public MCP proxy endpoint — authenticated via agent keys (sk-mcp-*).

AI agents connect here to discover and call MCP tools:
    POST /v1/mcp  — JSON-RPC 2.0 over Streamable HTTP
    GET  /v1/mcp  — SSE keep-alive for server-initiated notifications

The gateway routes tool calls to the correct backend MCP server,
enforcing ACLs, rate limits, guardrails, and approval requirements.
A monitor-only agent key (enforcement_mode = 'monitor') has ACLs, approval
requirements, tool definition reviews and guardrails evaluated and recorded but
not enforced; rate limits and the circuit breaker still apply, and a tool whose
definition was never approved is refused for every key.
"""

import asyncio
import logging
import time

import httpx
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import JSONResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from config import settings
from crud.mcp_approvals import (
    DefinitionChanged,
    create_approval_request,
    get_approval_status,
    get_approved_request,
    get_pending_request,
)
from crud.mcp_audit import CIRCUIT_BREAKER_SUMMARY
from crud.mcp_tool_roles import get_roles_by_ids
from crud.mcp_tools import get_all_tools
from services.mcp_audit_service import log_tool_call, update_tool_call_summary
from services.mcp_monitor import (
    SOURCE_GUARDRAIL,
    SOURCE_SCHEMA,
    SOURCE_TOOL_DEFINITION,
    SOURCE_TOOL_REQUIRES_APPROVAL,
    WOULD_BLOCK,
    WOULD_NEED_APPROVAL,
    is_monitor,
    monitored_payload,
    most_severe,
    outcome,
    outcome_events,
)
from services.guardrail_service import GuardrailScanError
from services.mcp_guardrail_service import (
    PII_UNAVAILABLE_DETAIL,
    CallMasking,
    blocking_rule,
    load_input_rules,
    malformed_call,
    mask_result_text,
    scan_tool_input,
    check_anomaly,
    CircuitBreaker,
)
from services.mcp_argument_worker import UNAVAILABLE as ARGUMENT_CHECK_UNAVAILABLE, check_arguments
from services.mcp_proxy_service import (
    TOOL_CALL_TIMEOUT_SECONDS,
    AmbiguousToolName,
    UpstreamResponseError,
    UpstreamToolError,
    describe_discovery_error,
    extract_agent_key,
    resolve_tool,
    enforce_mcp_rate_limits,
    forward_tool_call,
)
from services.mcp_tool_access import reachable, tool_access_denial
from services.mcp_tool_definitions import CHANGED, REJECTED, definition_block, definition_refusal, owns_name
from services.mcp_tool_names import name_map
from services.mcp_token_service import TokenError, is_token_error_message, note_token_outcome
from services.mcp_session import create_session, get_backend_session, set_backend_session
from utils.agent_path import extract_agent_path
from utils.agent_run_id import extract_run_id, shown_tool_name
from utils.mcp_credentials import TOKEN_AUTH_TYPES
from utils.safe_outbound_url import UnsafeOutboundUrlError
from utils.mcp_arguments import hash_arguments
from utils.notifications import notify_approval_pending

logger = logging.getLogger("uvicorn")

router = APIRouter()

# Characters of a tool result (or error text) masked for the audit summary,
# which keeps at most RESULT_SUMMARY_CHARS, cut at a clean boundary. Masking
# more than is kept avoids cutting a value in half before it is masked.
RESULT_SUMMARY_MASK_CHARS = 2000
RESULT_SUMMARY_CHARS = 500

# JSON-RPC result _meta key carrying what a monitor-only key would have hit.
MONITORED_META_KEY = "verifywise.ai/monitored"

# JSON-RPC error codes the gateway uses for its own decisions: approval
# required, blocked (tool access, tool definition, guardrail), circuit breaker open.
GATEWAY_ERROR_CODES = frozenset({-32001, -32003, -32004})

# GET /v1/mcp keep-alive interval, and how many beats between agent key checks.
SSE_KEEPALIVE_SECONDS = 30
SSE_KEY_RECHECK_BEATS = 10


def _stored_health(tool: dict) -> tuple:
    """The server's health as stored when the tool was resolved."""
    return (tool.get("health_status"), tool.get("last_discovery_error"))


def _input_schema(stored) -> dict:
    """A tool's inputSchema as MCP requires it: an object schema with
    type "object" (strict clients reject the whole list otherwise)."""
    if not isinstance(stored, dict):
        return {"type": "object"}
    return {**stored, "type": "object"}


def _jsonrpc_error(id, code: int, message: str, data: dict | None = None) -> dict:
    error = {"code": code, "message": message}
    if data:
        error["data"] = data
    return {"jsonrpc": "2.0", "id": id, "error": error}


async def _masked_summary(org_id: int, text_in: str | None, agent_key_id: int) -> str | None:
    """text_in (a tool result or an error message) masked for the audit
    summary and cut cleanly to RESULT_SUMMARY_CHARS. When it cannot be masked
    the raw text is never stored: None, or a note when the PII scanner is
    unavailable."""
    if not text_in:
        return text_in
    try:
        return await mask_result_text(
            org_id,
            text_in[:RESULT_SUMMARY_MASK_CHARS],
            agent_key_id=agent_key_id,
            max_chars=RESULT_SUMMARY_CHARS,
            was_cut=len(text_in) > RESULT_SUMMARY_MASK_CHARS,
        )
    except GuardrailScanError as e:
        logger.error("MCP audit summary masking failed: org=%s (%s)", org_id, e)
        return f"Not stored: {PII_UNAVAILABLE_DETAIL}" if e.pii_unavailable else None
    except Exception:
        logger.error("MCP audit summary masking failed: org=%s", org_id, exc_info=True)
        return None


def _jsonrpc_result(id, result: dict) -> dict:
    return {"jsonrpc": "2.0", "id": id, "result": result}


def _answerable(msg_id) -> bool:
    """False for an id that no answer can repeat: NaN, half of a surrogate pair."""
    try:
        JSONResponse(content=msg_id)
        return True
    except (ValueError, RecursionError):
        return False


async def _key_roles(agent_key: dict) -> list[dict]:
    """The key's tool roles, loaded once per request (none: no lookup)."""
    role_ids = agent_key.get("role_ids")
    if not role_ids:
        return []
    return await get_roles_by_ids(agent_key["organization_id"], role_ids)


def _listed_tools(all_tools: list[dict], visible) -> list[tuple[str, dict]]:
    """(agent-facing name, tool) for every tool the key may call, in order.

    Names come from name_map over every tool given, so a collision is settled the
    same way resolve_tool settles it whatever the key can reach. A tool that
    lost a collision is listed under its bare name only when it is the one
    visible tool with that bare name and no exposed name equals it, because
    that is exactly when resolve_tool sends the bare name to it."""
    names = name_map(all_tools)
    winners = {id(t): name for name, t in names.items()}
    bare_counts: dict[str, int] = {}
    for t in all_tools:
        if visible(t):
            bare_counts[t["tool_name"]] = bare_counts.get(t["tool_name"], 0) + 1
    listed = []
    for t in all_tools:
        if not visible(t):
            continue
        if id(t) in winners:
            listed.append((winners[id(t)], t))
        elif bare_counts[t["tool_name"]] == 1 and t["tool_name"] not in names:
            listed.append((t["tool_name"], t))
    return listed


@router.post("/v1/mcp")
async def mcp_jsonrpc(request: Request):
    """Handle JSON-RPC 2.0 requests from MCP clients."""
    agent_key = await extract_agent_key(request)
    org_id = agent_key["organization_id"]

    try:
        body = await request.json()
    except Exception:
        return JSONResponse(content=_jsonrpc_error(None, -32700, "Parse error"), status_code=200)

    if not isinstance(body, dict):
        # A JSON-RPC batch (or any non-object) is not supported.
        return JSONResponse(content=_jsonrpc_error(None, -32600, "Invalid Request"), status_code=200)

    msg_id = body.get("id")
    method = body.get("method")
    params = body.get("params")
    if not isinstance(params, dict):
        params = {}

    # ── notifications and responses ─────────────────────────────────────
    # A message without an id (notifications/initialized, notifications/cancelled,
    # ...) or a client's response gets 202 and no body, as Streamable HTTP asks.
    # Nothing is ever answered to a notification, not even a version error.
    is_response = "method" not in body and ("result" in body or "error" in body)
    is_notification = isinstance(method, str) and method.startswith("notifications/")
    if "id" not in body or is_response or is_notification:
        return Response(status_code=202)

    if not _answerable(msg_id):
        return JSONResponse(content=_jsonrpc_error(None, -32600, "Invalid Request"), status_code=200)

    if body.get("jsonrpc") != "2.0":
        return JSONResponse(content=_jsonrpc_error(msg_id, -32600, "Invalid JSON-RPC version"), status_code=200)

    if not isinstance(method, str):
        return JSONResponse(content=_jsonrpc_error(msg_id, -32600, "Invalid Request"), status_code=200)

    # ── ping ────────────────────────────────────────────────────────────
    if method == "ping":
        return JSONResponse(content=_jsonrpc_result(msg_id, {}))

    # ── initialize ──────────────────────────────────────────────────────
    if method == "initialize":
        session_id = await create_session()
        result = {
            "protocolVersion": "2025-03-26",
            "capabilities": {"tools": {"listChanged": True}},
            "serverInfo": {"name": "VerifyWise MCP Gateway", "version": "1.0.0"},
        }
        response = JSONResponse(content=_jsonrpc_result(msg_id, result))
        response.headers["Mcp-Session-Id"] = session_id
        return response

    # ── tools/list ──────────────────────────────────────────────────────
    if method == "tools/list":
        monitor = is_monitor(agent_key)
        # As in resolve_tool: a held tool that was approved before keeps its
        # name reserved (not listed, not given to another tool), one that was
        # never approved takes no name.
        all_tools = [
            t for t in await get_all_tools(org_id, active_servers_only=True) if owns_name(t)
        ]
        roles = await _key_roles(agent_key)

        def visible(t: dict) -> bool:
            if definition_refusal(t, monitor):
                return False
            # A monitor-only key sees every other tool: its tool lists, server scope
            # and roles are evaluated and recorded per call (tools/call), not
            # enforced. An enforce key sees what tools/call lets it call.
            return monitor or reachable(agent_key, roles, t)

        tools_list = [
            # Never null: strict clients (the TypeScript SDK, Claude
            # connectors) reject the whole list over one null field.
            {
                "name": name,
                "description": t.get("description") or "",
                "inputSchema": _input_schema(t.get("input_schema")),
            }
            for name, t in _listed_tools(all_tools, visible)
        ]
        return JSONResponse(content=_jsonrpc_result(msg_id, {"tools": tools_list}))

    # ── tools/call ──────────────────────────────────────────────────────
    if method == "tools/call":
        requested = params.get("name")
        # Some clients send null (or nothing) for a tool without arguments:
        # both are checked and forwarded as {}.
        arguments = params.get("arguments")
        if arguments is None:
            arguments = {}

        if not requested:
            return JSONResponse(content=_jsonrpc_error(msg_id, -32602, "Missing tool name in params"), status_code=200)

        start_time = time.time()
        tool = None
        # The name the agent sent (prefixed or bare) until the tool resolves,
        # then the bare tool name: audit rows, approvals, rate limits,
        # guardrail scans and the upstream call use it with the server id.
        tool_name = shown_tool_name(requested)

        # Stable per-session id from the MCP client (set at initialize, carried on
        # every call); may be None for clients that never sent the header. It is
        # also the run id when the client names none.
        gateway_session_id = request.headers.get("mcp-session-id")
        # An agent that names its run (x-vw-agent-run-id or an alias) gets the call
        # filed under it, next to its model calls and natively hooked tool calls.
        agent_run_id = extract_run_id(request) or gateway_session_id
        agent_run_path = extract_agent_path(request)

        # Monitor-only key: policies that would have stopped the call are
        # collected here instead of enforced, and land in the audit row's events
        # (each stamped when its policy was evaluated). Proxy rows carry only
        # these would_* entries; they have no received / decided events.
        monitor = is_monitor(agent_key)
        outcomes: list[dict] = []
        masking = CallMasking(org_id, tool_name, arguments, agent_key["id"], load_input_rules)

        async def _audit(
            status: str,
            summary: str | None,
            is_error: bool,
            matched_rule_id: int | None = None,
            matched_rule_name: str | None = None,
        ) -> int | None:
            # Every row stores the masked copy of the arguments (null when they
            # could not be masked), whichever check wrote it. Returns the row id.
            return await log_tool_call(
                organization_id=org_id,
                agent_key_id=agent_key["id"],
                server_id=tool.get("server_id") if tool else None,
                tool_name=tool_name,
                arguments=await masking.stored_arguments(),
                result_status=status,
                result_summary=summary[:500] if summary else None,
                is_error=is_error,
                latency_ms=int((time.time() - start_time) * 1000),
                session_id=gateway_session_id,
                agent_run_id=agent_run_id,
                agent_run_path=agent_run_path,
                matched_rule_id=matched_rule_id,
                matched_rule_name=matched_rule_name,
                events=outcome_events(outcomes) if outcomes else None,
            )

        async def _audit_error(detail: str | None):
            # An error text can echo the arguments or the result, so it is
            # masked like a result (no summary when that fails).
            await _audit("error", await _masked_summary(org_id, detail, agent_key["id"]), True)

        async def _refuse_unmasked(outcome, for_review: bool = False) -> JSONResponse:
            # Enforce key: the arguments could not be fully masked (or an
            # argument name matches a mask rule), so the call is neither
            # forwarded nor put up for approval.
            reason = outcome.refusal_reason(for_review)
            await _audit(
                "blocked",
                f"Guardrail: {outcome.audit_reason(for_review)}",
                False,
                matched_rule_id=outcome.rule_id,
                matched_rule_name=await masking.rule_name(outcome.rule_id),
            )
            return JSONResponse(content=_jsonrpc_error(msg_id, -32003, f"Blocked by guardrail: {reason}"), status_code=200)

        async def _refuse_definition(block: str) -> JSONResponse:
            await _audit("blocked", f"Tool definition: {block}", False)
            why = "was rejected" if block == REJECTED else "is waiting for review"
            return JSONResponse(
                content=_jsonrpc_error(msg_id, -32003, f"Tool not available: its definition {why}"),
                status_code=200,
            )

        async def _store_summary(audit_id: int | None, content_text: str | None):
            # Runs after the reply. Shielded so a cancelled response task does
            # not cut the update short; failures are logged, the row stays.
            async def update():
                summary = await _masked_summary(org_id, content_text, agent_key["id"])
                await update_tool_call_summary(org_id, audit_id, summary)

            if audit_id is None or not content_text:
                return
            try:
                await asyncio.shield(update())
                logger.debug("MCP audit summary updated: tool=%s org=%s", tool_name, org_id)
            except asyncio.CancelledError:
                logger.warning("MCP audit summary update cancelled: tool=%s org=%s", tool_name, org_id)
                raise
            except Exception:
                logger.error("MCP audit summary update failed: tool=%s org=%s", tool_name, org_id, exc_info=True)

        try:
            # No tool can have such a name, so a monitor-only key's call has
            # nowhere to go either.
            malformed = malformed_call(requested, None)
            if malformed:
                await _audit("blocked", f"Guardrail: {malformed}", False)
                return JSONResponse(
                    content=_jsonrpc_error(msg_id, -32003, f"Blocked by guardrail: {malformed}"),
                    status_code=200,
                )

            roles = await _key_roles(agent_key)
            tool = await resolve_tool(
                org_id,
                requested,
                reachable=lambda t: monitor or reachable(agent_key, roles, t),
                monitor=monitor,
            )
            tool_name = shown_tool_name(tool["tool_name"])
            masking = CallMasking(org_id, tool_name, arguments, agent_key["id"], load_input_rules)

            # The same check as tools/list, so what is listed is what may be called.
            denial = tool_access_denial(agent_key, roles, tool)
            if denial and monitor:
                outcomes.append(outcome(WOULD_BLOCK, denial.reason, denial.source))
            elif denial:
                await _audit("blocked", denial.reason, False)
                # Resolved from a bare name (the agent did not send the
                # prefixed one): the reason would name the server, so the
                # agent only gets its own name back. The audit row keeps it.
                shown = requested if tool["tool_name"] == requested else denial.reason
                return JSONResponse(
                    content=_jsonrpc_error(msg_id, -32003, f"Tool not allowed: {shown}"),
                    status_code=200,
                )

            # The tool's definition must be approved. Before the rate limit and
            # the approval, so a refused call uses up neither. The message names
            # no server: the agent may have sent a bare name.
            block = definition_block(tool)
            if definition_refusal(tool, monitor):
                return await _refuse_definition(block)
            if block:
                # Monitor key: runs on the approved definition, recorded.
                outcomes.append(outcome(WOULD_BLOCK, f"Tool definition: {block}", SOURCE_TOOL_DEFINITION))

            # Rate limit and circuit breaker stay enforced for a monitor key.
            await enforce_mcp_rate_limits(agent_key, tool_name)

            # Before the approval and the rules: they could not show or check
            # both of two names that differ in such a character only, or a
            # number that JSON does not have.
            malformed = malformed_call(tool_name, arguments)
            if malformed and monitor:
                outcomes.append(outcome(WOULD_BLOCK, f"Guardrail: {malformed}", SOURCE_GUARDRAIL))
            elif malformed:
                await _audit("blocked", f"Guardrail: {malformed}", False)
                return JSONResponse(
                    content=_jsonrpc_error(msg_id, -32003, f"Blocked by guardrail: {malformed}"),
                    status_code=200,
                )

            # Arguments against the tool's input schema, before approval so no
            # request is raised for a call the upstream could not take. The
            # problem names the path and the failed keyword, never a value.
            problem = await check_arguments(org_id, tool["id"], tool.get("input_schema"), arguments)
            if problem:
                # The path can carry property names the agent chose, so the
                # stored copy is masked like an error text. The reply is the
                # agent's own data and stays as it is.
                stored = f"Schema: {problem}"
                if problem != ARGUMENT_CHECK_UNAVAILABLE:
                    stored = await _masked_summary(org_id, stored, agent_key["id"])
            if problem and monitor:
                outcomes.append(outcome(WOULD_BLOCK, stored or "Schema: not stored", SOURCE_SCHEMA))
            elif problem == ARGUMENT_CHECK_UNAVAILABLE:
                # No worker was free: a gateway problem, not bad arguments.
                await _audit("error", stored, True)
                return JSONResponse(
                    content=_jsonrpc_error(msg_id, -32603, "Argument check unavailable, try again later"),
                    status_code=200,
                )
            elif problem:
                await _audit("blocked", stored, False)
                return JSONResponse(
                    content=_jsonrpc_error(msg_id, -32602, f"Invalid arguments: {problem}"),
                    status_code=200,
                )

            if tool.get("requires_approval") and monitor:
                # No approval request is looked up, created or notified.
                outcomes.append(outcome(
                    WOULD_NEED_APPROVAL,
                    f"Tool '{tool_name}' requires approval",
                    SOURCE_TOOL_REQUIRES_APPROVAL,
                ))
            elif tool.get("requires_approval"):
                # Approvals are scoped to the exact arguments of this call, so an
                # approval for one set of arguments cannot be reused for another.
                args_hash = hash_arguments(arguments)
                # Check if an approved request already exists for this agent+tool+arguments
                approved = await get_approved_request(
                    org_id, agent_key["id"], tool_name, args_hash, tool_id=tool["id"]
                )
                if not approved:
                    # Reuse an existing pending request for the same call, otherwise create a new one
                    pending = await get_pending_request(
                        org_id, agent_key["id"], tool_name, args_hash, tool_id=tool["id"]
                    )
                    if pending:
                        approval = pending
                    else:
                        # The approval request is stored before the guardrail
                        # scan runs, so it keeps the masked copy. When the
                        # arguments cannot be masked the approver could not see
                        # what they approve, so no request is created. The hash
                        # stays on the original arguments: the approved re-call
                        # is matched by it, then scanned and masked before it
                        # is forwarded.
                        mask_outcome = await masking.outcome()
                        if mask_outcome.status != "ok":
                            return await _refuse_unmasked(mask_outcome, for_review=True)
                        expires_at = datetime.now(timezone.utc) + timedelta(seconds=settings.mcp_approval_expiry_seconds)
                        try:
                            approval = await create_approval_request(org_id, {
                                "agent_key_id": agent_key["id"],
                                "tool_id": tool.get("id"),
                                "tool_name": tool_name,
                                "arguments": await masking.arguments_to_review(),
                                "arguments_hash": args_hash,
                                "expires_at": expires_at,
                                "approved_definition_id": tool.get("approved_definition_id"),
                            })
                        except DefinitionChanged:
                            # The arguments were checked against the schema before.
                            return await _refuse_definition(CHANGED)
                        await _audit("approval_required", f"Approval request {approval.get('id')} created", False)
                        # Notify org admins that a tool call is waiting for approval.
                        await notify_approval_pending(org_id, {
                            "approval_id": approval.get("id"),
                            "tool_name": tool_name,
                            "agent_key_id": agent_key["id"],
                            "agent_key_name": agent_key.get("name"),
                        })
                    return JSONResponse(content=_jsonrpc_error(msg_id, -32001, "Tool requires approval", {
                        "approval_id": approval.get("id"),
                        "poll_endpoint": f"/v1/mcp/approvals/{approval.get('id')}/status",
                        "expires_at": approval["expires_at"].isoformat() if hasattr(approval["expires_at"], "isoformat") else str(approval["expires_at"]),
                    }), status_code=200)

            # Pass the calling agent key so rules scoped to specific agents apply
            # here exactly as they do on the native hook path, and the call's
            # rule set so the scan and the masking use the same rules.
            input_rules = await masking.rules()
            scan_result = await scan_tool_input(
                org_id, tool_name, arguments, agent_key_id=agent_key["id"], input_rules=input_rules
            )
            blocked = bool(scan_result and scan_result.blocked)
            if blocked:
                reason = scan_result.block_reason or "policy violation"
                matched_rule_id, matched_rule_name = blocking_rule(scan_result)
                if not monitor:
                    await _audit(
                        "blocked",
                        f"Guardrail: {reason}",
                        False,
                        matched_rule_id=matched_rule_id,
                        matched_rule_name=matched_rule_name,
                    )
                    return JSONResponse(content=_jsonrpc_error(msg_id, -32003, f"Blocked by guardrail: {reason}"), status_code=200)
                # Monitor key: recorded, not enforced.
                outcomes.append(outcome(
                    WOULD_BLOCK,
                    f"Guardrail: {reason}",
                    SOURCE_GUARDRAIL,
                    matched_rule_id,
                    matched_rule_name,
                ))

            # Whenever a rule that can mask applies (not only when the input
            # scan, which ignores a rule it could not check, saw a match), an
            # enforce key's call is forwarded with the matches
            # replaced, never with the original values. Arguments that cannot
            # be fully masked (a match left, an argument name that matches, too
            # large to check, or a mask rule that could not be checked) refuse
            # it. A monitor key's call is never changed or refused: it goes
            # through as sent, and what an enforce key would have met is
            # recorded as would_block. Every stored copy is still the masked
            # one (null when it cannot be masked).
            forward_arguments = arguments
            if input_rules.mask_rules:
                mask_outcome = await masking.outcome()
                if monitor:
                    problem = mask_outcome.monitor_problem()
                    if problem:
                        reason, rule_id = problem
                        outcomes.append(outcome(
                            WOULD_BLOCK,
                            f"Guardrail: {reason}",
                            SOURCE_GUARDRAIL,
                            rule_id,
                            await masking.rule_name(rule_id),
                        ))
                elif mask_outcome.status != "ok":
                    return await _refuse_unmasked(mask_outcome)
                else:
                    forward_arguments = mask_outcome.arguments

            server_id = tool["server_id"]

            # Circuit breaker: skip calls to an upstream that is failing repeatedly.
            if await CircuitBreaker.is_open(server_id):
                await _audit("blocked", CIRCUIT_BREAKER_SUMMARY, False)
                return JSONResponse(content=_jsonrpc_error(
                    msg_id, -32004, "MCP server temporarily unavailable (circuit breaker open)"
                ), status_code=200)

            # Anomaly detection: warn-only (fail-open), does not block the call.
            # Runs only for calls that actually forward upstream, so denied,
            # blocked, or approval-pending calls do not inflate the rate metric.
            if await check_anomaly(agent_key["id"], tool_name):
                logger.warning(
                    "MCP anomalous call rate: org=%s agent_key=%s tool=%s",
                    org_id, agent_key["id"], tool_name,
                )

            # Look up cached backend session
            gateway_session = request.headers.get("mcp-session-id")
            backend_session = None
            if gateway_session:
                backend_session = await get_backend_session(gateway_session, server_id)

            async def cache_new_session(sid: str) -> None:
                # Cached as soon as it opens, even if the call then fails;
                # "" (now stateless) replaces a stale id.
                await set_backend_session(gateway_session, server_id, sid)

            try:
                result, _ = await forward_tool_call(
                    server_url=tool["url"],
                    auth_type=tool.get("auth_type", "none"),
                    auth_config=tool.get("auth_config") or {},
                    tool_name=tool["tool_name"],
                    arguments=forward_arguments,
                    session_id=backend_session,
                    # Without a client session nobody reuses a backend
                    # session, so forward_tool_call closes it instead.
                    on_new_session=cache_new_session if gateway_session else None,
                )
            except TokenError:
                # No token, so nothing reached the upstream: not a transport
                # failure, and not counted against the circuit breaker. The
                # outer handler records it and answers generically.
                raise
            except ValueError:
                # A ValueError here is a tool-level error returned by a healthy
                # upstream (e.g. bad arguments, "not found"). The transport
                # worked, so it must NOT count against the circuit breaker —
                # otherwise a misbehaving agent could trip the breaker for a
                # healthy server. Re-raise without recording a failure.
                raise
            except Exception:
                # A non-ValueError exception is a genuine transport/connection
                # failure — record it against the circuit breaker.
                await CircuitBreaker.record_failure(server_id)
                raise

            await CircuitBreaker.record_success(server_id)
            if tool.get("auth_type") in TOKEN_AUTH_TYPES:
                # A working call clears a stored token error, but must not wipe
                # an unrelated discovery error (e.g. a broken tools/list).
                stored_error = tool.get("last_discovery_error")
                if not stored_error or is_token_error_message(stored_error):
                    await note_token_outcome(org_id, server_id, None, _stored_health(tool))

            content_text = None
            content = result.get("content")
            if isinstance(content, list) and content and isinstance(content[0], dict):
                content_text = str(content[0].get("text", ""))
            # The tool ran but reported a failure (MCP's isError). The upstream
            # is healthy, so the breaker counted a success above, but Activity
            # must not show the call as successful.
            tool_failed = result.get("isError") is True
            # The audit row (masked arguments, status, latency) is written
            # before the reply; only its summary, the masked result text, is
            # filled in after the reply so the agent is not kept waiting.
            if outcomes:
                # The summary stays the upstream result; what the call would
                # have hit is recorded in the status, matched rule and events.
                chosen = most_severe(outcomes)
                audit_id = await _audit(
                    chosen["status"],
                    None,
                    tool_failed,
                    matched_rule_id=chosen["rule_id"],
                    matched_rule_name=chosen["rule_name"],
                )
                result = {
                    **result,
                    "_meta": {**(result.get("_meta") or {}), MONITORED_META_KEY: monitored_payload(outcomes)},
                }
            else:
                audit_id = await _audit("error" if tool_failed else "success", None, tool_failed)

            # The agent gets the result as the upstream sent it.
            return JSONResponse(
                content=_jsonrpc_result(msg_id, result),
                background=BackgroundTask(_store_summary, audit_id, content_text),
            )

        except UnsafeOutboundUrlError as e:
            # The stored server address breaks the outbound policy. This is an
            # admin configuration problem, not bad agent arguments, and it never
            # reached the upstream, so it is not counted against the breaker.
            await _audit("error", str(e), True)
            return JSONResponse(
                content=_jsonrpc_error(msg_id, -32603, "This MCP server's address is not allowed"),
                status_code=200,
            )
        except TokenError as e:
            # Admin-readable and secret-free: audited and stored as the server's
            # health, but the agent only sees the generic error.
            await _audit("error", str(e), True)
            await note_token_outcome(org_id, tool["server_id"], str(e), _stored_health(tool))
            return JSONResponse(content=_jsonrpc_error(msg_id, -32603, "Internal error"), status_code=200)
        except UpstreamToolError as e:
            # The upstream server's own answer to the call: passed on as a
            # direct connection would show it, except that a code the gateway
            # uses for its own decisions (approval, guardrail, breaker) is not
            # repeated, so an agent cannot mistake it for one.
            await _audit_error(str(e))
            code = -32603 if e.code in GATEWAY_ERROR_CODES else e.code
            return JSONResponse(content=_jsonrpc_error(msg_id, code, e.message), status_code=200)
        except (httpx.HTTPError, UpstreamResponseError) as e:
            # The upstream failed (HTTP error, timeout, unreachable, unreadable
            # reply). The agent gets a short, secret-free reason; the full error
            # is audited (masked) and logged.
            # httpx errors carry the request URL, which may hold a credential
            # (?api_key=...), so they are recorded by reason, never by str(e).
            reason = describe_discovery_error(e, TOOL_CALL_TIMEOUT_SECONDS)
            detail = str(e) if isinstance(e, UpstreamResponseError) else f"{reason} ({type(e).__name__})"
            await _audit_error(detail)
            logger.warning("MCP upstream failed: tool=%s org=%s error=%s", tool_name, org_id, type(e).__name__)
            return JSONResponse(
                content=_jsonrpc_error(msg_id, -32603, f"Upstream MCP server error: {reason}"),
                status_code=200,
            )
        except AmbiguousToolName as e:
            # The agent's own name and the exposed names of the tools carrying
            # it that the key can reach: nothing outside its scope is shown.
            # Build the reply from the safe attributes rather than str(e) so
            # no exception string/stack trace reaches the client (CodeQL).
            await _audit_error(str(e))
            message = (
                f"Tool name '{e.requested}' is on more than one server; "
                f"call one of: {', '.join(e.names)}"
            )
            return JSONResponse(content=_jsonrpc_error(msg_id, -32602, message), status_code=200)
        except ValueError as e:
            await _audit_error(str(e))
            # Return a generic JSON-RPC error message to avoid leaking internal
            # exception details to the client; the original error is logged/audited.
            return JSONResponse(content=_jsonrpc_error(msg_id, -32602, "Invalid params"), status_code=200)
        except HTTPException:
            raise
        except Exception as e:
            await _audit_error(str(e))
            logger.error("MCP tool call failed: tool=%s org=%s error=%s", tool_name, org_id, type(e).__name__, exc_info=True)
            return JSONResponse(content=_jsonrpc_error(msg_id, -32603, "Internal error"), status_code=200)

    return JSONResponse(content=_jsonrpc_error(msg_id, -32601, f"Method not found: {method}"), status_code=200)


@router.get("/v1/mcp/approvals/{request_id}/status")
async def mcp_approval_status(request: Request, request_id: int):
    """Poll approval status — authenticated via agent key."""
    agent_key = await extract_agent_key(request)
    org_id = agent_key["organization_id"]

    approval = await get_approval_status(org_id, request_id)
    if not approval:
        raise HTTPException(status_code=404, detail="Approval request not found")

    # After its expiry a pending request can no longer be decided, and an approved
    # one no longer lets the call through (both need expires_at > NOW()); approving
    # a changed tool definition ends approvals early that way. Report "expired" so
    # that the agent stops waiting, or asks again.
    status_value = approval["status"]
    expires_at = approval.get("expires_at")
    if status_value in ("pending", "approved") and expires_at is not None and expires_at <= datetime.now(timezone.utc):
        status_value = "expired"

    return {
        "approval_id": approval["id"],
        "status": status_value,
        "decided_at": approval["decided_at"].isoformat() if approval.get("decided_at") else None,
        "decision_reason": approval.get("decision_reason"),
        "expires_at": expires_at.isoformat() if expires_at else None,
    }


@router.get("/v1/mcp")
async def mcp_sse(request: Request):
    """SSE endpoint for server-initiated messages. Keep-alive for v1.

    Needs a valid agent key like POST, so the endpoint cannot be used to hold
    connections open without one. The key is checked again every few minutes,
    so a stream ends soon after its key is revoked or expires."""
    await extract_agent_key(request)

    async def event_stream():
        beats = 0
        while True:
            if await request.is_disconnected():
                break
            if beats and beats % SSE_KEY_RECHECK_BEATS == 0:
                try:
                    await extract_agent_key(request)
                except Exception:
                    # Revoked, expired or not checkable: end the stream; a
                    # client with a valid key reconnects.
                    break
            yield ": keep-alive\n\n"
            beats += 1
            await asyncio.sleep(SSE_KEEPALIVE_SECONDS)

    return StreamingResponse(event_stream(), media_type="text/event-stream")
