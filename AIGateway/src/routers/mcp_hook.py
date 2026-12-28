"""
Native tool-call hook endpoint — adjudicates a coding agent's own tool calls
(e.g. Claude Code's built-in Bash) WITHOUT forwarding or executing them.

    POST /v1/mcp/hook  -> {"decision": "allow" | "deny" | "approval_required" | "rate_limited", ...}

Authenticated via agent keys (sk-mcp-*). When the key opts in
(apply_tool_lists_to_hook), its allowed_tools / blocked_tools lists are checked
first (violation -> deny). The lists were written for MCP proxy tools, so a key
that has not opted in skips them here. Reuses the existing MCP guardrail scan,
audit log, rate limiter, and approval flow. MASK detections are treated as DENY.
require_approval rules (matched in the hook-only mcp_approval_match module) create
an approval request and tell the caller to poll. A call over the rate limit is a
deny when the key has block_over_rate_limit (the default for new keys); for other
keys it is a distinct decision, so the adapter can apply its infra fail-mode.

A monitor-only agent key (enforcement_mode = 'monitor') is always allowed (rate
limit aside); what would have happened is returned under "monitored" and
recorded as a would_block / would_need_approval audit row.
"""

import json
import logging
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import JSONResponse

from config import settings
from crud.mcp_approvals import create_approval_request, get_active_request
from services.mcp_audit_service import log_tool_call, update_tool_result
from services.mcp_approval_match import check_require_approval
from services.guardrail_service import GuardrailScanError
from services.mcp_guardrail_service import (
    FAILED_CHECK_REASON,
    NO_CALL_REASON,
    PII_UNAVAILABLE_DETAIL,
    UNREADABLE_CALL_REASON,
    CallMasking,
    blocking_rule,
    load_input_rules,
    malformed_call,
    mask_result_text,
    scan_tool_input,
)
from services.mcp_monitor import (
    SOURCE_APPROVAL_RULE,
    SOURCE_GUARDRAIL,
    SOURCE_TOOL_ACL,
    WOULD_BLOCK,
    WOULD_NEED_APPROVAL,
    is_monitor,
    monitored_payload,
    most_severe,
    outcome,
    outcome_events,
)
from services.mcp_proxy_service import extract_agent_key, enforce_mcp_rate_limits, tool_acl_violation
from utils.agent_path import AGENT_TOOLS, agent_answer, called_agent, hook_agent_path
from utils.agent_run_id import UNKNOWN_TOOL, shown_tool_name
from utils.mcp_arguments import hash_arguments
from utils.pg_text import distinct_names, error_name, storable_text, text_as_sent
from utils.notifications import notify_approval_pending
from utils.rate_limit import RateLimiterUnavailable

logger = logging.getLogger("uvicorn")

# Returned when the rate limit cannot be checked. Always a deny: adapters fail
# open on "rate_limited" and on any non-200, so either would run the command.
RATE_LIMITER_UNAVAILABLE_REASON = "rate limiter unavailable"
RATE_LIMIT_EXCEEDED_REASON = "rate limit exceeded"

router = APIRouter()


@dataclass
class PolicyHit:
    """One policy that stops (or would stop) a native tool call."""

    kind: str  # "tool_acl" (key tool lists) | "deny" (guardrail block / mask) | "approval" (require_approval rule)
    reason: str
    rule_id: int | None = None
    rule_name: str | None = None
    detections: list = field(default_factory=list)  # deny only
    approval_rule: dict | None = None  # approval only
    audit_summary: str | None = None  # tool_acl only: names the key's lists

    def as_outcome(self) -> dict:
        """The monitor-mode record of this hit."""
        if self.kind == "tool_acl":
            return outcome(WOULD_BLOCK, self.reason, SOURCE_TOOL_ACL)
        if self.kind == "deny":
            return outcome(WOULD_BLOCK, self.reason, SOURCE_GUARDRAIL, self.rule_id, self.rule_name)
        return outcome(
            WOULD_NEED_APPROVAL,
            f"rule '{self.rule_name}' requires approval" if self.rule_name else "a rule requires approval",
            SOURCE_APPROVAL_RULE,
            self.rule_id,
            self.rule_name,
        )


