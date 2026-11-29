"""
MCP Gateway guardrails — input scanning, prompt injection detection,
anomaly detection, and circuit breakers for MCP tool calls.
"""

import json
import logging
import re
import time
from dataclasses import dataclass, field
from typing import Optional

from sqlalchemy import text

from database.db import get_db
from services.guardrail_service import (
    REDOS_SCAN_CAP,
    ScanResult,
    detect_text,
    mask_text,
    run_on_scan_thread,
    scan_chunks,
    scan_text_async,
)
from utils.mcp_tool_content import extract_scannable_content
from utils.redis import get_redis, log_fail_open

logger = logging.getLogger("uvicorn")


# ─── Prompt Injection Detection ─────────────────────────────────────────────

INJECTION_PATTERNS = [
    ("ignore_previous_instructions", re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.IGNORECASE)),
    ("ignore_above_instructions", re.compile(r"ignore\s+(all\s+)?above\s+instructions", re.IGNORECASE)),
    ("disregard_previous", re.compile(r"disregard\s+(all\s+)?previous", re.IGNORECASE)),
    ("persona_override_you_are", re.compile(r"you\s+are\s+now\s+a", re.IGNORECASE)),
    ("persona_override_act_as", re.compile(r"act\s+as\s+(if\s+you\s+are|a)\s+", re.IGNORECASE)),
    ("chatml_start_token", re.compile(r"<\|im_start\|>", re.IGNORECASE)),
    ("chatml_end_token", re.compile(r"<\|im_end\|>", re.IGNORECASE)),
    ("system_role_injection", re.compile(r"\bsystem:\s*", re.IGNORECASE)),
    ("admin_override", re.compile(r"ADMIN\s*OVERRIDE", re.IGNORECASE)),
    ("jailbreak", re.compile(r"jailbreak", re.IGNORECASE)),
]


def _check_prompt_injection(input_text: str, strict: bool = False) -> list[str]:
    """Check text for common prompt injection patterns. Returns list of matched pattern names.

    strict: check the whole text in overlapping windows of REDOS_SCAN_CAP
    characters (see scan_chunks) instead of only the first window, and let a
    pattern error propagate."""
    if not input_text:
        return []
    if strict:
        windows = [w for _offset, w in scan_chunks(input_text)]
    else:
        # Limit scan length to prevent ReDoS (shared cap, same as the other matchers).
        windows = [input_text[:REDOS_SCAN_CAP]]
    matched: list[str] = []
    for name, pattern in INJECTION_PATTERNS:
        try:
            if any(pattern.search(w) for w in windows):
                matched.append(name)
        except Exception:
            if strict:
                raise
    return matched


# ─── MCP Tool Input Scanning ───────────────────────────────────────────────

