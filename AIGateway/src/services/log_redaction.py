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
from bisect import bisect_left, bisect_right
from collections import Counter, OrderedDict
from dataclasses import dataclass, replace
from functools import lru_cache, partial
from typing import Any, Callable, Iterable, NamedTuple, Optional, Sequence

from services import guardrail_service
from services.guardrail_service import Detection, GuardrailScanError
from services.worker_pool import Outcome, Worker, WorkerPool, serve, start_worker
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
MAX_ESCAPED = 3  # JSON in a string in JSON: how often a text is read with its escapes undone
KEYS_SECONDS = 1.0  # for the organization's own rules on the keys of one request
BUILD_INLINE = 2000  # fields of objects with checked keys, put together on the event loop
YIELD_EVERY = 500  # texts handled before the event loop gets a turn

# Always looked for, with the lowest score that counts. The original stays in the
# store, so masking too much is the cheaper mistake: the limits follow what the
# engine gives each kind (0.35 more next to a word that names it).
#   - A bare US phone number (0.4), IP address (0.6), TR_TCKN (0.6 always) and US
#     SSN or ITIN with separators (0.5) are found.
#   - US_BANK_NUMBER, US_PASSPORT and an SSN without separators are any digits of
#     the right length: bare they get 0.05 to 0.1, like every order number, so they
#     are found only next to a word that names them (0.4). An ITIN without
#     separators gets 0.3 and 0.65.
#   - US_DRIVER_LICENSE gets 0.3 bare and 0.65 next to such a word.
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


class _Reading:
    """A text as it reads after some replacements, or with its escapes undone,
    and where each character came from: the one at i stands for
    [starts[i], ends[i]) of the text the reading began with."""

    def __init__(self, text: str, starts: Sequence[int], ends: Sequence[int]):
        self.text, self.starts, self.ends = text, starts, ends

    @classmethod
    def of(cls, text: str) -> "_Reading":
        return cls(text, range(len(text)), range(1, len(text) + 1))

    def find(self, start: int, end: int) -> tuple[int, int]:
        """Where a part of the text the reading began with is now."""
        return bisect_left(self.starts, start), bisect_left(self.starts, end)

    def cut(self, start: int, end: int) -> "_Reading":
        return _Reading(self.text[start:end], self.starts[start:end], self.ends[start:end])

    def origin(self, start: int, end: int) -> tuple[int, int]:
        return self.starts[start], self.ends[end - 1]

    def replaced(self, spans: list[tuple[int, int, str]]) -> "_Reading":
        """With each (start, end, new text) in place. Spans are in order, not
        empty and do not overlap."""
        parts: list[str] = []
        starts: list[int] = []
        ends: list[int] = []
        pos = 0
        for start, end, new in [*spans, (len(self.text), len(self.text), "")]:
            parts += self.text[pos:start], new
            starts.extend(self.starts[pos:start])
            ends.extend(self.ends[pos:start])
            if new:
                came_from = self.origin(start, end)
                starts.extend([came_from[0]] * len(new))
                ends.extend([came_from[1]] * len(new))
            pos = end
        return _Reading("".join(parts), starts, ends)

    def unescaped(self, placeholders: Optional[re.Pattern] = None) -> Optional["_Reading"]:
        """With the escapes undone, valid JSON or not; None when there are none."""
        spans = [(m.start(), m.end(), _unescape(m)) for m in _escapes(self.text, placeholders)]
        return self.replaced(spans) if spans else None


_ESCAPE = re.compile(
    r"\\(?:u([dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([\"\\/bfnrt]))"
)
_ESCAPED = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}


def _unescape(match: re.Match) -> str:
    high, low, code, letter = match.groups()
    if high:
        return chr(0x10000 + ((int(high, 16) - 0xD800) << 10) + int(low, 16) - 0xDC00)
    if code:
        char = chr(int(code, 16))
        # Half a pair is no character, and the engine cannot read it.
        return "\ufffd" if "\ud800" <= char <= "\udfff" else char
    return _ESCAPED.get(letter, letter)