def applies_tool_lists_to_hook(agent_key: dict) -> bool:
    """True when the key opted in to having its tool lists checked on native
    tool calls. A missing value (row read before migration a0015) means no."""
    return agent_key.get("apply_tool_lists_to_hook") is True


def _tool_acl_hit(agent_key: dict, tool_name: str) -> PolicyHit | None:
    """The key's allowed / blocked lists, when the key applies them to the hook."""
    if not applies_tool_lists_to_hook(agent_key) or not tool_acl_violation(agent_key, tool_name):
        return None
    allowed = agent_key.get("allowed_tools") or []
    blocked = agent_key.get("blocked_tools") or []
    lists = []
    if allowed:
        lists.append(f"allowed: {', '.join(map(str, allowed))}")
    if blocked:
        lists.append(f"blocked: {', '.join(map(str, blocked))}")
    return PolicyHit(
        kind="tool_acl",
        reason=f"Tool '{tool_name}' is not allowed for this agent key",
        audit_summary=f"tool not permitted by agent key ({'; '.join(lists)})",
    )


async def evaluate_hook_policies(
    org_id: int,
    tool_name: str,
    arguments: dict,
    *,
    agent_key: dict,
    first_only: bool,
    malformed: str | None = None,
) -> list[PolicyHit]:
    """Evaluate one native tool call: whether it is malformed (the reason, from
    malformed_call; tool_name is then the name as it is shown), the key's tool
    lists (only when the key opted in), the guardrails, then the
    require_approval rules. Read-only: creates no approval request and sends
    nothing. The key's id scopes the guardrails and approval rules.

    first_only=True (enforce mode) returns as soon as a policy hits, so a
    tool-list or guardrail deny skips the later checks. first_only=False
    (monitor mode) evaluates all of them and returns every hit, in that order.
    """
    hits: list[PolicyHit] = []
    agent_key_id = agent_key["id"]

    if malformed:
        hits.append(PolicyHit(kind="deny", reason=malformed))
        if first_only:
            return hits

    acl_hit = _tool_acl_hit(agent_key, tool_name)
    if acl_hit:
        hits.append(acl_hit)
        if first_only:
            return hits

    # field_aware: native file-write tools are scanned only on written content
    # (Write.content, Edit.new_string, ...), not old_string/file_path. This applies
    # to PII, content-filter AND prompt-injection on the hook path — injection in a
    # removed line or a path is intentionally not scanned (we gate what is written).
    scan_result = await scan_tool_input(
        org_id, tool_name, arguments, field_aware=True, agent_key_id=agent_key_id
    )
    # A mask rule can't rewrite a command/file the agent itself executes, so on the
    # hook path a mask detection is escalated to a hard deny. An org that configured
    # a PII rule as action="mask" (fine on the LLM proxy) therefore BLOCKS matching
    # native tool calls rather than masking them — intentional, surfaced in the reason.
    mask_hit = any(getattr(d, "action", None) == "mask" for d in scan_result.detections)
    if scan_result.blocked or mask_hit:
        reason = scan_result.block_reason
        if not reason and mask_hit:
            reason = "mask rule matched (masking not supported for native tool calls)"
        # Record the rule that caused the deny (a mask hit counts here, since the
        # hook escalates it) so the Activity log can show why the call stopped.
        rule_id, rule_name = blocking_rule(scan_result, include_mask=True)
        hits.append(PolicyHit(
            kind="deny",
            reason=reason or "policy violation",
            rule_id=rule_id,
            rule_name=rule_name,
            detections=[
                {"rule": d.guardrail_type, "action": d.action, "snippet": d.entity_type}
                for d in scan_result.detections
            ],
        ))
        if first_only:
            return hits

    approval_rule = await check_require_approval(
        org_id, tool_name, arguments, agent_key_id=agent_key_id
    )
    if approval_rule:
        hits.append(PolicyHit(
            kind="approval",
            reason="",
            rule_id=approval_rule.get("id"),
            rule_name=approval_rule.get("name"),
            approval_rule=approval_rule,
        ))
    return hits


