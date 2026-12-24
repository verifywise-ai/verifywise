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
from collections import OrderedDict
from dataclasses import dataclass, replace
from functools import lru_cache, partial
from typing import Any, Callable, Optional

from services import guardrail_service
from services.guardrail_service import Detection, GuardrailScanError
from services.worker_pool import Outcome, Worker, WorkerPool, serve, start_worker
from utils.redaction import redact_secrets

logger = logging.getLogger("uvicorn")

NOT_REDACTED = "[Not logged: could not be redacted]"
MAX_REQUEST_CHARS = 200_000
GRACE_SECONDS = 5.0
TEXT_SECONDS = 30.0  # one text in the worker
MAX_WAITING = 200  # texts, per gateway process; the one being checked counts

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
YIELD_EVERY = 500  # texts handled before the event loop gets a turn

# Always looked for, with the score limits of the guardrail page's templates. The
# engine's own scores decide what that finds: it never rates US_BANK_NUMBER,
# US_PASSPORT, US_DRIVER_LICENSE or TR_TCKN as high as ID_LIMIT, and rates a US
# phone number, SSN or IP address that high only next to a word that names it.
# National ids the engine knows beyond these are added in the worker.
NAME_LIMIT, ID_LIMIT, OTHER_LIMIT = 0.6, 0.8, 0.7
STANDARD_LIMITS = {
    "PERSON": NAME_LIMIT,
    "EMAIL_ADDRESS": OTHER_LIMIT,
    "PHONE_NUMBER": OTHER_LIMIT,
    "EU_PHONE": OTHER_LIMIT,
    "CREDIT_CARD": ID_LIMIT,
    "IBAN_CODE": ID_LIMIT,
    "US_BANK_NUMBER": ID_LIMIT,
    "IP_ADDRESS": OTHER_LIMIT,
    "US_SSN": ID_LIMIT,
    "US_PASSPORT": ID_LIMIT,
    "US_DRIVER_LICENSE": ID_LIMIT,
    "US_ITIN": ID_LIMIT,
    "UK_NHS": ID_LIMIT,
    "TR_TCKN": ID_LIMIT,
}
# Presidio names a national recognizer after its country: UK_NINO, IT_FISCAL_CODE.
_NATIONAL_ID = re.compile(r"[A-Z]{2}_[A-Z0-9_]+")


def placeholder_for(guardrail_type: str, entity_type: str, settings: dict) -> str:
    """What a match of this kind is replaced with."""
    return guardrail_service.replacement_for(guardrail_type, entity_type, settings)


# --- In the worker -----------------------------------------------------------

_TEXT, _ARGUMENTS = "text", "arguments"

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
    national = {e: ID_LIMIT for e in engine_entities if _NATIONAL_ID.fullmatch(e)}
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


def _outside(text: str, detections: list[Detection], placeholders: re.Pattern) -> list[Detection]:
    """The detections without the parts that lie on placeholders, so that a
    placeholder is never replaced, cut or put inside another."""
    spans = [m.span() for m in placeholders.finditer(text)]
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


_VALUE_STARTS_AFTER = re.compile(r"[\s\"'=:]")
_VALUE_GOES_ON = re.compile(r"(?!@)[^\s\"',;&]{0,200}?\w")
_HIDDEN = re.compile("\ue000(\\d+)\ue001")


def _without_secrets(text: str, placeholders: re.Pattern) -> str:
    """redact_secrets, but a placeholder that is a whole value ("password=<PERSON>")
    stays. One inside a longer secret goes with it, so no end of the secret is left."""
    hidden: list[str] = []
    done: list[str] = []
    part: list[str] = []

    def finish_part() -> None:
        redacted = redact_secrets("".join(part))
        done.append(_HIDDEN.sub(lambda m: hidden[int(m[1])] if int(m[1]) < len(hidden) else m[0], redacted))
        part.clear()

    pos = 0
    for match in placeholders.finditer(text):
        start, end = match.span()
        part.append(text[pos:start])
        if (start == 0 or _VALUE_STARTS_AFTER.match(text, start - 1)) and not _VALUE_GOES_ON.match(text, end):
            finish_part()
            done.append(match[0])
        else:
            part.append(f"\ue000{len(hidden)}\ue001")
            hidden.append(match[0])
        pos = end
    part.append(text[pos:])
    finish_part()
    return "".join(done)