def _escapes(text: str, placeholders: Optional[re.Pattern]) -> list[re.Match]:
    if "\\" not in text:
        return []
    return _not_on(placeholders, text, _ESCAPE.finditer(text))


def _not_on(placeholders: Optional[re.Pattern], text: str, matches: Iterable[re.Match]) -> list[re.Match]:
    """The matches that do not start on a placeholder."""
    taken = [m.span() for m in placeholders.finditer(text)] if placeholders else []
    starts = [start for start, _ in taken]

    def on_placeholder(match: re.Match) -> bool:
        i = bisect_right(starts, match.start()) - 1
        return i >= 0 and match.start() < taken[i][1]

    return [m for m in matches if not on_placeholder(m)]


# Looks like a credential to every pattern that asks for that.
_PROBE = "Aa1Aa1Aa1Aa1Aa1Aa1"


def _names_a_secret(key: str) -> bool:
    """Whether what stands under this key is a secret, whatever it looks like."""
    return not redact_secrets(f"{key[-_CONTEXT_CHARS:]}: {_PROBE}").endswith(_PROBE)


def _is_only_placeholders(text: str, placeholders: re.Pattern) -> bool:
    return placeholders.fullmatch(text.strip()) is not None


class _Box(NamedTuple):
    """A part of a JSON text that may change: what a string or a number holds."""

    start: int
    end: int
    depth: int  # how many strings it lies in
    number: bool = False
    secret: bool = False  # a key above it says so: all of it goes
    plain_key: bool = False  # only the organization's own rules change it

    def written(self, new: str) -> str:
        new = json.dumps(new, ensure_ascii=False)
        if not self.number:
            new = new[1:-1]
        for _ in range(self.depth):
            new = json.dumps(new, ensure_ascii=False)[1:-1]
        return new


_JSON_TOKEN = re.compile(r'"((?:[^"\\]+|\\.)*)"(\s*:)?|[{}\[\]]|-?\d[\d.eE+-]*', re.DOTALL)


class _Json:
    """Where the values and keys of a JSON text are, those of JSON inside its
    strings too."""

    def __init__(self, placeholders: re.Pattern) -> None:
        self._placeholders = placeholders
        self.boxes: list[_Box] = []  # in the order of the text
        self.objects: list[list[_Box]] = []  # the keys of each object

    @classmethod
    def of(cls, text: str, placeholders: re.Pattern) -> Optional["_Json"]:
        found = cls(placeholders)
        return found if found._read(_Reading.of(text), 0) else None

    def _read(self, reading: _Reading, depth: int) -> bool:
        text = reading.text
        if text.lstrip()[:1] not in ("{", "["):
            return False
        try:
            json.loads(text, strict=False)
        except (ValueError, RecursionError):
            return False
        open_objects: list[tuple[list[_Box], bool]] = [([], False)]  # keys, under a secret's key
        named = False  # the key before this value names a secret
        for token in _JSON_TOKEN.finditer(text):
            keys, secret = open_objects[-1]
            if token[0] in ("{", "["):
                open_objects.append(([], secret or named))
                self.objects.append(open_objects[-1][0])
            elif token[0] in ("}", "]"):
                open_objects.pop()
            elif token[1] is None:
                self.boxes.append(_Box(*reading.origin(*token.span()), depth, number=True, secret=secret or named))
            else:
                self._read_string(reading, token, depth, keys, secret, named)
                named = token[2] is not None and _names_a_secret(self._unescaped(reading, token).text)
                continue
            named = False
        return True

    @staticmethod
    def _unescaped(reading: _Reading, token: re.Match) -> _Reading:
        inner = reading.cut(*token.span(1))
        return inner.unescaped() or inner

    def _read_string(
        self, reading: _Reading, token: re.Match, depth: int, keys: list[_Box], under_secret: bool, named: bool
    ) -> None:
        start, end = token.span(1)
        box = _Box(reading.starts[start], reading.starts[end], depth)
        is_key = token[2] is not None
        plain = is_key and _is_plain_key(token[1])
        if under_secret or named and not is_key:
            hidden = _is_only_placeholders(self._unescaped(reading, token).text, self._placeholders)
            box = box._replace(secret=not plain and not hidden)
        box = box._replace(plain_key=plain)
        if is_key:
            keys.append(box)
        elif not box.secret and depth + 1 < MAX_ESCAPED and self._read(self._unescaped(reading, token), depth + 1):
            return  # what is in it has boxes of its own
        self.boxes.append(box)


