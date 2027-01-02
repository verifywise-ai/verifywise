"""
Guardrail rules on a finished model answer.

Checked with the rules for answers (scope "output" or "both"):
- text and refusals, like prompt text
- each string value of a tool call's arguments, with the keys around it, and each
  number as the model wrote it. A match in a number refuses the answer, since a mask
  is no number. Personal data is looked for in whole numbers only, and only the types
  with a fixed format (PII_FOUND_BY): names, places and dates are not. Arguments
  cut off by the token limit, and a value that is JSON itself, are read again
  with their escapes undone: a match seen only then refuses the answer. Any other
  value is read as it stands, so an escape in it, as in code, can hide a match
- reasoning: all of a message's is emptied when a rule would mask something in it
- the transcript of an audio answer: a rule that would mask something in it
  refuses the answer, because the sound says the same
- the summary of a compacted conversation: a rule that would mask something in it
  refuses the answer, because the provider refuses a changed one in the next turn
- citations: one a rule would mask something in is removed, and all of a text
  that was masked
- code the provider ran and what its tools returned, and the model's web searches
- any other field or block: a block, or a field of a tool call, is masked like
  text; a field of the message is removed, and one beside it in a chat completion
  or beside the blocks of an answer in Anthropic's format
- those beside the messages or blocks are all removed once one changed, because they
  can quote it
- the logprobs of a changed message spell it out, so they are removed

Not checked: images, the sound itself, files, and the pages a web search found,
which are public. Files and encrypted content are left alone only in the results of
the provider's own tools that are known to hold them; anywhere else, such as in the
result of an MCP tool, they are checked like text. Object keys, the numbers
outside a tool call's arguments, tool names, and the types, ids and signatures of blocks and calls are left alone,
because a changed one breaks the tool call or the next turn. Inside the data a
tool returned an id is checked like any other string; the names a tool search
found and the tool_id of a call's caller are left alone.

A part of another type than its format has, such as a list where a text belongs,
refuses the answer.

An answer that breaks a blocking rule, or that could not be checked in
ANSWER_SCAN_SECONDS, raises AnswerBlocked. Neither its text nor a log line quotes
the answer.
"""

import asyncio
import binascii
import functools
import json
import logging
import re
from bisect import bisect_right
from dataclasses import replace
from typing import Any, Awaitable, Callable, NamedTuple, Optional

from fastapi import HTTPException

from services import library_logs
from services.guardrail_service import ScanResult, block_reason
from services.proxy_service import log_detections, rules_for, scan_answer_numbers, scan_with
from services.text_positions import MAX_ESCAPED, Reading, field_name, unescape, visible
from utils.error_text import error_for_log
from utils.fragments import Mixed, Readings
from utils.messages_format import MESSAGE_LABELS, message_labels, number_as_written
from utils.provider_labels import is_block_label, is_provider_label, names_a_company, without_labels

logger = logging.getLogger(__name__)

# The reason given when the scan itself went wrong.
NOT_CHECKED = "the answer could not be checked"

# What the spend row of a call says whose answer was refused.
BLOCKED = {"response_blocked": True}

# For all parts of one answer together. More than the longest scan of one text, whose
# own limit is for the settings that say what a failed scan does.
ANSWER_SCAN_SECONDS = 60.0

# Fields of a chat completion, and of a choice, without the model's words.
COMPLETION_LABELS = frozenset({
    "id", "object", "created", "model", "usage", "cost_usd", "system_fingerprint", "service_tier",
})
CHOICE_LABELS = frozenset({"index", "message", "finish_reason", "logprobs"})

# Where a chat message holds reasoning. LiteLLM keeps the names a provider uses
# itself, and copies of thinking_blocks, in provider_specific_fields.
_REASONING_FIELDS = frozenset({
    "reasoning_content", "reasoning", "reasoning_text", "thinking", "thinking_blocks",
    "reasoning_items", "reasoning_details", "reasoningContentBlocks",
})
_REASONING_BLOCKS = frozenset({"thinking", "redacted_thinking", "reasoning"})
# Encrypted reasoning
_NOT_REASONING_TEXT = frozenset({"data", "encrypted_content"})

