"""
Guardrail scanning service.

Executes PII detection and content filter checks on text.
Returns structured detection results with block/mask actions.
"""

import asyncio
import contextvars
import functools
import logging
import re
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from typing import Iterator

from utils.error_text import error_for_log, prompts_kept

logger = logging.getLogger(__name__)

SCAN_THREAD_PREFIX = "guardrail-scan"

# Regex pattern cache to avoid recompilation on every request
_compiled_cache: dict[tuple[str, str], "re.Pattern | None"] = {}


@dataclass
class Detection:
    guardrail_id: int | None
    guardrail_type: str  # "pii" | "content_filter"
    entity_type: str  # "EMAIL_ADDRESS", keyword name, regex name
    action: str  # "block" | "mask"
    matched_text: str
    start: int
    end: int
    score: float = 1.0
    # True when the rule could not be checked (engine unavailable, invalid
    # pattern, scan exception) rather than when content matched.
    error: bool = False
    # True (with error) when the text was too long to check. The caller chose the
    # text, so this blocks whatever the on-error settings say.
    too_long: bool = False


class GuardrailScanError(Exception):
    """A strict scan (see detect_text) could not check the text.
    pii_unavailable: the cause is that Presidio is not available.
    too_long: the text is too long to check, or was not done in time."""

    def __init__(self, message: str, pii_unavailable: bool = False, too_long: bool = False):
        super().__init__(message)
        self.pii_unavailable = pii_unavailable
        self.too_long = too_long


@dataclass
class ScanResult:
    blocked: bool = False
    block_reason: str = ""
    detections: list[Detection] = field(default_factory=list)
    masked_text: str | None = None
    execution_time_ms: int = 0
    # Names of the rules that were scanned, by id. Set by the MCP scanner so a
    # caller can record which rule caused a block without another query.
    rule_names: dict[int, str] = field(default_factory=dict)


def _get_compiled_pattern(pattern_str: str, filter_type: str) -> re.Pattern | None:
    """Get or compile a regex pattern (cached)."""
    key = (pattern_str, filter_type)
    if key not in _compiled_cache:
        try:
            escaped = re.escape(pattern_str)
            if filter_type == "keyword":
                raw = r"\b" + escaped + r"\b" if " " not in pattern_str else escaped
            else:
                raw = pattern_str  # raw regex, don't escape
            _compiled_cache[key] = re.compile(raw, re.IGNORECASE)
        except re.error as e:
            logger.warning(f"Invalid regex pattern '{pattern_str[:50]}': {e}")
            _compiled_cache[key] = None
    return _compiled_cache[key]


# matched_text of the detection _scan_pii reports when Presidio is not available.
PII_UNAVAILABLE_TEXT = "Presidio not available"

REDOS_SCAN_CAP = 50000  # most characters one regex run reads (ReDoS guard); longer text is read in windows
REDOS_SCAN_OVERLAP = 2000  # characters two neighbouring windows share: a match up to this long is never cut
# Longest the regexes may take on one text before it is refused. All scans share
# one thread, so a slow pattern on a very long text would hold up every
# organization. Checked between windows: text of one window is never refused.
REGEX_SCAN_SECONDS = 5.0


class ScanTimeout(Exception):
    """The regexes took longer than REGEX_SCAN_SECONDS on a text."""


@dataclass(frozen=True)
class TextMatch:
    start: int
    end: int
    text: str


def scan_windows(text: str) -> Iterator[tuple[int, int]]:
    """(start, end) of the overlapping windows that together cover text."""
    start = 0
    while True:
        end = min(start + REDOS_SCAN_CAP, len(text))
        yield start, end
        if end == len(text):
            return
        start = end - REDOS_SCAN_OVERLAP


def _iter_windowed(compiled: re.Pattern, text: str, deadline: float) -> Iterator[re.Match]:
    """compiled.finditer(text), reading at most REDOS_SCAN_CAP characters at a time.

    A match that starts in the part a window shares with the next one is left
    to the next: here it could be cut short, or match only because the window
    ends. The pattern runs on the whole text with bounds, not on a slice, so a
    window's start is no line start or word boundary either. A match longer
    than the overlap can come back in adjoining pieces, which masking joins.
    Raises ScanTimeout when windows are left at the deadline (time.monotonic)."""
    resume = 0
    for start, end in scan_windows(text):
        if start and time.monotonic() > deadline:
            raise ScanTimeout()
        last = end == len(text)
        for match in compiled.finditer(text, max(start, resume), end):
            if not last and match.start() >= end - REDOS_SCAN_OVERLAP:
                break
            resume = match.end()
            yield match


