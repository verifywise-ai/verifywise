"""Anthropic's Messages format: where a request holds text and files, what is
refused, the form of its errors, and what a streamed answer said."""

import copy
import json
import re
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Iterable, Iterator, Optional

from fastapi import HTTPException

from utils.fragments import Part, Readings, readings, without

# What a caller may set. Names LiteLLM uses for itself (api_base, fallbacks,
# model_info, ...) must never come from a request, so this lists what is allowed.
MODEL_PARAMS = (
    "temperature", "top_p", "top_k", "stop_sequences", "tools", "tool_choice", "thinking",
    "context_management", "output_config", "output_format", "service_tier", "safeguards",
)

# Fields that would get past the gateway's rules, each with what to say about it
_REFUSED_FIELDS = {
    "mcp_servers": "the provider would call the tools itself, outside the rules for agents",
    "container": "a container can hold files of other users of the same provider key",
}

# What a block says about itself. Every other text in it is scanned, those the gateway does not know too.
_NOT_TEXT = frozenset({
    "type", "id", "tool_use_id", "tool_name", "signature", "data", "media_type", "ttl",
    "encrypted_content", "encrypted_index",
})
_TEXT_SOURCES = ("text", "content")

MAX_DEPTH = 100  # of objects and lists within each other

# An image costs at most about this many tokens
IMAGE_TOKENS = 1600
# A PDF page is about 50 KB and costs up to about 3,000 tokens
BASE64_CHARS_PER_TOKEN = 20

# The client's own block. The provider drops it when it is the first of the
# system prompt, and reads it as text anywhere else.
_CLIENT_BLOCK = "x-anthropic-billing-header:"

_ERROR_TYPES = {
    400: "invalid_request_error", 401: "authentication_error", 402: "billing_error", 403: "permission_error",
    404: "not_found_error", 413: "request_too_large", 429: "rate_limit_error", 504: "timeout_error",
    529: "overloaded_error",
}
_STATUS_OF_TYPE = {name: status for status, name in _ERROR_TYPES.items()}


# ─── Errors ──────────────────────────────────────────────────────────────────

def error_body(status: int, message: str) -> dict:
    fallback = "invalid_request_error" if 400 <= status < 500 else "api_error"
    return {"type": "error", "error": {"type": _ERROR_TYPES.get(status, fallback), "message": message}}


def provider_error(text: str) -> Optional[tuple[int, str]]:
    """(status, message) of an error in Anthropic's form inside an exception's
    text. LiteLLM gives some of them another status, so the type decides."""
    start = text.find("{")
    if start < 0:
        return None
    try:
        body, _ = json.JSONDecoder().raw_decode(text, start)
        error = body["error"]
        status, message = _STATUS_OF_TYPE.get(error["type"], 500), error["message"]
    except (ValueError, KeyError, TypeError, RecursionError):
        return None
    return (status, message) if isinstance(message, str) else None


# ─── The request ─────────────────────────────────────────────────────────────

# Their own texts name the organization's provider account and its limits
_FIXED_TEXTS = {429: "The LLM provider's rate limit was reached", 529: "The LLM provider is overloaded"}
# As words of a sentence: not in a name (get_account) or a path (properties.account)
_ABOUT_THE_ACCOUNT = re.compile(
    r"credit balance|usage limit|spend(ing)? limit|\b(org-|wrkspc_)"
    r"|(?<![\w.])(organization|workspace|account|billing)s?(?!\w|\.\w)", re.I,
)
# Names of the caller's own come in quotes. An apostrophe inside a word is none.
_QUOTED = re.compile(r"(?<!\w)'[^']*'(?!\w)|\"[^\"]*\"|`[^`]*`")
CALL_FAILED = "LLM provider request failed"


def told_to_caller(status: Optional[int], message: Optional[str]) -> tuple[int, str]:
    """(status, message) for the caller, from those of the provider's error."""
    if status in _FIXED_TEXTS:
        return status, _FIXED_TEXTS[status]
    if status in (400, 413) and message and not _ABOUT_THE_ACCOUNT.search(_QUOTED.sub("", message)):
        return status, message
    return 502, CALL_FAILED


# Clients look for these words and shorten the conversation
_TOO_LONG = re.compile(r"prompt is too long: \d+ tokens > \d+ maximum")