# Sources of the text. One that is a list stays, without the entries removed.
CITATIONS = frozenset({"citations", "citation", "citationsContent", "annotations"})
# Fields of a chat message, or of its provider_specific_fields, without the
# model's words. A field that is not known is checked.
NO_TEXT_FIELDS = frozenset({
    "role", "id", "image", "images", "signature", "thought_signature", "thought_signatures",
    "container", "stop_reason", "native_finish_reason",
})
_BLOCK_FIELDS = frozenset({
    "code_interpreter_results", "tool_results", "compaction_blocks", "web_search_results",
})
# Such a block in the chunks of a stream, as LiteLLM passes it on, and the types it can have
_STREAMED_BLOCKS = frozenset({"compaction_start", "compaction_delta"})
_COMPACTION = frozenset({"compaction", "compaction_delta"})
# The fields chat_message() knows, here and in provider_specific_fields.
PROVIDER_FIELDS = (
    _REASONING_FIELDS | CITATIONS | NO_TEXT_FIELDS | _BLOCK_FIELDS | _STREAMED_BLOCKS
    | {"server_tool_calls", "web_search_calls", "provider_specific_fields"}
)
CHAT_FIELDS = PROVIDER_FIELDS | {"content", "refusal", "audio", "tool_calls", "function_call"}
_AUDIO_FIELDS = frozenset({"id", "data", "format", "expires_at", "transcript"})
_CALLED_BLOCKS = frozenset({"tool_use", "server_tool_use", "mcp_tool_use", "web_fetch_tool_result"})
# Fields beside the blocks of a message that the provider fills in, ids included.
_PROVIDER_FIELDS = frozenset({
    "container", "context_management", "diagnostics", "input_transformations", "stop_details",
})
# Pages of the web with encrypted content, and images.
UNCHECKED_BLOCKS = frozenset({"web_search_tool_result", "image", "image_url"})
# Labels of a block or a tool call itself, beside every key that ends with _id.
_LABELS = frozenset({"type", "id", "signature"})
# Inside a result or a citation a name says nothing: a tool's data can hold a
# customer_id, and copy any shape. So a string is left alone there only by the type
# of the whole block, that of the object it is in, and its key.
_CITATION = "a citation"  # stands for the type of the block
_NO_TEXT_IN_BLOCKS = frozenset({
    ("code_execution_tool_result", "code_execution_output", "file_id"),
    ("code_execution_tool_result", "encrypted_code_execution_result", "encrypted_stdout"),
    ("bash_code_execution_tool_result", "bash_code_execution_output", "file_id"),
    ("compaction", "compaction", "encrypted_content"),
    ("compaction_delta", "compaction_delta", "encrypted_content"),
    (_CITATION, "web_search_result_location", "encrypted_index"),
})
_BASE64_PART = 1 << 20  # characters read at a time, a multiple of 4

# The commas in front of it, and a part of JSON: a string, with a colon when it is an
# object key; a bracket; a number, which can be cut off; a word; or a string that the
# text ends in, without half an escape.
_JSON_TOKEN = re.compile(
    r'''([\s,]*)(?:
        (?P<string>"[^"\\]*(?:\\.[^"\\]*)*")(?P<colon>\s*:)?
        | (?P<bracket>[{}\[\]])
        | (?P<number>-?[0-9]+(?:\.[0-9]*)?(?:[eE][+-]?[0-9]*)?)
        | (?P<word>true|false|null|NaN|-?Infinity)
        | (?P<cut>"[^"\\]*(?:\\(?:[^u]|u[0-9a-fA-F]{4})[^"\\]*)*)(?:\\(?:u[0-9a-fA-F]{0,3})?)?\Z
    )''', re.VERBOSE)
_JSON_WORDS = ("true", "false", "null", "NaN", "-Infinity", "Infinity")
# Deeper arguments are refused. The names around a value are kept per level.
_MAX_DEPTH = 500

# Longer texts are read in a thread, so that the event loop is free for other calls.
_LONG = 5_000

_REMOVED = object()  # what a change returns for a value that goes


class AnswerBlocked(HTTPException):
    """A guardrail refused the answer. The reason never quotes it."""

    def __init__(self, reason: str = ""):
        super().__init__(
            status_code=400, detail=f"Response blocked by guardrail: {reason or 'policy violation'}",
        )


async def off_the_loop(work: Callable, *args: Any) -> Any:
    """work(*args) in a thread, for what reads a whole answer. An error refuses it."""
    try:
        return await asyncio.to_thread(work, *args)
    except Exception as e:
        failed = type(e).__name__
    # Outside the except: the error can quote the answer.
    logger.error(f"A streamed answer could not be read: {failed}")
    raise AnswerBlocked(NOT_CHECKED)


async def _read(text: str, work: Callable, *args: Any) -> Any:
    """work(*args), which reads this text, in a thread when that takes a while."""
    return await asyncio.to_thread(work, *args) if len(text) > _LONG else work(*args)


async def _replaced(container: Any, change: Callable[[Any, Any], Awaitable[Any]], name: Any = None) -> Any:
    """A dict or list with change(key, value) in place of each value, or without
    it when that is _REMOVED. In a list the key is name, the list's own key. The
    same object when no value changed."""
    is_dict = isinstance(container, dict)
    items = container.items() if is_dict else ((name, value) for value in container)
    new, same = [], True
    for key, value in items:
        after = await change(key, value)
        same = same and after is value
        if after is not _REMOVED:
            new.append((key, after))
    if same:
        return container
    return dict(new) if is_dict else [value for _, value in new]


