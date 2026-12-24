"""
MCP Gateway guardrails — input scanning, prompt injection detection,
anomaly detection, and circuit breakers for MCP tool calls.
"""

import json
import logging
import re
import time
from dataclasses import dataclass, field, replace
from typing import Any, Callable, Optional

from sqlalchemy import text

from database.db import get_db
from config import settings as app_settings
from services.guardrail_service import (
    Detection,
    GuardrailScanError,
    apply_mask_with_spans,
    as_masking_rules,
    ScanResult,
    detect_text,
    run_on_scan_thread,
    scan_windows,
    scan_text_async,
)
from utils.agent_run_id import matched_tool_names
from utils.mcp_tool_content import extract_scannable_content
from utils.pg_text import (
    every_value,
    json_as_sent,
    malformed_names,
    malformed_numbers,
    positions_when_stored,
    storable_json,
    storable_text,
    storable_value,
    text_as_sent,
    without_halves,
)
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

    strict: check the text in one run (the caller bounds its length) instead of
    in windows, and let a pattern error propagate."""
    if not input_text:
        return []
    # Windows limit what one regex run reads (ReDoS guard, shared with the other matchers).
    windows = [(0, len(input_text))] if strict else list(scan_windows(input_text))
    matched: list[str] = []
    for name, pattern in INJECTION_PATTERNS:
        try:
            if any(pattern.search(input_text, start, end) for start, end in windows):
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
    forms = scanned_forms(tool_name, arguments, field_aware=field_aware)
    if not any(form.strip() for form in forms):
        return ScanResult()

    start_time = time.time()

    if input_rules is None:
        input_rules = await load_input_rules(org_id, tool_name, agent_key_id=agent_key_id)
    mcp_rules, guardrail_settings = input_rules.rules, input_rules.settings
    transformed_rules = _text_scan_rules(mcp_rules)

    # Run existing scan_text for PII + content filter rules
    result = ScanResult()
    for form in forms:
        for text_in, rules in _readable(form, transformed_rules):
            scanned = await scan_text_async(text=text_in, guardrail_rules=rules, settings=guardrail_settings)
            result.detections += scanned.detections
            if scanned.blocked and not result.blocked:
                result.blocked, result.block_reason = True, scanned.block_reason

    # Check for prompt injection patterns
    injection_rule = _injection_rule(mcp_rules)
    if injection_rule:
        matched_patterns: list[str] = []
        for form in forms:
            matched_patterns += await run_on_scan_thread(_check_prompt_injection, form)
        matched_patterns = list(dict.fromkeys(matched_patterns))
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


def _flatten_arguments(
    arguments: dict, text_of: Callable[[str], str] = str, json_of: Callable[[Any], str] = json.dumps
) -> str:
    """The text the input scan reads: top-level strings as they are, nested
    objects and lists as JSON, one per line. Other top-level values are not
    scanned (the MCP proxy's masking checks numbers, see _MaskWalk)."""
    text_parts: list[str] = []
    for value in arguments.values():
        if isinstance(value, str):
            text_parts.append(text_of(value))
        elif isinstance(value, (dict, list)):
            text_parts.append(json_of(value))
    return "\n".join(text_parts)


def scanned_forms(tool_name: str, arguments: dict, *, field_aware: bool) -> list[str]:
    """What the rules read of the arguments, for the input scan and the approval
    rules. One text, unless there is a NUL or half a surrogate pair in it: then
    also with these as characters inside JSON, and as the row is stored
    (utils.pg_text). A rule may match any of them: the tool gets the arguments
    as sent, and the log shows them as stored."""

    def flattened(as_text, text_of, json_of) -> str:
        content = extract_scannable_content(tool_name, arguments, as_text) if field_aware else arguments
        return _flatten_arguments(content, text_of, json_of)

    sent = flattened(str, str, json.dumps)
    stored = flattened(lambda value: str(storable_value(value)), storable_text, storable_json)
    if stored == sent:
        return [sent]
    return [sent, flattened(lambda v: v if isinstance(v, str) else json_as_sent(v), str, json_as_sent), stored]


def _readable(text_in: str, rules: list[dict]) -> list[tuple[str, list[dict]]]:
    """The text and the rules to check it against. The PII engine fails on half
    a surrogate pair, so its rules get another copy when there is one."""
    readable = without_halves(text_in)
    if readable == text_in:
        return [(text_in, rules)]
    pii = [r for r in rules if r["guardrail_type"] == "pii"]
    return [(text_in, [r for r in rules if r not in pii]), (readable, pii)]


def _detect_in_both(
    sent: str, detect: Callable[[str], list[Detection]]
) -> tuple[str, list[Detection]]:
    """The text as it is stored, and what detect finds in it or in the text as
    sent, at its place in the stored one. A NUL is no letter: in
    "x\\x00123-45-6789" it is what lets the number begin a word."""
    stored = storable_text(sent)
    found = detect(stored)
    if stored != sent:
        at = positions_when_stored(sent)
        # To the end of the last character: that of a pair begins before its second half.
        found += [replace(d, start=at[d.start], end=max(at[d.end], at[d.end - 1] + (sent[d.end - 1] != "\x00")))
                  for d in detect(sent) if d.end > d.start]
    return stored, found


def _when_sent(sent: str, found: list[Detection]) -> list[Detection]:
    """What was found in the stored text, at its place in the text as sent."""
    first: dict[int, int] = {}  # where each character of the stored text begins in the one sent
    at = positions_when_stored(sent)
    for i, pos in enumerate(at):
        if i == len(sent) or sent[i] != "\x00":
            first.setdefault(pos, i)
    ends = {pos: i for i, pos in reversed(list(enumerate(at)))}  # before the characters that are not stored
    return [replace(d, start=first[d.start], end=ends[d.end]) for d in found if d.end > d.start]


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
                      OR applies_to_tools && CAST(:tool_names AS text[])
                  )
                  AND (
                      agent_scope = 'all'
                      OR :agent_key_id = ANY(applies_to_agent_keys)
                  )
                ORDER BY created_at
            """),
            {"org_id": org_id, "tool_names": matched_tool_names(tool_name), "agent_key_id": agent_key_id},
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
                # A PII entity the rule's config does not list takes the
                # rule's action (LLM gateway rules mask it, see _scan_pii).
                "unlisted_entity_action": "rule",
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


# Bounds on the masking work for one call (see mask_tool_arguments): the whole
# text is masked and re-checked on the shared scan thread, so its size is capped.
MCP_MASK_MAX_CHARS = app_settings.mcp_mask_max_chars
MCP_MASK_MAX_LEAVES = app_settings.mcp_mask_max_leaves


class MaskLimitExceeded(Exception):
    """The arguments are too large to check against the mask rules."""


class ArgumentNameMatch(Exception):
    """An object key in the arguments matches a mask rule. A key cannot be
    masked without breaking the tool call, so the call is not masked."""

    def __init__(self, rule_id: Optional[int]):
        super().__init__(rule_id)
        self.rule_id = rule_id


class _Leftover(Exception):
    def __init__(self, rule_id: Optional[int]):
        super().__init__(rule_id)
        self.rule_id = rule_id


def _checked_leaf_count(value) -> int:
    """Strings and numbers at any depth: the values masking checks one by one."""
    return sum(isinstance(v, (str, int, float)) and not isinstance(v, bool) for v in every_value(value))


class _MaskWalk:
    """One pass over the arguments that masks every string value and checks
    what is left in it, and checks every object key. Raises ArgumentNameMatch
    at the first key a mask rule matches, _Leftover at the first mask match
    that is still in a value, and GuardrailScanError when a rule cannot be
    checked. masked_by is the first rule that replaced something.

    Strings are checked as they were sent and as the audit log stores them
    (storable_text). One with a match in either comes back as it is stored, with
    the match replaced, so the tool and the log get the same; one without comes
    back as it was sent. With keep_removed, for the approver, the first keeps
    the characters that are not stored too, except in the match."""

    def __init__(
        self, rules: list[dict], settings: dict, injection_rule: Optional[dict], keep_removed: bool = False
    ):
        self.rules = rules
        self.settings = settings
        self.injection_rule = injection_rule
        self.keep_removed = keep_removed
        self.masked_by: Optional[int] = None

    def _mask_detections(self, text_in: str) -> list[Detection]:
        """Mask-action matches with content: a zero-length match (a
        lookahead-only pattern) has nothing to replace."""
        found = [
            d for text_read, rules in _readable(text_in, self.rules)
            for d in detect_text(text_read, rules, self.settings, strict=True) if d.action == "mask"
        ]
        if self.injection_rule is not None:
            found += [
                Detection(self.injection_rule["id"], "prompt_injection", name, "mask", m.group(), m.start(), m.end())
                for name, pattern in INJECTION_PATTERNS
                for m in pattern.finditer(text_in)
            ]
        return [d for d in found if d.end > d.start]

    def string(self, value: str) -> str:
        stored, found = _detect_in_both(value, self._mask_detections)
        if not found:
            return value
        # Nothing is written for a match on characters that are not stored.
        masked, written = apply_mask_with_spans(stored, found, self.settings)
        if self.masked_by is None:
            self.masked_by = found[0].guardrail_id
        # Re-check the masked string; a match inside a placeholder this
        # masking wrote is not a leftover, any other match is.
        left = next(
            (
                d for d in self._mask_detections(masked)
                if not any(a <= d.start and d.end <= b for a, b in written)
            ),
            None,
        )
        if left is not None:
            raise _Leftover(left.guardrail_id)
        if self.keep_removed and stored != value:
            kept, _ = apply_mask_with_spans(value, _when_sent(value, found), self.settings)
            # Only what was checked above, and the characters that are not stored.
            return kept if storable_text(kept) == masked else masked
        return masked

    def value(self, value):
        """The masked copy. Without recursion, and in the order of the text."""
        result = [None]
        left = [(result, 0, value)]
        while left:
            into, at, item = left.pop()
            if isinstance(item, dict):
                self._check_names(item)
                into[at] = dict(item)
                left.extend((into[at], name, item[name]) for name in reversed(item))
            elif isinstance(item, list):
                into[at] = list(item)
                left.extend((into[at], i, item[i]) for i in reversed(range(len(item))))
            else:
                into[at] = self._leaf(item)
        return result[0]

    def _check_names(self, fields: dict) -> None:
        for name in fields:
            _, found = _detect_in_both(str(name), self._mask_detections)
            if found:
                raise ArgumentNameMatch(found[0].guardrail_id)

    def _leaf(self, value):
        if isinstance(value, str):
            return self.string(value)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            # A number cannot be masked without changing its type, so a match
            # in one is a leftover.
            found = self._mask_detections(json.dumps(value))
            if found:
                raise _Leftover(found[0].guardrail_id)
        return value


def _mask_arguments_sync(
    arguments: dict, rules: list[dict], settings: dict, injection_rule: Optional[dict], keep_removed: bool = False
) -> tuple[Optional[dict], Optional[int], Optional[int]]:
    """Mask each string value of the arguments on its own and re-check it, and
    check each number and object key. Returns (masked arguments, None, id of
    the first rule that masked something or None) when complete, or (None, id
    of the rule whose match is left, None).

    Fails closed: every scan is strict, so a rule that could not be checked
    raises GuardrailScanError. A key match raises ArgumentNameMatch."""
    walk = _MaskWalk(rules, settings, injection_rule, keep_removed)
    try:
        return walk.value(arguments), None, walk.masked_by
    except _Leftover as left:
        return None, left.rule_id, None


async def mask_tool_arguments(
    arguments: dict,
    input_rules: InputRules,
    *,
    keep_removed: bool = False,
) -> tuple[Optional[dict], Optional[int], Optional[int]]:
    """The tool call arguments with every mask-rule match replaced (the MCP
    proxy forwards and stores them; the native hook stores them), the id of
    a mask rule whose match is still in them (then the arguments are None and
    must be neither forwarded nor stored), and the id of the first rule that
    replaced something (None when nothing was replaced).

    Only the rules that can mask (InputRules.mask_rules) take part: block-only
    rules stay with scan_tool_input and its on-error settings. When no rule can
    mask, the arguments are returned unchanged without a scan. Otherwise every
    string value is masked whole, so the work is bounded: arguments whose JSON
    is longer than MCP_MASK_MAX_CHARS, or with more than MCP_MASK_MAX_LEAVES
    strings and numbers, raise MaskLimitExceeded. keep_removed: see _MaskWalk.

    Raises GuardrailScanError when a mask rule could not be checked (fail
    closed), and ArgumentNameMatch when an object key matches a mask rule."""
    mask_rules = input_rules.mask_rules
    if not mask_rules:
        return arguments, None, None
    if _checked_leaf_count(arguments) > MCP_MASK_MAX_LEAVES:
        raise MaskLimitExceeded(f"more than {MCP_MASK_MAX_LEAVES} values")
    if len(json.dumps(arguments, ensure_ascii=False)) > MCP_MASK_MAX_CHARS:
        raise MaskLimitExceeded(f"longer than {MCP_MASK_MAX_CHARS} characters")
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
        keep_removed,
    )


# Audit detail when a refusal or an unstored result is due to Presidio being unavailable.
PII_UNAVAILABLE_DETAIL = "PII scanner unavailable"

# Why a call is refused when its arguments cannot be masked (MCP proxy and
# native hook, block responses and audit summaries).
INCOMPLETE_MASK_REASON = "mask rule matched and the arguments could not be fully masked"
UNREVIEWABLE_REASON = "arguments could not be masked for review"
TOO_LARGE_REASON = "arguments too large to check against mask rules"
UNCHECKED_REASON = "a mask rule could not be checked"
KEY_MATCH_REASON = "an argument name matches a mask rule"
# Monitor-only keys: the arguments are forwarded as sent, so a mask match
# that an enforce key would have replaced is recorded instead.
WOULD_MASK_REASON = "a mask rule matched the arguments, which an enforce key would mask"


NO_CALL_REASON = "the call is not a JSON object"
UNREADABLE_CALL_REASON = "the call is nested too deeply or holds a number with too many digits"
# A check that failed for a reason nobody thought of (native hook).
FAILED_CHECK_REASON = "internal error during adjudication"


def malformed_call(tool_name: Any, arguments: Any) -> Optional[str]:
    """Why a call is refused before any rule reads it, or None: what a reviewer
    is shown would not be what the tool gets.

    The tool's name, or the name of an argument, that no row can hold as it is:
    without the character it could be the same as another one. A number that JSON
    does not have, or too large for most readers: it is shown as null. The names
    themselves are not in the reason: they can hold personal data."""
    if not isinstance(tool_name, str):
        return "the tool name is not a text"
    if storable_text(tool_name) != tool_name:
        return "the tool name holds a NUL character or half of a surrogate pair"
    names = malformed_names(arguments)
    if names:
        subject = "1 argument name holds" if names == 1 else f"{names} argument names hold"
        return f"{subject} a NUL character or half of a surrogate pair"
    numbers = malformed_numbers(arguments)
    if numbers:
        subject = "1 number in the arguments is" if numbers == 1 else f"{numbers} numbers in the arguments are"
        return f"{subject} NaN, infinite or too large"
    return None


@dataclass
class MaskOutcome:
    """The result of masking one call's arguments.

    status: "ok" (arguments holds the masked copy, or the arguments as sent
    when no rule can mask), "leftover" (rule_id names the rule whose match is
    left), "key_match" (rule_id names the rule an object key matches),
    "too_large" (MaskLimitExceeded) or "unchecked" (a mask rule could not be
    checked, or the rules could not be loaded). masked_by is the rule that
    replaced something when the status is "ok"."""

    status: str
    arguments: Optional[dict] = None
    rule_id: Optional[int] = None
    rule_name: Optional[str] = None
    masked_by: Optional[int] = None
    # Why a mask rule could not be checked, for the audit row ("PII scanner
    # unavailable" when Presidio is not available).
    detail: Optional[str] = None

    def audit_reason(self, for_review: bool = False) -> str:
        reason = self.refusal_reason(for_review)
        return f"{reason} ({self.detail})" if self.detail else reason

    def refusal_reason(self, for_review: bool = False) -> str:
        if self.status == "leftover":
            return UNREVIEWABLE_REASON if for_review else INCOMPLETE_MASK_REASON
        if self.status == "key_match":
            return f'{KEY_MATCH_REASON} ("{self.rule_name}")' if self.rule_name else KEY_MATCH_REASON
        if self.status == "too_large":
            return TOO_LARGE_REASON
        return UNCHECKED_REASON

    def monitor_problem(self) -> Optional[tuple[str, Optional[int]]]:
        """For a monitor-only key, whose arguments are never changed: what an
        enforce key's call would have met (a refusal, or masking), as (reason,
        rule id), or None when the arguments have nothing to mask."""
        if self.status == "ok":
            return (WOULD_MASK_REASON, self.masked_by) if self.masked_by is not None else None
        return self.audit_reason(), self.rule_id


class CallMasking:
    """The guardrail rules and the masked arguments of one tool call, each
    worked out once, on first use. One rule set serves the input scan, the
    masking of the arguments and every stored copy of them.

    loader is the caller's load_input_rules (passed in so a router's own
    import is the one used)."""

    def __init__(self, org_id: int, tool_name: str, arguments: dict, agent_key_id: int, loader):
        self.org_id = org_id
        self.tool_name = tool_name
        self.arguments = arguments
        self.agent_key_id = agent_key_id
        self._loader = loader
        self._rules: Optional[InputRules] = None
        self._outcome: Optional[MaskOutcome] = None

    async def rules(self) -> InputRules:
        if self._rules is None:
            self._rules = await self._loader(self.org_id, self.tool_name, agent_key_id=self.agent_key_id)
        return self._rules

    async def outcome(self) -> MaskOutcome:
        if self._outcome is None:
            try:
                masked, rule_id, masked_by = await mask_tool_arguments(self.arguments, await self.rules())
                self._outcome = (
                    MaskOutcome("ok", masked, masked_by=masked_by)
                    if rule_id is None
                    else MaskOutcome("leftover", rule_id=rule_id)
                )
            except ArgumentNameMatch as e:
                self._outcome = MaskOutcome(
                    "key_match", rule_id=e.rule_id, rule_name=self._rules.rule_name(e.rule_id)
                )
            except MaskLimitExceeded as e:
                logger.warning("MCP arguments too large to mask: tool=%s org=%s (%s)", self.tool_name, self.org_id, e)
                self._outcome = MaskOutcome("too_large")
            except GuardrailScanError as e:
                logger.error("MCP argument masking could not check a rule: tool=%s org=%s (%s)", self.tool_name, self.org_id, e)
                self._outcome = MaskOutcome("unchecked", detail=PII_UNAVAILABLE_DETAIL if e.pii_unavailable else None)
            except Exception:
                logger.error(
                    "MCP argument masking failed: tool=%s org=%s", self.tool_name, self.org_id, exc_info=True
                )
                self._outcome = MaskOutcome("unchecked")
        return self._outcome

    async def stored_arguments(self) -> Optional[dict]:
        """The copy every stored record keeps (audit rows, approval requests):
        the masked arguments, or None when they could not be fully masked, so
        a value a mask rule matches is never stored in the clear. None as well
        for malformed arguments (see malformed_call): two names could become one
        in the row."""
        if malformed_names(self.arguments) or malformed_numbers(self.arguments):
            return None
        outcome = await self.outcome()
        return outcome.arguments if outcome.status == "ok" else None

    async def arguments_to_review(self) -> Optional[dict]:
        """The masked arguments for an approval request, once outcome() is "ok":
        with the characters that are not stored, which marked_json shows. Raises
        when they cannot be masked again."""
        outcome = await self.outcome()
        if outcome.masked_by is None or storable_json(self.arguments) == json.dumps(self.arguments):
            return outcome.arguments
        masked, rule_id, _ = await mask_tool_arguments(self.arguments, await self.rules(), keep_removed=True)
        if rule_id is not None:
            raise GuardrailScanError("the arguments could not be masked for review")
        return masked

    async def rule_name(self, rule_id: Optional[int]) -> Optional[str]:
        if rule_id is None or self._rules is None:
            return None
        return self._rules.rule_name(rule_id)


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
    one set to mask, and the org's guardrail settings (see mask_result_text).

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

    return as_masking_rules(mcp_rules, type_key="rule_type"), guardrail_settings


def clean_cut(text_in: str, placeholders: list[tuple[int, int]], max_chars: Optional[int] = None,
              max_bytes: Optional[int] = None, was_cut: bool = False) -> str:
    """text_in cut to at most max_chars characters or max_bytes UTF-8 bytes,
    at the last whitespace or placeholder end before the limit, so no part of a
    value is stored (a value cut in half may no longer match the rule that
    would mask it). Unchanged when it fits, unless was_cut: text_in is then a
    window cut from a longer text, its end may split a value, so it is always
    cut back."""
    if max_bytes is not None:
        encoded = text_in.encode("utf-8")
        fits = len(encoded) <= max_bytes
        limit = len(text_in) if fits else len(encoded[:max_bytes].decode("utf-8", "ignore"))
    else:
        fits = max_chars is None or len(text_in) <= max_chars
        limit = len(text_in) if fits else max_chars
    if fits and not was_cut:
        return text_in
    cut = next((i for i in range(limit, 0, -1) if text_in[i - 1].isspace()), 0)
    for _start, end in placeholders:
        if end <= limit:
            cut = max(cut, end)
    return text_in[:cut]


def _mask_result_sync(
    sent: str, rules: list[dict], settings: dict, margin: int
) -> tuple[str, list[tuple[int, int]]]:
    """The text masked, without its last margin characters, and the placeholders
    in it. A match that reaches into the margin is masked whole."""

    def detect(text_in: str) -> list[Detection]:
        return [
            d for text_read, for_it in _readable(text_in, rules)
            for d in detect_text(text_read, for_it, settings, strict=True)
        ]

    stored, found = _detect_in_both(sent, detect)
    end = max(0, len(stored) - margin)
    for d in sorted(found, key=lambda d: d.start):
        if d.start < end < d.end:
            end = d.end
    end += len(stored[end:]) - len(stored[end:].lstrip())  # spaces hold nothing
    return apply_mask_with_spans(stored[:end], [d for d in found if d.start < end], settings)


async def mask_result_text(
    org_id: int,
    blob: str,
    *,
    # Required for the same reason as in scan_tool_input.
    agent_key_id: Optional[int],
    max_chars: Optional[int] = None,
    max_bytes: Optional[int] = None,
    was_cut: bool = False,
) -> str:
    """A tool result (or an error text) masked for storage (the native hook's
    stored result, the MCP proxy's stored summary), then cut cleanly to
    max_chars / max_bytes (see clean_cut). The caller passes only a window a
    little longer than the limit, with was_cut when the window is shorter than
    the text it came from. That margin is counted in what is stored: a value the
    window cut in half is left out, however many NULs or masked values are
    before it. The rules are those of _load_result_rules, every one set
    to mask: the tool has already run, so nothing is blocked.

    Fails closed: a rule that could not be checked raises GuardrailScanError
    (and a database error propagates), so the caller stores nothing rather
    than the raw text."""
    # The rules see the text as it was sent and as it is stored, without NUL.
    limit = max_bytes if max_chars is None else max_chars
    margin = max(0, len(blob) - limit) if blob and was_cut and limit is not None else 0
    sent = text_as_sent(blob or "")
    blob = storable_text(sent)
    if not blob.strip():
        return clean_cut(blob, [], max_chars, max_bytes, was_cut)
    transformed_rules, guardrail_settings = await _load_result_rules(org_id, agent_key_id)
    if transformed_rules:
        masked, placeholders = await run_on_scan_thread(
            _mask_result_sync, sent, transformed_rules, guardrail_settings, margin
        )
    else:
        masked, placeholders = blob, []
    return clean_cut(masked, placeholders, max_chars, max_bytes, was_cut)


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
