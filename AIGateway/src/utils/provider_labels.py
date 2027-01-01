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
_VALUES = {
    ("block_reason",): _BLOCK_REASONS,
    # OpenRouter, beside each piece of reasoning. Its API calls the field deprecated and
    # does not list the values: they are from older docs and from clients that read them.
    ("reasoning_details", "format"): frozenset({
        "unknown", "openai-responses-v1", "azure-openai-responses-v1", "bedrock-openai-responses-v1",
        "xai-responses-v1", "bedrock-xai-responses-v1", "meta-responses-v1", "anthropic-claude-v1", "google-gemini-v1",
    }),
    # Perplexity
    ("search_results", "source"): frozenset({"web"}),
    # Anthropic, as in LiteLLM 1.113.2
    ("context_management", "applied_edits", "type"): frozenset({
        "clear_tool_uses_20250919", "clear_thinking_20251015", "compact_20260112",
    }),
}
_TIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})?")


def is_provider_label(path: tuple, text: str) -> bool:
    """path: the names of the keys, from the field of the answer, choice or message on."""
    if path and path[0] in RATING_FIELDS:
        return text in _RATINGS
    if path == ("container", "expires_at"):
        return _TIME.fullmatch(text) is not None
    return text in _VALUES.get(path, ())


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