def unquoted_message(status: int, message: str) -> str:
    """The message of told_to_caller when the answer must be checked: a provider
    can refuse a call with the words its model wrote."""
    if status not in (400, 413) or _TOO_LONG.fullmatch(message):
        return message
    return "The LLM provider refused the request"


def check_request(body: dict) -> None:
    """Refuse what the gateway cannot let through. Raises HTTPException(400)."""
    level, depth = [body], 0
    while level:
        depth += 1
        if depth > MAX_DEPTH:
            raise HTTPException(status_code=400, detail="The request has too many objects within each other")
        level = [
            item for container in level
            for item in (container.values() if isinstance(container, dict) else container)
            if isinstance(item, (dict, list))
        ]

    for name, reason in _REFUSED_FIELDS.items():
        if body.get(name):
            raise HTTPException(status_code=400, detail=f"{name} is not supported: {reason}")
    for at, tool in enumerate(body.get("tools") or []):
        kind = tool.get("type") if isinstance(tool, dict) else None
        if isinstance(kind, str) and kind.startswith("advisor"):
            # It names a second model, which the key may not be allowed to use.
            # Clients look for "Input tag" and send the request again without it.
            raise HTTPException(
                status_code=400, detail=f"tools.{at}: Input tag '{kind}' is not supported by this gateway",
            )
        if isinstance(kind, str) and kind.startswith("code_execution"):
            raise HTTPException(status_code=400, detail=f"tools.{at}: code execution is not supported by this gateway")
    for holder in ({"content": body.get("system")}, *(body.get("messages") or [])):
        content = holder.get("content")
        stored = any(source.get("type") == "file" or "file_id" in source for source in _sources(content))
        uploads = (item for item in _objects(content) if isinstance(item, dict) and item.get("type") == "container_upload")
        if stored or any(uploads):
            # Whoever uploaded it, all keys of the provider account can name it, and the guardrails cannot read it
            raise HTTPException(
                status_code=400, detail="Files stored at the provider are not supported. Send the content itself",
            )
    # At any place: LiteLLM takes this field in more than one shape
    if any(isinstance(item, dict) and item.get("instructions") for item in _objects(body.get("context_management"))):
        raise HTTPException(
            status_code=400, detail="context_management: instructions are not supported, as the guardrails do not read them",
        )
    thread = body.get("thread")
    if isinstance(thread, dict) and thread.get("type") == "continue":
        # The rest of the conversation is at the provider: not checked, counted or logged
        raise HTTPException(status_code=404, detail="Message threads are not supported. Send the full conversation")


def _objects(value: Any) -> Iterator[Any]:
    """Every object and list in some content, but for the input of a tool call,
    which is data and not content."""
    if isinstance(value, dict):
        yield value
        for key, item in value.items():
            if key != "input":
                yield from _objects(item)
    elif isinstance(value, list):
        yield value
        for item in value:
            yield from _objects(item)


def _sources(content: Any) -> Iterator[dict]:
    """Where the images and documents in some content come from."""
    for item in _objects(content):
        if isinstance(item, dict) and isinstance(item.get("source"), dict):
            yield item["source"]


def _texts(holder: dict) -> Iterator[tuple[Any, Any]]:
    """Where a message, or anything else with content, holds text: (object or list, key or index)."""
    content = holder.get("content")
    if isinstance(content, str):
        yield holder, "content"
        return
    files = {id(source) for source in _sources(content) if source.get("type") not in _TEXT_SOURCES}
    for item in _objects(content):
        if id(item) in files:
            continue
        for key, value in item.items() if isinstance(item, dict) else enumerate(item):
            if isinstance(value, str) and (key not in _NOT_TEXT or key == "data" and item.get("type") == "text"):
                yield item, key


@dataclass
class Prompt:
    """The system prompt and the messages of a request."""

    system: Any
    messages: list

    def copy(self) -> "Prompt":
        """With objects and lists of its own; the texts are shared."""
        return Prompt(copy.deepcopy(self.system), copy.deepcopy(self.messages))

    def as_messages(self) -> list:
        """As one list, the form in which prompts are logged."""
        return ([{"role": "system", "content": self.system}] if self.system else []) + self.messages

    def with_system(self, text: Optional[str]) -> "Prompt":
        """With an endpoint's own system prompt before the caller's."""
        if not text:
            return self
        blocks = self.system or []
        if isinstance(blocks, str):
            blocks = [{"type": "text", "text": blocks}]
        first = blocks[0].get("text") if blocks and isinstance(blocks[0], dict) else None
        at = 1 if isinstance(first, str) and first.startswith(_CLIENT_BLOCK) else 0
        return Prompt([*blocks[:at], {"type": "text", "text": text}, *blocks[at:]], self.messages)

    def sources(self) -> list[dict]:
        """Where images and documents come from, those given as text left out."""
        found = [source for message in self.messages for source in _sources(message.get("content"))]
        return [source for source in found if source.get("type") not in _TEXT_SOURCES]