async def _each(container: Any, kind: type, change: Callable[[Any, Any], Awaitable[Any]]) -> Any:
    """_replaced for a value that must be of this kind or None. Anything else is
    an answer that cannot be checked."""
    if container is None:
        return None
    if not isinstance(container, kind):
        raise TypeError(f"{kind.__name__} expected")
    return await _replaced(container, change)


def _only(holder: dict, known: frozenset) -> dict:
    return {key: value for key, value in holder.items() if key in known}


def _is_scalar(value: Any) -> bool:
    return value is None or isinstance(value, (bool, int, float))


def _type_of(holder: dict) -> Optional[str]:
    """Its type. In a tool's data that can be anything, such as the list of types
    of a JSON Schema: then it has none."""
    kind = holder.get("type")
    return kind if isinstance(kind, str) else None


def is_label(key: Any, value: Any) -> bool:
    """A type, an id or a signature of a block itself."""
    return isinstance(value, str) and (key in _LABELS or isinstance(key, str) and key.endswith("_id"))


def is_summary(block: Any) -> bool:
    """A conversation in short by Anthropic, or a piece of it in a chat stream."""
    return isinstance(block, dict) and _type_of(block) in _COMPACTION


def completion_labels(completion: dict) -> frozenset:
    """The fields of this completion, or of a chunk, without the model's words."""
    return COMPLETION_LABELS | ({"provider"} if names_a_company(completion.get("provider")) else set())


def _is_base64(text: str) -> bool:
    """In parts, so that other threads run in between."""
    if len(text) % 4:
        return False
    try:
        for start in range(0, len(text), _BASE64_PART):
            part = text[start:start + _BASE64_PART]
            decoded = binascii.a2b_base64(part, strict_mode=True)
            is_last = start + _BASE64_PART >= len(text)
            if not is_last and len(decoded) != len(part) // 4 * 3:
                return False  # padding before the end
    except ValueError:
        return False
    return True


class _Place(NamedTuple):
    """Where a value of a block lies."""

    block: Optional[str]  # the type of the whole block
    key: Any = None  # the key of the value
    holder: Optional[str] = None  # the type of the object with that key
    path: tuple = ()  # the names of the keys from the block to the value


async def _is_no_text(key: Any, value: Any, holder: dict, place: _Place) -> bool:
    """A file, encrypted content, an id, a tool's name or a fixed value, where a provider
    puts one. place: that of the holder."""
    if not isinstance(value, str):
        return False
    if (place.block, _type_of(holder), key) in _NO_TEXT_IN_BLOCKS:
        return True
    if is_block_label(place.block, (*place.path, key), value):
        return True
    if key == "tool_name":
        return place.block == "tool_search_tool_result" and place.key == "tool_references"
    is_file = (
        key == "data"
        and place[:3] == ("web_fetch_tool_result", "source", "document")
        and _type_of(holder) == "base64"
        and isinstance(holder.get("media_type"), str)
    )
    return is_file and await asyncio.to_thread(_is_base64, value)


def _is_json(value: str) -> bool:
    """Whether escapes in the value are JSON's: it is JSON, or starts like an object
    or a list and may be cut off. Characters nobody sees do not count."""
    value = visible(value).strip()
    if value.startswith(("{", "[")):
        return True
    if not value.startswith('"'):
        return False  # a number or a word, which have no escapes
    try:
        json.loads(value, strict=False)
    except ValueError:
        return False
    return True


_Names = tuple[str, ...]  # the keys around a value


class _Json(NamedTuple):
    """The values in a text that is JSON, those under a repeated key included."""

    strings: list[tuple[int, int, str, _Names]]  # (start, end, value, names)
    numbers: list[tuple[str, _Names]]  # as they are written


def _json_in(raw: str) -> Optional[_Json]:
    """What is in this text when it is JSON, whole or cut off; None for any other, such
    as a sentence that begins with a bracket, and for one nested too deep."""
    found = _Json([], [])
    names: _Names = ()  # the keys around the next value
    around = [names]  # those around the values of each open object or list
    is_open = ""  # the brackets of those
    is_value = True  # whether a value can come without a comma
    done = 0
    while token := _JSON_TOKEN.match(raw, done):
        done = token.end()
        kind, text = token.lastgroup, token[token.lastgroup]
        if text in ("}", "]"):
            if is_open[-1:] != {"}": "{", "]": "["}[text]:
                return None
            around.pop()
            names, is_open, is_value = around[-1], is_open[:-1], False
            continue
        value = None
        if kind in ("string", "colon", "cut"):
            try:
                value = json.loads(token["string"] or text + '"', strict=False)
            except ValueError:
                return None  # an escape that JSON does not have
        if kind == "colon":
            names, is_value = (*around[-1], *field_name(value)), True
            continue
        if value is not None and is_open[-1:] == "{" and not is_value and not raw[done:].strip():
            continue  # a key that is cut off
        if not is_value and not (is_open[-1:] == "[" and "," in token[1]):
            return None
        is_value = text in ("{", "[")
        if is_value:
            around.append(names)
            is_open += text
            is_value = text == "["
            if len(around) > _MAX_DEPTH:
                return None
        elif kind == "number":
            found.numbers.append((text, names))
        elif value is not None:
            found.strings.append((token.start(kind), token.end(kind), value, names))
    left = raw[done:].strip(" \t\r\n,")
    return found if any(word.startswith(left) for word in _JSON_WORDS) else None