async def scan_tool_input(
    org_id: int,
    tool_name: str,
    arguments: dict,
    field_aware: bool = False,
    *,
    # Required, so no caller can forget it: a call without the agent key would
    # silently skip every rule scoped to specific agents.
    agent_key_id: Optional[int],
    input_rules: Optional["InputRules"] = None,
) -> ScanResult:
    """
    Scan MCP tool call arguments through org guardrail rules.

    Fetches active MCP guardrail rules from ai_gateway_mcp_guardrail_rules,
    runs existing scan_text() for PII/content filter checks, and additionally
    checks for prompt injection patterns.

    field_aware: when True (the native tool-call hook), scan only the content
    a file-write tool actually writes (Write.content, Edit.new_string, ...).
    Default False keeps the full-argument scan, which the MCP proxy relies on:
    an upstream MCP tool that happens to be named "Write"/"Edit" must NOT have
    its arguments narrowed by the file-write field map.

    input_rules: the rules already loaded for this call (load_input_rules), so
    a caller that also masks uses one rule set. Loaded here when not given.
    """
    scannable = extract_scannable_content(tool_name, arguments) if field_aware else arguments
    input_text = _flatten_arguments(scannable)

    if not input_text.strip():
        return ScanResult()

    start_time = time.time()

    if input_rules is None:
        input_rules = await load_input_rules(org_id, tool_name, agent_key_id=agent_key_id)
    mcp_rules, guardrail_settings = input_rules.rules, input_rules.settings
    transformed_rules = _text_scan_rules(mcp_rules)

    # Run existing scan_text for PII + content filter rules
    result = await scan_text_async(
        text=input_text,
        guardrail_rules=transformed_rules,
        settings=guardrail_settings,
    )

    # Check for prompt injection patterns
    injection_rule = _injection_rule(mcp_rules)
    if injection_rule:
        matched_patterns = _check_prompt_injection(input_text)
        if matched_patterns:
            injection_action = injection_rule.get("action", "block")
            from services.guardrail_service import Detection

            for pattern_name in matched_patterns:
                result.detections.append(
                    Detection(
                        guardrail_id=injection_rule.get("id"),
                        guardrail_type="prompt_injection",
                        entity_type=pattern_name,
                        action=injection_action,
                        matched_text=pattern_name,
                        start=0,
                        end=0,
                        score=1.0,
                    )
                )

            # Keep an earlier block's reason: the reason describes the first
            # blocking detection, which is the rule blocking_rule() records.
            if injection_action == "block" and not result.blocked:
                result.blocked = True
                result.block_reason = (
                    f"prompt_injection: {matched_patterns[0]} detected"
                )

    result.rule_names = {r["id"]: r["name"] for r in mcp_rules}
    result.execution_time_ms = int((time.time() - start_time) * 1000)
    return result


def _flatten_arguments(arguments: dict) -> str:
    """The text a scan reads: top-level strings as they are, top-level numbers
    in their string form, nested objects and lists as JSON (numbers included),
    one per line. Booleans and nulls are not scanned."""
    text_parts: list[str] = []
    for value in arguments.values():
        if isinstance(value, str):
            text_parts.append(value)
        elif isinstance(value, bool) or value is None:
            continue
        elif isinstance(value, (int, float)):
            text_parts.append(str(value))
        elif isinstance(value, (dict, list)):
            text_parts.append(json.dumps(value))
    return "\n".join(text_parts)


@dataclass
class InputRules:
    """The active MCP guardrail rules for one call (tool and agent key) and
    the org's guardrail settings."""

    rules: list[dict] = field(default_factory=list)
    settings: dict = field(default_factory=dict)

    @property
    def mask_rules(self) -> list[dict]:
        """The rules that can produce a mask match (see _can_mask)."""
        return [r for r in self.rules if _can_mask(r)]

    def rule_name(self, rule_id: Optional[int]) -> Optional[str]:
        return next((r["name"] for r in self.rules if r["id"] == rule_id), None)


async def load_input_rules(
    org_id: int,
    tool_name: str,
    *,
    # Required for the same reason as in scan_tool_input.
    agent_key_id: Optional[int],
) -> InputRules:
    """The org's active MCP guardrail rules for this tool and agent key, and
    its guardrail settings."""
    async with get_db() as db:
        rules_result = await db.execute(
            text("""
                SELECT id, name, rule_type, config, scope, action,
                       applies_to_tools, is_active
                FROM ai_gateway_mcp_guardrail_rules
                WHERE organization_id = :org_id
                  AND is_active = true
                  AND (
                      applies_to_tools IS NULL
                      OR array_length(applies_to_tools, 1) IS NULL
                      OR :tool_name = ANY(applies_to_tools)
                  )
                  AND (
                      agent_scope = 'all'
                      OR :agent_key_id = ANY(applies_to_agent_keys)
                  )
                ORDER BY created_at
            """),
            {"org_id": org_id, "tool_name": tool_name, "agent_key_id": agent_key_id},
        )
        mcp_rules = [dict(r) for r in rules_result.mappings().fetchall()]

        # Also fetch org-level guardrail settings (reuse existing table)
        settings_result = await db.execute(
            text("""
                SELECT pii_on_error, content_filter_on_error,
                       pii_replacement_format, content_filter_replacement,
                       log_retention_days, log_request_body, log_response_body
                FROM ai_gateway_guardrail_settings
                WHERE organization_id = :org_id
            """),
            {"org_id": org_id},
        )
        settings_row = settings_result.mappings().fetchone()
        guardrail_settings = dict(settings_row) if settings_row else {}
    return InputRules(mcp_rules, guardrail_settings)