def _mask(text: str, rules: list[dict], settings: dict, placeholders: re.Pattern, deadline: float) -> str:
    text = _without_secrets(text, placeholders)
    detections = guardrail_service.detect_text(text, rules, settings, strict=True, pii_deadline=deadline)
    text, _ = guardrail_service.apply_mask_with_spans(text, _outside(text, detections, placeholders), settings)
    # Again: a secret can begin where a match ended.
    return _without_secrets(text, placeholders)


def _read_escapes(arguments: str, mask: Callable[[str], str]) -> str:
    """Tool-call arguments with every escaped string checked as it reads: in
    "Jane\\nMiller" or "jane\\u0040example.com" the raw text hides the match.
    Arguments that are not valid JSON are returned as they are."""

    def read(value: Any) -> Any:
        if isinstance(value, str):
            return mask(value) if json.dumps(value, ensure_ascii=False) != f'"{value}"' else value
        if isinstance(value, list):
            return [read(item) for item in value]
        if isinstance(value, dict):
            return {key: read(item) for key, item in value.items()}
        return value

    try:
        parsed = json.loads(arguments)
    except ValueError:
        return arguments
    return json.dumps(read(parsed), ensure_ascii=False)


def _redact(payload: tuple) -> str:
    """In the worker: one text, fully checked, or an exception."""
    kind, text, rules, settings = payload
    if _engine_entities is None:
        raise GuardrailScanError("PII engine not available", pii_unavailable=True)
    named = {e for r in rules if r["guardrail_type"] == "pii" for e in (r["config"].get("entities") or {})}
    # The defaults as well: earlier text can hold them from before a change.
    formats = (
        settings["pii_replacement_format"], settings["content_filter_replacement"],
        "<ENTITY_TYPE>", "[REDACTED]", "[redacted]", NOT_REDACTED,
    )
    mask = partial(
        _mask,
        rules=_with_standard_list(rules, _engine_entities),
        settings=settings,
        placeholders=_placeholders(frozenset({*_engine_entities, *STANDARD_LIMITS, *named}), formats),
        deadline=time.monotonic() + TEXT_SECONDS - STOP_EARLY_SECONDS,
    )
    if kind == _ARGUMENTS and "\\" in text:
        text = _read_escapes(text, mask)
    return mask(text)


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
        if result.outcome is Outcome.DONE:
            _cache.put(key, result.value)
            return result.value
        if result.outcome is Outcome.TIMED_OUT:
            # It would again on the agent's next turn, and stop the worker each time.
            _cache.put(key, NOT_REDACTED)
        _log_problem(result.outcome.name)
    except Exception as e:
        _log_problem(type(e).__name__)
    finally:
        _scans.pop(key, None)
    return None


# --- What is checked in a request --------------------------------------------


@dataclass
class _Slot:
    """A text, and the place in the redacted copy its result goes to."""

    into: Any  # dict or list
    at: Any
    text: str
    kind: str = _TEXT
    number: Any = None  # the number this text was written from
    key: bytes = b""

    def fill(self, redacted: str) -> None:
        unchanged_number = self.number is not None and redacted == self.text
        self.into[self.at] = self.number if unchanged_number else redacted