class UnreadableBody(HTTPException):
    """The body may be JSON, but it is more than the parser takes."""


async def _json_object(request: Request) -> dict:
    """The request body, which must be a JSON object (400 otherwise)."""
    try:
        body = await request.json()
    except Exception as e:
        # What is no JSON has an error of its own; ValueError is a number with
        # more digits than Python reads.
        if isinstance(e, RecursionError) or type(e) is ValueError:
            raise UnreadableBody(status_code=400, detail="Invalid JSON body")
        raise HTTPException(status_code=400, detail="Invalid JSON body")
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="request body must be a JSON object")
    return body


def _misshapen(tool_name, arguments, session_id, tool_use_id) -> str | None:
    """Why the fields of a call are not what a call has, or None."""
    if not isinstance(tool_name, str) or not tool_name:
        return "tool_name must be a non-empty string"
    if not isinstance(arguments, dict):
        return "arguments must be an object"
    for name, value in (("session_id", session_id), ("tool_use_id", tool_use_id)):
        if value is not None and not isinstance(value, str):
            return f"{name} must be a string"
    return None


class AuditRowMissing(Exception):
    """No audit row could be written for a call that may run."""


# Outcome event detail when the tool result could not be masked and so was not stored.
RESULT_NOT_STORED_DETAIL = "Result not stored: it could not be masked"

# The shell tool of Claude Code, and its name in the tasks and chats of Claude Desktop.
SHELL_TOOLS = ("Bash", "mcp__workspace__bash")

@router.post("/v1/mcp/hook")
async def mcp_hook(request: Request):
    """Adjudicate a native tool call. Never forwards or executes it."""
    agent_key = await extract_agent_key(request)
    org_id = agent_key["organization_id"]

    # The agent can have caused whatever is wrong with the body, and a 400 would
    # let the command run: it is a malformed call.
    problem, body = None, {}
    try:
        body = await _json_object(request)
    except UnreadableBody:
        problem = UNREADABLE_CALL_REASON
    except HTTPException:
        problem = NO_CALL_REASON

    tool_name = body.get("tool_name")
    arguments = body.get("arguments")
    if arguments is None:
        arguments = {}
    session_id = body.get("session_id")
    tool_use_id = body.get("tool_use_id")

    problem = problem or _misshapen(tool_name, arguments, session_id, tool_use_id)
    if problem:
        # What has the right shape is still checked for a monitor-only key.
        tool_name = tool_name if isinstance(tool_name, str) and tool_name else UNKNOWN_TOOL
        arguments = arguments if isinstance(arguments, dict) else {}
        session_id = session_id if isinstance(session_id, str) else None
        tool_use_id = tool_use_id if isinstance(tool_use_id, str) else None

    # For the log only. Fields that cannot be read are left out, never a deny.
    agent_path = hook_agent_path(body)

    async def _write_row(
        status: str,
        summary: str,
        decided_detail: str,
        is_error: bool = False,
        matched_rule_id: int | None = None,
        matched_rule_name: str | None = None,
        extra_events: list | None = None,
        with_arguments: bool = True,
    ):
        events = [
            {"type": "received", "at": received_at},
            *(extra_events or []),
            {"type": "decided", "at": datetime.now(timezone.utc).isoformat(), "detail": decided_detail},
        ]
        stored = await masking.stored_arguments() if with_arguments else None
        # From the masked copy: the name can be one of the arguments.
        to_agent = called_agent(body, tool_name, stored)
        await log_tool_call(
            organization_id=org_id,
            agent_key_id=agent_key["id"],
            server_id=None,
            tool_name=tool_name,
            arguments=stored,
            result_status=status,
            result_summary=summary,
            is_error=is_error,
            latency_ms=int((time.time() - start_time) * 1000),
            session_id=session_id,
            agent_run_path=agent_path,
            metadata={"called_agent": to_agent} if to_agent else None,
            tool_use_id=tool_use_id,
            events=events,
            matched_rule_id=matched_rule_id,
            matched_rule_name=matched_rule_name,
            raise_errors=True,
        )

    async def _audit_safely(*args, with_arguments: bool = True, **fields) -> bool:
        """The audit row of an answer that stands whatever happens to it: once
        more without the arguments when it fails, then only a line in the log.
        Whether there is a row."""
        for with_them in (True, False) if with_arguments else (False,):
            try:
                await _write_row(*args, with_arguments=with_them, **fields)
                return True
            except Exception as e:
                logger.error("MCP hook audit row failed: org=%s error=%s", org_id, error_name(e))
        return False

    async def _audit(status: str, summary: str, decided_detail: str, **fields):
        """The audit row for an enforce key. Arguments that cannot be masked are
        a failed check. Without a row only a deny stands: adapters can let the
        command run on every other answer."""
        await masking.stored_arguments()
        if not await _audit_safely(status, summary, decided_detail, **fields) and decided_detail not in ("deny", "error"):
            raise AuditRowMissing()

    start_time = time.time()
    received_at = datetime.now(timezone.utc).isoformat()
    sent_name, tool_name = tool_name, shown_tool_name(tool_name)
    # The hook never forwards the call, but the audit row and an approval
    # request store the arguments: masked, as on the MCP proxy (null when they
    # cannot be fully masked).
    masking = CallMasking(org_id, tool_name, arguments, agent_key["id"], load_input_rules)
    monitor = is_monitor(agent_key)
    # Adapters run the command on any answer but a 200, so whatever fails from
    # here on is a deny.
    try:
        malformed = problem or malformed_call(sent_name, arguments)
        if monitor:
            return await _monitor_hook(agent_key, org_id, tool_name, arguments, _audit_safely, masking, malformed)
        return await _enforce_hook(agent_key, org_id, tool_name, arguments, _audit, masking, malformed)
    except Exception as e:
        logger.error("MCP hook check failed: org=%s error=%s", org_id, error_name(e))
        if monitor:
            # Its rate limit was checked: _monitor_hook answers for all before that.
            return await _monitor_answer([_failed_check()], _audit_safely)
        await _audit_safely(
            "error", f"Hook deny: {FAILED_CHECK_REASON}", "error", is_error=True, with_arguments=False
        )
        return _deny(FAILED_CHECK_REASON)