async def scan(prompt: Prompt, run_guardrails: Callable[[list], Awaitable[list]]) -> Prompt:
    """The prompt as the guardrails leave it: all text but that of the model's own
    turns. `run_guardrails` takes messages in the chat format and returns them
    masked, or raises."""
    masked = prompt.copy()
    system = {"content": masked.system}
    holders = [system, *(m for m in masked.messages if m.get("role") != "assistant")]
    places = [place for holder in holders for place in _texts(holder)]
    if places:
        parts = [{"type": "text", "text": holder[key]} for holder, key in places]
        [checked] = await run_guardrails([{"role": "user", "content": parts}])
        for (holder, key), part in zip(places, checked["content"], strict=True):
            holder[key] = part["text"]
    return Prompt(system["content"], masked.messages)


def countable(prompt: Prompt) -> tuple[str, int]:
    """(the text of a prompt, the tokens to add for its images and files). Counted
    as text, a file would be worth a hundred times its price."""
    texts: list[str] = []
    files = 0
    pending: list[Any] = [prompt.as_messages()]
    while pending:
        item = pending.pop()
        if isinstance(item, str):
            texts.append(item)
        elif isinstance(item, list):
            pending.extend(item)
        elif isinstance(item, dict):
            source = item.get("source")
            if isinstance(source, dict) and source.get("type") not in _TEXT_SOURCES:
                data = source.get("data")
                is_file = item.get("type") == "document" and isinstance(data, str)
                files += max(IMAGE_TOKENS, len(data) // BASE64_CHARS_PER_TOKEN) if is_file else IMAGE_TOKENS
                item = {**item, "source": None}
            pending.extend(
                value for key, value in item.items()
                if key not in ("type", "role", "id", "tool_use_id", "signature", "cache_control")
            )
    return "\n".join(texts), files


# ─── Headers ─────────────────────────────────────────────────────────────────

_BETA = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}")
_VERSION = re.compile(r"\d{4}-\d{2}-\d{2}")


def forwarded_headers(headers, vertex: bool) -> dict:
    """The request headers that belong to the format. Vertex AI has a version of its own."""
    betas = [b.strip() for line in headers.getlist("anthropic-beta") for b in line.split(",")]
    betas = [b for b in dict.fromkeys(betas) if _BETA.fullmatch(b)][:50]
    forwarded = {"anthropic-beta": ",".join(betas)} if betas else {}
    version = headers.get("anthropic-version", "")
    if not vertex and _VERSION.fullmatch(version):
        forwarded["anthropic-version"] = version
    return forwarded


# ─── The answer ──────────────────────────────────────────────────────────────

def as_chat_message(blocks: Any) -> dict:
    """What the model wrote, as the chat format has it, which is how answers are logged."""
    text, calls = [], []
    for block in blocks if isinstance(blocks, list) else []:
        if not isinstance(block, dict):
            continue
        if block.get("type") == "text":
            text.append(str(block.get("text") or ""))
        elif block.get("type") == "tool_use":
            given = block.get("input")
            calls.append({"id": block.get("id"), "type": "function", "function": {
                "name": block.get("name"), "arguments": given if isinstance(given, str) else json.dumps(given),
            }})
    return {"content": "".join(text) or None, "tool_calls": calls}


