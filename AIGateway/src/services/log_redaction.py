"""
What the normal logs may store of a prompt while an organization keeps the
originals in the restricted store.

Personal data, whatever the organization's guardrail rules match, passwords and
keys are replaced. Text that could not be checked is never returned: NOT_REDACTED
takes its place. The messages passed in are only read, because the provider call
uses the same objects.

The scan runs in one worker process with a detection engine of its own, so it
never holds up the live guardrail scans. A caller waits at most GRACE_SECONDS;
the scan itself goes on, and its result is kept for the next request, because an
agent sends its whole conversation again on every turn.

Logs name an outcome or the type of an error, never a text.
"""

import asyncio
import hmac
import json
import logging
import re
import secrets
import sys
import time
from bisect import bisect_right
from collections import Counter, OrderedDict
from dataclasses import dataclass, replace
from functools import lru_cache, partial
from typing import Any, Callable, Optional

from services import guardrail_service
from services.guardrail_service import Detection, GuardrailScanError
from services.text_positions import (
    CONTEXT_CHARS,
    LONG_NUMBER_DIGITS,
    MAX_ESCAPED,
    PRIVATE_KEY,
    Masked,
    Named,
    Reading,
    both_readings,
    digits_in,
    is_no_secret,
    is_plain_key,
    is_secret,
    names_a_secret,
    names_an_authorization,
    names_some_key,
    not_on,
    unique_names,
    visible,
)
from services.worker_pool import Outcome, Worker, WorkerPool, serve, start_worker
from utils.redaction import _WEAK_LABEL_VALUE as WEAK_LABEL_VALUE
from utils.redaction import SECRET_STEPS, redact_secrets

logger = logging.getLogger("uvicorn")

NOT_REDACTED = "[Not logged: could not be redacted]"
MAX_REQUEST_CHARS = 200_000
GRACE_SECONDS = 5.0
TEXT_SECONDS = 30.0  # one text in the worker
MAX_WAITING = 200  # texts, per gateway process; the one being checked counts
MAX_WAITING_PER_ORG = 100  # of those, so that one organization cannot fill the line

# How long a text may wait in line. One worker takes them all, so this has to
# cover a full line: 200 texts of about 3 s each (200,000 characters take 3.4 s).
# Nobody waits for it: callers leave after GRACE_SECONDS.
QUEUE_SECONDS = 600.0
# The scan gives up by itself this long before TEXT_SECONDS. Being stopped
# costs the worker, and the next one loads the model first.
STOP_EARLY_SECONDS = 2.0
STARTUP_SECONDS = 180.0
RESPAWN_DELAY_SECONDS = 10.0

CACHE_SECONDS = 600.0
CACHE_BYTES = 16 * 1024 * 1024
CACHE_ENTRY_BYTES = 300  # about what an entry takes besides its text

LOG_EVERY_SECONDS = 60.0
MAX_DEPTH = 50
BUILD_INLINE = 2000  # fields of objects with checked keys, put together on the event loop
YIELD_EVERY = 500  # texts handled before the event loop gets a turn

# Always looked for, with the lowest score that counts. The original stays in the
# store, so masking too much is the cheaper mistake: the limits follow what the
# engine gives each kind (0.35 more next to a word that names it).
#   - 0.4 takes a US phone number, a US SSN or ITIN with separators (0.5), and a
#     bank account, passport or social security number next to a word that names it.
#   - 0.6 takes an IP address, a TR_TCKN, and a driver license next to such a word
#     (0.65).
#   - A lower limit would take every order number as well.
NAME_LIMIT, ID_LIMIT, OTHER_LIMIT = 0.6, 0.8, 0.7
STANDARD_LIMITS = {
    "PERSON": NAME_LIMIT,
    "EMAIL_ADDRESS": OTHER_LIMIT,
    "PHONE_NUMBER": 0.4,
    "EU_PHONE": OTHER_LIMIT,
    "CREDIT_CARD": ID_LIMIT,
    "IBAN_CODE": ID_LIMIT,
    "US_BANK_NUMBER": 0.4,
    "IP_ADDRESS": 0.6,
    "US_SSN": 0.4,
    "US_PASSPORT": 0.4,
    "US_DRIVER_LICENSE": 0.6,
    "US_ITIN": 0.4,
    "UK_NHS": ID_LIMIT,
    "TR_TCKN": 0.6,
}
# Every type the engine finds in English text, for the gateway's own process, which
# does not load the engine. A test compares the two.
ENGINE_ENTITIES = frozenset({
    *STANDARD_LIMITS, "CRYPTO", "DATE_TIME", "LOCATION", "MAC_ADDRESS", "MEDICAL_LICENSE", "NRP", "URL",
})
# For national ids the engine knows beyond these: Presidio gives the weakest
# pattern next to a word that names it 0.4. Added in the worker.
NATIONAL_ID_LIMIT = 0.4
# Presidio names a national recognizer after its country: UK_NINO, IT_FISCAL_CODE.
_NATIONAL_ID = re.compile(r"[A-Z]{2}_[A-Z0-9_]+")


def placeholder_for(guardrail_type: str, entity_type: str, settings: dict) -> str:
    """What a match of this kind is replaced with."""
    return guardrail_service.replacement_for(guardrail_type, entity_type, settings)


# --- In the worker -----------------------------------------------------------

# What the engine in this process finds in English text; None until it is loaded.
_engine_entities: Optional[frozenset] = None


def _prepare() -> None:
    global _engine_entities
    from services import presidio_engine

    if presidio_engine.warm_up():
        _engine_entities = frozenset(presidio_engine.supported_entities("en"))
    else:
        # The worker still answers, so that callers do not wait for a scan that
        # cannot happen, and a missing model is never downloaded here.
        logger.error("The PII scanner is not installed: prompts cannot be redacted and are left out of the logs")


def standard_limits(engine_entities: frozenset) -> dict[str, float]:
    """Entity type -> lowest score that counts, for the standard list."""
    national = {e: NATIONAL_ID_LIMIT for e in engine_entities if _NATIONAL_ID.fullmatch(e)}
    return {**national, **STANDARD_LIMITS}


def _with_standard_list(rules: list[dict], engine_entities: frozenset) -> list[dict]:
    """The rules, with every English PII rule and the standard list joined into
    one: the model then reads a text once, not once per rule. An entity counts
    from the lowest limit any of them sets, so none makes another weaker."""
    limits = standard_limits(engine_entities)
    others = []
    unlisted: Optional[float] = None  # limit for entities no rule names; None: not looked for
    open_rules = []  # score limits of the rules that look for every entity
    for rule in rules:
        config = rule["config"]
        if rule["guardrail_type"] != "pii" or config.get("language", "en") != "en":
            others.append(rule)
            continue
        scores = config.get("score_thresholds") or {}
        general = scores.get("ALL", 0.0)
        entities = config.get("entities") or {}
        if not entities:
            open_rules.append(scores)
            unlisted = general if unlisted is None else min(unlisted, general)
        elif not engine_entities.intersection(entities):
            raise GuardrailScanError(f"pii rule {rule['id']}: no recognizer for its entities")
        for entity in engine_entities.intersection(entities):
            limit = scores.get(entity, general)
            limits[entity] = min(limits.get(entity, limit), limit)
    if open_rules:
        for entity in {*limits, *(e for scores in open_rules for e in scores)} - {"ALL"}:
            limit = min(scores.get(entity, scores.get("ALL", 0.0)) for scores in open_rules)
            limits[entity] = min(limits.get(entity, limit), limit)
    # No entities means every entity.
    entities = {entity: "mask" for entity in limits} if unlisted is None else {}
    joined = {
        "id": None,
        "guardrail_type": "pii",
        "name": "Personal data",
        "config": {
            "entities": entities,
            "score_thresholds": limits if unlisted is None else {**limits, "ALL": unlisted},
            "language": "en",
        },
        "action": "mask",
        "is_active": True,
    }
    return [joined, *others]