def _run_regex_safe(
    compiled: re.Pattern, text: str, strict: bool = False, deadline: float | None = None,
    hide_text: bool = False,
) -> list[TextMatch]:
    """Run regex with length guard against ReDoS. Zero-length matches are
    kept (a lookahead-only pattern matches that way); masking ignores them.

    Default: text longer than REDOS_SCAN_CAP is scanned in overlapping windows
    and a regex error returns no matches; ScanTimeout is raised at the deadline
    (REGEX_SCAN_SECONDS from now when not given). strict: the text is scanned in one
    run (the caller bounds its length, see
    mcp_guardrail_service.mask_tool_arguments) and a regex error propagates.
    hide_text: see prompts_kept."""
    if deadline is None:
        deadline = time.monotonic() + REGEX_SCAN_SECONDS
    try:
        matches = compiled.finditer(text) if strict else _iter_windowed(compiled, text, deadline)
        return [TextMatch(m.start(), m.end(), m.group()) for m in matches]
    except ScanTimeout:
        raise
    except Exception as e:
        if strict:
            raise
        logger.warning(f"Regex execution failed: {error_for_log(e, hide_text)}")
        return []


def _merge_spans(spans: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """Merge overlapping spans to prevent double-masking."""
    if not spans:
        return []
    sorted_spans = sorted(spans, key=lambda s: s[0])
    merged = [sorted_spans[0]]
    for start, end in sorted_spans[1:]:
        if start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def _scan_pii(
    text: str,
    guardrail_rules: list[dict],
    settings: dict,
    deadline: float | None = None,
    context: list[str] | None = None,
    hide_text: bool = False,
    numbers: list[tuple[str, tuple[str, ...]]] | None = None,
) -> list[Detection]:
    """Run Presidio PII scan. numbers: read instead of the text, see analyze_numbers.
    deadline: when it must be done (time.monotonic),
    PII_SCAN_SECONDS from now when not given. context: see analyze_text.
    hide_text: see detect_text.

    An entity the rule's config.entities lists takes its own action ("block"
    or "mask"; anything else falls back to the rule's action). An entity it
    does not list (every entity, when it has none) is masked, unless the rule
    sets "unlisted_entity_action": "rule", in which case the rule's own action
    applies. MCP guardrail rules set it (see mcp_guardrail_service); LLM
    gateway rules do not."""
    from services.presidio_engine import PII_SCAN_SECONDS, PiiTextTooLong, analyze_numbers, analyze_text, is_available

    if not is_available():
        if settings.get("pii_on_error", "block") == "block":
            return [
                Detection(
                    guardrail_id=None,
                    guardrail_type="pii",
                    entity_type="SYSTEM_ERROR",
                    action="block",
                    matched_text=PII_UNAVAILABLE_TEXT,
                    start=0,
                    end=0,
                    error=True,
                )
            ]
        return []

    detections = []
    if deadline is None:
        deadline = time.monotonic() + PII_SCAN_SECONDS  # for all rules together

    for rule in guardrail_rules:
        if rule.get("guardrail_type") != "pii" or not rule.get("is_active", True):
            continue

        config = rule.get("config", {})
        entities_config = config.get("entities", {})
        score_thresholds = config.get("score_thresholds", {})
        language = config.get("language", "en")

        # Only scan for configured entity types
        entity_types = list(entities_config.keys()) if entities_config else None

        try:
            # analyze_text checks the time only within a long text; many short
            # ones (rules, template values) can add up to as much.
            if time.monotonic() > deadline:
                raise PiiTextTooLong("no time left for this rule or value")
            options = {
                "entities": entity_types, "language": language,
                "score_thresholds": score_thresholds, "deadline": deadline,
            }
            if numbers is None:
                results = analyze_text(text=text, context=context, **options)
            else:
                results = analyze_numbers(numbers, **options)
        except PiiTextTooLong as e:
            # Refused whatever pii_on_error says: that setting is for a scanner
            # that fails, and here the caller chose the text.
            logger.warning(f"PII scan refused: {error_for_log(e, hide_text or prompts_kept(settings))}")
            detections.append(
                Detection(
                    guardrail_id=rule.get("id"),
                    guardrail_type="pii",
                    entity_type="SYSTEM_ERROR",
                    action="block",
                    matched_text="Text too long to check",
                    start=0,
                    end=0,
                    error=True,
                    too_long=True,
                )
            )
            break
        except Exception as e:
            logger.error(f"Presidio analysis failed: {error_for_log(e, hide_text or prompts_kept(settings))}")
            if settings.get("pii_on_error", "block") == "block":
                detections.append(
                    Detection(
                        guardrail_id=rule.get("id"),
                        guardrail_type="pii",
                        entity_type="SYSTEM_ERROR",
                        action="block",
                        matched_text="PII scan failed",
                        start=0,
                        end=0,
                        error=True,
                    )
                )
            continue

        rule_action = rule.get("action", "block")
        unlisted_action = rule_action if rule.get("unlisted_entity_action") == "rule" else "mask"
        for r in results:
            if r["entity_type"] in entities_config:
                entity_action = entities_config[r["entity_type"]]
                action = entity_action if entity_action in ("block", "mask") else rule_action
            else:
                action = unlisted_action

            detections.append(
                Detection(
                    guardrail_id=rule.get("id"),
                    guardrail_type="pii",
                    entity_type=r["entity_type"],
                    action=action,
                    matched_text=r["text"],
                    start=r["start"],
                    end=r["end"],
                    score=r["score"],
                )
            )

    return detections


def _scan_content_filter(
    text: str,
    guardrail_rules: list[dict],
    settings: dict,
    strict: bool = False,
    hide_text: bool = False,
    deadline: float | None = None,
) -> list[Detection]:
    """Run content filter (keywords + regex) scan. hide_text: see detect_text.
    deadline: of a scan of many texts, checked before each rule; when not given this
    text has REGEX_SCAN_SECONDS of its own."""
    hide_text = hide_text or prompts_kept(settings)
    detections = []
    is_one_of_many = deadline is not None
    if deadline is None:
        deadline = time.monotonic() + REGEX_SCAN_SECONDS  # for all rules together
    for rule in guardrail_rules:
        if rule.get("guardrail_type") != "content_filter" or not rule.get("is_active", True):
            continue

        config = rule.get("config", {})
        filter_type = config.get("type", "keyword")
        pattern_str = config.get("pattern", "")
        action = rule.get("action", "block")
        rule_name = rule.get("name", "unnamed")

        if not pattern_str:
            continue

        try:
            compiled = _get_compiled_pattern(pattern_str, filter_type)
            if compiled is None:
                if settings.get("content_filter_on_error", "allow") == "block":
                    detections.append(
                        Detection(
                            guardrail_id=rule.get("id"),
                            guardrail_type="content_filter",
                            entity_type=rule_name,
                            action="block",
                            matched_text=f"Invalid pattern: {pattern_str[:30]}",
                            start=0,
                            end=0,
                            error=True,
                        )
                    )
                continue

            if is_one_of_many and time.monotonic() > deadline:
                raise ScanTimeout()
            matches = _run_regex_safe(
                compiled, text, strict=strict, deadline=deadline, hide_text=hide_text,
            )
            for m in matches:
                detections.append(
                    Detection(
                        guardrail_id=rule.get("id"),
                        guardrail_type="content_filter",
                        entity_type=rule_name,
                        action=action,
                        matched_text=m.text,
                        start=m.start,
                        end=m.end,
                    )
                )

        except ScanTimeout:
            # Refused whatever content_filter_on_error says: that setting is for
            # a rule that is broken, and here the caller chose the length.
            logger.warning(f"Content filter rule '{rule_name}' ran out of time on {len(text)} characters")
            detections.append(
                Detection(
                    guardrail_id=rule.get("id"),
                    guardrail_type="content_filter",
                    entity_type=rule_name,
                    action="block",
                    matched_text="Text too long to check in time",
                    start=0,
                    end=0,
                    error=True,
                    too_long=True,
                )
            )
            break

        except Exception as e:
            logger.warning(f"Content filter rule '{rule_name}' failed: {error_for_log(e, hide_text)}")
            if settings.get("content_filter_on_error", "allow") == "block":
                detections.append(
                    Detection(
                        guardrail_id=rule.get("id"),
                        guardrail_type="content_filter",
                        entity_type=rule_name,
                        action="block",
                        matched_text=f"Rule execution error",
                        start=0,
                        end=0,
                        error=True,
                    )
                )

    return detections


def replacement_for(guardrail_type: str, entity_type: str, settings: dict) -> str:
    """What a match is replaced with, in the organization's format."""
    if guardrail_type == "pii":
        return settings.get("pii_replacement_format", "<ENTITY_TYPE>").replace("ENTITY_TYPE", entity_type)
    return settings.get("content_filter_replacement", "[REDACTED]")


def masked_spans(detections: list[Detection]) -> list[tuple[int, int, Detection]]:
    """The parts to mask, in order: matches that overlap or touch are one part,
    with the first of them for the replacement type."""
    masks = sorted((d for d in detections if d.action == "mask" and d.end > d.start), key=lambda d: d.start)
    merged: list[tuple[int, int, Detection]] = []
    for det in masks:
        if merged and det.start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], det.end), merged[-1][2])
        else:
            merged.append((det.start, det.end, det))
    return merged