def _deny(reason: str, **fields) -> JSONResponse:
    return JSONResponse(content={"decision": "deny", "reason": reason, **fields})


def _failed_check() -> dict:
    """The monitor-mode record of a check that failed."""
    return outcome(WOULD_BLOCK, FAILED_CHECK_REASON, SOURCE_GUARDRAIL)


async def _rate_limit_answer(agent_key: dict, tool_name: str, _audit, events: list | None = None):
    """The audited answer when the rate limit stops the call or cannot be
    checked, else None.

    Checked with fail_open=False whatever RATE_LIMIT_FAIL_MODE says: when Redis
    cannot answer the call is denied, not reported as rate_limited.

    Over the limit, an enforce key with block_over_rate_limit gets a deny, which
    every adapter obeys. Any other key gets rate_limited, as does one whose row
    was read without that column. The audit status is rate_limited for both."""
    try:
        await enforce_mcp_rate_limits(agent_key, tool_name, fail_open=False)
    except RateLimiterUnavailable:
        await _audit(
            "error", "Hook deny: rate limiter unavailable", "error", is_error=True, extra_events=events
        )
        return _deny(RATE_LIMITER_UNAVAILABLE_REASON)
    except Exception as e:
        if isinstance(e, HTTPException) and e.status_code == 429:
            if agent_key.get("block_over_rate_limit") is True and not is_monitor(agent_key):
                await _audit(
                    "rate_limited", f"Hook deny: {RATE_LIMIT_EXCEEDED_REASON}", "deny", extra_events=events
                )
                return _deny(RATE_LIMIT_EXCEEDED_REASON)
            await _audit("rate_limited", "Hook rate limited", "rate_limited", extra_events=events)
            return JSONResponse(content={"decision": "rate_limited", "reason": RATE_LIMIT_EXCEEDED_REASON})
        # Any other error must not escape to a 500 (the adapter treats a non-200
        # as fail-open and would run the command). Audit and deny instead.
        detail = e.detail if isinstance(e, HTTPException) else error_name(e)
        logger.error("MCP hook rate limit check failed: error=%s", error_name(e))
        await _audit(
            "error", f"Hook error during rate-limit check: {detail}", "error", is_error=True, extra_events=events
        )
        return _deny(FAILED_CHECK_REASON)
    return None