def _formats(settings: dict) -> tuple[str, ...]:
    """Everything that may stand for a match in a redacted text. The defaults as
    well: earlier text can hold them from before a change."""
    return (
        settings["pii_replacement_format"], settings["content_filter_replacement"],
        "<ENTITY_TYPE>", "[REDACTED]", "[redacted]", NOT_REDACTED,
    )


def _named_entities(rules: list[dict]) -> frozenset[str]:
    """The entity types the organization's own rules name."""
    return frozenset(
        entity for rule in rules if rule["guardrail_type"] == "pii"
        for entity in (rule.get("config") or {}).get("entities") or {}
    )


@lru_cache(maxsize=64)
def _every_placeholder(entity_types: frozenset, formats: tuple[Optional[str], ...]) -> frozenset[str]:
    """Each type written in each format. A content filter's text is used as it is,
    even when it holds ENTITY_TYPE."""
    return frozenset(
        written.replace("ENTITY_TYPE", entity)
        for written in formats if written and written.strip()
        for entity in (*entity_types, "ENTITY_TYPE")
    )


def placeholders_near(
    text: str, begin: int, end: int, rules: list[dict], settings: dict
) -> list[tuple[int, int]]:
    """Where a placeholder of a redacted text begins before end and ends after
    begin, whatever stands next to it. Other text that reads the same counts too,
    so two can overlap. Reads only around there. rules and settings are
    get_guardrail_config's; this runs outside the worker."""
    formats = _formats({"pii_replacement_format": None, "content_filter_replacement": None, **settings})
    found = []
    for placeholder in _every_placeholder(ENGINE_ENTITIES | _named_entities(rules), formats):
        size = len(placeholder)
        at = text.find(placeholder, max(0, begin - size + 1), end + size - 1)
        while at >= 0:
            found.append((at, at + size))
            at = text.find(placeholder, at + 1, end + size - 1)
    return found


@lru_cache(maxsize=64)
def _placeholders(entity_types: frozenset, formats: tuple[str, ...]) -> re.Pattern:
    """Matches a run of placeholders written in one of the formats."""
    names = "|".join(sorted(map(re.escape, entity_types), key=len, reverse=True))
    alternatives = []
    for written in sorted({f for f in formats if f.strip()}, key=len, reverse=True):
        pattern = re.escape(written).replace("ENTITY_TYPE", f"(?:{names})")
        # A format of letters only is a placeholder as a word, not inside one.
        before = r"(?<!\w)" if re.match(r"\w", written) else ""
        after = r"(?!\w)" if re.search(r"\w\Z", written) else ""
        alternatives.append(before + pattern + after)
    return re.compile(f"(?:{'|'.join(alternatives)})+")


def _outside(text: str, detections: list[Detection], spans: list[tuple[int, int]]) -> list[Detection]:
    """The detections without the parts that lie in the spans, which are in order."""
    if not spans:
        return detections
    starts = [start for start, _ in spans]
    kept = []
    for found in detections:
        i = max(0, bisect_right(starts, found.start) - 1)
        pos, touched = found.start, False
        pieces = []
        while i < len(spans) and spans[i][0] < found.end:
            start, end = spans[i]
            if end > pos:
                pieces.append((pos, start))
                pos, touched = end, True
            i += 1
        if not touched:
            kept.append(found)
            continue
        pieces.append((pos, found.end))
        for start, end in pieces:
            piece = text[start:end]
            if any(c.isalnum() for c in piece):
                start += len(piece) - len(piece.lstrip())
                kept.append(replace(found, start=start, end=start + len(piece.strip())))
    return kept


_VALUE_STARTS_AFTER = re.compile(r"[\s\"'`=:]")
_VALUE_GOES_ON = re.compile(r"(?!@)[^\s\"',;&]{0,200}?\w")
# A name with a value, in any text: password=, "password": or --password. The
# quotes can be escaped, as in JSON in a string, or doubled, as in CSV.
_LABEL = re.compile(
    r"(?<![\w.-])(?:([\w.-]++)((?:\\*+[\"'`]){0,3}+)\]?\s{0,50}([:=]{1,3}+>?)\s{0,50}|(-[\w.-]++)\s{1,50}(?!-))"
)
# b"...", $'...', @"..." or ("..."): what may stand between a label and the quote.
_BEFORE_A_QUOTE = re.compile(r"[(<]{0,3}\s{0,5}(?:(?i:[bfru]|br|rb|fr|rf)|L|[$@]{1,2})?(?=\\*+[\"'`])")
_OPENING_QUOTE = re.compile(r"((\\*+)([\"'`]))(\1*+)")
_ANY_QUOTE = {quote: re.compile(r"(?<!\\)(\\*+)" + quote) for quote in "\"'`"}
_EMPTY_BEFORE = re.compile(r"[\s,;&)\]}>:\\\"'`]|\Z")  # after two quotes: they were an empty value
_TO_LINE_END = re.compile(r"[^\r\n]*")
_TO_SPACE = re.compile(r"\S*")
_WORD = re.compile(r"[^\s,;&]*")
_SCHEME = re.compile(r"(?i:bearer|basic|digest|negotiate|token)\s{1,5}(?=[^\s,;&])")
_BRACKET_OR_QUOTE = re.compile(r"[\[\]{}]|(?<!\\)(\\*+)([\"'`])")
_LINE_END_OR_QUOTE = re.compile(r"[\r\n]|(?<!\\)\\*+[\"'`]")
_BEFORE_OPENING = tuple("[{(,:= \r\n\t")  # a quote after anything else, as in it's, opens nothing
# In PWD={a}}b;c} the braces in the value are doubled. Up to the line end when cut off.
_IN_BRACES = re.compile(r"\{(?:[^}\r\n]|\}\})*+\}?")
_ENDS_BEFORE = re.compile(r"[\s,;:.!?)\]}>|&\\\"'`]|\Z")  # what can follow a closing quote
_PADDED = re.compile(r"(?i:basic|bearer)\s{1,5}[\w.~+/-]+={1,2}")  # Basic dXNlcg==
_BEFORE_A_VALUE = re.compile(r"[\\`>]*")  # what redact_secrets takes for the value in password=\"x\" or => 'x'


def _opening_quote(text: str, start: int) -> tuple[Optional[re.Match], int]:
    """The quote a value begins with, and where the value begins. In
    "password=fr" the quote ends it: then the letters belong to it."""
    before = _BEFORE_A_QUOTE.match(text, start)
    opening = before and _OPENING_QUOTE.match(text, before.end())
    if not opening:
        return None, start
    odd = opening.start() > start and not opening[4] and _EMPTY_BEFORE.match(text, opening.end())
    return opening, start if odd else opening.end()