def apply_mask_with_spans(
    text: str,
    detections: list[Detection],
    settings: dict,
) -> tuple[str, list[tuple[int, int]]]:
    """Apply MASK replacements to text. Returns the masked text and the spans
    (in the masked text) of the placeholders written, in order."""
    merged = masked_spans(detections)
    if not merged:
        return text, []

    parts: list[str] = []
    written: list[tuple[int, int]] = []
    pos = 0  # in text
    out_len = 0  # in the masked text
    for start, end, detection in merged:
        replacement = replacement_for(detection.guardrail_type, detection.entity_type, settings)
        parts.append(text[pos:start])
        out_len += start - pos
        parts.append(replacement)
        written.append((out_len, out_len + len(replacement)))
        out_len += len(replacement)
        pos = end
    parts.append(text[pos:])
    return "".join(parts), written


def _apply_mask(
    text: str,
    detections: list[Detection],
    settings: dict,
) -> str:
    """Apply MASK replacements to text."""
    return apply_mask_with_spans(text, detections, settings)[0]


def _nothing_to_scan(text: str, guardrail_rules: list[dict]) -> bool:
    return not text or not guardrail_rules


def detect_text(
    text: str,
    guardrail_rules: list[dict],
    settings: dict,
    strict: bool = False,
    pii_deadline: float | None = None,
    pii_context: list[str] | None = None,
    hide_text: bool = False,
) -> list[Detection]:
    """Every PII and content filter detection in text, block and mask alike.
    pii_context: words that count as if they stood next to every match.
    hide_text: an error is logged by its type, as its text can quote the text;
    that is so anyway for an organization with prompts_kept.

    strict: scan the whole text (regexes too; the caller bounds its length)
    and raise GuardrailScanError when any rule could not be checked (Presidio
    unavailable or failing, an invalid pattern, a regex error), whatever the
    org's on-error settings say."""
    if _nothing_to_scan(text, guardrail_rules):
        return []
    if strict:
        # Make every failure a detection, then refuse on it below.
        settings = {**settings, "pii_on_error": "block", "content_filter_on_error": "block"}
    detections: list[Detection] = []
    pii_rules = [r for r in guardrail_rules if r.get("guardrail_type") == "pii"]
    if pii_rules:
        detections.extend(_scan_pii(text, pii_rules, settings, pii_deadline, pii_context, hide_text))
    cf_rules = [r for r in guardrail_rules if r.get("guardrail_type") == "content_filter"]
    if cf_rules:
        detections.extend(_scan_content_filter(text, cf_rules, settings, strict=strict, hide_text=hide_text))
    if strict:
        failed = next((d for d in detections if d.error), None)
        if failed is not None:
            raise GuardrailScanError(
                f"{failed.guardrail_type} rule {failed.guardrail_id}: {failed.matched_text}",
                pii_unavailable=failed.matched_text == PII_UNAVAILABLE_TEXT,
                too_long=any(d.error and d.too_long for d in detections),
            )
    return detections