def _with_json_inside(found: _Json) -> list[tuple[str, _Names]]:
    """Its numbers, and those of JSON in a string of it, at any depth."""
    numbers = list(found.numbers)
    for _, _, value, names in found.strings:
        numbers += _numbers_in_text(value, names)
    return numbers


def _numbers_in_text(text: str, names: _Names = ()) -> list[tuple[str, _Names]]:
    """The numbers of a value that is JSON. Digits alone are text like any other."""
    inner = _json_in(text) if text.lstrip()[:1] in ("{", "[", '"') else None
    return [(number, (*names, *around)) for number, around in _with_json_inside(inner)] if inner else []


def _numbers_in(value: Any, names: _Names = ()) -> list[tuple[str, _Names]]:
    """The numbers of arguments that were read into an object already."""
    if isinstance(value, dict):
        return [number for key, item in value.items() for number in _numbers_in(item, (*names, *field_name(key)))]
    if isinstance(value, list):
        return [number for item in value for number in _numbers_in(item, names)]
    if isinstance(value, str):
        return _numbers_in_text(value, names)
    is_number = isinstance(value, (int, float)) and not isinstance(value, bool)
    return [(number_as_written(value), names)] if is_number else []


def _read_arguments(raw: str) -> tuple[Optional[list[tuple[int, int, str, _Names]]], list[tuple[str, _Names]]]:
    """The strings of the JSON, None when it is none or is cut off, and the numbers."""
    try:
        json.loads(raw, parse_int=str)  # str: no limit on the digits
        is_whole = True
    except ValueError:
        is_whole = False
    found = _json_in(raw)
    if is_whole and not found:
        raise ValueError("arguments nested too deep")
    return (found.strings if is_whole else None), (_with_json_inside(found) if found else [])


def _merged(spans: list[tuple[int, int]]) -> tuple[list[int], list[int]]:
    """The starts and the ends of the spans, those that touch as one."""
    starts: list[int] = []
    ends: list[int] = []
    for start, end in sorted(spans):
        if ends and start <= ends[-1]:
            ends[-1] = max(ends[-1], end)
        else:
            starts.append(start)
            ends.append(end)
    return starts, ends


async def _reasoning_strings(path: tuple, value: Any, change: Callable[[str], Awaitable[str]]) -> Any:
    """Reasoning with change(text) in place of each text in it. path: the names of the
    keys, from the field of the message on."""

    async def inside(key: Any, item: Any) -> Any:
        return await _reasoning_strings((*path, key) if isinstance(value, dict) else path, item, change)

    if isinstance(value, (dict, list)):
        return await _replaced(value, inside)
    if _is_scalar(value):
        return value
    if not isinstance(value, str):
        raise TypeError("reasoning of an unknown type")
    is_known = path[-1] in _NOT_REASONING_TEXT or is_label(path[-1], value) or is_provider_label(path, value)
    return value if is_known else await change(value)


async def _reasoning_in_blocks(blocks: list, change: Callable[[str], Awaitable[str]]) -> list:
    async def block(_key: Any, value: Any) -> Any:
        kind = _type_of(value)
        path = ("reasoning_items",) if kind == "reasoning" else ()  # one of OpenAI's
        return await _reasoning_strings(path, value, change) if kind in _REASONING_BLOCKS else value

    return await _replaced(blocks, block)


async def _reasoning_in_message(message: dict, change: Callable[[str], Awaitable[str]]) -> dict:
    async def field(key: Any, value: Any) -> Any:
        if key == "content" and isinstance(value, list):
            return await _reasoning_in_blocks(value, change)
        if key == "provider_specific_fields":
            return await _each(value, dict, other_field)
        return await other_field(key, value)

    async def other_field(key: Any, value: Any) -> Any:
        if key in _REASONING_FIELDS:
            return await _reasoning_strings((key,), value, change)
        return await _reasoning_in_blocks(value, change) if key in _BLOCK_FIELDS and value else value

    return await _replaced(message, field)