def _closing_quote(text: str, pos: int, escapes: int, quote: str, times: int = 1) -> Optional[int]:
    """Where the string that began before pos ends. escapes: the backslashes
    before its opening quote, times: how often that is repeated."""
    closing = ("\\" * escapes + quote) * times
    for found in _ANY_QUOTE[quote].finditer(text, pos):
        # Backslashes in the string itself come in pairs, each escaped again.
        # With fewer than the opening quote has, a string around this one ends.
        more = len(found[1]) % (2 * (escapes + 1))
        end = found.end() - 1 - more
        if more > escapes or end < pos or times > 1 and not text.startswith(closing, end):
            continue
        if text.startswith(closing, end + len(closing)):
            pos = end + 2 * len(closing)  # doubled: a quote in the string
            continue
        return end
    return None


def _closing_bracket(text: str, start: int) -> int:
    """The end of the list or object that begins at start, or of the text."""
    depth, pos = 0, start
    while found := _BRACKET_OR_QUOTE.search(text, pos):
        pos = found.end()
        if found[2]:
            if text[found.start() - 1 : found.start()] in _BEFORE_OPENING:
                end = _closing_quote(text, pos, len(found[1]), found[2])
                if end is None:
                    break
                pos = end + len(found[1]) + 1
            continue
        depth += 1 if found[0] in "[{" else -1
        if depth == 0:
            return pos
    return len(text)


def _in_a_word(text: str, found: re.Match) -> bool:
    """it's"""
    return found[0][-1] == "'" and text[found.start() - 1].isalnum() and text[found.end() : found.end() + 1].isalnum()


def _string_end(text: str, start: int, end: int, around: str) -> Optional[int]:
    """Where the string that is open at start ends, on one line; None when that
    is not certain. around: the quote it began with. It can hold strings of its
    own, in the same quotes: "Authorization: Digest realm="a", nonce="b"" """
    inside = None  # the quote of such a string, while it is open
    for found in _LINE_END_OR_QUOTE.finditer(text, start, end):
        unit = found[0]
        if unit in ("\r", "\n"):
            return None
        if _in_a_word(text, found) or inside and (unit[-1] != inside[-1] or len(unit) > len(inside)):
            continue
        after_opening = found.start() == start or text[found.start() - 1] in _BEFORE_OPENING
        value_follows = not _ENDS_BEFORE.match(text, found.end())
        if inside:
            if after_opening and value_follows:
                return None  # another one begins, or this one ends
            inside = None
        elif value_follows:
            inside = unit
        elif unit[-1] != around[-1] or len(unit) > len(around):
            if after_opening:
                inside = unit
        elif after_opening and not _PADDED.fullmatch(text, start, found.start()):
            return None
        else:
            return found.start()
    return None


class _Lines:
    """The strings on the lines of a text, read once from its beginning to its
    end. borders: where the strings are when the text is JSON."""

    def __init__(self, text: str, borders: Callable[[], list[tuple[int, int]]]):
        self._text = text
        self._borders = borders
        self._boxes: Optional[list[tuple[int, int]]] = None
        self._pos = 0
        self._quote: Optional[str] = None  # the outermost one that is open at _pos
        self._line = (0, 0)  # what end() read last

    def _box(self, pos: int) -> tuple[int, int]:
        """The string of JSON that pos is in, or the whole text."""
        if self._boxes is None:
            self._boxes = self._borders()
        i = bisect_right(self._boxes, (pos, len(self._text))) - 1
        if i >= 0 and pos < self._boxes[i][1]:
            return self._boxes[i]
        return 0, len(self._text)

    def _read_to(self, begin: int, end: int) -> None:
        text = self._text
        if self._pos < begin:
            self._pos, self._quote = begin, None
        for found in _LINE_END_OR_QUOTE.finditer(text, self._pos, end):
            unit = found[0]
            if unit in ("\r", "\n"):
                self._quote = None
            elif self._quote:
                if unit[-1] == self._quote[-1] and len(unit) <= len(self._quote) and not _in_a_word(text, found):
                    self._quote = None
            elif found.start() == begin or text[found.start() - 1] in _BEFORE_OPENING:
                if not text[found.end() : found.end() + 1].isspace():
                    self._quote = unit
        self._pos = max(self._pos, end)

    def end(self, start: int) -> int:
        """The end of the line, or of the string of JSON."""
        began, end = self._line
        if not began <= start < end:  # many labels can be on one line: it is read once
            end = _TO_LINE_END.match(self._text, start).end()
            self._line = (start, end)
        return min(end, max(start, self._box(start)[1]))

    def value_end(self, label: re.Match) -> int:
        """The end of the line, or of the string that the label is in."""
        text = self._text
        begin = self._box(label.start())[0]
        first = max(begin, _backslashes(text, label.start() - 1)) if label.start() > begin else begin
        before = text[first : label.start()]
        if before[-1:] in ("\"", "'", "`") and not label[2]:
            self._read_to(begin, first)
            # Right before the label a quote begins a string, or ends one: a="b"Authorization
            begins = first == begin or text[first - 1] in _BEFORE_OPENING or not self._quote
            around = before if begins or self._quote[-1] != before[-1] or len(before) > len(self._quote) else None
        else:
            self._read_to(begin, label.end())
            around = self._quote
        line_end = self.end(label.end())
        closed = _string_end(text, label.end(), line_end, around) if around else None
        return line_end if closed is None else closed


class _Words:
    """Where words end. Many labels can be in one word: it is read once."""

    def __init__(self, text: str):
        self._text = text
        self._last: dict[re.Pattern, tuple[int, int]] = {}

    def end(self, pattern: re.Pattern, start: int) -> int:
        began, end = self._last.get(pattern, (0, -1))
        if not began <= start <= end:
            end = pattern.match(self._text, start).end()
            self._last[pattern] = (start, end)
        return end

    def value_end(self, start: int) -> int:
        """Nothing says where the value ends. It can begin like the end of one."""
        if self._text[start : start + 1] in (",", ";", "&"):
            return self.end(_TO_SPACE, start)
        scheme = _SCHEME.match(self._text, start)
        return self.end(_WORD, scheme.end() if scheme else start)


def _backslashes(text: str, pos: int) -> int:
    """Where the backslashes before pos begin."""
    while pos and text[pos - 1] == "\\":
        pos -= 1
    return pos


def _without_closing(text: str, start: int, end: int) -> int:
    """The end without quotes and brackets that close something around the value."""
    return start + len(text[start:end].rstrip("\\\"'`)]}> \t"))


def _bracket_end(text: str, start: int, doubled: bool) -> Optional[int]:
    """The end of the list or object at start; None for an empty one. doubled: a
    closing brace in it can be written twice."""
    end = _closing_bracket(text, start)
    if doubled and text[start] == "{" and text[end : end + 1] == "}":
        end = max(end, _IN_BRACES.match(text, start).end())
    elif not text[start + 1 : end - 1].strip() and _EMPTY_BEFORE.match(text, end):
        return None
    return end


def _label_says(label: re.Match, named: Named, quoted: bool) -> Named:
    """What decides about the value after a label in a text. named: what the name
    alone says, quoted: the value is in quotes. Everything that depends on how
    the label is written is here:

    - a name such as password, api_key or max_token says it by itself,
    - event.key === "Enter" compares: some other key is judged by the value,
    - so is a bare token in prose and code ("token: identifier", "token = f()",
      "token === null"), where a digit is enough. Not token=blue or token="blue"."""
    name, is_field, sign = label[1] or label[4], bool(label[2]), label[3]
    compares = sign in ("==", "===")
    if compares and names_some_key(name):
        return Named.IF_IT_LOOKS_LIKE_ONE
    if name.lower() == "token" and not is_field and not quoted:
        space_before = label.string[label.start(3) - 1].isspace()
        space_after = label.end() > label.end(3)
        if compares or space_after and (space_before or sign == ":"):
            return Named.IF_IT_HAS_A_DIGIT
    return named