def _text_scan_rules(mcp_rules: list[dict]) -> list[dict]:
    """The PII and content filter rules in the shape scan_text expects
    (rule_type -> guardrail_type)."""
    transformed_rules: list[dict] = []
    for rule in mcp_rules:
        rule_type = rule.get("rule_type", "")
        if rule_type in ("pii", "content_filter"):
            transformed_rules.append({
                "id": rule["id"],
                "guardrail_type": rule_type,
                "name": rule["name"],
                "config": rule.get("config") or {},
                "scope": rule.get("scope", "input"),
                "action": rule.get("action", "block"),
                "is_active": True,
            })
    return transformed_rules


def _injection_rule(mcp_rules: list[dict]) -> Optional[dict]:
    """The prompt injection rule that decides a match. The strictest one wins:
    a block rule (for example one scoped to this agent) over an earlier mask rule."""
    injection_rules = [r for r in mcp_rules if r.get("rule_type") == "prompt_injection"]
    if not injection_rules:
        return None
    return next(
        (r for r in injection_rules if r.get("action", "block") == "block"),
        injection_rules[0],
    )


def _can_mask(rule: dict) -> bool:
    """Whether a rule can produce a mask match: a mask rule, or a PII rule with
    an entity set to mask."""
    if rule.get("action") == "mask":
        return True
    entities = (rule.get("config") or {}).get("entities")
    return (
        rule.get("rule_type") == "pii"
        and isinstance(entities, dict)
        and "mask" in entities.values()
    )


def _mask_leaves(value, rules: list[dict], settings: dict, mask_injection: bool):
    """value with every string inside it masked, at any depth. Object keys and
    non-string values are kept as they are (the re-scan in _mask_arguments_sync
    catches a match left in them). A string that cannot be checked raises
    GuardrailScanError; no value is skipped."""
    if isinstance(value, str):
        masked = mask_text(value, rules, settings) if rules else value
        if mask_injection:
            replacement = settings.get("content_filter_replacement") or "[REDACTED]"
            for _name, pattern in INJECTION_PATTERNS:
                masked = pattern.sub(replacement, masked)
        return masked
    if isinstance(value, dict):
        return {k: _mask_leaves(v, rules, settings, mask_injection) for k, v in value.items()}
    if isinstance(value, list):
        return [_mask_leaves(v, rules, settings, mask_injection) for v in value]
    return value


def _replacement_spans(text_in: str, settings: dict) -> list[tuple[int, int]]:
    """Where the placeholders masking writes appear in text_in: the content
    filter replacement and the PII format (ENTITY_TYPE standing for any entity
    name), with the same defaults _apply_mask uses."""
    patterns = [re.escape(settings.get("content_filter_replacement", "[REDACTED]") or "[REDACTED]")]
    pii_format = settings.get("pii_replacement_format", "<ENTITY_TYPE>") or "<ENTITY_TYPE>"
    patterns.append(re.escape(pii_format).replace("ENTITY_TYPE", "[A-Z_]+"))
    return [
        (m.start(), m.end())
        for p in patterns
        for m in re.finditer(p, text_in)
        if m.end() > m.start()
    ]


def _inside_a_placeholder(start: int, end: int, spans: list[tuple[int, int]]) -> bool:
    return any(s <= start and end <= e for s, e in spans)