# Characters around a filled-in value that are scanned with it. Enough for the
# words that decide a detection; a long template must not count against the caller.
VALUE_CONTEXT = 500


def _overlaps(detection: Detection, start: int, end: int) -> bool:
    return detection.start < end and detection.end > start


def _context_chunks(length: int, spans: list[tuple[int, int]]) -> list[tuple[int, int, list[tuple[int, int]]]]:
    """(start, end, spans inside) of the stretches of text around the values."""
    chunks: list[tuple[int, int, list[tuple[int, int]]]] = []
    for span in spans:
        start, end = max(0, span[0] - VALUE_CONTEXT), min(length, span[1] + VALUE_CONTEXT)
        if chunks and start <= chunks[-1][1]:
            chunks[-1] = (chunks[-1][0], end, [*chunks[-1][2], span])
        else:
            chunks.append((start, end, [span]))
    return chunks


def _detect_in_values(
    text: str,
    spans: list[tuple[int, int]],
    guardrail_rules: list[dict],
    settings: dict,
) -> list[Detection]:
    """What the rules find in values filled into a trusted text (a prompt
    template). spans: where the values are, in order and not overlapping.

    Each value is scanned on its own, then with the text around it, because
    nearby words decide some detections and a match can run across an edge. In
    context a match counts only if the values cause it: one the same rule also
    makes at the same place without them is the template's own. Mask
    detections are cut to the values, so the template's text is never changed.

    The PII scans share one time limit, and the first text that is too long to
    check ends the work: the request is blocked either way."""
    from services.presidio_engine import PII_SCAN_SECONDS

    deadline = time.monotonic() + PII_SCAN_SECONDS
    found: list[Detection] = []
    for start, end in spans:
        for d in detect_text(text[start:end], guardrail_rules, settings, pii_deadline=deadline):
            if d.too_long:
                return [*found, d]
            found.append(d if d.error else replace(d, start=d.start + start, end=d.end + start))

    for chunk_start, chunk_end, inside in _context_chunks(len(text), spans):
        bare, pos = [], chunk_start
        for start, end in inside:
            bare.append(text[pos:start])
            pos = end
        without = detect_text("".join([*bare, text[pos:chunk_end]]), guardrail_rules, settings, pii_deadline=deadline)
        too_long = next((d for d in without if d.too_long), None)
        if too_long is not None:
            return [*found, too_long]
        own = {(d.guardrail_id, d.entity_type, d.start) for d in without}

        def place_without_values(at: int) -> int | None:
            """Where position `at` is once the values are taken out; None inside a value."""
            removed = 0
            for start, end in inside:
                if start < at < end:
                    return None
                if end <= at and end > start:
                    removed += end - start
            return at - removed - chunk_start

        for d in detect_text(text[chunk_start:chunk_end], guardrail_rules, settings, pii_deadline=deadline):
            if d.too_long:
                return [*found, d]
            if d.error:
                # Also without the values: the rule is broken, or the template's
                # doing. The scan of the values alone reports a broken rule.
                if not any(o.error and o.guardrail_id == d.guardrail_id for o in without):
                    found.append(d)
                continue
            d = replace(d, start=d.start + chunk_start, end=d.end + chunk_start)
            if (d.guardrail_id, d.entity_type, place_without_values(d.start)) in own:
                continue
            touched = [(max(d.start, start), min(d.end, end)) for start, end in inside if _overlaps(d, start, end)]
            known = [
                f for f in found
                if (f.guardrail_id, f.entity_type) == (d.guardrail_id, d.entity_type)
                and any(f.start <= start and f.end >= end for start, end in touched)
            ]
            if touched and len(known) >= len(touched):
                continue  # the scan of the value alone found it
            if d.action == "mask":
                found.extend(replace(d, start=a, end=b, matched_text=text[a:b]) for a, b in touched)
            elif touched or d.guardrail_type == "content_filter":
                # A lookahead can match without covering the value. A PII match
                # elsewhere is the template's: the model just read it differently.
                found.append(d)
    return found


