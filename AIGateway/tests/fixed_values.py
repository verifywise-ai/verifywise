"""The fixed values that the SDKs allow in an answer, for tests: those of openai and LiteLLM
from the installed types, and Anthropic's as a list, since its SDK is not installed."""

import enum
import types
import typing
from typing import Any, Literal, Union, get_args, get_origin, get_type_hints

from pydantic import BaseModel
from typing_extensions import Annotated, NotRequired, Required, TypeAliasType, is_typeddict


def examples(kind, around=()):
    """Values of this type that hold each fixed value it allows, the plainest one first."""
    if isinstance(kind, TypeAliasType):
        kind = kind.__value__
    origin = get_origin(kind)
    if origin in (Annotated, Required, NotRequired):
        return examples(get_args(kind)[0], around)
    if origin is Literal:
        return list(get_args(kind))
    if origin in (Union, types.UnionType):
        return [each for of in get_args(kind) if of is not type(None) for each in examples(of, around)]
    if origin in (list, tuple, set, typing.Iterable):
        return [[each] for each in examples((get_args(kind) or (str,))[0], around)]
    if isinstance(kind, type) and issubclass(kind, enum.Enum):
        return [each.value for each in kind]
    if is_typeddict(kind) or isinstance(kind, type) and issubclass(kind, BaseModel):
        return [] if kind in around else _objects(kind, (*around, kind))
    if origin is dict or kind is dict:
        return [{}]
    return [{bool: False, int: 1, float: 1}.get(kind, "ok")]


def _objects(kind, around):
    hints = get_type_hints(kind) if is_typeddict(kind) else {k: f.annotation for k, f in kind.model_fields.items()}
    fields = {key: found for key, of in hints.items() if (found := examples(of, around))}
    plain = {key: found[0] for key, found in fields.items()}
    return [plain, *({**plain, key: each} for key, found in fields.items() for each in found[1:])]


def strings(value: Any, path=()):
    """(the names of the keys, the string) for each in the value."""
    if isinstance(value, str):
        yield ".".join(path), value
    for key, item in value.items() if isinstance(value, dict) else ():
        yield from strings(item, (*path, key))
    for item in value if isinstance(value, list) else ():
        yield from strings(item, path)


def at(path, value):
    """{"a": {"b": value}} for "a.b"."""
    for key in reversed(path.split(".")):
        value = {key: value}
    return value