def _labelled_spans(
    text: str, placeholders: re.Pattern, borders: Callable[[], list[tuple[int, int]]] = list
) -> list[tuple[int, int]]:
    """The values whose label says that they are secrets."""
    spans: list[tuple[int, int]] = []
    # The end of the last value without quotes that goes. When a label in it, of
    # any name, has a value that reaches further, that goes with it.
    covered = 0
    line_covered = 0  # the same for an authorization, where each label speaks for itself
    brackets_covered = 0  # lists and objects in the last one that goes end before it does
    # The end of the last one that stays, for each way to judge it. Labels in it
    # count, but what is judged the same way is not read again.
    stays: dict[tuple[Named, bool], int] = {}
    unclosed = set()  # quotes that are not closed in the rest of the text
    lines, words = _Lines(text, borders), _Words(text)
    for label in not_on(placeholders, text, _LABEL.finditer(text)):
        name, is_field = label[1] or label[4], bool(label[2])
        inside = label.start() < covered
        named = names_a_secret(name)
        if named is Named.NO and not inside:
            continue
        start = label.end()
        whole_line = named is Named.ALWAYS and names_an_authorization(name)
        if whole_line and start < line_covered or placeholders.match(text, start) and not whole_line:
            continue
        opening, start = _opening_quote(text, start)
        scheme = None if opening or whole_line else _SCHEME.match(text, start)
        if scheme:  # password=Bearer "a b", Bearer [ a ]: the end is that of the quotes or brackets
            after, begin = _opening_quote(text, scheme.end())
            hidden = placeholders.match(text, begin)
            if hidden and _without_closing(text, hidden.end(), words.end(_WORD, hidden.end())) <= hidden.end():
                continue
            if not hidden and (after or text[begin : begin + 1] in ("[", "{")):
                opening, start = after, begin
        named = Named.ALWAYS if inside else _label_says(label, named, quoted=opening is not None)
        if opening:
            unit, times = opening[1], 1 + len(opening[4]) // len(opening[1])
            if times in (2, 6) and _EMPTY_BEFORE.match(text, opening.end()):
                continue
            if start < opening.start() and named is Named.ALWAYS:
                spans.append((start, opening.start()))
            start, end = opening.end(), None
            if (unit, times) not in unclosed:
                end = _closing_quote(text, start, len(opening[2]), opening[3], times)
            if end is None:  # the text is cut off
                unclosed.add((unit, times))
                end = _TO_LINE_END.match(text, start).end()
            if whole_line:
                line_end = lines.end(start)
                closed = _string_end(text, start, line_end, unit)
                end = line_covered = max(end, line_end if closed is None else closed)
            if inside:
                if end > covered:
                    spans.append((label.start(), end))
                continue
            value = text[start:end]
            if value.strip() and is_secret(named, value, placeholders):
                spans.append((start, end))
            continue
        in_brackets = text[start : start + 1] in ("[", "{")
        if start < (brackets_covered if in_brackets else 0) or not inside and start < stays.get((named, in_brackets), 0):
            continue
        end = reach = start
        if in_brackets:
            assigned = not is_field and label[0].rstrip().endswith("=")
            end = _bracket_end(text, start, doubled=assigned) or start
            if end == start and not whole_line:
                continue
            closes = end
            reach = words.end(_WORD, end) if end > start else end  # what is right after it belongs to it
        if whole_line and not (in_brackets and is_field):
            line_covered = lines.value_end(label)
            reach = max(end, line_covered)
        elif not in_brackets:
            reach = words.value_end(start)
        if reach <= max(covered, line_covered) and not whole_line:
            if in_brackets:
                brackets_covered = max(brackets_covered, closes)
            continue
        end = max(end, start + len(text[start:reach].rstrip()) if whole_line else _without_closing(text, start, reach))
        value = text[start:end]
        if not any(c.isalnum() for c in value):
            continue
        if is_secret(named, value, placeholders, in_brackets):
            spans.append((label.start() if inside else start, end))
            if in_brackets:
                brackets_covered = max(brackets_covered, closes)
            if whole_line:
                line_covered = max(line_covered, reach)
            else:
                covered = max(covered, reach)
        else:
            stays[named, in_brackets] = reach
    return spans


def _secret_spans(
    text: str, placeholders: re.Pattern, borders: Callable[[], list[tuple[int, int]]] = list
) -> list[tuple[int, int, str]]:
    """What redact_secrets replaces, and all of a value after a label. A placeholder
    that is a whole value ("password=<PERSON>") stays. One inside a longer
    secret goes with it, so no end of the secret is left."""
    whole = Reading.of(text)
    found = _labelled_spans(text, placeholders, borders)
    found += [match.span() for match in PRIVATE_KEY.finditer(text)]

    def search(start: int, end: int, hidden: list[tuple[int, int]]) -> None:
        # Placeholders are out of sight: their own characters are no secret.
        part = whole.cut(start, end)
        part = part.replaced([(s - start, e - start, "\ue000") for s, e in hidden]) if hidden else part
        for pattern, secret in SECRET_STEPS:
            spans = []
            for match in pattern.finditer(part.text):
                span = secret(match)
                if span is None or span[0] == span[1]:
                    continue
                # What comes before the quote, and the quote, are not the value.
                # Read in the whole text: this part can end right after the quote.
                began = part.starts[span[0]]
                value = span[0] + _opening_quote(text, began)[1] - began
                span = (_BEFORE_A_VALUE.match(part.text, value).end(), span[1])
                if span[0] >= span[1] or pattern is WEAK_LABEL_VALUE and is_no_secret(part.text, *span):
                    continue
                spans.append(span)
                found.append(part.origin(*span))
            if spans:
                part = part.replaced([(*span, "[redacted]") for span in spans])

    begin, hidden = 0, []
    for match in placeholders.finditer(text):
        start, end = match.span()
        if (start == 0 or _VALUE_STARTS_AFTER.match(text, start - 1)) and not _VALUE_GOES_ON.match(text, end):
            search(begin, start, hidden)
            begin, hidden = end, []
        else:
            hidden.append((start, end))
    search(begin, len(text), hidden)

    spans: list[tuple[int, int, str]] = []
    for start, end in sorted(found):
        if spans and start < spans[-1][1]:
            spans[-1] = (spans[-1][0], max(end, spans[-1][1]), "[redacted]")
        else:
            spans.append((start, end, "[redacted]"))
    return spans