def block_reason(d: Detection) -> str:
    if d.too_long and d.guardrail_type == "pii":
        return "pii: text too long to check"
    return f"{d.guardrail_type}: {d.entity_type} detected"


def mask_text(
    text: str,
    guardrail_rules: list[dict],
    settings: dict,
    pii_seconds: float | None = None,
) -> str:
    """text with every mask-action match replaced, as scan_text masks it.

    pii_seconds: the time limit of the PII scan, PII_SCAN_SECONDS when not
    given. That one protects the scan thread all requests share; a caller in a
    process of its own can allow more. PII_PATTERN_SECONDS applies either way.

    Unlike scan_text, a block-action match does not stop the masking: the
    caller decides separately whether the input is blocked. The scan is strict:
    a rule that could not be checked raises GuardrailScanError, so a value is
    never returned as masked when it was not fully checked."""
    return mask_text_with_spans(text, guardrail_rules, settings, pii_seconds)[0]


def mask_text_with_spans(
    text: str,
    guardrail_rules: list[dict],
    settings: dict,
    pii_seconds: float | None = None,
) -> tuple[str, list[tuple[int, int]]]:
    """mask_text, plus the spans of the placeholders written (see
    apply_mask_with_spans). Strict, with the same pii_seconds."""
    deadline = None if pii_seconds is None else time.monotonic() + pii_seconds
    detections = detect_text(text, guardrail_rules, settings, strict=True, pii_deadline=deadline)
    return apply_mask_with_spans(text, detections, settings)