async def _enforce_hook(
    agent_key: dict, org_id: int, tool_name: str, arguments: dict, _audit, masking: CallMasking,
    malformed: str | None,
) -> JSONResponse:
    """The answer for an enforce key. Every answer is built before its audit row
    is written, so a row never tells of one that was not given."""
    # ── Policy: malformed call, tool lists (opted-in keys only), guardrail
    #    (block / mask -> deny), then require_approval ─────────────────────────
    # Policy (block / mask / require_approval) is evaluated BEFORE the rate
    # limit so a rate-limited agent cannot burst past its cap to get a
    # policy-violating command allowed (adapters fail open on rate_limited).
    # Enforce mode stops at the first hit, exactly as before.
    hits = await evaluate_hook_policies(
        org_id, tool_name, arguments, agent_key=agent_key, first_only=True, malformed=malformed
    )
    hit = hits[0] if hits else None
    if hit and hit.kind == "tool_acl":
        answer = _deny(hit.reason)
        await _audit("blocked", f"Hook deny: {hit.audit_summary}", "deny")
        return answer
    if hit and hit.kind == "deny":
        answer = _deny(hit.reason, detections=hit.detections)
        await _audit(
            "blocked",
            f"Hook deny: {hit.reason}",
            "deny",
            matched_rule_id=hit.rule_id,
            matched_rule_name=hit.rule_name,
        )
        return answer

    # ── require_approval (hook-only matcher): create/reuse approval request ──
    approval_rule = hit.approval_rule if hit else None
    human_approved = False
    if approval_rule:
        args_hash = hash_arguments(arguments)
        # One query returns the latest non-expired approved-or-pending request.
        # native=True: only match native-hook approvals (tool_id IS NULL), never a
        # proxy approval for an upstream tool that happens to share this name+args.
        active = await get_active_request(org_id, agent_key["id"], tool_name, args_hash, native=True)

        if active and active["status"] == "approved":
            # Already approved for this exact call. Fall through to allow and skip
            # the rate limiter: a human said yes, so rate-limiting must not flip an
            # approved command to rate_limited or a deny and silently waste the approval.
            human_approved = True
        else:
            if active:  # an existing pending request — reuse it, don't re-notify
                approval = active
            else:
                # The approver sees the stored (masked) arguments. When they
                # cannot be fully masked no request is created and the call is
                # denied, as on the MCP proxy.
                mask_outcome = await masking.outcome()
                if mask_outcome.status != "ok":
                    answer = _deny(mask_outcome.refusal_reason(for_review=True))
                    await _audit(
                        "blocked",
                        f"Hook deny: {mask_outcome.audit_reason(for_review=True)}",
                        "deny",
                        matched_rule_id=mask_outcome.rule_id,
                        matched_rule_name=await masking.rule_name(mask_outcome.rule_id),
                    )
                    return answer
                expires_at = datetime.now(timezone.utc) + timedelta(
                    seconds=settings.mcp_approval_expiry_seconds
                )
                approval = await create_approval_request(org_id, {
                    "agent_key_id": agent_key["id"],
                    "tool_id": None,
                    "tool_name": tool_name,
                    "arguments": await masking.arguments_to_review(),
                    "arguments_hash": args_hash,
                    "expires_at": expires_at,
                })
                await notify_approval_pending(org_id, {
                    "approval_id": approval.get("id"),
                    "tool_name": tool_name,
                    "agent_key_id": agent_key["id"],
                    "agent_key_name": agent_key.get("name"),
                })
            exp = approval.get("expires_at")
            answer = JSONResponse(content={
                "decision": "approval_required",
                "approval_id": approval.get("id"),
                "poll_endpoint": f"/v1/mcp/approvals/{approval.get('id')}/status",
                "expires_at": exp.isoformat() if hasattr(exp, "isoformat") else str(exp),
            })
            await _audit(
                "approval_required",
                f"Approval request {approval.get('id')} created",
                "approval_required",
                matched_rule_id=approval_rule.get("id"),
                matched_rule_name=approval_rule.get("name"),
            )
            return answer

    # ── Rate limit (infra, not policy) ──────────────────────────────────────
    # Checked last: only a call that already passed every policy gate can be
    # reported as rate_limited, so the adapter's fail-open on rate_limited can
    # never release a command that a guardrail or approval rule would stop.
    # Skipped for a human-approved re-call so an approval is never wasted.
    if not human_approved:
        refused = await _rate_limit_answer(agent_key, tool_name, _audit)
        if refused is not None:
            return refused

    await _audit("success", "Hook allow", "allow")
    return JSONResponse(content={"decision": "allow"})