class _Masked:
    """A text and what is replaced in it. Everything that is not replaced comes
    back as it was sent, character for character."""

    def __init__(self, text: str, placeholders: re.Pattern):
        self._text = text
        self._placeholders = placeholders
        self._edits: list[tuple[int, int, Optional[_Box], str]] = []
        self._json = _Json.of(text, placeholders)
        self.is_json = self._json is not None
        self.reading = _Reading.of(text)
        if self._json:
            secret = [box for box in self._json.boxes if box.secret and box.start < box.end]
            self._place([(box.start, box.end, box, "[redacted]") for box in secret])

    def unescape(self) -> bool:
        reading = self.reading.unescaped(self._placeholders)
        if reading is None:
            return False
        self.reading = reading
        return True

    def plain_keys(self) -> list[tuple[int, int]]:
        """Where the plain keys are in the current reading."""
        return [self.reading.find(b.start, b.end) for b in self._json.boxes if b.plain_key] if self._json else []

    def replace(self, spans: list[tuple[int, int, str]], plain_keys: bool = False) -> None:
        """Replace parts of the current reading; in order, not overlapping.
        plain_keys: also what lies on a plain key of JSON."""
        if spans:
            self._place(self._in_boxes(spans, plain_keys) if self._json else [(s, e, None, new) for s, e, new in spans])

    def _place(self, placed: list[tuple[int, int, Optional[_Box], str]]) -> None:
        if not placed:
            return
        for start, end, box, new in placed:
            self._edits.append((*self.reading.origin(start, end), box, new))
        self.reading = self.reading.replaced([(start, end, new) for start, end, _, new in placed])

    def _in_boxes(self, spans: list[tuple[int, int, str]], plain_keys: bool) -> list[tuple[int, int, _Box, str]]:
        """The spans cut at the borders of the values, so that JSON stays JSON:
        whole numbers, whole escapes, and never a quote or comma."""
        text = self.reading.text
        boxes = [(*self.reading.find(b.start, b.end), b) for b in self._json.boxes if plain_keys or not b.plain_key]
        box_starts = [b[0] for b in boxes]
        escapes = [m.span() for m in _escapes(text, self._placeholders)]
        escape_starts = [e[0] for e in escapes]

        def widened(start: int, end: int) -> tuple[int, int]:
            i = bisect_right(escape_starts, start) - 1
            if i >= 0 and start < escapes[i][1]:
                start = escapes[i][0]
            i = bisect_left(escape_starts, end) - 1
            if i >= 0 and end < escapes[i][1]:
                end = escapes[i][1]
            return start, end

        placed: list[tuple[int, int, _Box, str]] = []
        for start, end, new in spans:
            start, end = widened(start, end)
            i = max(0, bisect_right(box_starts, start) - 1)
            while i < len(boxes) and boxes[i][0] < end:
                box_start, box_end, box = boxes[i]
                i += 1
                a, b = max(start, box_start), min(end, box_end)
                if a >= b or ((a, b) != (start, end) and not any(c.isalnum() for c in text[a:b])):
                    continue
                if box.number:
                    a, b = box_start, box_end
                if placed and a < placed[-1][1]:
                    first = placed[-1]
                    placed[-1] = (first[0], max(b, first[1]), first[2], first[3])
                else:
                    placed.append((a, b, box, new))
        return placed

    def result(self) -> str:
        if not self._edits:
            return self._text
        # A later replacement covers an earlier one completely or not at all.
        order = sorted(range(len(self._edits)), key=lambda i: (self._edits[i][0], -self._edits[i][1], -i))
        kept: list[tuple[int, int, str]] = []
        for i in order:
            start, end, box, new = self._edits[i]
            if not kept or start >= kept[-1][1]:
                kept.append((start, end, box.written(new) if box else new))
        if self._json:
            kept = sorted([*kept, *self._key_numbers(kept)], key=lambda edit: edit[:2])
        parts, pos = [], 0
        for start, end, new in kept:
            parts += self._text[pos:start], new
            pos = end
        parts.append(self._text[pos:])
        return "".join(parts)

    def _key_numbers(self, edits: list[tuple[int, int, str]]) -> list[tuple[int, int, str]]:
        """What to add to keys that became the same in one object."""
        starts = [edit[0] for edit in edits]
        added = []
        for keys in self._json.objects:
            names: list[tuple[str, bool]] = []
            for key in keys:
                parts, pos = [], key.start
                for start, end, new in edits[bisect_left(starts, key.start) : bisect_left(starts, key.end)]:
                    parts += self._text[pos:start], new
                    pos = end
                names.append(("".join([*parts, self._text[pos : key.end]]), bool(parts)))
            if any(changed for _, changed in names):
                for key, (name, _), unique in zip(keys, names, _unique(names)):
                    if unique != name:
                        added.append((key.end, key.end, unique[len(name) :]))
        return added