@dataclass
class StreamedAnswer:
    """What has arrived of a streamed answer. Reads the bytes on their way to the
    client; whatever it cannot read it leaves out. `thinks`: the call asked for it.
    `whole`: the answer is checked before any of it is sent, so its bytes are kept."""

    thinks: bool = False
    whole: bool = False
    received: list[bytes] = field(default_factory=list)  # only when whole

    model: Optional[str] = None
    usage: dict = field(default_factory=dict)
    begun: bool = False      # message_start arrived, with the exact prompt tokens
    counted: bool = False    # the last usage arrived, with the exact output tokens
    completed: bool = False
    failed: bool = False     # the provider ended it with an error
    error_status: int = 502
    error: str = ""          # the provider's own text
    _unseen: float = 0.0     # seconds in which nothing but thinking can have been written
    _unseen_since: Optional[float] = None
    _last: float = 0.0       # when the last event came
    _blocks: dict = field(default_factory=dict)
    _line: bytes = b""
    _spelled: Optional["_Spelled"] = None

    def feed(self, chunk: bytes) -> bytes:
        """What to send on: the lines that are complete, as they came, but for the
        provider's text of an error. When `whole`, the answer ends with its
        message_stop, and nothing behind that is read or kept."""
        before = len(self._line)
        *lines, self._line = (self._line + chunk).split(b"\n")
        self._last = time.monotonic()
        if self.whole:
            read = 0
            for line in lines:
                self._read(line)
                read += len(line) + 1
                if self.completed:
                    # and the blank line that ends the event, which can be in the next chunk
                    chunk = chunk[:read - before] + (b"\r\n" if line.endswith(b"\r") else b"\n")
                    break
            self.received.append(chunk)
            return b""
        return b"".join(self._read(line) + b"\n" for line in lines)

    def rest(self) -> bytes:
        """The last line, when the stream ended without a line break."""
        line, self._line = self._line, b""
        return self._read(line)

    @property
    def refused(self) -> bool:
        """The provider's first event was an error, so the call is free."""
        return self.failed and not self.begun

    def _read(self, line: bytes) -> bytes:
        if line.startswith(b"data:"):
            try:
                event = json.loads(line[5:])
                if event.get("type") == "error":
                    return self._failed(event.get("error"))
                self._event(event)
            except (ValueError, TypeError, AttributeError, KeyError, RecursionError):
                pass
        return line

    def _failed(self, error: Any) -> bytes:
        error = error if isinstance(error, dict) else {}
        self.failed, self.error = True, str(error.get("message") or "")
        self.error_status, message = told_to_caller(_STATUS_OF_TYPE.get(str(error.get("type"))), self.error)
        return b"data: " + json.dumps(error_body(self.error_status, message)).encode()

    def _event(self, event: dict) -> None:
        kind = event.get("type")
        if kind == "message_start":
            message = event["message"]
            self._add_usage(message.get("usage"))
            self.model = message.get("model") if isinstance(message.get("model"), str) else None
            self.begun = True
            self._unseen_since = self._last
        elif kind == "content_block_start":
            block = dict(event["content_block"])
            self._blocks[event["index"]] = (block, [])
            if block.get("type") in ("thinking", "redacted_thinking"):
                self.thinks = True
            elif self._unseen_since is not None:
                self._unseen += self._last - self._unseen_since
                self._unseen_since = None
        elif kind == "content_block_delta":
            delta = event["delta"]
            for key in ("text", "partial_json", "thinking"):
                if isinstance(delta.get(key), str):
                    self._blocks[event["index"]][1].append(delta[key])
        elif kind == "content_block_stop":
            if self._unseen_since is None:
                self._unseen_since = self._last
        elif kind == "message_delta":
            if isinstance(event.get("usage"), dict):
                self._add_usage(event["usage"])
                self.counted = True
        elif kind == "message_stop":
            self.completed = True

    def _add_usage(self, usage: Any) -> None:
        if isinstance(usage, dict):
            self.usage.update({key: value for key, value in usage.items() if value is not None})

    def written(self, thinking: bool) -> str:
        """The thinking that was shown, or all else the model wrote, tool names and their input included."""
        return "".join(
            str(block.get("name") or "") + str(block.get("text") or "") + "".join(parts)
            for _, (block, parts) in sorted(self._blocks.items()) if (block.get("type") == "thinking") == thinking
        )

    def thinking_seconds(self, client_left: bool) -> float:
        """How long the model can have thought. A client that left did so just now;
        a provider that fell silent stopped with its last event."""
        if not self.thinks:
            return 0.0
        until = time.monotonic() if client_left else self._last
        return self._unseen + (until - self._unseen_since if self._unseen_since is not None else 0.0)

    def blocks(self) -> list[dict]:
        found = []
        for _, (block, parts) in sorted(self._blocks.items()):
            if block.get("type") == "text":
                block = {**block, "text": str(block.get("text") or "") + "".join(parts)}
            elif parts:
                block = {**block, "input": "".join(parts)}
            found.append(block)
        return found

    def message(self) -> dict:
        """The answer as an unstreamed one has it: its blocks as `content`, and under
        its name or as `events` what came in every other field, but for the labels.
        Needs `whole`, and raises for a stream that cannot be read."""
        self._spelled = _Spelled.out(b"".join(self.received))
        return self._spelled.message()

    @property
    def spelled_blocks(self) -> list["_Block"]:
        """Those of message(), with what is unknown in their deltas."""
        return self._spelled.blocks

    def rewritten(self, blocks: list[dict]) -> bytes:
        """A stream with these blocks in place of those of message()."""
        return self._spelled.rewritten(blocks)