def _mask_arguments_sync(
    arguments: dict, rules: list[dict], settings: dict, injection_rule: Optional[dict]
) -> tuple[dict, Optional[int]]:
    """Mask the arguments, then scan the result as scan_tool_input would. The
    masking is complete only when that scan finds no mask-action match left
    (one spanning two values, inside an object key or a number, or found only
    with the context of another value). A match that lies inside a placeholder
    masking wrote (a keyword rule for "redacted", say) is not a leftover.
    Returns the masked arguments and the id of a rule whose match is left
    (None when the masking is complete).

    Fails closed: both the masking and the re-scan are strict, so a rule that
    could not be checked raises GuardrailScanError instead of passing. Long
    text is scanned whole, in overlapping windows."""
    masked = _mask_leaves(arguments, rules, settings, injection_rule is not None)
    flat = _flatten_arguments(masked)
    placeholders = _replacement_spans(flat, settings)
    leftover = next(
        (
            d for d in detect_text(flat, rules, settings, strict=True)
            if d.action == "mask" and not _inside_a_placeholder(d.start, d.end, placeholders)
        ),
        None,
    )
    if leftover is not None:
        return masked, leftover.guardrail_id
    if injection_rule is not None and _check_prompt_injection(flat, strict=True):
        return masked, injection_rule["id"]
    return masked, None


async def mask_tool_arguments(
    arguments: dict,
    input_rules: InputRules,
) -> tuple[dict, Optional[int]]:
    """The tool call arguments with every mask-rule match replaced, for a call
    that is forwarded or stored (the MCP proxy), and the id of a mask rule
    whose match is still in them (None when the masking is complete).

    Only the rules that can mask (InputRules.mask_rules) take part: block-only
    rules stay with scan_tool_input and its on-error settings, so a block rule
    that cannot run does not stop the masking. Each string value, at any depth,
    is masked on its own (scan_tool_input's masked_text masks the flattened
    text, which cannot be mapped back onto the JSON), then the masked arguments
    are scanned again as a whole. When a mask-action match is still found
    there, the masking is incomplete and the caller must not forward or store
    the call; that rule's id is returned so the caller can record it. When no
    rule can mask, the arguments are returned unchanged without a scan.

    Raises GuardrailScanError when a mask rule could not be checked (fail closed)."""
    mask_rules = input_rules.mask_rules
    if not mask_rules:
        return arguments, None
    injection_rule = next(
        (r for r in mask_rules if r.get("rule_type") == "prompt_injection"), None
    )
    # A block prompt-injection rule wins over a mask one (see _injection_rule):
    # then the phrase is the input scan's to block, not this one's to mask.
    if injection_rule is not None and _injection_rule(input_rules.rules) is not injection_rule:
        injection_rule = None
    # Masking runs Presidio and the regexes, so it goes on the scan thread
    # like every other scan.
    return await run_on_scan_thread(
        _mask_arguments_sync,
        arguments,
        _text_scan_rules(mask_rules),
        input_rules.settings,
        injection_rule,
    )


def blocking_rule(
    result: ScanResult, *, include_mask: bool = False
) -> tuple[Optional[int], Optional[str]]:
    """The id and name of the rule that caused a block.

    That is the first detection whose action is "block" (the one block_reason
    describes), not simply the first detection, which can be a non-blocking mask
    hit. With include_mask (the hook path escalates a mask hit to a deny), a mask
    detection counts when nothing blocked outright.
    """
    detection = next((d for d in result.detections if d.action == "block"), None)
    if detection is None and include_mask:
        detection = next((d for d in result.detections if d.action == "mask"), None)
    if detection is None or detection.guardrail_id is None:
        return None, None
    return detection.guardrail_id, result.rule_names.get(detection.guardrail_id)