_ROLES = frozenset({"system", "developer", "user", "assistant", "tool", "function"})
_TEXT_PARTS = frozenset({"text", "input_text", "output_text"})
_MEDIA_PARTS = frozenset({
    "image_url", "input_image", "image", "input_audio", "audio", "audio_url",
    "video_url", "video", "input_file", "file", "document",
})
# What providers use for ids and function names. Names a person could be in go
# through the scan instead.
_IDENTIFIER = re.compile(r"[A-Za-z][A-Za-z0-9_.-]{0,127}")
_LONG_NUMBER_DIGITS = 7  # shorter ones are no phone, card or id number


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

    def __init__(self) -> None:
        self.slots: list[_Slot] = []  # in the order of the request

    def text(self, into: Any, at: Any, value: Any, kind: str = _TEXT) -> None:
        if value is None or value == "":
            into[at] = value
            return
        into[at] = NOT_REDACTED
        if isinstance(value, str):
            self.slots.append(_Slot(into, at, value, kind))

    def identifier(self, into: Any, at: Any, value: Any) -> None:
        if isinstance(value, str) and _IDENTIFIER.fullmatch(value) and redact_secrets(value) == value:
            into[at] = value
        else:
            self.text(into, at, value)

    def value(self, into: Any, at: Any, value: Any, depth: int = 0) -> None:
        """Any JSON value: keys stay, everything under them is checked."""
        into[at] = NOT_REDACTED
        if value is None or isinstance(value, bool):
            into[at] = value
        elif isinstance(value, str):
            self.text(into, at, value)
        elif isinstance(value, (int, float)):
            written = str(value)
            if sum(c.isdigit() for c in written) < _LONG_NUMBER_DIGITS:
                into[at] = value
            else:
                self.slots.append(_Slot(into, at, written, number=value))
        elif depth >= MAX_DEPTH:
            return
        elif isinstance(value, dict):
            into[at] = copy = {}
            for key, item in list(value.items()):
                self.value(copy, key, item, depth + 1)
        elif isinstance(value, (list, tuple)):
            items = list(value)
            into[at] = copy = [NOT_REDACTED] * len(items)
            for i, item in enumerate(items):
                self.value(copy, i, item, depth + 1)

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
        into[at] = copy = {}
        role = message.get("role")
        for key, item in list(message.items()):
            if key == "role" and isinstance(item, str) and item in _ROLES:
                copy[key] = item
            elif key == "content":
                if isinstance(item, list):
                    self._each(copy, key, item, self._part)
                else:
                    self.text(copy, key, item)
            elif key == "tool_calls":
                self._each(copy, key, item, self._tool_call)
            elif key == "function_call":
                self._function(copy, key, item)
            elif key == "tool_call_id" or (key == "name" and role in ("tool", "function")):
                self.identifier(copy, key, item)
            else:
                self.value(copy, key, item)

    def _part(self, into: Any, at: Any, part: Any) -> None:
        kind = part.get("type") if isinstance(part, dict) else None
        if not isinstance(kind, str):
            return
        if kind in _MEDIA_PARTS:
            size = _bytes_in([item for key, item in list(part.items()) if key != "type"])
            into[at] = {"type": kind, "omitted": f"{kind}, {size} bytes"}
        elif kind in _TEXT_PARTS:
            into[at] = copy = {}
            for key, item in list(part.items()):
                if key == "type":
                    copy[key] = kind
                elif key == "text":
                    self.text(copy, key, item)
                else:
                    self.value(copy, key, item)

    def _tool_call(self, into: Any, at: Any, call: Any) -> None:
        if not isinstance(call, dict):
            return
        into[at] = copy = {}
        for key, item in list(call.items()):
            if key in ("id", "type"):
                self.identifier(copy, key, item)
            elif key == "function":
                self._function(copy, key, item)
            else:
                self.value(copy, key, item)

    def _function(self, into: Any, at: Any, function: Any) -> None:
        into[at] = None if function is None else NOT_REDACTED
        if not isinstance(function, dict):
            return
        into[at] = copy = {}
        for key, item in list(function.items()):
            if key == "name":
                self.identifier(copy, key, item)
            elif key == "arguments":
                self.text(copy, key, item, _ARGUMENTS)
            else:
                self.value(copy, key, item)