_VALUE_STARTS_AFTER = re.compile(r"[\s\"'=:]")
_VALUE_GOES_ON = re.compile(r"(?!@)[^\s\"',;&]{0,200}?\w")
# A key with a value redact_secrets sees only the first word of, or nothing: one
# in quotes, or one that starts like the end of a value.
_LABEL = re.compile(r"(?<![\w.-])([\w.-]++)[\"']?\s{0,50}[:=]\s{0,50}(?:([\"'])|(?=[,;&]))")
_TO_QUOTE = {
    '"': re.compile(r'(?:[^"\\]++|\\.)*+(?=")', re.DOTALL),
    "'": re.compile(r"(?:[^'\\]++|\\.)*+(?=')", re.DOTALL),
}
_TO_LINE_END = re.compile(r"[^\r\n]*")
_TO_SPACE = re.compile(r"\S*")


def _labelled_spans(text: str, placeholders: re.Pattern) -> list[tuple[int, int]]:
    spans = []
    word_end = 0  # of the last value without quotes: labels in it have the same end
    for label in _not_on(placeholders, text, _LABEL.finditer(text)):
        if not _names_a_secret(label[1]):
            continue
        start = label.end()
        if label[2]:
            # Without its closing quote (the text is cut off): the rest of the line.
            value = _TO_QUOTE[label[2]].match(text, start) or _TO_LINE_END.match(text, start)
        elif start < word_end:
            continue
        else:
            value = _TO_SPACE.match(text, start)
            word_end = value.end()
            if not any(c.isalnum() for c in value[0]):
                continue
        if value[0].strip() and not _is_only_placeholders(value[0], placeholders):
            spans.append(value.span())
    return spans


def _secret_spans(text: str, placeholders: re.Pattern) -> list[tuple[int, int, str]]:
    """What redact_secrets replaces, and all of a quoted value. A placeholder
    that is a whole value ("password=<PERSON>") stays. One inside a longer
    secret goes with it, so no end of the secret is left."""
    whole = _Reading.of(text)
    found = _labelled_spans(text, placeholders)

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
    masked: _Masked, context: tuple[str, ...], rules: list[dict], settings: dict, placeholders: re.Pattern, deadline: float
) -> None:
    """Check the text as it reads now."""
    masked.replace(_secret_spans(masked.reading.text, placeholders))
    text = masked.reading.text
    detections = guardrail_service.detect_text(
        text, rules, settings, strict=True, pii_deadline=deadline, pii_context=list(context)
    )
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
    masked.replace(_secret_spans(masked.reading.text, placeholders))


_OUT_OF_TIME = None  # the worker's answer for a text it gave up on by itself