async def _load_result_rules(org_id: int, agent_key_id: Optional[int]) -> tuple[list[dict], dict]:
    """The PII and content filter rules that mask a stored tool result, every
    one set to mask, and the org's guardrail settings.

    Rules apply by agent scope, as on the input side. Tool scope is not applied:
    the result's tool name comes from the client, unauthenticated, while the
    agent key is the caller's own credential."""
    async with get_db() as db:
        rules_result = await db.execute(
            text("""
                SELECT id, name, rule_type, config, scope, action
                FROM ai_gateway_mcp_guardrail_rules
                WHERE organization_id = :org_id AND is_active = true
                  AND (
                      agent_scope = 'all'
                      OR :agent_key_id = ANY(applies_to_agent_keys)
                  )
                ORDER BY created_at
            """),
            {"org_id": org_id, "agent_key_id": agent_key_id},
        )
        mcp_rules = [dict(r) for r in rules_result.mappings().fetchall()]
        settings_result = await db.execute(
            text("""
                SELECT pii_on_error, content_filter_on_error,
                       pii_replacement_format, content_filter_replacement
                FROM ai_gateway_guardrail_settings
                WHERE organization_id = :org_id
            """),
            {"org_id": org_id},
        )
        settings_row = settings_result.mappings().fetchone()
        guardrail_settings = dict(settings_row) if settings_row else {}

    transformed_rules = []
    for r in mcp_rules:
        rule_type = r.get("rule_type")
        if rule_type not in ("pii", "content_filter"):
            continue
        cfg = dict(r.get("config") or {})
        # A result has already executed — "block" is meaningless. Force every
        # configured entity to "mask" so block-action rules still sanitize at rest
        # instead of short-circuiting scan_text into a blocked result (which would
        # return masked_text=None and leak the unmasked blob).
        entities = cfg.get("entities")
        if isinstance(entities, dict):
            cfg["entities"] = {k: "mask" for k in entities}
        transformed_rules.append({
            "id": r["id"],
            "guardrail_type": rule_type,
            "name": r["name"],
            "config": cfg,
            "scope": "output",
            "action": "mask",
            "is_active": True,
        })
    return transformed_rules, guardrail_settings


async def scan_result_blob(
    org_id: int,
    blob: str,
    *,
    # Required for the same reason as in scan_tool_input.
    agent_key_id: Optional[int],
) -> str:
    """Mask PII / filtered content in a flat result string (tool stdout/stderr,
    serialized tool_response). Returns the masked string. Never blocks — a tool
    result has already been produced; we only sanitize what we store at rest.
    Fails open (returns the original blob) on any error.

    Rules apply by agent scope only (see _load_result_rules)."""
    if not blob or not blob.strip():
        return blob
    try:
        transformed_rules, guardrail_settings = await _load_result_rules(org_id, agent_key_id)
        if not transformed_rules:
            return blob
        result = await scan_text_async(text=blob, guardrail_rules=transformed_rules, settings=guardrail_settings)
        # masked_text is None when nothing matched; an empty string is still a
        # mask and must not fall back to the unmasked original.
        return result.masked_text if result.masked_text is not None else blob
    except Exception as e:
        logger.error(f"scan_result_blob failed, storing unmasked: {e}")
        return blob


async def mask_result_text(
    org_id: int,
    blob: str,
    *,
    # Required for the same reason as in scan_tool_input.
    agent_key_id: Optional[int],
) -> str:
    """blob masked by the same rules as scan_result_blob, failing closed: a
    rule that could not be checked raises GuardrailScanError (and a database
    error propagates), so the caller can store nothing rather than the raw
    text. Used for the MCP proxy's stored result summary."""
    if not blob or not blob.strip():
        return blob
    transformed_rules, guardrail_settings = await _load_result_rules(org_id, agent_key_id)
    if not transformed_rules:
        return blob
    return await run_on_scan_thread(mask_text, blob, transformed_rules, guardrail_settings)


# ─── Anomaly Detection ──────────────────────────────────────────────────────

ANOMALY_WINDOW = 3600  # 1 hour
ANOMALY_MIN_AVERAGE = 5
ANOMALY_MULTIPLIER = 3
EMA_ALPHA = 0.3  # Exponential moving average smoothing factor


