"""
Guardrail rules on a finished model answer.

Every part of an answer that holds the model's words is checked with the rules
for answers (scope "output" or "both"): text and refusals like prompt text, each
string value of a tool call's arguments, and reasoning, which is removed when a
rule would mask something in it. Numbers, object keys, tool names, ids and
signatures are left alone, because a changed one breaks the tool call or the
next turn. Images and audio are not checked.

An answer that breaks a blocking rule, or that could not be checked, raises
AnswerBlocked. Neither its text nor a log line quotes the answer.
"""

import functools
import json
import logging
import re
from typing import Any, Awaitable, Callable, Optional

from fastapi import HTTPException

from services.proxy_service import rules_for, scan_and_log
from utils.error_text import error_for_log

logger = logging.getLogger(__name__)

# The reason given when the scan itself went wrong.
NOT_CHECKED = "the answer could not be checked"

# Where a chat message holds reasoning. LiteLLM keeps the names a provider uses
# itself, and copies of thinking_blocks, in provider_specific_fields.
_REASONING_FIELDS = frozenset({
    "reasoning_content", "reasoning", "thinking_blocks",
    "reasoning_items", "reasoning_details", "reasoningContentBlocks",
})
# The keys inside those that hold its text, as opposed to a type, an id or a signature.
_REASONING_TEXT = frozenset({"reasoning_content", "reasoning", "thinking", "text", "summary"})

# A string in valid JSON; group 2 is set when it is an object key.
_JSON_STRING = re.compile(r'("[^"\\]*(?:\\.[^"\\]*)*")(\s*:)?')


class AnswerBlocked(HTTPException):
    """A guardrail refused the answer. The reason never quotes it."""

    def __init__(self, reason: str = ""):
        super().__init__(
            status_code=400, detail=f"Response blocked by guardrail: {reason or 'policy violation'}",
        )


async def _replaced(container: Any, change: Callable[[Any, Any], Awaitable[Any]]) -> Any:
    """A dict or list with change(key, value) in place of each value (the key is
    None in a list). The same object when no value changed."""
    if isinstance(container, dict):
        new = {key: await change(key, value) for key, value in container.items()}
        same = all(new[key] is value for key, value in container.items())
    else:
        new = [await change(None, value) for value in container]
        same = all(after is before for after, before in zip(new, container))
    return container if same else new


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
        result = await scan_and_log(
            self._organization_id, self._endpoint_id, text, self._rules, self._settings, direction="output",
        )
        if result.blocked:
            raise AnswerBlocked(result.block_reason)
        # An empty masked text is still a mask.
        return text if result.masked_text in (None, text) else result.masked_text

    @_refuses_unchecked
    async def arguments(self, raw: str) -> str:
        """A tool call's arguments with the string values of the JSON masked, in
        place: all else stays as the model wrote it, a repeated key included.
        Arguments that are not valid JSON are checked as text."""
        try:
            json.loads(raw, parse_int=str)  # str: no limit on the digits
            is_json = True
        except ValueError:
            is_json = False
        if not is_json:  # outside the except: the error holds the arguments
            return await self.text(raw)

        parts, done = [], 0
        for string in _JSON_STRING.finditer(raw):
            if string[2]:
                continue
            value = json.loads(string[1])
            masked = await self.text(value)
            if masked is not value:
                parts += [raw[done:string.start(1)], json.dumps(masked)]
                done = string.end(1)
        return "".join([*parts, raw[done:]]) if parts else raw

    @_refuses_unchecked
    async def reasoning(self, text: str) -> str:
        """The text, or "" when a rule would mask something in it: its signature
        covers the whole, so a part cannot be replaced."""
        return text if await self.text(text) is text else ""

    @_refuses_unchecked
    async def chat_message(self, message: dict) -> dict:
        """A message of a chat completion."""
        seen: dict[str, str] = {}  # the same reasoning comes in several fields: check and log it once

        async def reasoning(key: Any, value: Any) -> Any:
            if isinstance(value, (dict, list)):
                return await _replaced(value, reasoning)
            if not isinstance(value, str) or key not in _REASONING_TEXT:
                return value
            if value not in seen:
                seen[value] = await self.reasoning(value)
            # The object given, not an equal one from another field.
            return value if seen[value] == value else seen[value]

        async def content_part(_key: Any, part: Any) -> Any:
            if isinstance(part, dict) and part.get("type") in ("thinking", "reasoning"):
                return await _replaced(part, reasoning)
            if isinstance(part, dict):
                return await _replaced(part, part_text)
            return await self._text_if_string(part)

        async def part_text(key: Any, value: Any) -> Any:
            return await self._text_if_string(value) if key in ("text", "refusal") else value

        async def provider_field(key: Any, value: Any) -> Any:
            return await reasoning(key, value) if key in _REASONING_FIELDS else value

        async def field(key: Any, value: Any) -> Any:
            if key == "content" and isinstance(value, list):
                return await _replaced(value, content_part)
            if key in ("content", "refusal"):
                return await self._text_if_string(value)
            if key == "tool_calls" and isinstance(value, list):
                return await _replaced(value, self._tool_call)
            if key == "function_call" and isinstance(value, dict):
                return await _replaced(value, self._function_field)
            if key == "provider_specific_fields" and isinstance(value, dict):
                return await _replaced(value, provider_field)
            return await provider_field(key, value)

        return await _replaced(message, field)

    @_refuses_unchecked
    async def message_blocks(self, blocks: list[dict]) -> list[dict]:
        """The content blocks of an answer in Anthropic's Messages format."""

        async def field(key: Any, value: Any) -> Any:
            if key == "text":
                return await self._text_if_string(value)
            if key == "thinking" and isinstance(value, str):
                return await self.reasoning(value)
            return await self._arguments_field(value) if key == "input" else value

        async def block(_key: Any, value: Any) -> Any:
            return await _replaced(value, field) if isinstance(value, dict) else value

        return await _replaced(blocks, block)

    async def _text_if_string(self, value: Any) -> Any:
        return await self.text(value) if isinstance(value, str) else value

    async def _tool_call(self, _key: Any, call: Any) -> Any:
        async def field(key: Any, value: Any) -> Any:
            # "custom" is a tool that takes free text instead of JSON.
            if key == "function" and isinstance(value, dict):
                return await _replaced(value, self._function_field)
            if key == "custom" and isinstance(value, dict):
                return await _replaced(value, custom_field)
            return value

        async def custom_field(key: Any, value: Any) -> Any:
            return await self._text_if_string(value) if key == "input" else value

        return await _replaced(call, field) if isinstance(call, dict) else call

    async def _function_field(self, key: Any, value: Any) -> Any:
        return await self._arguments_field(value) if key == "arguments" else value

    async def _arguments_field(self, value: Any) -> Any:
        """Arguments as JSON text, or already read into an object."""
        return await self.arguments(value) if isinstance(value, str) else await self._value(None, value)

    async def _value(self, _key: Any, value: Any) -> Any:
        if isinstance(value, (dict, list)):
            return await _replaced(value, self._value)
        return await self._text_if_string(value)


def scanner_for(organization_id: int, endpoint_id: int, config: tuple) -> Optional[AnswerScanner]:
    """The scanner for an endpoint's answers, None when no active rule covers
    answers. config: the (rules, settings) of get_guardrail_config."""
    rules, settings = config
    rules = rules_for(rules, "output")
    return AnswerScanner(organization_id, endpoint_id, rules, settings) if rules else None