def _mask(
    masked: Masked, context: tuple[str, ...], rules: list[dict], settings: dict, placeholders: re.Pattern, deadline: float
) -> None:
    """Check the text as it reads now."""
    masked.replace(_secret_spans(masked.reading.text, placeholders, masked.strings))
    text = masked.reading.text
    # The organization's own rules see the text itself: one can name such a character.
    detections = [
        found
        for read, for_engine in ((masked.for_engine(), True), (text, False))
        for found in guardrail_service.detect_text(
            read,
            [r for r in rules if (r["guardrail_type"] == "pii") is for_engine],
            settings,
            strict=True,
            pii_deadline=deadline,
            pii_context=list(context),
        )
    ]
    # A placeholder is never replaced, cut or put inside another.
    detections = _outside(text, detections, [m.span() for m in placeholders.finditer(text)])
    # A plain key is a name of a field to the scan, whatever it looks like.
    own = [d for d in detections if d.guardrail_type != "pii"]
    pii = _outside(text, [d for d in detections if d.guardrail_type == "pii"], masked.plain_keys())
    spans = [
        (start, end, guardrail_service.replacement_for(found.guardrail_type, found.entity_type, settings))
        for start, end, found in guardrail_service.masked_spans([*pii, *own])
    ]
    masked.replace(spans, plain_keys=True)
    # Again: a secret can begin where a match ended.
    masked.replace(_secret_spans(masked.reading.text, placeholders, masked.strings))


_OUT_OF_TIME = None  # the worker's answer for a text it gave up on by itself


def _redact(payload: tuple) -> Optional[str]:
    """In the worker: one text, fully checked, _OUT_OF_TIME, or an exception.
    A tuple in place of the text holds names, see _redact_names.

    A text with escapes is checked as it was sent and as it reads: in
    "Jane\\nMiller" or "jane\\u0040example.com" they hide the match. Control and
    characters nobody sees can hide one as well, or be the border of a word: a
    text that holds any is checked with and without them, and what either finds
    goes. It is returned without them. Only the logged copy goes through here."""
    text, context, rules, settings = payload
    # Only organizations with the store on have text redacted: the scan logs none.
    settings = {**settings, "store_raw_prompts": True}
    context = tuple(reading for name in context for reading in both_readings(name))
    if _engine_entities is None:
        raise GuardrailScanError("PII engine not available", pii_unavailable=True)
    known = _engine_entities.union(STANDARD_LIMITS, _named_entities(rules))
    placeholders = _placeholders(known, _formats(settings))
    deadline = time.monotonic() + TEXT_SECONDS - STOP_EARLY_SECONDS
    try:
        if isinstance(text, tuple):
            return _redact_names(text, rules, settings, placeholders, deadline)
        return _redact_text(text, context, rules, settings, placeholders, deadline)
    except GuardrailScanError as e:
        if e.too_long:
            return _OUT_OF_TIME
        raise


def _redact_names(
    names: tuple[str, ...], rules: list[dict], settings: dict, placeholders: re.Pattern, deadline: float
) -> Optional[str]:
    """Plain keys, ids and tool names after the organization's own rules, as a
    JSON list. They are no personal data, so there is no other scan."""
    own_rules = [r for r in rules if r["guardrail_type"] != "pii"]
    redacted = []
    for name in names:
        if time.monotonic() >= deadline:
            return _OUT_OF_TIME
        masked = Masked(name, placeholders)
        _mask(masked, (), own_rules, settings, placeholders, deadline)
        if masked.read_as_sent():
            _mask(masked, (), own_rules, settings, placeholders, deadline)
        redacted.append(masked.result())
    return json.dumps(redacted)


def _named(context: tuple[str, ...]) -> Named:
    """What the names of the fields around a value say about it."""
    return max((names_a_secret(name) for name in context), default=Named.NO)


def _redact_text(
    text: str, context: tuple[str, ...], rules: list[dict], settings: dict, placeholders: re.Pattern, deadline: float
) -> str:
    if any(is_secret(_named(context), reading, placeholders) for reading in both_readings(text)):
        return "[redacted]"
    check = partial(
        _mask,
        context=context,
        rules=_with_standard_list(rules, _engine_entities),
        settings=settings,
        placeholders=placeholders,
        deadline=deadline,
    )
    return _check_all_readings(Masked(text, placeholders), check)


def _check_all_readings(masked: Masked, check: Callable[[Masked], None]) -> str:
    checked = _check_with_escapes(masked, check)
    if checked and masked.read_as_sent():
        checked = _check_with_escapes(masked, check)
    return masked.result() if checked else NOT_REDACTED


def _check_with_escapes(masked: Masked, check: Callable[[Masked], None]) -> bool:
    # In valid JSON only the undone escapes say what a value is.
    readings = int(masked.is_json and masked.unescape())
    check(masked)
    while readings < MAX_ESCAPED and masked.unescape():
        check(masked)
        readings += 1
    # What the escapes that are left hide was not checked.
    return not masked.unescape()


def _worker_main(conn) -> None:
    serve(conn, _redact, prepare=_prepare)


# --- The pool ----------------------------------------------------------------

_pool: Optional[WorkerPool] = None
_closing = False  # shutdown() is running: work that is left must not start a new pool


def _start_worker() -> Worker:
    return start_worker(_worker_main, STARTUP_SECONDS)


def _running_pool() -> WorkerPool:
    """The pool, started when it is not running. No await in here, so two calls
    at once cannot make two."""
    global _pool
    if _closing:
        raise RuntimeError("log redaction is shutting down")
    if _pool is None:
        _pool = WorkerPool(
            1,
            "Log redaction",
            start=lambda: _start_worker(),
            idle_wait=lambda: QUEUE_SECONDS,
            respawn_delay=lambda: RESPAWN_DELAY_SECONDS,
        )
    return _pool


async def ensure_started() -> None:
    """Start the worker now, so that the first prompt does not wait for the
    model to load. start() does it as well: another gateway process can switch
    the store on. Never raises."""
    try:
        _running_pool()
    except Exception as e:
        logger.error("Could not start the log redaction worker: %s", type(e).__name__)


async def shutdown() -> None:
    """Stop the worker. Texts still waiting are answered with NOT_REDACTED."""
    global _pool, _closing
    pool, _pool = _pool, None
    _closing = True
    try:
        if pool is not None:
            await pool.shutdown()
        await asyncio.gather(*_scans.values(), *_redactions, return_exceptions=True)
    finally:
        _closing = False
        _cache.clear()


# --- Results kept for the next request ---------------------------------------

# Random for each process, so a key does not tell which text it stands for.
_CACHE_KEY = secrets.token_bytes(32)


class _Cache:
    """Redacted texts, oldest first; at most CACHE_BYTES, each for CACHE_SECONDS."""

    def __init__(self) -> None:
        self._entries: OrderedDict[bytes, tuple[str, float]] = OrderedDict()
        self.bytes = 0

    @staticmethod
    def _size(text: str) -> int:
        return sys.getsizeof(text) + CACHE_ENTRY_BYTES

    def _drop_oldest(self) -> None:
        _, (text, _) = self._entries.popitem(last=False)
        self.bytes -= self._size(text)

    def _drop_expired(self) -> None:
        limit = time.monotonic() - CACHE_SECONDS
        while self._entries and next(iter(self._entries.values()))[1] <= limit:
            self._drop_oldest()

    def get(self, key: bytes) -> Optional[str]:
        self._drop_expired()
        entry = self._entries.get(key)
        return entry[0] if entry else None

    def put(self, key: bytes, text: str) -> None:
        self._drop_expired()
        if key in self._entries:
            return
        self._entries[key] = (text, time.monotonic())
        self.bytes += self._size(text)
        while self.bytes > CACHE_BYTES:
            self._drop_oldest()

    def clear(self) -> None:
        self._entries.clear()
        self.bytes = 0


_cache = _Cache()

# Texts waiting for the worker or in it, by cache key. A task of its own for each,
# which nobody cancels: cancelling a scan would stop the worker.
_scans: dict[bytes, asyncio.Task] = {}
_waiting: Counter = Counter()  # organization -> how many of them are its texts

