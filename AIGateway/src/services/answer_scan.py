"""
Guardrail rules on a finished model answer.

Checked with the rules for answers (scope "output" or "both"):
- text, refusals and summaries of a compacted conversation, like prompt text
- each string value of a tool call's arguments, with the keys around it
- reasoning: all of a message's is emptied when a rule would mask something in it
- the transcript of an audio answer: a rule that would mask something in it
  refuses the answer, because the sound says the same
- citations: one a rule would mask something in is removed, and all of a text
  that was masked
- code the provider ran and what its tools returned, and the model's web searches
- any other field or block: a block is masked like text, a field is removed

Not checked: images, the sound itself, files, encrypted content, and the pages a
web search found, which are public. Numbers, object keys, tool names, ids and
signatures are left alone, because a changed one breaks the tool call or the next
turn. An answer in a form this module does not know is refused.

An answer that breaks a blocking rule, or that could not be checked, raises
AnswerBlocked. Neither its text nor a log line quotes the answer.
"""

import functools
import json
import logging
import re
from dataclasses import replace
from typing import Any, Awaitable, Callable, Optional

from fastapi import HTTPException

from services.guardrail_service import ScanResult, block_reason
from services.proxy_service import log_detections, rules_for, scan_with
from services.text_positions import Reading, field_name, unescape
from utils.error_text import error_for_log

logger = logging.getLogger(__name__)

# The reason given when the scan itself went wrong.
NOT_CHECKED = "the answer could not be checked"

# Where a chat message holds reasoning. LiteLLM keeps the names a provider uses
# itself, and copies of thinking_blocks, in provider_specific_fields.
_REASONING_FIELDS = frozenset({
    "reasoning_content", "reasoning", "reasoning_text", "thinking", "thinking_blocks",
    "reasoning_items", "reasoning_details", "reasoningContentBlocks",
})
_REASONING_BLOCKS = frozenset({"thinking", "redacted_thinking", "reasoning"})
# Beside the keys of _is_no_text; data is encrypted reasoning.
_NOT_REASONING_TEXT = frozenset({"data", "format", "status", "role"})

# Sources of the text. One that is a list stays, without the entries removed.
_CITATIONS = frozenset({"citations", "citation", "citationsContent", "annotations"})
# Fields of a chat message, or of its provider_specific_fields, without the
# model's words. A field that is not known is checked.
_NO_TEXT_FIELDS = frozenset({
    "role", "id", "image", "images", "signature", "thought_signature", "thought_signatures",
    "container", "stop_reason", "native_finish_reason",
})
_BLOCK_FIELDS = frozenset({
    "code_interpreter_results", "tool_results", "compaction_blocks", "web_search_results",
})
# Pages of the web with encrypted content, and images.
_UNCHECKED_BLOCKS = frozenset({"web_search_tool_result", "image", "image_url"})
_NO_TEXT_KEYS = frozenset({
    "type", "id", "signature", "encrypted_content", "encrypted_index", "media_type",
})

# A string in valid JSON, group 2 set when it is an object key; or a bracket.
_JSON_TOKEN = re.compile(r'("[^"\\]*(?:\\.[^"\\]*)*")(\s*:)?|[{}\[\]]')
# Deeper arguments are refused. The names around a value are kept per level.
_MAX_DEPTH = 500

_REMOVED = object()  # what a change returns for a value that goes


class AnswerBlocked(HTTPException):
    """A guardrail refused the answer. The reason never quotes it."""

    def __init__(self, reason: str = ""):
        super().__init__(
            status_code=400, detail=f"Response blocked by guardrail: {reason or 'policy violation'}",
        )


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


def _is_scalar(value: Any) -> bool:
    return value is None or isinstance(value, (bool, int, float))


def _is_no_text(key: Any, holder: dict) -> bool:
    """A key of a block whose value is a type, an id, a signature or a file."""
    return (
        key in _NO_TEXT_KEYS
        or isinstance(key, str) and key.endswith("_id")
        or key == "data" and holder.get("type") == "base64"
    )


async def _reasoning_strings(key: Any, value: Any, change: Callable[[str], Awaitable[str]]) -> Any:
    """Reasoning under a key, with change(text) in place of each text in it."""

    async def inside(inner: Any, item: Any) -> Any:
        return await _reasoning_strings(inner, item, change)

    if isinstance(value, (dict, list)):
        return await _replaced(value, inside, key)
    if _is_scalar(value):
        return value
    if not isinstance(value, str):
        raise TypeError("reasoning of an unknown type")
    return value if key in _NOT_REASONING_TEXT or _is_no_text(key, {}) else await change(value)