def _redact(payload: tuple) -> Optional[str]:
    """In the worker: one text, fully checked, _OUT_OF_TIME, or an exception.

    A text with escapes is checked as it was sent and as it reads: in
    "Jane\\nMiller" or "jane\\u0040example.com" they hide the match."""
    text, context, rules, settings = payload
    if _engine_entities is None:
        raise GuardrailScanError("PII engine not available", pii_unavailable=True)
    named = {e for r in rules if r["guardrail_type"] == "pii" for e in (r["config"].get("entities") or {})}
    # The defaults as well: earlier text can hold them from before a change.
    formats = (
        settings["pii_replacement_format"], settings["content_filter_replacement"],
        "<ENTITY_TYPE>", "[REDACTED]", "[redacted]", NOT_REDACTED,
    )
    placeholders = _placeholders(frozenset({*_engine_entities, *STANDARD_LIMITS, *named}), formats)
    if any(_names_a_secret(name) for name in context):
        return text if _is_only_placeholders(text, placeholders) else "[redacted]"
    check = partial(
        _mask,
        context=context,
        rules=_with_standard_list(rules, _engine_entities),
        settings=settings,
        placeholders=placeholders,
        deadline=time.monotonic() + TEXT_SECONDS - STOP_EARLY_SECONDS,
    )
    try:
        return _check_all_readings(_Masked(text, placeholders), check)
    except GuardrailScanError as e:
        if e.too_long:
            return _OUT_OF_TIME
        raise


def _check_all_readings(masked: _Masked, check: Callable[[_Masked], None]) -> str:
    # In valid JSON only the undone escapes say what a value is.
    readings = int(masked.is_json and masked.unescape())
    check(masked)
    while readings < MAX_ESCAPED and masked.unescape():
        check(masked)
        readings += 1
    # What the escapes that are left hide was not checked.
    return NOT_REDACTED if masked.unescape() else masked.result()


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


async def _scan(key: bytes, organization_id: int, payload: tuple) -> Optional[str]:
    """One text through the worker; None when it could not be checked. Never raises."""
    try:
        result = await _running_pool().run(organization_id, payload, TEXT_SECONDS)
        if result.outcome is Outcome.DONE and result.value is not _OUT_OF_TIME:
            _cache.put(key, result.value)
            return result.value
        if result.outcome in (Outcome.DONE, Outcome.TIMED_OUT):
            # It would again on the agent's next turn, and hold up the worker each time.
            _cache.put(key, NOT_REDACTED)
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

    def fill(self, redacted: str) -> None:
        unchanged_number = self.number is not None and redacted == self.text
        self.into[self.at] = self.number if unchanged_number else redacted


_ROLES = frozenset({"system", "developer", "user", "assistant", "tool", "function"})
_MESSAGE_KEYS = frozenset({"role", "content", "name", "tool_calls", "tool_call_id", "function_call"})
_PART_KEYS = frozenset({"type", "text"})
_CALL_KEYS = frozenset({"id", "type", "function"})
_FUNCTION_KEYS = frozenset({"name", "arguments"})
_TEXT_PARTS = frozenset({"text", "input_text", "output_text"})
_MEDIA_PARTS = frozenset({
    "image_url", "input_image", "image", "input_audio", "audio", "audio_url",
    "video_url", "video", "input_file", "file", "document",
})
# What providers use for ids and function names. Names a person could be in go
# through the scan instead.
_IDENTIFIER = re.compile(r"[A-Za-z][A-Za-z0-9_.-]{0,127}")
_LONG_NUMBER_DIGITS = 7  # shorter ones are no phone, card or id number
_PLAIN_KEY = re.compile(r"[A-Za-z0-9_.-]{1,64}")
_CONTEXT_CHARS = 64  # of a field's name, from each end
# Digits with nothing but separators between them, as in 212-555-0123. Ids are
# full of single digits between letters, and those say nothing.
_LONG_NUMBER_IN_ID = re.compile(r"\d(?:[_.-]?\d){%d}" % (_LONG_NUMBER_DIGITS - 1))


def _digits(text: str) -> int:
    return sum(c.isdigit() for c in text)


def _is_id(value: str) -> bool:
    return (
        _IDENTIFIER.fullmatch(value) is not None
        and _LONG_NUMBER_IN_ID.search(value) is None
        and redact_secrets(value) == value
    )