_last_problem_log: Optional[float] = None


def _log_problem(problem: str) -> None:
    """At most once a minute: a broken rule fails for every text."""
    global _last_problem_log
    now = time.monotonic()
    if _last_problem_log is None or now - _last_problem_log >= LOG_EVERY_SECONDS:
        _last_problem_log = now
        logger.warning("Text was left out of the logs because it could not be redacted: %s", problem)


async def _scan(key: bytes, late_key: bytes, organization_id: int, payload: tuple) -> Optional[str]:
    """One text through the worker; None when it could not be checked. Never raises.
    late_key: where to remember that it ran out of time."""
    try:
        result = await _running_pool().run(organization_id, payload, TEXT_SECONDS)
        if result.outcome is Outcome.DONE and result.value is not _OUT_OF_TIME:
            _cache.put(key, result.value)
            return result.value
        if result.outcome in (Outcome.DONE, Outcome.TIMED_OUT):
            # It would again on the agent's next turn, and hold up the worker each time.
            _cache.put(late_key, NOT_REDACTED)
            _log_problem("it ran out of time")
        else:
            _log_problem(result.outcome.name)
    except Exception as e:
        _log_problem(type(e).__name__)
    finally:
        _scans.pop(key, None)
        _waiting[organization_id] -= 1
        if _waiting[organization_id] <= 0:
            del _waiting[organization_id]
    return None


# --- What is checked in a request --------------------------------------------


@dataclass
class _Slot:
    """A text, and the place in the redacted copy its result goes to."""

    into: Any  # dict or list
    at: Any
    text: str
    context: tuple[str, ...] = ()  # names of the fields it is in, outermost first
    number: Any = None  # the number this text was written from
    key: bytes = b""

    @property
    def late_key(self) -> bytes:
        return self.key

    @property
    def chars(self) -> int:
        return len(self.text)

    def fill(self, redacted: str) -> None:
        unchanged_number = self.number is not None and redacted == self.text
        self.into[self.at] = self.number if unchanged_number else redacted


class _Names:
    """The plain keys, ids and tool names of a request, checked in one job
    against the organization's own rules. Until that is done, and when it fails,
    NOT_REDACTED stands in their places."""

    context = ()

    def __init__(self) -> None:
        self.text: tuple[str, ...] = ()  # what the worker gets
        self.key = b""
        # The same for all names under these rules: the next turn has a new id
        # in it, and would hold up the worker again.
        self.late_key = b""
        self._places: dict[str, list[tuple[Any, Any, Any]]] = {}

    @property
    def chars(self) -> int:
        return sum(map(len, self.text))

    def add(self, into: Any, at: Any, name: Any) -> None:
        into[at] = NOT_REDACTED
        self._places.setdefault(str(name), []).append((into, at, name))

    def close(self) -> None:
        """Settle what is sent: the newest names, in an order that stays the same."""
        chars, names = 0, []
        for name in reversed(self._places):
            chars += len(name)
            if chars > MAX_REQUEST_CHARS:
                break
            names.append(name)
        self.text = tuple(sorted(names))

    def fill(self, redacted: str) -> None:
        if redacted == NOT_REDACTED:
            return
        for name, new in zip(self.text, json.loads(redacted)):
            for into, at, sent in self._places[name]:
                into[at] = sent if new == name else new


_ROLES = frozenset({"system", "developer", "user", "assistant", "tool", "function"})
_MESSAGE_KEYS = frozenset({"role", "content", "name", "tool_calls", "tool_call_id", "function_call"})
_PART_KEYS = frozenset({"type", "text"})
_CALL_KEYS = frozenset({"id", "type", "function"})
_FUNCTION_KEYS = frozenset({"name", "arguments"})
_CALL_TYPES = frozenset({"function", "custom"})
_TEXT_PARTS = frozenset({"text", "input_text", "output_text"})
# Parts of a message in Anthropic's Messages format
_BLOCKS = frozenset({
    "tool_use", "server_tool_use", "mcp_tool_use", "tool_result", "mcp_tool_result", "web_search_tool_result",
    "web_fetch_tool_result", "thinking", "redacted_thinking", "search_result",
})
_BLOCK_KEYS = frozenset({
    "type", "id", "tool_use_id", "name", "input", "content", "thinking", "signature", "data", "is_error",
    "title", "source", "cache_control",
})
MEDIA_PARTS = frozenset({
    "image_url", "input_image", "image", "input_audio", "audio", "audio_url",
    "video_url", "video", "input_file", "file", "document",
})
# What providers use for ids and function names. Names a person could be in go
# through the scan instead.
_IDENTIFIER = re.compile(r"[A-Za-z][A-Za-z0-9_.-]{0,127}")
# Digits with nothing but separators between them, as in 212-555-0123. Ids are
# full of single digits between letters, and those say nothing.
_LONG_NUMBER_IN_ID = re.compile(r"\d(?:[_.-]*+\d){%d}" % (LONG_NUMBER_DIGITS - 1))


def _is_id(value: str) -> bool:
    return (
        _IDENTIFIER.fullmatch(value) is not None
        and _LONG_NUMBER_IN_ID.search(value) is None
        and redact_secrets(value) == value
    )


def _field_name(key: Any) -> tuple[str, ...]:
    """The name of a field, cut when it is long. With characters nobody sees in it
    also without them, as either can be the one that says what the value is."""
    if not isinstance(key, str) or not visible(key):
        return ()
    return tuple(
        name if len(name) <= 2 * CONTEXT_CHARS else f"{name[:CONTEXT_CHARS]} {name[-CONTEXT_CHARS:]}"
        for name in both_readings(key)
    )


def _with_unique_keys(fields: list[list]) -> dict:
    """The object of [key, value, key as sent] fields."""
    keys = unique_names([(key, type(key) is not type(sent) or key != sent) for key, _, sent in fields])
    return {key: value for key, (_, value, _) in zip(keys, fields)}


def _bytes_in(value: Any) -> int:
    """Size of the strings in value, as they were sent (base64 is not decoded)."""
    total, waiting = 0, [value]
    while waiting:
        item = waiting.pop()
        if isinstance(item, str):
            total += len(item) if item.isascii() else len(item.encode("utf-8", "surrogatepass"))
        elif isinstance(item, dict):
            waiting.extend(list(item.values()))
        elif isinstance(item, (list, tuple)):
            waiting.extend(item)
    return total