async def _monitor_hook(
    agent_key: dict, org_id: int, tool_name: str, arguments: dict, _audit, masking: CallMasking,
    malformed: str | None,
) -> JSONResponse:
    """Monitor-only key: evaluate every policy, never deny or pause the call.

    The key's tool lists (when it opted in with apply_tool_lists_to_hook), the
    guardrail scan and the require_approval match all run (in enforce mode the
    first hit returns before the later checks). A mask match is recorded
    through the scan, and arguments that cannot be masked for review are
    recorded as would_block when a require_approval rule matches, the one
    case where an enforce key's call is denied for that. A malformed call and a
    check that fails are recorded as would_block too. No approval request
    is created, reused or notified. The rate limit is still enforced:
    it protects the gateway rather than expressing policy, so a limit that
    cannot be checked (Redis down) denies the call here too.
    """
    try:
        hits = await evaluate_hook_policies(
            org_id, tool_name, arguments, agent_key=agent_key, first_only=False, malformed=malformed
        )
        outcomes = [h.as_outcome() for h in hits]
        if any(h.kind == "approval" for h in hits):
            mask_outcome = await masking.outcome()
            if mask_outcome.status != "ok":
                outcomes.append(outcome(
                    WOULD_BLOCK,
                    f"Hook deny: {mask_outcome.audit_reason(for_review=True)}",
                    SOURCE_GUARDRAIL,
                    mask_outcome.rule_id,
                    await masking.rule_name(mask_outcome.rule_id),
                ))
    except Exception as e:
        logger.error("MCP hook check failed: org=%s error=%s", org_id, error_name(e))
        outcomes = [_failed_check()]

    refused = await _rate_limit_answer(agent_key, tool_name, _audit, outcome_events(outcomes))
    return refused if refused is not None else await _monitor_answer(outcomes, _audit)


async def _monitor_answer(outcomes: list[dict], _audit) -> JSONResponse:
    """The audited allow for a monitor-only key, with what would have happened."""
    if not outcomes:
        await _audit("success", "Hook allow", "allow")
        return JSONResponse(content={"decision": "allow"})

    answer = JSONResponse(content={"decision": "allow", "monitored": monitored_payload(outcomes)})
    chosen = most_severe(outcomes)
    # Same summary as a normal allow; the would-outcomes live in the status,
    # the matched rule and the events timeline.
    await _audit(
        chosen["status"],
        "Hook allow",
        "allow",
        matched_rule_id=chosen["rule_id"],
        matched_rule_name=chosen["rule_name"],
        extra_events=outcome_events(outcomes),
    )
    return answer


MCP_RESULT_CAP_BYTES = getattr(settings, "mcp_result_cap_bytes", 10240)
# Characters past the cap that are masked too, so a value straddling the cap
# is recognised whole before the stored text is cut.
RESULT_MASK_MARGIN_CHARS = 1000