async def check_anomaly(agent_key_id: int, tool_name: str) -> bool:
    """
    Check if the current call rate for a tool is anomalous.

    Uses a Redis sorted set to count calls in the last hour and compares
    against a rolling exponential moving average. Returns True if the
    current rate exceeds 3x the rolling average (with a minimum threshold).
    Fails open on Redis errors.
    """
    try:
        r = await get_redis()
        rate_key = f"gw:mcp:anomaly:{agent_key_id}:{tool_name}"
        avg_key = f"gw:mcp:anomaly:avg:{agent_key_id}:{tool_name}"
        now = time.time()
        window_start = now - ANOMALY_WINDOW

        # Record this call and count recent calls atomically
        pipe = r.pipeline()
        pipe.zremrangebyscore(rate_key, 0, window_start)
        pipe.zadd(rate_key, {str(now): now})
        pipe.zcard(rate_key)
        pipe.expire(rate_key, ANOMALY_WINDOW + 60)
        pipe.get(avg_key)
        results = await pipe.execute()

        current_count = results[2]  # zcard after zadd
        stored_avg = results[4]

        rolling_average = float(stored_avg) if stored_avg else 0.0

        # Update rolling average using exponential moving average
        if rolling_average == 0.0:
            new_avg = float(current_count)
        else:
            new_avg = EMA_ALPHA * float(current_count) + (1 - EMA_ALPHA) * rolling_average

        await r.set(avg_key, str(new_avg), ex=ANOMALY_WINDOW * 24)  # Keep for 24 hours

        # Anomaly check: current > 3x average AND average > minimum threshold
        if rolling_average > ANOMALY_MIN_AVERAGE and current_count > ANOMALY_MULTIPLIER * rolling_average:
            logger.warning(
                f"Anomaly detected: agent_key={agent_key_id} tool={tool_name} "
                f"count={current_count} avg={rolling_average:.1f}"
            )
            return True

        return False

    except Exception as e:
        log_fail_open(logger, "Anomaly detection", e)
        return False


# ─── Circuit Breaker ────────────────────────────────────────────────────────

class CircuitBreaker:
    """Per-server circuit breaker using Redis state."""

    FAILURE_THRESHOLD = 5
    RECOVERY_TIMEOUT = 30  # seconds

    @staticmethod
    async def is_open(server_id: int) -> bool:
        """Check if circuit is open (server is unhealthy). Returns True if requests should be blocked."""
        try:
            r = await get_redis()
            state = await r.get(f"gw:mcp:cb:{server_id}:state")
            if state == "open":
                # Check if recovery timeout has passed
                opened_at = await r.get(f"gw:mcp:cb:{server_id}:opened_at")
                if opened_at and (time.time() - float(opened_at)) > CircuitBreaker.RECOVERY_TIMEOUT:
                    # Move to half-open: allow one request through
                    await r.set(f"gw:mcp:cb:{server_id}:state", "half-open", ex=60)
                    return False
                return True
            return False
        except Exception:
            return False  # fail-open

    @staticmethod
    async def record_success(server_id: int) -> None:
        """Record a successful request. Reset circuit breaker."""
        try:
            r = await get_redis()
            pipe = r.pipeline()
            pipe.set(f"gw:mcp:cb:{server_id}:state", "closed", ex=300)
            pipe.delete(f"gw:mcp:cb:{server_id}:failures")
            pipe.delete(f"gw:mcp:cb:{server_id}:opened_at")
            await pipe.execute()
        except Exception:
            pass

    @staticmethod
    async def record_failure(server_id: int) -> None:
        """Record a failed request. Open circuit if threshold reached."""
        try:
            r = await get_redis()
            key = f"gw:mcp:cb:{server_id}:failures"
            count = await r.incr(key)
            await r.expire(key, 120)

            if count >= CircuitBreaker.FAILURE_THRESHOLD:
                pipe = r.pipeline()
                pipe.set(f"gw:mcp:cb:{server_id}:state", "open", ex=300)
                pipe.set(f"gw:mcp:cb:{server_id}:opened_at", str(time.time()), ex=300)
                await pipe.execute()
                logger.warning(
                    f"Circuit breaker OPEN for MCP server {server_id} "
                    f"after {count} failures"
                )
        except Exception:
            pass