class _Copy:
    """Builds the redacted copy: the same shape, with NOT_REDACTED for every text
    until its slot is filled. What it does not know becomes NOT_REDACTED too.

    Containers are read through list(), so that a change the provider call makes
    to the same objects meanwhile cannot break the walk."""

    def __init__(self, own_rules: bool) -> None:
        """own_rules: the organization has content rules, which count for keys,
        ids and tool names too."""
        self.names = _Names() if own_rules else None
        self.fields = 0  # of the objects below
        self.slots: list[_Slot] = []  # in the order of the request
        # Objects with a key that has to be checked: (into, at, fields). Built by
        # finish(), once it is known what the keys became.
        self.objects: list[tuple[Any, Any, list[list]]] = []

    def finish(self) -> None:
        for into, at, fields in reversed(self.objects):  # the inner ones first
            into[at] = _with_unique_keys(fields)

    def _object(
        self, into: Any, at: Any, value: dict, walk: Callable[[Any, Any, Any, Any], None],
        context: tuple[str, ...] = (), known: frozenset = frozenset(),
    ) -> None:
        """An object whose fields walk(into, at, key, item) handles. known: the
        keys the API defines."""
        items = list(value.items())
        if all(key in known or self.names is None and is_plain_key(key) for key, _ in items):
            into[at] = copy = {}
            for key, item in items:
                copy[key] = NOT_REDACTED
                walk(copy, key, key, item)
            return
        fields: list[list] = []
        self.objects.append((into, at, fields))
        self.fields += len(items)
        for key, item in items:
            field = [key, NOT_REDACTED, key]
            fields.append(field)
            if key in known:
                pass
            elif is_plain_key(key):
                self._name(field, 0, key)
            else:
                field[0] = NOT_REDACTED
                if key == "":
                    field[0] = key
                elif isinstance(key, str):
                    self.slots.append(_Slot(field, 0, key, context))
                elif isinstance(key, (int, float)):
                    self.slots.append(_Slot(field, 0, str(key), context, number=key))
            walk(field, 1, key, item)

    def _name(self, into: Any, at: Any, name: Any) -> None:
        """A name that is no personal data."""
        if self.names is None:
            into[at] = name
        else:
            self.names.add(into, at, name)

    def text(self, into: Any, at: Any, value: Any, context: tuple[str, ...] = ()) -> None:
        if value is None or value == "":
            into[at] = value
            return
        into[at] = NOT_REDACTED
        if isinstance(value, str):
            self.slots.append(_Slot(into, at, value, context))

    def identifier(self, into: Any, at: Any, value: Any) -> None:
        if isinstance(value, str) and _is_id(value):
            self._name(into, at, value)
        else:
            self.text(into, at, value)

    def value(self, into: Any, at: Any, value: Any, context: tuple[str, ...] = (), depth: int = 0) -> None:
        """Any JSON value. context: the names of the fields it is in."""
        into[at] = NOT_REDACTED
        if value is None or isinstance(value, bool):
            into[at] = value
        elif isinstance(value, str):
            self.text(into, at, value, context)
        elif isinstance(value, (int, float)):
            written = str(value)
            if digits_in(written) < LONG_NUMBER_DIGITS and _named(context) is not Named.ALWAYS:
                into[at] = value
            else:
                self.slots.append(_Slot(into, at, written, context, number=value))
        elif depth >= MAX_DEPTH:
            return
        elif isinstance(value, (dict, list, tuple)) and value and _named(context) is Named.ALWAYS:
            into[at] = "[redacted]"  # with its keys
        elif isinstance(value, dict):

            def field(into: Any, at: Any, key: Any, item: Any) -> None:
                self.value(into, at, item, (*context, *_field_name(key)), depth + 1)

            self._object(into, at, value, field, context)
        elif isinstance(value, (list, tuple)):
            items = list(value)
            into[at] = copy = [NOT_REDACTED] * len(items)
            for i, item in enumerate(items):
                self.value(copy, i, item, context, depth + 1)

    def _each(self, into: Any, at: Any, value: Any, walk: Callable[[Any, Any, Any], None]) -> None:
        """A list whose items walk() handles; anything else but null is unknown."""
        into[at] = None if value is None else NOT_REDACTED
        if isinstance(value, list):
            items = list(value)
            into[at] = copy = [NOT_REDACTED] * len(items)
            for i, item in enumerate(items):
                walk(copy, i, item)

    def messages(self, into: Any, at: Any, value: Any) -> None:
        self._each(into, at, value, self._message)

    def _message(self, into: Any, at: Any, message: Any) -> None:
        if not isinstance(message, dict):
            return
        role = message.get("role")

        def field(into: Any, at: Any, key: Any, item: Any) -> None:
            if key == "role" and isinstance(item, str) and item in _ROLES:
                into[at] = item
            elif key == "content":
                if isinstance(item, list):
                    self._each(into, at, item, self._part)
                else:
                    self.text(into, at, item)
            elif key == "tool_calls":
                self._each(into, at, item, self._tool_call)
            elif key == "function_call":
                self._function(into, at, item)
            elif key == "tool_call_id" or (key == "name" and role in ("tool", "function")):
                self.identifier(into, at, item)
            else:
                self._other(into, at, key, item)

        self._object(into, at, message, field, known=_MESSAGE_KEYS)

    def _other(self, into: Any, at: Any, key: Any, item: Any) -> None:
        self.value(into, at, item, _field_name(key))

    def _part(self, into: Any, at: Any, part: Any) -> None:
        kind = part.get("type") if isinstance(part, dict) else None
        if not isinstance(kind, str):
            return
        if kind in MEDIA_PARTS:
            size = _bytes_in([item for key, item in list(part.items()) if key != "type"])
            into[at] = {"type": kind, "omitted": f"{kind}, {size} bytes"}
        elif kind in _TEXT_PARTS:

            def field(into: Any, at: Any, key: Any, item: Any) -> None:
                if key == "type":
                    into[at] = kind
                elif key == "text":
                    self.text(into, at, item)
                else:
                    self._other(into, at, key, item)

            self._object(into, at, part, field, known=_PART_KEYS)
        elif kind in _BLOCKS:
            self._block(into, at, part)

    def _block(self, into: Any, at: Any, block: dict) -> None:
        """A tool call, its result or the model's thinking in Anthropic's Messages format."""

        def field(into: Any, at: Any, key: Any, item: Any) -> None:
            if key == "type":
                into[at] = item
            elif key in ("id", "tool_use_id", "name"):
                self.identifier(into, at, item)
            elif key == "content" and isinstance(item, list):
                self._each(into, at, item, self._part)
            elif key in ("content", "thinking"):
                self.text(into, at, item)
            elif key in ("signature", "data"):
                into[at] = "[omitted]"  # says nothing to a reader
            else:
                self._other(into, at, key, item)

        self._object(into, at, block, field, known=_BLOCK_KEYS)

    def _tool_call(self, into: Any, at: Any, call: Any) -> None:
        if not isinstance(call, dict):
            return

        def field(into: Any, at: Any, key: Any, item: Any) -> None:
            if key == "type" and isinstance(item, str) and item in _CALL_TYPES:
                into[at] = item
            elif key in ("id", "type"):
                self.identifier(into, at, item)
            elif key == "function":
                self._function(into, at, item)
            else:
                self._other(into, at, key, item)

        self._object(into, at, call, field, known=_CALL_KEYS)

    def _function(self, into: Any, at: Any, function: Any) -> None:
        into[at] = None if function is None else NOT_REDACTED
        if not isinstance(function, dict):
            return

        def field(into: Any, at: Any, key: Any, item: Any) -> None:
            if key == "name":
                self.identifier(into, at, item)
            elif key == "arguments":
                self.text(into, at, item)
            else:
                self._other(into, at, key, item)

        self._object(into, at, function, field, known=_FUNCTION_KEYS)


