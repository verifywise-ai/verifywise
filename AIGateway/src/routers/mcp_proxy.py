"""
Public MCP proxy endpoint — authenticated via agent keys (sk-mcp-*).

AI agents connect here to discover and call MCP tools:
    POST /v1/mcp  — JSON-RPC 2.0 over Streamable HTTP
    GET  /v1/mcp  — SSE keep-alive for server-initiated notifications

The gateway routes tool calls to the correct backend MCP server,
enforcing ACLs, rate limits, guardrails, and approval requirements.
A monitor-only agent key (enforcement_mode = 'monitor') has ACLs, approval
requirements and guardrails evaluated and recorded but not enforced; rate limits
and the circuit breaker still apply.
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
from crud.mcp_approvals import create_approval_request, get_approval_status, get_approved_request, get_pending_request
from crud.mcp_audit import CIRCUIT_BREAKER_SUMMARY
from crud.mcp_tools import get_all_tools
from services.mcp_audit_service import log_tool_call
from services.mcp_monitor import (
    SOURCE_GUARDRAIL,
    SOURCE_TOOL_ACL,
    SOURCE_TOOL_REQUIRES_APPROVAL,
    WOULD_BLOCK,
    WOULD_NEED_APPROVAL,
    is_monitor,
    monitored_payload,
    most_severe,
    outcome,
    outcome_events,
)
from services.mcp_guardrail_service import (
    InputRules,
    blocking_rule,
    load_input_rules,
    mask_result_text,
    mask_tool_arguments,
    scan_tool_input,
    check_anomaly,
    CircuitBreaker,
)
from services.mcp_proxy_service import (
    TOOL_CALL_TIMEOUT_SECONDS,
    UpstreamResponseError,
    UpstreamToolError,
    describe_discovery_error,
    extract_agent_key,
    resolve_tool,
    enforce_tool_acls,
    enforce_mcp_rate_limits,
    forward_tool_call,
    tool_acl_violation,
)
from services.mcp_token_service import TokenError, is_token_error_message, note_token_outcome
from services.mcp_session import create_session, get_backend_session, set_backend_session
from utils.acl import matches_acl
from utils.mcp_credentials import TOKEN_AUTH_TYPES
from utils.safe_outbound_url import UnsafeOutboundUrlError
from utils.mcp_arguments import hash_arguments
from utils.notifications import notify_approval_pending

logger = logging.getLogger("uvicorn")

router = APIRouter()

# Characters of a tool result masked for the audit summary, which keeps 500.
# Masking more than is kept avoids cutting a value in half before it is masked.
RESULT_SUMMARY_MASK_CHARS = 2000

# Block reason when a mask rule matched but the masked arguments still hold a
# match (see mask_tool_arguments): the call is not forwarded.
INCOMPLETE_MASK_REASON = "mask rule matched and the arguments could not be fully masked"

# Block reason when a tool needs approval but its arguments could not be
# masked for the approver: no approval request is created.
UNREVIEWABLE_REASON = "arguments could not be masked for review"

# JSON-RPC result _meta key carrying what a monitor-only key would have hit.
MONITORED_META_KEY = "verifywise.ai/monitored"

# JSON-RPC error codes the gateway uses for its own decisions: approval
# required, blocked by a guardrail, circuit breaker open.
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


class _CallMasking:
    """The guardrail rules and the masked arguments of one tools/call, each
    worked out once, on first use. One rule set serves the input scan, the
    masking of the forwarded arguments and every stored copy of them."""

    def __init__(self, org_id: int, tool_name: str, arguments: dict, agent_key_id: int):
        self.org_id = org_id
        self.tool_name = tool_name
        self.arguments = arguments
        self.agent_key_id = agent_key_id
        self._rules: InputRules | None = None
        self._masked: tuple[dict | None, int | None, bool] | None = None

    async def rules(self) -> InputRules:
        if self._rules is None:
            self._rules = await load_input_rules(
                self.org_id, self.tool_name, agent_key_id=self.agent_key_id
            )
        return self._rules

    async def masked(self) -> tuple[dict | None, int | None, bool]:
        """(masked arguments, id of a mask rule whose match is left, failed).
        The arguments as sent when no rule can mask; (None, None, True) when the
        rules could not be loaded or a mask rule could not be checked."""
        if self._masked is None:
            try:
                masked, unmasked_rule_id = await mask_tool_arguments(self.arguments, await self.rules())
                self._masked = (masked, unmasked_rule_id, False)
            except Exception:
                logger.error(
                    "MCP argument masking failed: tool=%s org=%s", self.tool_name, self.org_id, exc_info=True
                )
                self._masked = (None, None, True)
        return self._masked

    async def stored_arguments(self) -> dict | None:
        """The copy every stored record keeps (audit rows, approval requests):
        the masked arguments, or None when they could not be fully masked, so a
        value a mask rule matches is never stored in the clear."""
        masked, unmasked_rule_id, failed = await self.masked()
        return None if failed or unmasked_rule_id is not None else masked


def _jsonrpc_result(id, result: dict) -> dict:
    return {"jsonrpc": "2.0", "id": id, "result": result}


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
        all_tools = await get_all_tools(org_id, active_servers_only=True)
        allowed = agent_key.get("allowed_tools") or []
        blocked = agent_key.get("blocked_tools") or []

        if is_monitor(agent_key):
            # A monitor-only key sees every tool: its tool lists are evaluated
            # and recorded per call (tools/call), not enforced.
            filtered = all_tools
        else:
            filtered = [
                t for t in all_tools
                if (not allowed or matches_acl(t["tool_name"], allowed))
                and (not blocked or not matches_acl(t["tool_name"], blocked))
            ]

        tools_list = [
            # Never null: strict clients (the TypeScript SDK, Claude
            # connectors) reject the whole list over one null field.
            {
                "name": t["tool_name"],
                "description": t.get("description") or "",
                "inputSchema": _input_schema(t.get("input_schema")),
            }
            for t in filtered
        ]
        return JSONResponse(content=_jsonrpc_result(msg_id, {"tools": tools_list}))

    # ── tools/call ──────────────────────────────────────────────────────
    if method == "tools/call":
        tool_name = params.get("name")
        arguments = params.get("arguments", {})

        if not tool_name:
            return JSONResponse(content=_jsonrpc_error(msg_id, -32602, "Missing tool name in params"), status_code=200)

        start_time = time.time()
        tool = None

        # Stable per-session id from the MCP client (set at initialize, carried on
        # every call). Passed to log_tool_call so proxy tool calls correlate into
        # the same agent run; may be None for clients that never sent the header.
        gateway_session_id = request.headers.get("mcp-session-id")

        # Monitor-only key: policies that would have stopped the call are
        # collected here instead of enforced, and land in the audit row's events
        # (each stamped when its policy was evaluated). Proxy rows carry only
        # these would_* entries; they have no received / decided events.
        monitor = is_monitor(agent_key)
        outcomes: list[dict] = []
        masking = _CallMasking(org_id, tool_name, arguments, agent_key["id"])

        async def _audit(
            status: str,
            summary: str | None,
            is_error: bool,
            matched_rule_id: int | None = None,
            matched_rule_name: str | None = None,
            latency_ms: int | None = None,
        ):
            # Every row stores the masked copy of the arguments (null when they
            # could not be masked), whichever check wrote it.
            await log_tool_call(
                organization_id=org_id,
                agent_key_id=agent_key["id"],
                server_id=tool.get("server_id") if tool else None,
                tool_name=tool_name,
                arguments=await masking.stored_arguments(),
                result_status=status,
                result_summary=summary[:500] if summary else None,
                is_error=is_error,
                latency_ms=latency_ms if latency_ms is not None else int((time.time() - start_time) * 1000),
                session_id=gateway_session_id,
                matched_rule_id=matched_rule_id,
                matched_rule_name=matched_rule_name,
                events=outcome_events(outcomes) if outcomes else None,
            )

        async def _audit_result(
            status: str,
            content_text: str | None,
            is_error: bool,
            latency_ms: int,
            matched_rule_id: int | None = None,
            matched_rule_name: str | None = None,
        ):
            # Runs after the reply is sent. The summary is masked first; when
            # that fails no summary is stored, never the raw text.
            summary = None
            if content_text:
                try:
                    summary = await mask_result_text(
                        org_id, content_text[:RESULT_SUMMARY_MASK_CHARS], agent_key_id=agent_key["id"]
                    )
                except Exception:
                    logger.error("MCP result masking failed: tool=%s org=%s", tool_name, org_id, exc_info=True)
            await _audit(
                status, summary, is_error,
                matched_rule_id=matched_rule_id, matched_rule_name=matched_rule_name, latency_ms=latency_ms,
            )

        try:
            tool = await resolve_tool(org_id, tool_name)
            if monitor:
                violation = tool_acl_violation(agent_key, tool_name)
                if violation:
                    outcomes.append(outcome(WOULD_BLOCK, violation, SOURCE_TOOL_ACL))
            else:
                enforce_tool_acls(agent_key, tool_name)
            # Rate limit and circuit breaker stay enforced for a monitor key.
            await enforce_mcp_rate_limits(agent_key, tool_name)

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
                approved = await get_approved_request(org_id, agent_key["id"], tool_name, args_hash)
                if not approved:
                    # Reuse an existing pending request for the same call, otherwise create a new one
                    pending = await get_pending_request(org_id, agent_key["id"], tool_name, args_hash)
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
                        stored = await masking.stored_arguments()
                        if stored is None:
                            _masked, unmasked_rule_id, _failed = await masking.masked()
                            rules = await masking.rules() if unmasked_rule_id is not None else None
                            await _audit(
                                "blocked",
                                f"Guardrail: {UNREVIEWABLE_REASON}",
                                False,
                                matched_rule_id=unmasked_rule_id,
                                matched_rule_name=rules.rule_name(unmasked_rule_id) if rules else None,
                            )
                            return JSONResponse(
                                content=_jsonrpc_error(msg_id, -32003, f"Blocked by guardrail: {UNREVIEWABLE_REASON}"),
                                status_code=200,
                            )
                        expires_at = datetime.now(timezone.utc) + timedelta(seconds=settings.mcp_approval_expiry_seconds)
                        approval = await create_approval_request(org_id, {
                            "agent_key_id": agent_key["id"],
                            "tool_id": tool.get("id"),
                            "tool_name": tool_name,
                            "arguments": stored,
                            "arguments_hash": args_hash,
                            "expires_at": expires_at,
                        })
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
            if blocked and not monitor:
                reason = scan_result.block_reason or "policy violation"
                matched_rule_id, matched_rule_name = blocking_rule(scan_result)
                await _audit(
                    "blocked",
                    f"Guardrail: {reason}",
                    False,
                    matched_rule_id=matched_rule_id,
                    matched_rule_name=matched_rule_name,
                )
                return JSONResponse(content=_jsonrpc_error(msg_id, -32003, f"Blocked by guardrail: {reason}"), status_code=200)

            if blocked:
                # Monitor key: a block rule matched; recorded, not enforced.
                reason = scan_result.block_reason or "policy violation"
                matched_rule_id, matched_rule_name = blocking_rule(scan_result)
                outcomes.append(outcome(
                    WOULD_BLOCK,
                    f"Guardrail: {reason}",
                    SOURCE_GUARDRAIL,
                    matched_rule_id,
                    matched_rule_name,
                ))

            # Whenever a rule that can mask applies (not only when the input
            # scan, which reads the first REDOS_SCAN_CAP characters, saw a
            # match), the call is forwarded with the matches replaced, never
            # with the original values. Masking does not stop a call, so a
            # monitor key gets the masked arguments too; but masking that fails
            # or is incomplete refuses the call in both modes (fail closed).
            forward_arguments = arguments
            if input_rules.mask_rules:
                masked, unmasked_rule_id, failed = await masking.masked()
                if failed:
                    await _audit("error", "Guardrail masking failed", True)
                    return JSONResponse(content=_jsonrpc_error(msg_id, -32603, "Internal error"), status_code=200)
                if unmasked_rule_id is not None:
                    await _audit(
                        "blocked",
                        f"Guardrail: {INCOMPLETE_MASK_REASON}",
                        False,
                        matched_rule_id=unmasked_rule_id,
                        matched_rule_name=input_rules.rule_name(unmasked_rule_id),
                    )
                    return JSONResponse(
                        content=_jsonrpc_error(msg_id, -32003, f"Blocked by guardrail: {INCOMPLETE_MASK_REASON}"),
                        status_code=200,
                    )
                forward_arguments = masked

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
                    tool_name=tool_name,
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
            latency_ms = int((time.time() - start_time) * 1000)
            if outcomes:
                # The summary stays the upstream result; what the call would
                # have hit is recorded in the status, matched rule and events.
                chosen = most_severe(outcomes)
                audit_task = BackgroundTask(
                    _audit_result, chosen["status"], content_text, tool_failed, latency_ms,
                    matched_rule_id=chosen["rule_id"], matched_rule_name=chosen["rule_name"],
                )
                result = {
                    **result,
                    "_meta": {**(result.get("_meta") or {}), MONITORED_META_KEY: monitored_payload(outcomes)},
                }
            else:
                audit_task = BackgroundTask(
                    _audit_result, "error" if tool_failed else "success", content_text, tool_failed, latency_ms,
                )

            # The agent gets the result as the upstream sent it, at once; the
            # audit row, with its masked copy of the result, is written after
            # the reply.
            return JSONResponse(content=_jsonrpc_result(msg_id, result), background=audit_task)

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
            await _audit("error", str(e), True)
            code = -32603 if e.code in GATEWAY_ERROR_CODES else e.code
            return JSONResponse(content=_jsonrpc_error(msg_id, code, e.message), status_code=200)
        except (httpx.HTTPError, UpstreamResponseError) as e:
            # The upstream failed (HTTP error, timeout, unreachable, unreadable
            # reply). The agent gets a short, secret-free reason; the full error
            # is audited and logged.
            # httpx errors carry the request URL, which may hold a credential
            # (?api_key=...), so they are recorded by reason, never by str(e).
            reason = describe_discovery_error(e, TOOL_CALL_TIMEOUT_SECONDS)
            detail = str(e) if isinstance(e, UpstreamResponseError) else f"{reason} ({type(e).__name__})"
            await _audit("error", detail, True)
            logger.warning("MCP upstream failed: tool=%s org=%s error=%s", tool_name, org_id, detail)
            return JSONResponse(
                content=_jsonrpc_error(msg_id, -32603, f"Upstream MCP server error: {reason}"),
                status_code=200,
            )
        except ValueError as e:
            await _audit("error", str(e), True)
            # Return a generic JSON-RPC error message to avoid leaking internal
            # exception details to the client; the original error is logged/audited.
            return JSONResponse(content=_jsonrpc_error(msg_id, -32602, "Invalid params"), status_code=200)
        except HTTPException:
            raise
        except Exception as e:
            await _audit("error", str(e), True)
            logger.error("MCP tool call failed: tool=%s org=%s error=%s", tool_name, org_id, e, exc_info=True)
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

    # A still-pending request whose expiry has passed is dead — it can no longer
    # be decided (decide_approval requires expires_at > NOW()). Report it as
    # "expired" so a poller stops waiting instead of seeing "pending" forever.
    status_value = approval["status"]
    expires_at = approval.get("expires_at")
    if status_value == "pending" and expires_at is not None and expires_at <= datetime.now(timezone.utc):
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