def _refuses_unchecked(method):
    """An error that is no block, or no time left, refuses the answer instead of
    letting it through."""

    @functools.wraps(method)
    async def checked(self, part, **options):
        if self._deadline is None:
            self._deadline = asyncio.get_running_loop().time() + ANSWER_SCAN_SECONDS
        try:
            async with asyncio.timeout_at(self._deadline):
                return await method(self, part, **options)
        except AnswerBlocked:
            raise
        except Exception as e:
            about = error_for_log(e, True, organization_id=self._organization_id, endpoint_id=self._endpoint_id)
        logger.error(f"Answer could not be checked: {about}")
        # Outside the except: the error, which can quote the answer, is not its context.
        raise AnswerBlocked(NOT_CHECKED)

    return checked


class AnswerScanner:
    """Checks the parts of one answer. Built by scanner_for. Every method returns
    what may be sent, the object it was given when nothing changed, and raises
    AnswerBlocked for an answer that may not be sent. Nothing given is changed."""

    def __init__(self, organization_id: int, endpoint_id: int, rules: list[dict], settings: dict):
        self._organization_id = organization_id
        self._endpoint_id = endpoint_id
        self._rules = rules  # those for answers only
        self._settings = settings
        self._deadline: Optional[float] = None  # set by the first check

    @_refuses_unchecked
    async def text(self, text: str) -> str:
        """The text with its matches masked."""
        return await self._text(text)

    @_refuses_unchecked
    async def arguments(self, raw: str) -> str:
        """A tool call's arguments with the string values of the JSON masked, in
        place: all else stays as the model wrote it, a repeated key included. The
        keys around a value help to tell what it is. A match in a number refuses the
        answer."""
        values, numbers = await _read(raw, _read_arguments, raw)
        await self._numbers(numbers)
        if values is None:
            return await self._text_with_escapes(raw)
        parts, done = [], 0
        for start, end, value, names in values:
            masked = await self._argument(value, names)
            if masked is not value:
                parts += [raw[done:start], json.dumps(masked)]
                done = end
        return "".join([*parts, raw[done:]]) if parts else raw

    @_refuses_unchecked
    async def reasoning(self, text: str) -> str:
        """The text, or "" when a rule would mask something in it: its signature
        covers the whole, so a part cannot be replaced."""
        return text if await self._text(text) is text else ""

    @_refuses_unchecked
    async def chat_message(self, message: dict) -> dict:
        """A message of a chat completion."""
        if not isinstance(message, dict):
            raise TypeError("a message that is no dict")

        async def text_field(key: Any, value: Any) -> Any:
            if key == "content" and isinstance(value, list):
                return await _replaced(value, self._block)
            return await self._text_or_none(value) if key == "content" else value

        async def field(key: Any, value: Any) -> Any:
            if key == "content":
                return value
            if key == "refusal":
                return await self._text_or_none(value)
            if key == "tool_calls":
                return await _each(value, list, self._tool_call)
            if key == "function_call":
                return await _each(value, dict, self._function_field)
            if key == "audio":
                return await self._audio(value)
            if key == "provider_specific_fields":
                return await _each(value, dict, other_field)
            return await other_field(key, value)

        async def other_field(key: Any, value: Any) -> Any:
            if key in _REASONING_FIELDS:
                return value  # below
            if key in CITATIONS:
                return await self._citations(value, text_changed)
            if key in _BLOCK_FIELDS:
                return await _each(value, list, self._block)
            if key in _STREAMED_BLOCKS and is_summary(value):
                return await self._block(key, value)
            if key == "server_tool_calls":
                return await _each(value, list, self._tool_call)
            if key == "web_search_calls":
                return await _each(value, list, self._web_search_call)
            return await self._other_field(key, value)

        checked = await _replaced(message, text_field)
        text_changed = checked is not message
        checked = await _replaced(checked, field)
        return await self._all_reasoning(checked, _reasoning_in_message)

    @_refuses_unchecked
    async def chat_completion(self, completion: dict) -> dict:
        """A whole chat completion, with every choice. Once a message changed, no
        unknown field beside one is kept: it can quote the text without a match of
        its own. All are checked first, since one can still block the answer."""
        changed = False

        async def choice(_key: Any, value: Any) -> Any:
            if not isinstance(value, dict):
                raise TypeError("a choice that is no dict")
            nonlocal changed
            message = value.get("message")
            checked = message if message is None else await self.chat_message(message)
            result = await self._beside(value, CHOICE_LABELS)
            if checked is message:
                return result
            changed = True
            return {**{k: v for k, v in result.items() if k != "logprobs"}, "message": checked}

        choices = await _each(completion["choices"], list, choice)
        result = await self._beside(completion, completion_labels(completion) | {"choices"})
        if changed:
            choices = [_only(choice, CHOICE_LABELS) for choice in choices]
            result = _only(result, COMPLETION_LABELS)
        return result if choices is completion["choices"] else {**result, "choices": choices}

    async def _beside(self, holder: dict, known: frozenset) -> dict:
        """The holder with its other fields checked like those of a message."""
        others = {key: value for key, value in holder.items() if key not in known}
        checked = await self.chat_message(others)
        if checked is others:
            return holder
        return {k: checked.get(k, v) for k, v in holder.items() if k in known or k in checked}

    @_refuses_unchecked
    async def message_blocks(self, blocks: list[dict]) -> list[dict]:
        """The content blocks of an answer in Anthropic's Messages format."""
        if not isinstance(blocks, list):
            raise TypeError("blocks that are no list")
        return await self._all_reasoning(await _replaced(blocks, self._block), _reasoning_in_blocks)

    @_refuses_unchecked
    async def message(self, message: dict) -> dict:
        """A whole answer in Anthropic's Messages format. Like a chat completion,
        it keeps only its labels once a block changed."""
        if not isinstance(message, dict):
            raise TypeError("a message that is no dict")

        async def field(key: Any, value: Any) -> Any:
            if key == "content":
                return value if value is None else await self.message_blocks(value)
            if key in MESSAGE_LABELS:
                return value
            by_provider = key in _PROVIDER_FIELDS
            checked = await (self._provider_field((key,), value) if by_provider else self._values(value, field_name(key)))
            return value if checked is value else _REMOVED

        checked = await _replaced(message, field)
        if checked.get("content") is not message.get("content"):
            return {**message_labels(message), "content": checked["content"]}
        # The format has it in every answer
        return {**checked, "stop_sequence": None} if "stop_sequence" in message.keys() - checked.keys() else checked

    @_refuses_unchecked
    async def matches(self, unknown: Readings, kept: Callable[[dict], bool] = lambda text: False) -> Readings:
        """Those in which a rule masks something. Of a mixed one only the unknown text
        counts, since the known text is masked where it stands. A mask across the two
        refuses the answer: the known part of it would go out. So does any match in a
        text that kept is true for."""

        async def changes(text: dict) -> bool:
            return await self._values(text, text=self._unmaskable if kept(text) else None) is not text

        came, joined = [[text for text in texts if await changes(text)] for texts in unknown[:2]]
        return Readings(came, joined, [mixed for mixed in unknown.mixed if await self._is_in_unknown(mixed, kept(mixed.text))])

    async def _is_in_unknown(self, mixed: Mixed, kept: bool) -> bool:
        text, names = mixed.text, ()
        while isinstance(text, dict):
            [(key, text)] = text.items()
            names += field_name(key)
        result = await self._scan(text, names)
        masks = [d for d in result.detections or [] if d.action == "mask"]
        across = [d for d in masks if kept or any(d.start < border < d.end for border in mixed.borders)]
        if across:
            await self._refuse_masks(replace(result, detections=across))
        await self._log(result)
        return any(mixed.begins_known == bisect_right(mixed.borders, d.start) % 2 for d in masks)

    # ─── One text ────────────────────────────────────────────────────────────

    async def _scan(self, text: str, names: tuple[str, ...] = ()) -> ScanResult:
        if not isinstance(text, str):
            raise TypeError("text that is no string")
        options = {"pii_context": list(names)} if names else {}
        return await scan_with(text, self._rules, self._settings, "output", **options)

    async def _log(self, result: ScanResult) -> None:
        await log_detections(self._organization_id, self._endpoint_id, result, self._settings, "output")
        if result.blocked:
            raise AnswerBlocked(result.block_reason)

    async def _text(self, text: str, names: tuple[str, ...] = ()) -> str:
        """The text with its matches masked. names: the keys it lies under."""
        result = await self._scan(text, names)
        await self._log(result)
        # An empty masked text is still a mask.
        return text if result.masked_text in (None, text) else result.masked_text

    async def _text_or_none(self, value: Any) -> Any:
        return None if value is None else await self._text(value)

    async def _refuse_masks(self, result: ScanResult) -> None:
        """Log a scan of text that cannot be masked: a mask refuses the answer."""
        masks = [d for d in result.detections or [] if d.action == "mask"]
        if masks and not result.blocked:
            result = replace(result, blocked=True, block_reason=block_reason(masks[0]))
        await self._log(result)

    async def _numbers(self, numbers: list[tuple[str, _Names]]) -> None:
        """Refuse the answer for a match in a number: a mask in its place is no number,
        and the tool gets a value of another type or no JSON at all."""
        if numbers:
            await self._refuse_masks(await scan_answer_numbers(numbers, self._rules, self._settings))

    async def _argument(self, value: str, names: tuple[str, ...] = ()) -> str:
        """A string value of a tool call's arguments. One that is JSON can
        hide a match behind escapes of its own. In any other a backslash is one: a
        Windows path, code or a regular expression."""
        if "\\" in value and await _read(value, _is_json, value):
            return await self._text_with_escapes(value, names)
        return await self._text(value, names)

    async def _text_with_escapes(self, text: str, names: tuple[str, ...] = ()) -> str:
        """JSON, valid or cut off, checked as text and then with its escapes
        undone, those of JSON in a string of it too. A match seen only then cannot
        be masked in place, so it refuses the answer, as do more levels than are read."""
        seen = await self._scan(text, names)
        await self._log(seen)
        starts, ends = _merged([(d.start, d.end) for d in seen.detections or [] if d.action == "mask"])

        def is_hidden(d: Any, reading: Reading) -> bool:
            if d.action != "mask":
                return d.action == "block"
            if d.start == d.end:
                return False
            start, end = reading.origin(d.start, d.end)
            at = bisect_right(starts, start) - 1
            return at < 0 or ends[at] < end

        def unescaped(reading: Reading) -> Optional[Reading]:
            return reading.unescaped(read=unescape)

        reading = await _read(text, unescaped, Reading.of(text))
        for _ in range(MAX_ESCAPED):
            if not reading:
                break
            result = await self._scan(reading.text, names)
            hidden = [d for d in result.detections or [] if is_hidden(d, reading)]
            await self._refuse_masks(replace(result, detections=hidden))
            reading = await _read(reading.text, unescaped, reading)
        if reading:
            raise ValueError("more levels of escapes than are read")
        return text if seen.masked_text in (None, text) else seen.masked_text

    # ─── Parts of an answer ──────────────────────────────────────────────────

    async def _values(
        self,
        value: Any,
        names: tuple[str, ...] = (),
        text: Optional[Callable[..., Awaitable[str]]] = None,
        place: Optional[_Place] = None,
    ) -> Any:
        """Every string in the value masked with text(string, names), _text when
        not given. place: that of the value; without one no string is left out."""
        if _is_scalar(value):
            return value
        if isinstance(value, dict):
            async def field(key: Any, item: Any) -> Any:
                if place and await _is_no_text(key, item, value, place):
                    return item
                inside = place and _Place(place.block, key, _type_of(value), (*place.path, key))
                return await self._values(item, (*names, *field_name(key)), text, inside)

            return await _replaced(value, field)
        if isinstance(value, list):
            async def entry(_key: Any, item: Any) -> Any:
                return await self._values(item, names, text, place)

            return await _replaced(value, entry)
        if not isinstance(value, str):
            raise TypeError("a value of an unknown type")
        return await (text or self._text)(value, names)

    async def _unmaskable(self, text: str, names: tuple[str, ...] = ()) -> str:
        """Text that must go out as it came, or not at all."""
        await self._refuse_masks(await self._scan(text, names))
        return text

    async def _part(self, key: Any, value: Any, holder: dict, text: Optional[Callable[..., Awaitable[str]]] = None) -> Any:
        """A field of a block or a call: a label, or anything with text in it. text: as for _values."""
        kind = _type_of(holder)
        if is_label(key, value) or await _is_no_text(key, value, holder, _Place(kind)):
            return value
        return await self._values(value, field_name(key), text, _Place(kind, key, kind, (key,)))

    async def _arguments_field(self, value: Any) -> Any:
        """Arguments as JSON text, or already read into an object."""
        if isinstance(value, str):
            return await self.arguments(value)
        await self._numbers(await asyncio.to_thread(_numbers_in, value))
        return await self._values(value, text=self._argument)

    async def _block(self, _key: Any, block: Any) -> Any:
        """A content block of either format, or the result of a tool the provider
        ran. Reasoning is left for _all_reasoning, which visits the same places."""
        if not isinstance(block, dict):
            raise TypeError("a block that is no dict")
        if _type_of(block) in _REASONING_BLOCKS | UNCHECKED_BLOCKS:
            return block
        if is_summary(block):  # the provider refuses one that comes back changed
            return await _replaced(block, lambda key, value: self._part(key, value, block, self._unmaskable))

        async def field(key: Any, value: Any) -> Any:
            if key in ("text", "refusal"):
                return await self._text_or_none(value)
            if key == "input":
                return await self._arguments_field(value)
            if key in ("audio", "input_audio"):
                return await self._audio(value)
            if key in CITATIONS:
                return value
            if key in ("name", "server_name") and "input" in block and isinstance(value, str):
                return value  # of the tool that is called
            if key == "caller" and _type_of(block) in _CALLED_BLOCKS:
                return await self._caller(value)
            return await self._part(key, value, block)

        async def citations(key: Any, value: Any) -> Any:
            return await self._citations(value, checked is not block) if key in CITATIONS else value

        checked = await _replaced(block, field)
        return await _replaced(checked, citations)

    async def _citations(self, value: Any, text_changed: bool) -> Any:
        """Citations without those a rule would mask something in, and without
        any when their text changed: they quote it and point into it."""
        async def citation(_key: Any, item: Any) -> Any:
            if isinstance(item, list):
                return await _replaced(item, citation)
            return item if await self._values(item, place=_Place(_CITATION)) is item else _REMOVED

        if not value:
            return value
        if isinstance(value, list):
            kept = await _replaced(value, citation)
            return [] if text_changed else kept
        return _REMOVED if text_changed else await citation(None, value)

    async def _other_field(self, key: Any, value: Any) -> Any:
        """A field nobody told us about goes when a rule would mask something in it."""
        if key in NO_TEXT_FIELDS:
            return value
        words = without_labels(value, (key,))
        return value if await self._values(words, field_name(key)) is words else _REMOVED

    async def _provider_field(self, path: tuple, value: Any) -> Any:
        """A field the provider fills in: its types and ids are left alone."""
        async def field(key: Any, item: Any) -> Any:
            return await self._provider_field((*path, key) if isinstance(value, dict) else path, item)

        if is_label(path[-1], value) or isinstance(value, str) and is_provider_label(path, value):
            return value
        if isinstance(value, (dict, list)):
            return await _replaced(value, field)
        return await self._values(value, field_name(path[-1]))

    async def _audio(self, audio: Any) -> Any:
        """The sound says what the transcript says, and cannot be masked."""
        async def field(key: Any, value: Any) -> Any:
            if key == "transcript" and value is not None:
                await self._unmaskable(value)
            return value if key in _AUDIO_FIELDS else await self._values(value, field_name(key))

        return await _each(audio, dict, field)

    async def _tool_call(self, _key: Any, call: Any) -> Any:
        async def field(key: Any, value: Any) -> Any:
            if key == "function":
                return await _each(value, dict, self._function_field)
            if key == "custom":  # a tool that takes free text instead of JSON
                return await _each(value, dict, custom_field)
            if key == "provider_specific_fields":
                return await _each(value, dict, self._other_field)
            return await self._caller(value) if key == "caller" else await self._part(key, value, call)

        async def custom_field(key: Any, value: Any) -> Any:
            return await self._text_or_none(value) if key == "input" else await self._function_field(key, value)

        if call is None:
            raise TypeError("a tool call that is no dict")
        return await _each(call, dict, field)

    async def _caller(self, caller: Any) -> Any:
        """What made a tool call, as the provider names it: tool_id is the id of a call."""
        async def field(key: Any, value: Any) -> Any:
            if key == "tool_id" and isinstance(value, str):
                return value
            return await self._values(value, field_name(key))

        return await _replaced(caller, field) if isinstance(caller, dict) else await self._values(caller)

    async def _function_field(self, key: Any, value: Any) -> Any:
        if key == "arguments":
            return await self._arguments_field(value)
        if key == "provider_specific_fields":
            return await _each(value, dict, self._other_field)
        if key == "name" and isinstance(value, str):
            return value
        return await self._values(value, field_name(key))  # the call has the labels

    async def _web_search_call(self, _key: Any, call: Any) -> Any:
        """The model's queries, not the pages found."""
        async def field(key: Any, value: Any) -> Any:
            return await _each(value, dict, action_field) if key == "action" else await self._part(key, value, call)

        async def action_field(key: Any, value: Any) -> Any:
            return value if key == "sources" else await self._part(key, value, {})

        if call is None:
            raise TypeError("a search that is no dict")
        return await _each(call, dict, field)

    async def _all_reasoning(self, part: Any, change_in: Callable) -> Any:
        """The message or blocks, with all reasoning emptied when a rule would
        mask something in any of it: the same words come in several fields.
        change_in: _reasoning_in_message or _reasoning_in_blocks."""
        removed: dict[str, bool] = {}  # per text, so each is checked and logged once

        async def check(text: str) -> str:
            if text not in removed:
                removed[text] = await self._text(text) is not text
            return text

        async def empty(_text: str) -> str:
            return ""

        await change_in(part, check)
        return await change_in(part, empty) if any(removed.values()) else part


def scanner_for(organization_id: int, endpoint_id: int, config: tuple) -> Optional[AnswerScanner]:
    """The scanner for an endpoint's answers, None when no active rule covers
    answers. config: the (rules, settings) of get_guardrail_config. Made before the
    provider is called: from the first one on LiteLLM and openai log no answer."""
    rules, settings = config
    rules = rules_for(rules, "output")
    if not rules:
        return None
    library_logs.hold()
    return AnswerScanner(organization_id, endpoint_id, rules, settings)