def _plan(
    organization_id: int, value: Any, walk: Callable, rules: list[dict], settings: dict
) -> tuple[list, list["_Slot | _Names"], list[dict], dict, "_Copy"]:
    """([redacted copy], what to check with the newest text first, rules and settings
    for the worker, the copy to finish once that is filled in). Reads the whole
    request, so it runs in a thread."""
    masking = guardrail_service.as_masking_rules([r for r in rules if r.get("is_active", True)])
    formats = {
        "pii_replacement_format": placeholder_for("pii", "ENTITY_TYPE", settings),
        "content_filter_replacement": placeholder_for("content_filter", "", settings),
    }
    result = [NOT_REDACTED]
    copy = _Copy(own_rules=any(r["guardrail_type"] != "pii" for r in masking))
    walk(copy, result, 0, value)

    # Everything before the text has a fixed length, so no two texts share a key.
    # The names of the fields are in it: they decide what is found.
    same_rules = json.dumps([masking, formats], sort_keys=True, default=str).encode("utf-8", "surrogatepass")
    before = organization_id.to_bytes(8, "big") + hmac.digest(_CACHE_KEY, same_rules, "sha256")
    slots, chars = [], 0
    for slot in reversed(copy.slots):
        chars += len(slot.text)
        if chars > MAX_REQUEST_CHARS:
            break
        fields = hmac.digest(_CACHE_KEY, json.dumps(slot.context).encode(), "sha256")
        slot.key = hmac.digest(_CACHE_KEY, before + fields + slot.text.encode("utf-8", "surrogatepass"), "sha256")
        slots.append(slot)
    names, copy.names, copy.slots = copy.names, None, []  # they hold what is in the request
    if names is not None:
        names.close()
        if names.text:
            # First: without the keys and names, nobody can read the rest.
            what = hmac.digest(_CACHE_KEY, b"names", "sha256")
            names.late_key = hmac.digest(_CACHE_KEY, before + b"late names", "sha256")
            names.key = hmac.digest(_CACHE_KEY, before + what + json.dumps(names.text).encode(), "sha256")
            slots.insert(0, names)
    return result, slots, masking, formats, copy


_redactions: set[asyncio.Task] = set()


class PendingRedaction:
    """A redaction under way. Make one with start()."""

    def __init__(self, organization_id: int, value: Any, walk: Callable, rules: list[dict], settings: dict):
        # About how much text this keeps in memory; the most it can be until the request is read
        self.body_chars = MAX_REQUEST_CHARS
        self._result: list = [NOT_REDACTED]  # in a list: a single text is a slot too
        self._copy: Optional[_Copy] = None  # has checked keys to put in place
        self._open: dict[asyncio.Task, list[_Slot | _Names]] = {}  # what each scan fills
        self._answered = False  # the answer was given: it no longer changes
        self._answer: Optional[asyncio.Task] = None
        self._work = asyncio.get_running_loop().create_task(
            self._redact(organization_id, value, walk, rules, settings)
        )
        _redactions.add(self._work)
        self._work.add_done_callback(_redactions.discard)

    async def _redact(self, organization_id: int, value: Any, walk: Callable, rules: list[dict], settings: dict) -> None:
        """Read the request and start the scans, which go on by themselves."""
        try:
            _running_pool()  # loads the model while the request is read
            reading = asyncio.to_thread(_plan, organization_id, value, walk, rules, settings)
            del value  # the request can be large, and the scans can take minutes
            result, slots, rules, settings, copy = await reading
            self.body_chars = sum(slot.chars for slot in slots)
            if not self._answered:
                self._result, self._copy = result, copy
            for i, slot in enumerate(slots, start=1):
                self._check(organization_id, slot, rules, settings)
                if i % YIELD_EVERY == 0:
                    await asyncio.sleep(0)
        except Exception as e:
            _log_problem(type(e).__name__)

    def _check(self, organization_id: int, slot: "_Slot | _Names", rules: list[dict], settings: dict) -> None:
        """Fill the slot from the cache, or when its scan is done."""
        known = _cache.get(slot.key)
        if known is None and slot.late_key != slot.key:
            known = _cache.get(slot.late_key)
        if known is not None:
            if not self._answered:
                slot.fill(known)
            return
        scan = _scans.get(slot.key)
        if scan is None:
            if len(_scans) >= MAX_WAITING or _waiting[organization_id] >= MAX_WAITING_PER_ORG:
                _log_problem("too many texts are waiting")
                return
            scan = asyncio.get_running_loop().create_task(
                _scan(slot.key, slot.late_key, organization_id, (slot.text, slot.context, rules, settings))
            )
            _scans[slot.key] = scan
            _waiting[organization_id] += 1
        if self._answered:
            return
        if scan not in self._open:
            self._open[scan] = []
            scan.add_done_callback(self._scanned)
        self._open[scan].append(slot)

    def _scanned(self, scan: asyncio.Task) -> None:
        redacted = None if scan.cancelled() else scan.result()
        for slot in self._open.pop(scan, ()):
            if redacted is not None:
                slot.fill(redacted)

    async def _finish(self) -> Any:
        until = time.monotonic() + GRACE_SECONDS
        await asyncio.wait({self._work}, timeout=GRACE_SECONDS)
        if self._open:
            await asyncio.wait(set(self._open), timeout=max(0.0, until - time.monotonic()))
        self._answered = True
        for scan in self._open:
            scan.remove_done_callback(self._scanned)
        self._open.clear()
        copy, self._copy = self._copy, None
        if copy is not None and copy.objects:
            try:
                if copy.fields <= BUILD_INLINE:
                    copy.finish()
                else:
                    await asyncio.to_thread(copy.finish)
            except Exception as e:
                _log_problem(type(e).__name__)
                return NOT_REDACTED
        return self._result[0]

    async def messages(self) -> list | str:
        """The redacted messages, at most GRACE_SECONDS after the first call.
        Texts not done by then are NOT_REDACTED. Never raises. Every call gets
        the same object: copy it before changing it."""
        if self._answer is None:
            self._answer = asyncio.get_running_loop().create_task(self._finish())
        # A caller that is cancelled must not take the answer from the others.
        return await asyncio.shield(self._answer)


def start(organization_id: int, messages: list, rules: list[dict], settings: dict) -> PendingRedaction:
    """Begin redacting messages for the logs. rules and settings are what
    get_guardrail_config returns. Returns at once; needs a running event loop."""
    # The list is copied here: the caller may add messages for a retry.
    value = list(messages) if isinstance(messages, list) else messages
    return PendingRedaction(organization_id, value, _Copy.messages, rules, settings)


def start_text(organization_id: int, text: str, rules: list[dict], settings: dict) -> PendingRedaction:
    """Begin redacting one text, as start() does with messages."""
    return PendingRedaction(organization_id, text, _Copy.text, rules, settings)


def start_values(organization_id: int, values: dict, rules: list[dict], settings: dict) -> PendingRedaction:
    """Begin redacting what redact_values() does. NOT_REDACTED stands for all of
    it when it could not be read."""
    return PendingRedaction(organization_id, values, _Copy.value, rules, settings)


async def redact_text(organization_id: int, text: str, rules: list[dict], settings: dict) -> str:
    """text as the logs may store it, within the same limits as start()."""
    return await start_text(organization_id, text, rules, settings).messages()


async def redact_values(organization_id: int, values: dict, rules: list[dict], settings: dict) -> dict:
    """values with every value redacted, at any depth. Keys that are plain names
    and match none of the organization's own rules stay, any other is redacted
    like a value. When values could not be read at all, or not in time, the
    marker stands for all of it: {NOT_REDACTED: NOT_REDACTED}."""
    if not isinstance(values, dict):
        return {}
    redacted = await start_values(organization_id, values, rules, settings).messages()
    if isinstance(redacted, dict):
        return redacted
    return {NOT_REDACTED: NOT_REDACTED} if values else {}