async def _reasoning_in_blocks(blocks: list, change: Callable[[str], Awaitable[str]]) -> list:
    async def block(_key: Any, value: Any) -> Any:
        is_reasoning = value.get("type") in _REASONING_BLOCKS
        return await _reasoning_strings(None, value, change) if is_reasoning else value

    return await _replaced(blocks, block)


async def _reasoning_in_message(message: dict, change: Callable[[str], Awaitable[str]]) -> dict:
    async def field(key: Any, value: Any) -> Any:
        if key in _REASONING_FIELDS:
            return await _reasoning_strings(key, value, change)
        if key == "content" and isinstance(value, list):
            return await _reasoning_in_blocks(value, change)
        if key == "provider_specific_fields":
            return await _each(value, dict, provider_field)
        return value

    async def provider_field(key: Any, value: Any) -> Any:
        return await _reasoning_strings(key, value, change) if key in _REASONING_FIELDS else value

    return await _replaced(message, field)


def _refuses_unchecked(method):
    """An error that is no block refuses the answer instead of letting it through."""

    @functools.wraps(method)
    async def checked(self, part):
        try:
            return await method(self, part)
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

    @_refuses_unchecked
    async def text(self, text: str) -> str:
        """The text with its matches masked."""
        return await self._text(text)

    @_refuses_unchecked
    async def arguments(self, raw: str) -> str:
        """A tool call's arguments with the string values of the JSON masked, in
        place: all else stays as the model wrote it, a repeated key included. The
        keys around a value help to tell what it is."""
        try:
            json.loads(raw, parse_int=str)  # str: no limit on the digits
            is_json = True
        except ValueError:
            is_json = False
        if not is_json:  # outside the except: the error holds the arguments
            return await self._cut_off_arguments(raw)

        parts, done = [], 0
        names: tuple[str, ...] = ()  # the keys around the next value
        around = [names]  # those around the values of each open object or list
        for token in _JSON_TOKEN.finditer(raw):
            if token[2]:
                names = (*around[-1], *field_name(json.loads(token[1])))
            elif token[1]:
                value = json.loads(token[1])
                masked = await self._text(value, names)
                if masked is not value:
                    parts += [raw[done:token.start(1)], json.dumps(masked)]
                    done = token.end(1)
            elif token[0] in "{[":
                around.append(names)
                if len(around) > _MAX_DEPTH:
                    raise ValueError("arguments nested too deep")
            else:
                around.pop()
                names = around[-1]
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
            if key in _CITATIONS:
                return await self._citations(value, text_changed)
            if key in _BLOCK_FIELDS:
                return await _each(value, list, self._block)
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
    async def message_blocks(self, blocks: list[dict]) -> list[dict]:
        """The content blocks of an answer in Anthropic's Messages format."""
        if not isinstance(blocks, list):
            raise TypeError("blocks that are no list")
        return await self._all_reasoning(await _replaced(blocks, self._block), _reasoning_in_blocks)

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

    async def _cut_off_arguments(self, raw: str) -> str:
        """Arguments that are not valid JSON, checked as text. An escape can hide
        a match from that, so they are read with the escapes undone too. A match
        seen only then cannot be masked in place, so it refuses the answer."""
        seen = await self._scan(raw)
        await self._log(seen)
        undone = Reading.of(raw).unescaped(read=unescape)
        if undone:
            masked = [range(d.start, d.end) for d in seen.detections or [] if d.action == "mask"]

            def is_masked(d: Any) -> bool:
                if d.start == d.end:
                    return True  # nothing to hide
                return all(any(i in span for span in masked) for i in range(*undone.origin(d.start, d.end)))

            result = await self._scan(undone.text)
            await self._refuse_masks(replace(result, detections=[
                d for d in result.detections or []
                if d.action == "block" or d.action == "mask" and not is_masked(d)
            ]))
        return raw if seen.masked_text in (None, raw) else seen.masked_text

    # ─── Parts of an answer ──────────────────────────────────────────────────

    async def _values(self, value: Any, names: tuple[str, ...] = (), every: bool = True) -> Any:
        """Every string in the value masked. every False: not those that
        _is_no_text names."""
        if _is_scalar(value):
            return value
        if isinstance(value, dict):
            async def field(key: Any, item: Any) -> Any:
                if not every and _is_no_text(key, value):
                    return item
                return await self._values(item, (*names, *field_name(key)), every)

            return await _replaced(value, field)
        if isinstance(value, list):
            async def entry(_key: Any, item: Any) -> Any:
                return await self._values(item, names, every)

            return await _replaced(value, entry)
        return await self._text(value, names)

    async def _arguments_field(self, value: Any) -> Any:
        """Arguments as JSON text, or already read into an object."""
        return await self.arguments(value) if isinstance(value, str) else await self._values(value)

    async def _block(self, _key: Any, block: Any) -> Any:
        """A content block of either format, or the result of a tool the provider
        ran. Reasoning is left for _all_reasoning."""
        if not isinstance(block, dict):
            raise TypeError("a block that is no dict")
        if block.get("type") in _REASONING_BLOCKS | _UNCHECKED_BLOCKS:
            return block

        async def field(key: Any, value: Any) -> Any:
            if key in ("text", "refusal"):
                return await self._text_or_none(value)
            if key == "input":
                return await self._arguments_field(value)
            if key in ("audio", "input_audio"):
                return await self._audio(value)
            if key in _CITATIONS or _is_no_text(key, block):
                return value
            if key in ("name", "server_name") and "input" in block:
                return value  # of the tool that is called
            return await self._values(value, field_name(key), every=False)

        async def citations(key: Any, value: Any) -> Any:
            return await self._citations(value, checked is not block) if key in _CITATIONS else value

        checked = await _replaced(block, field)
        return await _replaced(checked, citations)

    async def _citations(self, value: Any, text_changed: bool) -> Any:
        """Citations without those a rule would mask something in, and without
        any when their text changed: they quote it and point into it."""
        async def citation(_key: Any, item: Any) -> Any:
            if isinstance(item, list):
                return await _replaced(item, citation)
            return item if await self._values(item, every=False) is item else _REMOVED

        if not value:
            return value
        if isinstance(value, list):
            kept = await _replaced(value, citation)
            return [] if text_changed else kept
        return _REMOVED if text_changed else await citation(None, value)

    async def _other_field(self, key: Any, value: Any) -> Any:
        """A field nobody told us about goes when a rule would mask something in it."""
        if key in _NO_TEXT_FIELDS:
            return value
        return value if await self._values(value, field_name(key)) is value else _REMOVED

    async def _audio(self, audio: Any) -> Any:
        """The sound says what the transcript says, and cannot be masked."""
        async def field(key: Any, value: Any) -> Any:
            if key == "transcript" and value is not None:
                await self._refuse_masks(await self._scan(value))
            return value

        return await _each(audio, dict, field)

    async def _tool_call(self, _key: Any, call: Any) -> Any:
        async def field(key: Any, value: Any) -> Any:
            if key == "function":
                return await _each(value, dict, self._function_field)
            if key == "custom":  # a tool that takes free text instead of JSON
                return await _each(value, dict, custom_field)
            return await _each(value, dict, self._other_field) if key == "provider_specific_fields" else value

        async def custom_field(key: Any, value: Any) -> Any:
            return await self._text_or_none(value) if key == "input" else value

        if call is None:
            raise TypeError("a tool call that is no dict")
        return await _each(call, dict, field)

    async def _function_field(self, key: Any, value: Any) -> Any:
        if key == "provider_specific_fields":
            return await _each(value, dict, self._other_field)
        return await self._arguments_field(value) if key == "arguments" else value

    async def _web_search_call(self, _key: Any, call: Any) -> Any:
        """The model's queries, not the pages found."""
        async def field(key: Any, value: Any) -> Any:
            if key == "action":
                return await _each(value, dict, action_field)
            return value if _is_no_text(key, call) else await self._values(value, every=False)

        async def action_field(key: Any, value: Any) -> Any:
            is_unchecked = key == "sources" or _is_no_text(key, {})
            return value if is_unchecked else await self._values(value, every=False)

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
    answers. config: the (rules, settings) of get_guardrail_config."""
    rules, settings = config
    rules = rules_for(rules, "output")
    return AnswerScanner(organization_id, endpoint_id, rules, settings) if rules else None