# Fields of an answer without the model's words
MESSAGE_LABELS = frozenset({"id", "type", "role", "model", "usage", "stop_reason"})


def message_labels(message: dict) -> dict:
    """What is known to quote nothing of the blocks. The format has a stop_sequence
    in every answer, and that one is text."""
    labels = {key: value for key, value in message.items() if key in MESSAGE_LABELS}
    return {**labels, "stop_sequence": None} if "stop_sequence" in message else labels


# ─── A streamed answer as a whole ────────────────────────────────────────────

# The text in each type of delta, and the type of the block that it is for
_TEXT_DELTAS = {"text_delta": ("text", "text"), "thinking_delta": ("thinking", "thinking"),
                "compaction_delta": ("content", "compaction")}
# What comes whole
_WHOLE_DELTAS = {"signature_delta": ("signature", "thinking"), "compaction_delta": ("encrypted_content", "compaction")}
# Known, but no text that a rule is asked about
_NOT_CHECKED = frozenset({"name", "signature", "encrypted_content"})
_LINE_END = re.compile(r"\r\n|\n|\r")


@dataclass
class _Block:
    index: int
    start: dict
    deltas: list[dict] = field(default_factory=list)
    incomplete: bool = False  # the provider gave it up
    whole: dict = field(default_factory=dict)  # with what its deltas added, after join()
    written: str = ""  # its input, as the model wrote it
    unknown: Readings = Readings([], [], [])  # what its deltas hold of no known use

    def join(self) -> None:
        """Fill `whole`, `written` and `unknown`. Nothing unknown becomes part of the block."""
        block, texts, given, unknown = dict(self.start), {}, [], []
        kind, known = block.get("type"), self._known()
        parts = [Part({k: v for k, v in block.items() if (k in known) == is_known}, known=is_known) for is_known in (True, False)]
        for delta in self.deltas:
            of, rest, used = delta.get("type"), {}, {}
            for key, value in delta.items():
                if value is None or key == "type" and of in _DELTAS:
                    continue
                if (key, kind) == _TEXT_DELTAS.get(of):
                    texts.setdefault(key, [_text(block.get(key) or "")]).append(_text(value))
                elif (key, kind) == _WHOLE_DELTAS.get(of):
                    block[key] = _text(value)
                elif of == "citations_delta" and (key, kind) == ("citation", "text"):
                    texts.setdefault("citations", [*(block.get("citations") or [])]).append(value)
                elif of == "input_json_delta" and key == "partial_json" and "input" in block:
                    given.append(_text(value))
                else:
                    rest[key] = value
                    continue
                used[key] = value
            if used:
                parts.append(Part(used, of, known=True))
            if rest:
                unknown.append(Part(rest, of))
                parts.append(unknown[-1])
        for key, pieces in texts.items():
            block[key] = pieces if key == "citations" else "".join(pieces)
        if written := "".join(given):
            if block["input"]:
                raise ValueError("an input that is given twice")
            block["input"], self.written = _input(written), written
        self.whole = block
        self.unknown = readings(unknown, parts, labels=False) if unknown else Readings([], [], [])

    def _known(self) -> set[str]:
        """The fields of its start that the gateway knows."""
        kind = self.start.get("type")
        known = {"text", "citations"} if kind == "text" else {"input", "name"} if "input" in self.start else set()
        return known | {key for key, of in (*_TEXT_DELTAS.values(), *_WHOLE_DELTAS.values()) if of == kind}

    def leave_out(self, found: Readings) -> None:
        """Empty what the block began with where a rule found something in the deltas:
        the same text, or the first piece of a joined one. Known text keeps what its own
        check left. Raises for a block that is none without what has to go."""
        known = self._known()
        whole = self.whole
        for reading in found.joined:
            if not known & reading.keys():
                whole = without(whole, reading, "")
        for reading in found.came:
            if not (known - _NOT_CHECKED) & reading.keys():
                whole = without(whole, reading, "", holding=True)
        if any(whole.get(key) != self.whole.get(key) for key in ("type", "id", "tool_use_id", *_NOT_CHECKED)):
            raise ValueError("a match in a label")
        self.whole.update(whole)