def _is_plain_key(key: Any) -> bool:
    """A field name rather than data. Digits count wherever they are, so that
    536-90-4399 is not one; nor is a name without a letter, such as 10.1.2.3."""
    if not isinstance(key, str):
        return key is None or isinstance(key, (bool, int, float)) and _digits(str(key)) < _LONG_NUMBER_DIGITS
    return (
        _PLAIN_KEY.fullmatch(key) is not None
        and _digits(key) < _LONG_NUMBER_DIGITS
        and (key.isdigit() or any(c.isalpha() for c in key))
        and redact_secrets(key) == key
    )


def _field_name(key: Any) -> tuple[str, ...]:
    if not isinstance(key, str) or not key:
        return ()
    return (key if len(key) <= 2 * _CONTEXT_CHARS else f"{key[:_CONTEXT_CHARS]} {key[-_CONTEXT_CHARS:]}",)


def _unique(names: list[tuple[Any, bool]]) -> list[Any]:
    """The names, numbered where one that was changed (True) is taken already."""
    taken = {name for name, changed in names if not changed}
    last: Counter = Counter()
    unique = []
    for name, changed in names:
        new = name
        if changed:
            while new in taken:
                last[name] = max(last[name], 1) + 1
                new = f"{name} {last[name]}"
            taken.add(new)
        unique.append(new)
    return unique


def _with_unique_keys(fields: list[list]) -> dict:
    """The object of [key, value, key as sent] fields."""
    keys = _unique([(key, type(key) is not type(sent) or key != sent) for key, _, sent in fields])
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

    def __init__(self, rules: list[dict], settings: dict) -> None:
        """rules and settings as the worker gets them."""
        self._own_rules = [r for r in rules if r["guardrail_type"] != "pii"]
        self._settings = settings
        self._keys_until: Optional[float] = None
        self._stays: dict[Any, bool] = {}
        self.fields = 0  # of the objects below
        self.slots: list[_Slot] = []  # in the order of the request
        # Objects with a key that has to be checked: (into, at, fields). Built by
        # finish(), once it is known what the keys became.
        self.objects: list[tuple[Any, Any, list[list]]] = []

    def finish(self) -> None:
        for into, at, fields in reversed(self.objects):  # the inner ones first
            into[at] = _with_unique_keys(fields)

    def _key_stays(self, key: Any) -> bool:
        """A plain key that none of the organization's own rules matches. One that
        could not be checked here goes to the worker like any other text."""
        if not _is_plain_key(key):
            return False
        if not self._own_rules:
            return True
        stays = self._stays.get(key)
        if stays is None:
            if self._keys_until is None:
                self._keys_until = time.monotonic() + KEYS_SECONDS
            try:
                stays = time.monotonic() < self._keys_until and not guardrail_service.detect_text(
                    str(key), self._own_rules, self._settings, strict=True
                )
            except GuardrailScanError:
                stays = False
                self._keys_until = 0.0  # a rule that fails does so for every key
            self._stays[key] = stays
        return stays

    def _object(
        self, into: Any, at: Any, value: dict, walk: Callable[[Any, Any, Any, Any], None],
        context: tuple[str, ...] = (), known: frozenset = frozenset(),
    ) -> None:
        """An object whose fields walk(into, at, key, item) handles. known: the
        keys the API defines."""
        items = list(value.items())
        checked = [key not in known and not self._key_stays(key) for key, _ in items]
        if not any(checked):
            into[at] = copy = {}
            for key, item in items:
                copy[key] = NOT_REDACTED
                walk(copy, key, key, item)
            return
        fields: list[list] = []
        self.objects.append((into, at, fields))
        self.fields += len(items)
        for (key, item), check in zip(items, checked):
            field = [key, NOT_REDACTED, key]
            fields.append(field)
            if check:
                field[0] = NOT_REDACTED
                if key == "":
                    field[0] = key
                elif isinstance(key, str):
                    self.slots.append(_Slot(field, 0, key, context))
                elif isinstance(key, (int, float)):
                    self.slots.append(_Slot(field, 0, str(key), context, number=key))
            walk(field, 1, key, item)

    def text(self, into: Any, at: Any, value: Any, context: tuple[str, ...] = ()) -> None:
        if value is None or value == "":
            into[at] = value
            return
        into[at] = NOT_REDACTED
        if isinstance(value, str):
            self.slots.append(_Slot(into, at, value, context))

    def identifier(self, into: Any, at: Any, value: Any) -> None:
        if isinstance(value, str) and _is_id(value):
            into[at] = value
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
            if _digits(written) < _LONG_NUMBER_DIGITS and not any(_names_a_secret(name) for name in context):
                into[at] = value
            else:
                self.slots.append(_Slot(into, at, written, context, number=value))
        elif depth >= MAX_DEPTH:
            return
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
        if kind in _MEDIA_PARTS:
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

    def _tool_call(self, into: Any, at: Any, call: Any) -> None:
        if not isinstance(call, dict):
            return

        def field(into: Any, at: Any, key: Any, item: Any) -> None:
            if key in ("id", "type"):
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
) -> tuple[list, list[_Slot], list[dict], dict, "_Copy"]:
    """([redacted copy], texts to check with the newest first, rules and settings
    for the worker, the copy to finish once the texts are filled in). Reads the whole
    request, so it runs in a thread."""
    masking = guardrail_service.as_masking_rules([r for r in rules if r.get("is_active", True)])
    formats = {
        "pii_replacement_format": placeholder_for("pii", "ENTITY_TYPE", settings),
        "content_filter_replacement": placeholder_for("content_filter", "", settings),
    }
    result = [NOT_REDACTED]
    copy = _Copy(masking, formats)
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
        names = hmac.digest(_CACHE_KEY, json.dumps(slot.context).encode(), "sha256")
        slot.key = hmac.digest(_CACHE_KEY, before + names + slot.text.encode("utf-8", "surrogatepass"), "sha256")
        slots.append(slot)
    copy.slots = []  # they hold the texts of the request
    return result, slots, masking, formats, copy