@router.post("/v1/mcp/hook/result")
async def mcp_hook_result(request: Request):
    """Receive a PostToolUse result and attach it to the existing audit row.
    Never executes anything. Best-effort: returns 200 even when no row matches."""
    agent_key = await extract_agent_key(request)
    org_id = agent_key["organization_id"]
    body = await _json_object(request)

    session_id = body.get("session_id")
    tool_use_id = body.get("tool_use_id")
    tool_name = body.get("tool_name")
    tool_response = body.get("tool_response")
    if not isinstance(session_id, str) or not session_id or not isinstance(tool_use_id, str) or not tool_use_id:
        raise HTTPException(status_code=400, detail="session_id and tool_use_id (str) are required")
    if tool_name is None:
        tool_name = "unknown"
    elif not isinstance(tool_name, str) or not tool_name:
        raise HTTPException(status_code=400, detail="tool_name must be a non-empty string")

    # ensure_ascii=False so rules match non-ASCII text as written, not as
    # \uXXXX escapes. A NUL is the character here, which mask_result_text checks
    # and leaves out: no row can hold one.
    answer = agent_answer(tool_name, tool_response, MCP_RESULT_CAP_BYTES)
    is_text = isinstance(answer, str) and not isinstance(tool_response, str)
    if is_text:
        serialized = text_as_sent(answer)
    else:
        serialized = text_as_sent(json.dumps(answer, ensure_ascii=False)) if answer is not None else "{}"
    was_cut = len(serialized) > MCP_RESULT_CAP_BYTES + RESULT_MASK_MARGIN_CHARS
    truncated = was_cut or len(storable_text(serialized).encode("utf-8")) > MCP_RESULT_CAP_BYTES
    # Only a window a little longer than MCP_RESULT_CAP_BYTES is masked, then
    # cut to the cap at the last whitespace or placeholder end, so a value that
    # straddles the cap is neither stored in part nor left unmasked. It fails
    # closed: when a rule cannot be checked no result is stored, never the raw one.
    masking_failed = False
    not_stored_detail = RESULT_NOT_STORED_DETAIL
    try:
        masked = await mask_result_text(
            org_id,
            serialized[:MCP_RESULT_CAP_BYTES + RESULT_MASK_MARGIN_CHARS],
            agent_key_id=agent_key["id"],
            max_bytes=MCP_RESULT_CAP_BYTES,
            was_cut=was_cut,
        )
    except Exception as e:
        logger.error("MCP hook result masking failed: tool=%s org=%s", tool_name, org_id, exc_info=True)
        masking_failed = True
        if isinstance(e, GuardrailScanError) and e.pii_unavailable:
            not_stored_detail = f"{RESULT_NOT_STORED_DETAIL} ({PII_UNAVAILABLE_DETAIL})"
        stored = None
    if not masking_failed:
        try:
            # Names that are the same without a NUL, or masked, are all kept.
            stored = masked if is_text else json.loads(masked, object_pairs_hook=distinct_names)
        except Exception:
            logger.warning("masked tool result is not JSON; storing as _raw")
            stored = {"_raw": masked}

    now = datetime.now(timezone.utc).isoformat()
    # {"error": ...} is how the SDKs (and any other client) report a failed
    # call, so it counts as failed whatever the tool. A null error is not one.
    reported_error = isinstance(tool_response, dict) and tool_response.get("error") is not None
    if reported_error:
        outcome = {"type": "failed", "at": now}
    elif tool_name in SHELL_TOOLS and isinstance(tool_response, dict) and tool_response.get("interrupted"):
        outcome = {"type": "interrupted", "at": now}
    elif tool_name in AGENT_TOOLS and isinstance(tool_response, dict) and tool_response.get("status") == "async_launched":
        # It works in the background: this is no answer, and none will follow.
        outcome = {"type": "started", "at": now}
    elif tool_name in ("Write", "Edit") and isinstance(tool_response, dict) and tool_response.get("success") is False:
        outcome = {"type": "failed", "at": now}
    else:
        outcome = {"type": "completed", "at": now}
    if masking_failed:
        outcome["detail"] = not_stored_detail

    status = await update_tool_result(
        organization_id=org_id,
        session_id=session_id,
        tool_use_id=tool_use_id,
        agent_key_id=agent_key["id"],
        result_response=stored,
        result_truncated=truncated,
        outcome_event=outcome,
    )
    if status == "forbidden":
        raise HTTPException(status_code=403, detail="result does not belong to this agent key")
    if status == "error":
        raise HTTPException(status_code=500, detail="failed to store tool result")
    return JSONResponse(content={"status": status})