_DELTAS = frozenset({*_TEXT_DELTAS, *_WHOLE_DELTAS, "citations_delta", "input_json_delta"})


def _input(written: str) -> Any:
    """The input of a tool call as an object, or as it was written when it is none:
    cut off by the token limit, too deep, or with a repeated key, of which an
    object would hide one."""
    try:
        given = _loads(written)
    except (ValueError, RecursionError):
        return written
    return given if isinstance(given, dict) else written


def _loads(text: str) -> Any:
    def once(pairs: list) -> dict:
        found = dict(pairs)
        if len(found) < len(pairs):
            raise ValueError("a repeated key")
        return found

    return json.loads(text, object_pairs_hook=once, parse_float=_WrittenFloat, parse_int=_int)


class _WrittenFloat(float):
    """A number that remembers how it was written, for the scan of answers: 1e16 and
    1.50 would be 1e+16 and 1.5. Else it is a float like any other, in JSON too."""

    def __init__(self, written: str):
        self.written = written


class _WrittenInt(int):
    def __init__(self, written: str):
        self.written = written


def _int(written: str) -> int:
    return _WrittenInt(written) if written == "-0" else int(written)  # any other looks the same


def number_as_written(value: int | float) -> str:
    """As the model wrote it when the gateway read it from a stream, or else as it goes
    out in the answer."""
    return getattr(value, "written", None) or json.dumps(value)


def _text(value: Any) -> str:
    if not isinstance(value, str):
        raise TypeError("text expected")
    return value


def _index(event: dict) -> int:
    index = event["index"]
    if type(index) is not int:  # True is one too
        raise TypeError("an index that is no number")
    return index


