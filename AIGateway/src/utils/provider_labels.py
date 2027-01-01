"""
Strings a provider itself puts into every chunk or answer. They are no words of the
model, and a rule for names or places finds matches in them: HARM_CATEGORY_DANGEROUS_CONTENT
is a place to it, and "web" forty times a name. Each is one only in its exact place.
"""

import re
from typing import Any

# Google's enums HarmCategory, HarmProbability, HarmSeverity and BlockedReason: those in
# LiteLLM 1.113.2 (types/llms/vertex_ai.py) and in the public definitions of the Gemini API
# (generativelanguage/v1beta/safety.proto, generative_service.proto), of Vertex AI
# (aiplatform/v1/content.proto) and of Google's SDK (google/genai/types.py).
_BLOCK_REASONS = frozenset({
    "BLOCK_REASON_UNSPECIFIED", "BLOCKED_REASON_UNSPECIFIED", "SAFETY", "OTHER", "BLOCKLIST", "PROHIBITED_CONTENT",
    "IMAGE_SAFETY", "MODEL_ARMOR", "JAILBREAK",
})
_RATINGS = _BLOCK_REASONS | {
    "HARM_CATEGORY_UNSPECIFIED", "HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_DANGEROUS_CONTENT",
    "HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_CIVIC_INTEGRITY",
    "HARM_CATEGORY_JAILBREAK", "HARM_CATEGORY_IMAGE_HATE", "HARM_CATEGORY_IMAGE_DANGEROUS_CONTENT",
    "HARM_CATEGORY_IMAGE_HARASSMENT", "HARM_CATEGORY_IMAGE_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DEROGATORY",
    "HARM_CATEGORY_TOXICITY", "HARM_CATEGORY_VIOLENCE", "HARM_CATEGORY_SEXUAL", "HARM_CATEGORY_MEDICAL",
    "HARM_CATEGORY_DANGEROUS",
    "HARM_PROBABILITY_UNSPECIFIED", "NEGLIGIBLE", "LOW", "MEDIUM", "HIGH",
    "HARM_SEVERITY_UNSPECIFIED", "HARM_SEVERITY_NEGLIGIBLE", "HARM_SEVERITY_LOW", "HARM_SEVERITY_MEDIUM",
    "HARM_SEVERITY_HIGH",
}
# Gemini's ratings, as LiteLLM calls them
RATING_FIELDS = frozenset({"vertex_ai_safety_ratings", "vertex_ai_safety_results"})
# Fixed values of Anthropic that a rule takes for a name, a place, a date or a group, by the
# type of the block and the names of the keys in it: those of the types Message and BetaMessage
# in anthropic 2.25.0. Others need no entry: tests/unit/test_unit_fixed_values.py runs all.
# Of the models all are here. A name that is not is checked like any text.
_MODELS = frozenset({
    "claude-fable-5", "claude-fable-5-1", "claude-fable-5-2", "claude-haiku-4-5", "claude-haiku-4-5-20251001",
    "claude-haiku-5-5", "claude-mythos-5", "claude-mythos-5-1", "claude-mythos-5-2", "claude-opus-4-5",
    "claude-opus-4-5-20251101", "claude-opus-4-6", "claude-opus-4-7", "claude-opus-4-8", "claude-opus-5",
    "claude-opus-5-5", "claude-opus-5-6", "claude-sonnet-4-6", "claude-sonnet-5", "claude-sonnet-5-5",
    "claude-sonnet-5-6",
})
_TOOL = ("tool_changes", "tool", "definition")
_IN_BLOCKS = {
    ("web_fetch_tool_result", "content", "type"): frozenset({"web_fetch_result", "web_fetch_tool_result_error"}),
    ("text_editor_code_execution_tool_result", "content", "error_code"): frozenset({"file_not_found"}),
    ("advisor_tool_result", "content", "type"): frozenset({"advisor_tool_result_error"}),
    ("advisor_tool_result", "content", "error_code"): frozenset({"prompt_too_long"}),
    ("compaction", *_TOOL, "type"): frozenset({
        "text_editor_20250429", "web_fetch_20250910", "web_fetch_20260318", "web_search_20250305",
    }),
    ("compaction", *_TOOL, "model"): _MODELS,
    ("fallback", "from", "model"): _MODELS,
    ("fallback", "to", "model"): _MODELS,
    # OpenAI, beside its reasoning: these can't be a find in the reasoning
    ("reasoning", "status"): frozenset({"in_progress", "completed", "incomplete"}),
    ("reasoning", "role"): frozenset({"assistant"}),
}
_VALUES = {
    ("block_reason",): _BLOCK_REASONS,
    # OpenRouter, beside each piece of reasoning. Its API calls the field deprecated and
    # does not list the values: they are from older docs and from clients that read them.
    ("reasoning_details", "format"): frozenset({
        "unknown", "openai-responses-v1", "azure-openai-responses-v1", "bedrock-openai-responses-v1",
        "xai-responses-v1", "bedrock-xai-responses-v1", "meta-responses-v1", "anthropic-claude-v1", "google-gemini-v1",
    }),
    **{("reasoning_items", *path): values for (kind, *path), values in _IN_BLOCKS.items() if kind == "reasoning"},
    # Perplexity
    ("search_results", "source"): frozenset({"web"}),
    # Anthropic, as in LiteLLM 1.113.2
    ("context_management", "applied_edits", "type"): frozenset({
        "clear_tool_uses_20250919", "clear_thinking_20251015", "compact_20260112",
    }),
    ("input_transformations", "reason"): frozenset({"end_user_binding_mismatch"}),
    # Its compaction blocks, as LiteLLM passes them on in the chunks of a stream
    **{(field, *path): values for (kind, *path), values in _IN_BLOCKS.items() if kind == "compaction"
       for field in ("compaction_blocks", "compaction_start")},
}
_TIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})?")


def is_provider_label(path: tuple, text: str) -> bool:
    """path: the names of the keys, from the field of the answer, choice or message on."""
    if path and path[0] in RATING_FIELDS:
        return text in _RATINGS
    if path == ("container", "expires_at"):
        return _TIME.fullmatch(text) is not None
    return text in _VALUES.get(path, ())


def is_block_label(block: Any, path: tuple, text: str) -> bool:
    """block: its type. path: the names of the keys in it."""
    return text in _IN_BLOCKS.get((block, *path), ())


def names_a_company(provider: Any) -> bool:
    """What OpenRouter puts beside the choices: the company that answered. There is no
    fixed list, so a short line is taken for one."""
    return isinstance(provider, str) and len(provider) <= 64 and provider.isprintable()


def without_labels(value: Any, path: tuple) -> Any:
    """The value with None for each label in it."""
    if isinstance(value, dict):
        return {key: without_labels(item, (*path, key)) for key, item in value.items()}
    if isinstance(value, list):
        return [without_labels(item, path) for item in value]
    return None if isinstance(value, str) and is_provider_label(path, value) else value