_redactions: set[asyncio.Task] = set()


class PendingRedaction:
    """A redaction under way. Make one with start()."""

    def __init__(self, organization_id: int, value: Any, walk: Callable, rules: list[dict], settings: dict):
        self._result: list = [NOT_REDACTED]  # in a list: a single text is a slot too
        self._copy: Optional[_Copy] = None  # has checked keys to put in place
        self._open: dict[asyncio.Task, list[_Slot]] = {}  # what each scan fills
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
            if not self._answered:
                self._result, self._copy = result, copy
            for i, slot in enumerate(slots, start=1):
                self._check(organization_id, slot, rules, settings)
                if i % YIELD_EVERY == 0:
                    await asyncio.sleep(0)
        except Exception as e:
            _log_problem(type(e).__name__)

    def _check(self, organization_id: int, slot: _Slot, rules: list[dict], settings: dict) -> None:
        """Fill the slot from the cache, or when its scan is done."""
        known = _cache.get(slot.key)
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
                _scan(slot.key, organization_id, (slot.text, slot.context, rules, settings))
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


async def redact_text(organization_id: int, text: str, rules: list[dict], settings: dict) -> str:
    """text as the logs may store it, within the same limits as start()."""
    return await PendingRedaction(organization_id, text, _Copy.text, rules, settings).messages()


async def redact_values(organization_id: int, values: dict, rules: list[dict], settings: dict) -> dict:
    """values with every value redacted, at any depth. Keys that are plain names
    and match none of the organization's own rules stay, any other is redacted
    like a value. When values could not be read at all, or not in time, the
    marker stands for all of it: {NOT_REDACTED: NOT_REDACTED}."""
    if not isinstance(values, dict):
        return {}
    redacted = await PendingRedaction(organization_id, values, _Copy.value, rules, settings).messages()
    if isinstance(redacted, dict):
        return redacted
    return {NOT_REDACTED: NOT_REDACTED} if values else {}