def as_masking_rules(rules: list[dict], type_key: str = "guardrail_type") -> list[dict]:
    """The PII and content filter rules of rules, every one set to mask, for
    masking stored text. Pass active rules only: every rule returned is active.
    type_key: the key that holds a rule's type. The given rules are not changed
    (they may be cached), but nested config values are shared with them."""
    masking_rules = []
    for r in rules:
        rule_type = r.get(type_key)
        if rule_type not in ("pii", "content_filter"):
            continue
        cfg = dict(r.get("config") or {})
        # Stored text has nothing left to block. Force every configured entity
        # to "mask" so block-action rules still sanitize at rest instead of
        # short-circuiting scan_text into a blocked result (which would return
        # masked_text=None and leak the unmasked blob).
        entities = cfg.get("entities")
        if isinstance(entities, dict):
            cfg["entities"] = {k: "mask" for k in entities}
        masking_rules.append({
            "id": r["id"],
            "guardrail_type": rule_type,
            "name": r["name"],
            "config": cfg,
            "scope": "output",
            "action": "mask",
            "is_active": True,
        })
    return masking_rules


def scan_text(
    text: str,
    guardrail_rules: list[dict],
    settings: dict,
    within: list[tuple[int, int]] | None = None,
    pii_context: list[str] | None = None,
    hide_text: bool = False,
) -> ScanResult:
    """
    Main entry point. Scans text against all active guardrail rules.

    Args:
        text: The text to scan (last user message)
        guardrail_rules: List of guardrail rule dicts from DB
        settings: Org guardrail settings dict
        within: when given, the (start, end) spans of values filled into a trusted
            text; only what the values cause counts (_detect_in_values).
        pii_context, hide_text: see detect_text. Not used with within.

    Returns:
        ScanResult with blocked status, detections, and optionally masked text
    """
    start_time = time.time()

    if _nothing_to_scan(text, guardrail_rules):
        return ScanResult()

    if within is None:
        all_detections = detect_text(
            text, guardrail_rules, settings, pii_context=pii_context, hide_text=hide_text,
        )
    else:
        all_detections = _detect_in_values(text, within, guardrail_rules, settings)

    # Check for BLOCK detections
    block_detections = [d for d in all_detections if d.action == "block"]
    if block_detections:
        first_block = block_detections[0]
        return ScanResult(
            blocked=True,
            block_reason=block_reason(first_block),
            detections=all_detections,
            execution_time_ms=int((time.time() - start_time) * 1000),
        )

    # Apply MASK to text
    masked_text = None
    mask_detections = [d for d in all_detections if d.action == "mask"]
    if mask_detections:
        masked_text = _apply_mask(text, mask_detections, settings)

    return ScanResult(
        blocked=False,
        detections=all_detections,
        masked_text=masked_text,
        execution_time_ms=int((time.time() - start_time) * 1000),
    )


_WHOLE_NUMBER = re.compile(r"-?[0-9]+")