@dataclass
class _Spelled:
    """What a stream spells out. Nothing in it is left out; what cannot be read raises."""

    start: dict = field(default_factory=dict)  # the message of the first event
    blocks: list[_Block] = field(default_factory=list)
    ends: list[dict] = field(default_factory=list)  # the events with the reason it stopped
    stopped: bool = False
    # What is unknown, in groups: text can come in pieces there too
    beside: dict[Optional[int], list[Part]] = field(default_factory=dict)  # fields, by block
    events: list[Part] = field(default_factory=list)  # whole ones, of every type
    lines: list[str] = field(default_factory=list)  # that belong to no event

    @classmethod
    def out(cls, raw: bytes) -> "_Spelled":
        spelled = cls()
        current: dict[int, int] = {}  # a block that was given up leaves its index to the next
        for event in _events(raw, spelled.lines.append):
            spelled._add(event, current)
        return spelled

    def _add(self, event: dict, current: dict[int, int]) -> None:
        kind = event.get("type")
        block = None  # the place of the block it is for

        def rest(holder: dict, *known: str) -> None:
            if fields := {key: value for key, value in holder.items() if key not in known}:
                self.beside.setdefault(block, []).append(Part(fields, kind))

        if kind == "message_start":
            message = event["message"]
            if message.get("content") or self.start:
                raise ValueError("an answer that begins with blocks, or twice")
            self.start = message
            rest(message, "content", *MESSAGE_LABELS)
            rest(event, "type", "message")
        elif kind == "content_block_start":
            index = _index(event)
            block = current[index] = len(self.blocks)
            self.blocks.append(_Block(index, dict(event["content_block"])))
            rest(event, "type", "index", "content_block")
        elif kind == "content_block_delta":
            block = current[_index(event)]
            self.blocks[block].deltas.append(dict(event["delta"]))
            rest(event, "type", "index", "delta")
        elif kind == "content_block_stop":
            block = current[_index(event)]
            self.blocks[block].incomplete = event.get("incomplete") is True
            rest(event, "type", "index")
        elif kind == "message_delta":
            self.ends.append(event)
            rest(event["delta"], *MESSAGE_LABELS)
            rest(event, "type", "delta", "usage")
        elif kind == "message_stop":
            self.stopped = True
            rest(event, "type")
        elif kind == "ping":
            rest(event, "type")
        elif kind == "error":
            raise ValueError("an error among the events")
        else:
            self.events.append(Part(event, kind))

    def message(self) -> dict:
        """The blocks as `content` and all else by name, or as `events`: as it came
        and joined. What the blocks' own deltas hold stays with the blocks."""
        found: dict[str, list] = {}
        unknown = readings(self.events, labels=False)
        events = [*dict.fromkeys(self.lines), *unknown.came, *unknown.joined]
        for fields in map(readings, self.beside.values()):
            for reading in (*fields.came, *fields.joined):
                [(name, value)] = reading.items()
                if name in ("content", "events") or name in MESSAGE_LABELS:  # where the answer has none
                    events.append(reading)
                else:
                    found.setdefault(name, []).append(value)
        for block in self.blocks:
            block.join()
        return {**found, **({"events": events} if events else {}), "content": [block.whole for block in self.blocks]}

    def rewritten(self, blocks: list[dict]) -> bytes:
        """A stream for these blocks in place of its own, each with a start, its
        deltas and a stop. The first event and the last ones are the original ones
        with their labels only. All else of the stream is left out."""
        events = [{"type": "message_start", "message": {**message_labels(self.start), "content": []}}] if self.start else []
        for entry, block in zip(self.blocks, blocks, strict=True):
            if block.get("type") == "compaction":  # never changed: as it came
                begin, deltas = entry.start, entry.deltas
            else:
                same_input = block.get("input") == entry.whole.get("input")
                begin, deltas = _in_deltas(block, entry.written if same_input else "")
            events.append({"type": "content_block_start", "index": entry.index, "content_block": begin})
            events += [{"type": "content_block_delta", "index": entry.index, "delta": delta} for delta in deltas]
            events.append({"type": "content_block_stop", "index": entry.index, **({"incomplete": True} if entry.incomplete else {})})
        for end in self.ends:
            events.append({
                "type": "message_delta", "delta": message_labels(end["delta"]), **({"usage": end["usage"]} if "usage" in end else {}),
            })
        if self.stopped:
            events.append({"type": "message_stop"})
        return b"".join(event_bytes(event) for event in events)


def _events(raw: bytes, note: Callable[[str], None]) -> Iterator[dict]:
    """The events of a stream. Lines and names that belong to none are noted."""
    name, data = "", []
    for line in [*_LINE_END.split(raw.decode("utf-8")), ""]:
        if line.startswith("data:"):
            data.append(line[5:].removeprefix(" "))
        elif line.startswith("event:"):
            if name:
                note(name)  # replaced by this one
            name = line[6:].strip()
        elif line:
            note(line)
        else:
            text = "\n".join(data)
            event = None
            if text and text != "[DONE]":
                event = _loads(text)
                if not isinstance(event, dict):
                    raise TypeError("an event that is no object")
                yield event
            if name and not (event and event.get("type") == name):
                note(name)
            name, data = "", []


def event_bytes(event: dict) -> bytes:
    return f"event: {event['type']}\ndata: {json.dumps(event, allow_nan=False)}\n\n".encode()


def _in_deltas(block: dict, written: str) -> tuple[dict, Iterable[dict]]:
    """(the block as it starts, the deltas that fill it). written: its input as the
    model wrote it, if that is still the one."""
    begin, deltas = dict(block), []
    kind = block.get("type")
    if kind == "text" and block.get("text"):
        begin["text"] = ""
        deltas.append({"type": "text_delta", "text": block["text"]})
    if kind == "text" and block.get("citations"):
        begin["citations"] = []
        deltas += [{"type": "citations_delta", "citation": citation} for citation in block["citations"]]
    if kind == "thinking" and block.get("thinking"):
        begin["thinking"] = ""
        deltas.append({"type": "thinking_delta", "thinking": block["thinking"]})
    if kind == "thinking" and block.get("signature"):
        begin["signature"] = ""
        deltas.append({"type": "signature_delta", "signature": block["signature"]})
    if written or block.get("input"):
        given = written or block["input"]
        begin["input"] = {}
        deltas.append({
            "type": "input_json_delta",
            "partial_json": given if isinstance(given, str) else json.dumps(given, allow_nan=False),
        })
    return begin, deltas