def _plan(
    organization_id: int, value: Any, walk: Callable, rules: list[dict], settings: dict
) -> tuple[list, list[_Slot], list[dict], dict]:
    """([redacted copy], texts to check with the newest first, rules, settings) for
    the worker. Reads the whole request, so it runs in a thread."""
    masking = guardrail_service.as_masking_rules([r for r in rules if r.get("is_active", True)])
    formats = {
        "pii_replacement_format": placeholder_for("pii", "ENTITY_TYPE", settings),
        "content_filter_replacement": placeholder_for("content_filter", "", settings),
    }
    result = [NOT_REDACTED]
    copy = _Copy()
    walk(copy, result, 0, value)

    # Everything before the text has a fixed length, so no two texts share a key.
    same_rules = json.dumps([masking, formats], sort_keys=True, default=str).encode("utf-8", "surrogatepass")
    context = organization_id.to_bytes(8, "big") + hmac.digest(_CACHE_KEY, same_rules, "sha256")
    slots, chars = [], 0
    for slot in reversed(copy.slots):
        chars += len(slot.text)
        if chars > MAX_REQUEST_CHARS:
            break
        kind = b"\x01" if slot.kind == _ARGUMENTS else b"\x00"
        slot.key = hmac.digest(_CACHE_KEY, context + kind + slot.text.encode("utf-8", "surrogatepass"), "sha256")
        slots.append(slot)
    return result, slots, masking, formats


_redactions: set[asyncio.Task] = set()


class PendingRedaction:
    """A redaction under way. Make one with start()."""

    def __init__(self, organization_id: int, value: Any, walk: Callable, rules: list[dict], settings: dict):
        self._result: list = [NOT_REDACTED]  # in a list: a single text is a slot too
        self._answered = False  # the answer was given: it no longer changes
        self._answer: Optional[asyncio.Task] = None
        self._work = asyncio.get_running_loop().create_task(
            self._redact(organization_id, value, walk, rules, settings)
        )
        _redactions.add(self._work)
        self._work.add_done_callback(_redactions.discard)

    async def _redact(self, organization_id: int, value: Any, walk: Callable, rules: list[dict], settings: dict) -> None:
        try:
            _running_pool()  # loads the model while the request is read
            result, slots, rules, settings = await asyncio.to_thread(
                _plan, organization_id, value, walk, rules, settings
            )
            if not self._answered:
                self._result = result
            scans = set()
            for i, slot in enumerate(slots, start=1):
                scan = self._check(organization_id, slot, rules, settings)
                if scan is not None:
                    scans.add(scan)
                if i % YIELD_EVERY == 0:
                    await asyncio.sleep(0)
            if scans:
                await asyncio.wait(scans)
        except Exception as e:
            _log_problem(type(e).__name__)

    def _check(self, organization_id: int, slot: _Slot, rules: list[dict], settings: dict) -> Optional[asyncio.Task]:
        """Fill the slot from the cache, or when the returned scan is done."""
        known = _cache.get(slot.key)
        if known is not None:
            self._fill(slot, known)
            return None
        scan = _scans.get(slot.key)
        if scan is None:
            if len(_scans) >= MAX_WAITING:
                _log_problem("too many texts are waiting")
                return None
            scan = asyncio.get_running_loop().create_task(
                _scan(slot.key, organization_id, (slot.kind, slot.text, rules, settings))
            )
            _scans[slot.key] = scan
        scan.add_done_callback(lambda done: self._fill(slot, None if done.cancelled() else done.result()))
        return scan

    def _fill(self, slot: _Slot, redacted: Optional[str]) -> None:
        if redacted is not None and not self._answered:
            slot.fill(redacted)

    async def _finish(self) -> Any:
        await asyncio.wait({self._work}, timeout=GRACE_SECONDS)
        self._answered = True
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
    """values with the same keys and every value redacted, at any depth."""
    if not isinstance(values, dict):
        return {}
    redacted = await PendingRedaction(organization_id, values, _Copy.value, rules, settings).messages()
    return redacted if isinstance(redacted, dict) else {key: NOT_REDACTED for key in values}