def scan_numbers(
    numbers: list[tuple[str, tuple[str, ...]]],
    guardrail_rules: list[dict],
    settings: dict,
    hide_text: bool = False,
) -> ScanResult:
    """scan_text for the numbers of a tool call, each (as it was written, the names it
    lies under) on its own. Content filters read all of them. Personal data is looked
    for in whole numbers, and only the types with a format: see PII_FOUND_BY.

    Nothing is masked: a detection's start and end are those in its number."""
    started = time.time()
    numbers = list(dict.fromkeys(numbers))
    detections: list[Detection] = []
    whole = [number for number in numbers if _WHOLE_NUMBER.fullmatch(number[0])]
    if whole and any(r.get("guardrail_type") == "pii" for r in guardrail_rules):
        detections += _scan_pii("", guardrail_rules, settings, hide_text=hide_text, numbers=whole)

    deadline = time.monotonic() + REGEX_SCAN_SECONDS  # for all numbers and rules together
    literals = list(dict.fromkeys(literal for literal, _ in numbers))
    for rule in guardrail_rules:
        if any(d.too_long for d in detections):
            break  # refused either way
        for literal in literals:
            found = _scan_content_filter(literal, [rule], settings, hide_text=hide_text, deadline=deadline)
            detections += found
            if any(d.error for d in found):
                break  # of the rule or the time, so of every number

    # A match of no characters is nothing to mask
    detections = [d for d in detections if d.action != "mask" or d.end > d.start]
    blocks = [d for d in detections if d.action == "block"]
    return ScanResult(
        blocked=bool(blocks),
        block_reason=block_reason(blocks[0]) if blocks else "",
        detections=detections,
        execution_time_ms=int((time.time() - started) * 1000),
    )


# ---------------------------------------------------------------------------
# Off-loop scanning
# ---------------------------------------------------------------------------
#
# scan_text is CPU-bound and synchronous (Presidio + spaCy NER for PII, regex
# for content filters). Called straight from a coroutine it stalls the event
# loop, and with it every other gateway request, for as long as the scan (or
# the first-use spaCy model load) takes.
#
# Async callers use scan_text_async, which runs scan_text on ONE dedicated
# worker thread. One thread, not a pool: Presidio and spaCy are not documented
# as safe to use from several threads at once, and every analysis then happens
# on the same thread, so the shared engine is never used concurrently. Scans
# queue behind each other on that thread. That is intended: throughput is the
# same as the serial, on-loop behaviour before, but the loop stays free.

_scan_executor: ThreadPoolExecutor | None = None
_scan_executor_lock = threading.Lock()


def get_scan_executor() -> ThreadPoolExecutor:
    """The single guardrail scan thread, created on first use."""
    global _scan_executor
    with _scan_executor_lock:
        if _scan_executor is None:
            _scan_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix=SCAN_THREAD_PREFIX)
        return _scan_executor


def shutdown_scan_executor() -> None:
    """Stop taking new work on the scan thread at app shutdown, without waiting.
    Scans already queued still run, so no awaiting caller sees a cancellation;
    Python joins the thread at interpreter exit, as it does for any executor."""
    global _scan_executor
    with _scan_executor_lock:
        executor, _scan_executor = _scan_executor, None
    if executor is not None:
        executor.shutdown(wait=False)


async def scan_text_async(
    text: str,
    guardrail_rules: list[dict],
    settings: dict,
    **options,
) -> ScanResult:
    """scan_text, run on the dedicated scan thread so the event loop is not blocked.
    Same arguments and result as scan_text."""
    if _nothing_to_scan(text, guardrail_rules):
        # Answer at once instead of queueing behind other scans.
        return ScanResult()
    return await run_on_scan_thread(scan_text, text=text, guardrail_rules=guardrail_rules, settings=settings, **options)


async def run_on_scan_thread(func, /, *args, **kwargs):
    """Run a synchronous scan function on the dedicated scan thread and await it."""
    loop = asyncio.get_running_loop()
    # run_in_executor does not carry contextvars; copy them so log lines from
    # the scan thread keep the request id.
    ctx = contextvars.copy_context()
    return await loop.run_in_executor(
        get_scan_executor(),
        functools.partial(ctx.run, func, *args, **kwargs),
    )


def _preload_pii_engine() -> None:
    """Load Presidio and the spaCy model. Runs on the scan thread."""
    from services import presidio_engine

    try:
        presidio_engine.warm_up()
    except Exception as e:
        # The lazy path loads it again on the first PII scan and reports the error there.
        logger.error(f"PII engine preload failed: {e}")


def preload_pii_engine() -> Future:
    """Start loading the PII engine on the scan thread and return without waiting,
    so the first PII scan does not pay for the spaCy model load."""
    return get_scan_executor().submit(_preload_pii_engine)