# From anthropic 2.25.0 (PyPI). To refresh: install the new version in a virtual environment
# of its own, not in this service's. Walk anthropic.types.Message and RawMessageStreamEvent, and
# anthropic.types.beta.BetaMessage and BetaRawMessageStreamEvent, with strings() over
# examples(). Write the values of each block by its type and path below, those beside the
# blocks in BESIDE, and the new version here. A value that then fails in
# tests/unit/test_unit_fixed_values.py is a new label for utils/provider_labels.py.
MODELS = (
    "claude-fable-5 claude-fable-5-1 claude-fable-5-2 claude-haiku-4-5 claude-haiku-4-5-20251001 claude-haiku-5-5 "
    "claude-mythos-5 claude-mythos-5-1 claude-mythos-5-2 claude-opus-4-5 claude-opus-4-5-20251101 claude-opus-4-6 "
    "claude-opus-4-7 claude-opus-4-8 claude-opus-5 claude-opus-5-5 claude-opus-5-6 claude-sonnet-4-6 claude-sonnet-5 "
    "claude-sonnet-5-5 claude-sonnet-5-6"
)
# By the type of a block: what the fields in it can hold
BLOCKS = {
    "text": {
        "citations.type": "char_location content_block_location page_location search_result_location web_search_result_location",
    },
    "tool_use": {
        "caller.type": "code_execution_20250825 code_execution_20260120 direct",
    },
    "server_tool_use": {
        "caller.type": "code_execution_20250825 code_execution_20260120 direct",
        "name": (
            "advisor bash_code_execution code_execution text_editor_code_execution tool_search_tool_bm25 "
            "tool_search_tool_regex web_fetch web_search"
        ),
    },
    "web_search_tool_result": {
        "caller.type": "code_execution_20250825 code_execution_20260120 direct",
        "content.error_code": "invalid_tool_input max_uses_exceeded query_too_long request_too_large too_many_requests unavailable",
        "content.type": "web_search_result web_search_tool_result_error",
    },
    "web_fetch_tool_result": {
        "caller.type": "code_execution_20250825 code_execution_20260120 direct",
        "content.error_code": (
            "content_too_large invalid_tool_input max_uses_exceeded too_many_requests unavailable "
            "unsupported_content_type url_not_accessible url_not_allowed url_not_in_prior_context url_too_long"
        ),
        "content.type": "web_fetch_result web_fetch_tool_result_error",
        "content.content.source.media_type": "application/pdf text/plain",
        "content.content.source.type": "base64 text",
        "content.content.type": "document",
    },
    "code_execution_tool_result": {
        "content.error_code": "execution_time_exceeded invalid_tool_input too_many_requests unavailable",
        "content.type": "code_execution_result code_execution_tool_result_error encrypted_code_execution_result",
        "content.content.type": "code_execution_output",
    },
    "bash_code_execution_tool_result": {
        "content.error_code": "execution_time_exceeded invalid_tool_input output_file_too_large too_many_requests unavailable",
        "content.type": "bash_code_execution_result bash_code_execution_tool_result_error",
        "content.content.type": "bash_code_execution_output",
    },
    "text_editor_code_execution_tool_result": {
        "content.error_code": "execution_time_exceeded file_not_found invalid_tool_input too_many_requests unavailable",
        "content.type": (
            "text_editor_code_execution_create_result text_editor_code_execution_str_replace_result "
            "text_editor_code_execution_tool_result_error text_editor_code_execution_view_result"
        ),
        "content.file_type": "image pdf text",
    },
    "tool_search_tool_result": {
        "content.error_code": "execution_time_exceeded invalid_tool_input too_many_requests unavailable",
        "content.type": "tool_search_tool_result_error tool_search_tool_search_result",
        "content.tool_references.type": "tool_reference",
    },
    "advisor_tool_result": {
        "content.error_code": (
            "execution_time_exceeded max_uses_exceeded model_not_found overloaded prompt_too_long too_many_requests "
            "unavailable"
        ),
        "content.type": "advisor_redacted_result advisor_result advisor_tool_result_error",
    },
    "mcp_tool_result": {
        "content.citations.type": "char_location content_block_location page_location search_result_location web_search_result_location",
        "content.type": "image text",
        "content.source.media_type": "image/gif image/jpeg image/png image/webp",
        "content.source.type": "base64",
    },
    "compaction": {
        "tool_changes.tool.type": "mcp_tool_reference mcp_toolset_reference tool_definition tool_reference",
        "tool_changes.type": "tool_addition tool_removal",
        "tool_changes.tool.definition.input_schema.type": "object",
        "tool_changes.tool.definition.allowed_callers": "code_execution_20250825 code_execution_20260120 code_execution_20260521 direct",
        "tool_changes.tool.definition.type": (
            "advisor_20260301 bash_20241022 bash_20250124 browser_toolset_20260801 code_execution_20250522 "
            "code_execution_20250825 code_execution_20260120 code_execution_20260521 computer_20241022 "
            "computer_20250124 computer_20251124 computer_toolset_20260801 custom mcp_toolset memory_20250818 "
            "text_editor_20241022 text_editor_20250124 text_editor_20250429 text_editor_20250728 tool_search_tool_bm25 "
            "tool_search_tool_bm25_20251119 tool_search_tool_regex tool_search_tool_regex_20251119 wait_20261101 "
            "web_fetch_20250910 web_fetch_20260209 web_fetch_20260309 web_fetch_20260318 web_search_20250305 "
            "web_search_20260209 web_search_20260318"
        ),
        "tool_changes.tool.definition.name": (
            "advisor bash code_execution computer memory str_replace_based_edit_tool str_replace_editor "
            "tool_search_tool_bm25 tool_search_tool_regex wait web_fetch web_search"
        ),
        "tool_changes.tool.definition.cache_control.type": "ephemeral",
        "tool_changes.tool.definition.cache_control.ttl": "1h 5m",
        "tool_changes.tool.definition.user_location.type": "approximate",
        "tool_changes.tool.definition.url_sources.client_tool_results.type": "all except none only",
        "tool_changes.tool.definition.url_sources.server_tool_results.type": "all except none only",
        "tool_changes.tool.definition.url_sources.user_input.type": "all none",
        "tool_changes.tool.definition.url_sources.client_tool_results.tools.type": "tool_reference",
        "tool_changes.tool.definition.url_sources.server_tool_results.tools.type": "tool_reference",
        "tool_changes.tool.definition.response_inclusion": "excluded full",
        "tool_changes.tool.definition.model": MODELS,
        "tool_changes.tool.definition.caching.type": "ephemeral",
        "tool_changes.tool.definition.caching.ttl": "1h 5m",
    },
    "fallback": {
        "from.model": MODELS,
        "to.model": MODELS,
        "trigger.category": "bio cryptanalysis cyber frontier_llm general_harms reasoning_extraction",
        "trigger.type": "refusal",
    },
}
# Beside the blocks
BESIDE = {
    "container.skills.type": "anthropic custom",
    "diagnostics.cache_miss_reason.type": "messages_changed model_changed previous_message_not_found system_changed tools_changed unavailable",
    "stop_details.category": "bio cryptanalysis cyber frontier_llm general_harms reasoning_extraction",
    "stop_details.type": (
        "compaction end_turn max_tokens model_context_window_exceeded pause_turn refusal schema_enforcement_failed "
        "server_timeout stop_sequence tool_use"
    ),
    "context_management.applied_edits.type": "clear_thinking_20251015 clear_tool_uses_20250919",
    "stop_details.resumption.type": "available available_on_other_model unavailable",
    "incomplete_content.citations.type": "char_location content_block_location page_location search_result_location web_search_result_location",
    "incomplete_content.type": "incomplete_mcp_tool_use incomplete_server_tool_use incomplete_text incomplete_thinking incomplete_tool_use",
    "input_transformations.reason": "end_user_binding_mismatch model_binding_mismatch organization_binding_mismatch prefix_binding_mismatch",
    "input_transformations.type": "thinking_dropped thinking_mismatch_allowed",
    "incomplete_content.caller.type": "code_execution_20250825 code_execution_20260120 direct",
}
