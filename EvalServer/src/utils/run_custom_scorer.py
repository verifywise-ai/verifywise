"""
Custom Scorer Executor - Runs LLM judge scorers from database configs

This module connects the scorer configs stored in the database (via web UI)
to actual execution using OpenAI or other LLM providers.

Supports multiple providers: OpenAI, Anthropic, Mistral, xAI, Google (Gemini), etc.
"""

import math
import re
import os
import json
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple, Union
from dataclasses import dataclass

from utils.error_detection import redact_secrets

# OpenAI client (used for OpenAI-compatible APIs)
try:
    from openai import OpenAI
except ImportError:
    OpenAI = None


@dataclass
class ScorerResult:
    """Result from running a custom scorer."""
    scorer_id: str
    scorer_name: str
    label: str
    score: float
    raw_response: str
    passed: bool
    # The pass line `passed` is decided against. Without a threshold every score passes,
    # and this is the lowest score the scorer can return (0, or below on such a scale).
    threshold: Optional[float] = None
    reason: Optional[str] = None
    # Set when the judge could not be called; label, score and passed are placeholders then.
    error: Optional[str] = None
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
    total_tokens: Optional[int] = None
    # LiteLLM's price for the judge call (gateway mode only)
    cost_usd: Optional[float] = None


_PLACEHOLDER_PATTERN = re.compile(r"{{\s*([a-zA-Z0-9_]+)\s*}}")


# Env var holding each provider's key when the scorer config carries none. Cloud
# providers run through the AI Gateway; only self-hosted calls its endpoint directly.
PROVIDER_CONFIG = {
    "openai": {"env_var": "OPENAI_API_KEY"},
    "anthropic": {"env_var": "ANTHROPIC_API_KEY"},
    "mistral": {"env_var": "MISTRAL_API_KEY"},
    "xai": {"env_var": "XAI_API_KEY"},
    # run_evaluation writes the org's Google key to GOOGLE_API_KEY
    "google": {"env_var": "GOOGLE_API_KEY"},
    "gemini": {"env_var": "GOOGLE_API_KEY"},
    "openrouter": {"env_var": "OPENROUTER_API_KEY"},
    "huggingface": {"env_var": "HF_API_KEY"},
    "self-hosted": {"env_var": None},
    "ollama": {"env_var": None},
}

# Providers whose judge is the user's own server, called directly (never the gateway)
SELF_HOSTED_PROVIDERS = ("self-hosted", "ollama")

def get_provider_from_config(judge_model_config: Any) -> Tuple[str, Optional[str], Optional[str]]:
    """
    Get the provider, endpoint URL, and API key from the judge model configuration.

    The user explicitly selects both provider and model in the UI,
    so we use the provider from the config directly.

    Args:
        judge_model_config: The judgeModel config - can be dict or string

    Returns:
        Tuple of (provider, endpoint_url, api_key)
    """
    if isinstance(judge_model_config, dict):
        provider = (judge_model_config.get("provider") or "openai").lower()
        endpoint_url = judge_model_config.get("endpointUrl")
        api_key = judge_model_config.get("apiKey")
        return provider, endpoint_url, api_key

    return "openai", None, None


def get_provider_client(
    provider: str,
    endpoint_url: Optional[str] = None,
    api_key: Optional[str] = None,
    env_fallback: bool = True,
) -> Tuple[Any, str]:
    """
    The client and key for a scorer's judge.

    Self-hosted gets an OpenAI-compatible client for its endpoint. A cloud provider gets
    no client (None): it runs through the AI Gateway, which must be configured.

    Raises:
        RuntimeError: missing endpoint, missing key, or no AI Gateway for a cloud provider
    """
    if provider in SELF_HOSTED_PROVIDERS:
        if OpenAI is None:
            raise RuntimeError("OpenAI package not installed")
        if not endpoint_url and provider == "ollama":
            endpoint_url = "http://localhost:11434"
        if not endpoint_url:
            raise RuntimeError("Self-hosted provider requires 'endpointUrl' in judgeModel config")
        from utils.safe_outbound_url import (
            UnsafeOutboundUrlError,
            openai_base_url,
            openai_compatible_client,
        )

        try:
            base = openai_base_url(endpoint_url)
        except UnsafeOutboundUrlError as e:
            raise RuntimeError(f"Self-hosted endpoint refused: {e}") from None
        resolved_key = api_key or "not-needed"
        return openai_compatible_client(base, resolved_key), resolved_key

    from utils.gateway_litellm_client import gateway_mode_enabled

    if not gateway_mode_enabled():
        raise RuntimeError(f"Provider '{provider}' runs through the AI Gateway; set AI_GATEWAY_INTERNAL_KEY")
    env_var = PROVIDER_CONFIG.get(provider, PROVIDER_CONFIG["openai"])["env_var"]
    # Inside a run the env holds that run's own keys; in the server process it must not be read
    resolved_key = api_key or (os.getenv(env_var) if env_fallback else None)
    if not resolved_key:
        if not env_fallback:
            raise RuntimeError(
                f"No saved API key for provider '{provider}'. "
                f"Please save your {provider.upper()} API key in LLM Evals Settings."
            )
        raise RuntimeError(
            f"No API key found for provider '{provider}' (expected env var: {env_var}). "
            f"Please save your {provider.upper()} API key in LLM Evals Settings."
        )
    return None, resolved_key


def render_template(template: str, values: Dict[str, str]) -> str:
    """
    Replace {{placeholder}} occurrences with values[placeholder].
    If a placeholder is missing in `values`, it is replaced with an empty string.
    """
    def _sub(match: re.Match) -> str:
        key = match.group(1)
        return values.get(key, "")
    return _PLACEHOLDER_PATTERN.sub(_sub, template)


def render_messages(
    messages: List[Dict[str, str]],
    values: Dict[str, str],
) -> List[Dict[str, str]]:
    """
    Render message templates with placeholder values.
    
    Messages from DB have format: [{"role": "system", "content": "..."}]
    """
    rendered = []
    for msg in messages:
        # Support both 'content' (from frontend) and 'template' (from YAML)
        template = msg.get("content") or msg.get("template", "")
        rendered.append({
            "role": msg.get("role", "user"),
            "content": render_template(template, values),
        })
    return rendered


# The "verdict" or "label" in JSON a prompt shows the judge, with its value
_VERDICT_IN_PROMPT = re.compile(r"[\"'](?:verdict|label)[\"']\s*:\s*([^\n,}]*)", re.IGNORECASE)


def with_verdict_format(
    messages: List[Dict[str, str]],
    templates: List[Dict[str, str]],
    choice_scores: List[Dict[str, Any]],
) -> List[Dict[str, str]]:
    """
    Ask the judge for {"verdict": ..., "reason": ...}, after everything else it is sent.

    A verdict in free text can only be guessed at. A prompt that shows this JSON with one of
    the scorer's labels is left alone, apart from naming the labels the JSON leaves out: the
    default prompt shows only PASS, whatever the choices are. This is read from the
    templates, as the rendered text also holds the evaluated answer.

    The verdict comes first, so a reply cut off by the token limit still has it, unless the
    prompt wants reasoning before the verdict.
    """
    labels = [cs["label"].strip() for cs in choice_scores if (cs.get("label") or "").strip()]
    if not labels:
        return messages

    def named_in(text: str) -> List[str]:
        return [
            label
            for label in labels
            if re.search(rf"{_LABEL_START}{re.escape(label)}{_LABEL_END}", text, re.IGNORECASE)
        ]

    prompt = "\n".join(msg.get("content") or msg.get("template") or "" for msg in templates)
    choices = f"The verdict must be exactly one of: {', '.join(json.dumps(x, ensure_ascii=False) for x in labels)}"
    # Only labels in the JSON count: elsewhere "fair" or "good" may be ordinary words
    shown = named_in("\n".join(_VERDICT_IN_PROMPT.findall(prompt)))
    if shown:
        # A judge shown PASS knows FAIL, so the default scorer's prompt does not change
        if len(shown) == len(labels) or {label.upper() for label in labels} == {"PASS", "FAIL"}:
            return messages
        request = choices
    else:
        request = (
            "Reply with JSON only, in this exact format, whatever format was asked for above: "
            '{"verdict": "<your verdict>", "reason": "<brief explanation>"}\n'
            'If you were asked to reason before deciding, do so in "reason" and put it before "verdict".\n'
            f"{choices}"
        )
    if messages and messages[-1]["role"] == "user":
        last = messages[-1]
        return [*messages[:-1], {**last, "content": f"{last['content']}\n\n{request}"}]
    return [*messages, {"role": "user", "content": request}]


def _json_text(raw_text: str) -> str:
    """The reply without a <think> block and code fences."""
    text = re.sub(r"<think>[\s\S]*?</think>", "", raw_text).strip()
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    return re.sub(r"```\s*$", "", text).strip()


def read_json_verdict(raw_text: str, choice_scores: List[Dict[str, Any]]) -> Tuple[Optional[str], Optional[str]]:
    """
    The configured label and the reason in a JSON reply, each None when it has none.

    Raises ValueError for JSON cut off inside its reason, before any verdict: a label
    mentioned in the reasoning must not be stored as the score.
    """
    text = _json_text(raw_text)
    try:
        parsed = json.loads(text)
    except ValueError:
        if re.match(r"\{\s*\"reason\"", text) and not re.search(r"\"(?:verdict|label)\"\s*:", text):
            raise ValueError("the judge's reply ended before its verdict (token limit too low?)") from None
        return None, None
    if not isinstance(parsed, dict):
        return None, None
    # Not `or`: a verdict of 0 is a verdict
    value = parsed.get("verdict") if parsed.get("verdict") is not None else parsed.get("label")
    verdict = str(value).strip().upper() if value is not None else ""
    known_labels = {(cs.get("label") or "").strip().upper() for cs in choice_scores} - {""}
    reason = parsed.get("reason")
    return (
        verdict if verdict in known_labels else None,
        (str(reason).strip() or None) if reason is not None else None,
    )


# A letter or digit that makes a neighbouring label part of a longer word. Thai, Chinese,
# Japanese and Korean are left out: their words are not reliably separated by spaces.
_WORD_CHAR = r"[^\W_\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]"
# These also hold for _FAIL_ (markdown) but not for NOT_PASS
_LABEL_START = rf"(?<!{_WORD_CHAR})(?<!{_WORD_CHAR}_)"
_LABEL_END = rf"(?!{_WORD_CHAR}|_{_WORD_CHAR})"
# Endings that keep a label's meaning: passed, failing, failure, korrekte. Most "-ly" words
# do not (highly, completely), so only these stems take it.
_INFLECTION = (
    r"(?:e?[ds]|ing|ures?|e"
    r"|(?:(?<=safe)|(?<=partial)|(?<=correct)|(?<=accurate)|(?<=appropriate))ly)"
)
# Quotes, markdown and blanks around a verdict
_WRAP = r"[\"'*_`\s]*"
# Punctuation after a verdict that opens the reply, with the full-width forms
_STOP = r"[:.,;!()\-–—。，：；！]"
# What a judge calls its verdict, the overall one first
_VERDICT_KEYS = (
    r"(?:final|overall)(?:[ _]?(?:verdict|label|score|rating|grade|result|decision|judge?ment|answer"
    r"|evaluation|assessment))?|verdict|判定|結論|结论",
    r"label|score|rating|grade|result|decision|judge?ment|answer|evaluation|assessment|conclusion"
    r"|結果|结果",
)
# Words that can follow a verdict opening the reply without punctuation: "PASS because ..."
_REASON = r"(?:because|since)\b"
_GOES_ON = r"(?:because|since|the|this|it|for|overall)\b"
_NEGATED = r"(?<!\bnot )(?<!\bnot a )(?<!n't )(?<!\bnever )(?<!\bcannot )(?<!(?<!\bI )\bwould )"
_SPEECH = (
    r"\b(?:says|said|states|stated|claims|claimed|reads|writes|wrote|replied|concludes|concluded"
    r"|contains|includes)"
)
_CITING = rf"{_SPEECH}[ \t]{{0,3}}:[ \t]{{0,3}}\n\s*"
# What "the answer says:" introduces, up to a blank line, or only its first line
_CITED_BLOCK = re.compile(rf"{_CITING}\S.*(?:\n[ \t]*\S.*)*", re.IGNORECASE)
_CITED_LINE = re.compile(rf"{_CITING}\S.*", re.IGNORECASE)
_QUOTE_LINE = re.compile(r"^[ \t]*>.*$", re.MULTILINE)
_LIST_MARKER = re.compile(r"^[ \t]*(\d{1,3})[.)][ \t]+", re.MULTILINE)
# Labels that are ordinary words in lower case: "a good answer", "no errors"
_COMMON_WORDS = {"a", "i", "no"}
_COMMON_USE = re.compile(r"\b(?:a|i|no)\b(?=[ \t]+[\"'*_`(]*\w)")
_NO_FAILURES = re.compile(r"\b(?:no|any|without)[ \t]+(?:\w+[ \t]+)?failures?\b", re.IGNORECASE)


def _without_list_numbers(text: str) -> str:
    """Drop the numbers of a 1., 2., ... list, which are not ratings. A lone "4. Good" stays."""
    markers = list(_LIST_MARKER.finditer(text))
    drop = []
    run: List[re.Match] = []
    for marker in markers + [None]:
        if marker and run and int(marker.group(1)) == len(run) + 1:
            run.append(marker)
            continue
        if len(run) > 1:
            drop.extend(run)
        run = [marker] if marker and int(marker.group(1)) == 1 else []
    for marker in reversed(drop):
        text = text[: marker.start()] + text[marker.end():]
    return text


def _label_pattern(labels: List[str]) -> str:
    """
    Matches any of the labels, with the label itself in the first group. Longer words may
    be inflected; short ones may not, or "as" would be an A.
    """
    # Longest first, so a label wins over a shorter one it starts with
    ordered = sorted(labels, key=len, reverse=True)
    inflected = [re.escape(item) for item in ordered if re.search(r"[^\W\d_]{4}\Z", item)]
    exact = "|".join(re.escape(item) for item in ordered)
    pattern = rf"(?:({exact}){_LABEL_END}"
    if inflected:
        pattern += rf"|({'|'.join(inflected)}){_INFLECTION}{_LABEL_END}"
    return pattern + ")"


def _matched(match: re.Match) -> str:
    return next(group for group in match.groups() if group).upper()


def _closing_verdict(text: str, label: str) -> Optional[str]:
    """The label that ends the reply as a statement of its own: "... is missing. FAIL"."""
    match = re.search(rf"{_LABEL_START}{label}[\W_]*\Z", text, re.IGNORECASE)
    if not match:
        return None
    before = text[: match.start()]
    lead = before.rstrip("\"'*_`([ \t\r\n")
    # The gap keeps "3.5" from reading as a closing 5
    gap = before[len(lead):]
    if not lead:
        return _matched(match)
    if re.search(r"[\"”]", text[match.end(match.lastindex):]) and (
        not re.search(r"[\"“]", gap) or re.search(rf"{_SPEECH}[ \t]*[:,]?\Z", lead, re.IGNORECASE)
    ):
        return None  # The end of a quotation: it says "Verdict: PASS", it replied, "No."

    sentence = re.split(r"[\n.;!?。；]", lead[:-1])[-1].strip("\"'*_`#>- \t")
    if lead[-1] in ":：":
        # "Tone: FAIL" is one criterion; "Rating (1-5): 4" and "PASS/FAIL: FAIL" are the verdict
        stands_alone = len(sentence.split()) > 4 or re.search(
            rf"\A(?:my|so|in|thus|hence|therefore)\b|,\s*\w+ [\w ]+\Z|\bverdict\Z"
            rf"|\A(?:the )?(?:{'|'.join(_VERDICT_KEYS)})\s*(?:\([^()]*\))?\Z"
            rf"|\A{label}\s*(?:/|\bor\b)\s*{label}\Z",
            sentence,
            re.IGNORECASE,
        )
    elif lead[-1] == "?":
        # "Does it PASS? FAIL" answers the question asked; "Any errors? No." does not
        stands_alone = re.search(rf"{_LABEL_START}{label}", sentence, re.IGNORECASE)
    elif lead[-1] in ",-–—":
        # The end of a scale: "1 - 5", "1, 2, 3"
        scale = _matched(match)[-1].isdigit() and re.search(r"\d\s*[,\-–—]\Z", lead)
        # "- Tone - FAIL" is one criterion
        stands_alone = gap and not scale and (
            lead[-1] == ","
            or len(sentence.split()) > 2
            or re.search(rf"\A(?:(?:my|the) )?(?:{'|'.join(_VERDICT_KEYS)})\Z", sentence, re.IGNORECASE)
        )
    else:
        stands_alone = (
            "\n" in gap
            or (gap and lead[-1] in ".;!)")
            or lead[-1] in "。，！"
            or re.search(rf"\b(?:so|(?:{_VERDICT_KEYS[0]}) is)\Z", lead, re.IGNORECASE)
        )
    return _matched(match) if stands_alone else None


def _named_verdict(text: str, label: str, end: str) -> Optional[str]:
    """The first label named as the verdict, at the start of a line or as a JSON key."""
    for keys in _VERDICT_KEYS:
        match = re.search(
            rf"(?:^[ \t>#*_`\-]*(?:\d{{1,3}}[.)][ \t]+[*_`]*)?(?:(?:my|the)[ ])?(?:{keys}){_WRAP}"
            rf"|[{{,]\s*([\"'])(?:{keys})\1\s*)[:=：]{_WRAP}(?:[\[(]{_WRAP})?(?P<label>{label}){end}",
            text,
            re.IGNORECASE | re.MULTILINE,
        )
        if match:
            # The label inside its inflected form, as in the other steps
            return _matched(re.match(label, match.group("label"), re.IGNORECASE))
    return None


def _clear_verdict(text: str, label: str) -> Optional[str]:
    """
    The label the reply states as its verdict, or None. In order:
    1. The reply opens with it: "FAIL: the answer ...".
    2. It is named at the start of a line or as a JSON key: "Verdict: FAIL". The first one
       counts, and never one inside a sentence: the judge may be quoting the answer.
    3. The reply closes with it: "The main finding is missing. FAIL".
    4. It is named, with more words after it: "Verdict: FAIL on tone". This comes last
       because "Overall: no errors found. YES" looks the same, and not for numbers or
       ordinary words: "Overall: 1 minor error".
    """
    # The prefix is lazy so the sign of a "-1" label is not skipped
    opening = re.search(
        rf"\A[\W_]*?{label}[\"'*_` \t]*(?:$|{_STOP}|{_REASON})",
        text,
        re.IGNORECASE | re.MULTILINE,
    )
    if opening:
        return _matched(opening)
    verdict = _named_verdict(text, label, rf"[\"'*_` \t\])}}]*(?:$|{_STOP}|/|out of\b)") or _closing_verdict(
        text, label
    )
    if verdict:
        return verdict
    # "Yes the response ...", after the steps above: "Good overall structure. Verdict: BAD"
    opening = re.search(rf"\A[\W_]*?{label}[\"'*_` \t]*{_GOES_ON}", text, re.IGNORECASE)
    if opening:
        return _matched(opening)
    verdict = _named_verdict(text, label, rf"[\"'*_` \t]*{_REASON}")
    if verdict:
        return verdict
    verdict = _named_verdict(text, label, "")
    if verdict and (verdict[-1].isdigit() or verdict.lower() in _COMMON_WORDS):
        return None
    return verdict


def _first_label(text: str, labels: List[str], negated: bool = True) -> Optional[str]:
    """The first label not negated or hypothetical ("does not pass"), then, if allowed, any."""
    label = _label_pattern(labels)
    text = _NO_FAILURES.sub("", text)
    plain = rf"{_NEGATED}{_LABEL_START}{label}"
    tries = [(plain, text)]
    if any(item.lower() in _COMMON_WORDS for item in labels):
        tries.insert(0, (plain, _COMMON_USE.sub("", text)))
    if negated:
        tries.append((rf"{_LABEL_START}{label}", text))
    for pattern, where in tries:
        match = re.search(pattern, where, re.IGNORECASE)
        if match:
            return _matched(match)
    return None


def _find_verdict(text: str, labels: List[str]) -> Optional[str]:
    """
    The configured label a judge's reply settles on, uppercased, or None.

    Labels are matched as whole words, inflected or not, so "failed" is FAIL but "passage"
    is not PASS. A verdict the reply states wins over a label it only mentions, and text
    cited from the evaluated answer counts only when the judge's own words name no label.
    """
    label = _label_pattern(labels)
    text = _without_list_numbers(text)
    own_words = _QUOTE_LINE.sub("", _CITED_BLOCK.sub("", text)).strip()
    verdict = _clear_verdict(own_words, label)
    if not verdict and text.startswith(">"):
        # A quote block at the top may hold the judge's own verdict or cite the answer's, so
        # a label the judge names outside it comes first
        top = re.match(r"(?:[ \t]*>.*\n?)+", text)
        quoted = re.sub(r"^[ \t]*>[ \t]?", "", top.group(0), flags=re.MULTILINE) if top else ""
        verdict = (
            _first_label(own_words, labels, negated=False)
            or _clear_verdict(quoted, label)
            or _first_label(quoted, labels)
        )
    if verdict:
        return verdict
    for part in (own_words, _CITED_LINE.sub("", text), text):
        verdict = (part is not own_words and _clear_verdict(part, label)) or _first_label(part, labels)
        if verdict:
            return verdict
    return None


def extract_label(raw_text: str, choice_scores: Optional[List[Dict[str, Any]]] = None) -> str:
    """
    Extract the label from the judge model's response using the configured choice labels.

    Strategy:
    1. If choice labels are provided, find the one the response settles on
       (see _find_verdict).
    2. Fall back to extracting the first alphabetic word.

    Handles responses like:
    - "PASS" or "FAIL"
    - "PASS: The summary is good..."
    - "**PASS**"
    - "The answer is correct. PASS"
    - "<think>reasoning</think>\nPASS"
    """
    if not raw_text:
        return "UNKNOWN"

    cleaned = raw_text.strip()

    # Strip <think>...</think> blocks (e.g. deepseek-r1 chain-of-thought)
    cleaned = re.sub(r"<think>[\s\S]*?</think>", "", cleaned).strip()

    if not cleaned:
        return "UNKNOWN"

    # If we know the valid choice labels, search for them explicitly
    if choice_scores:
        known_labels = [cs["label"].strip() for cs in choice_scores if (cs.get("label") or "").strip()]
        verdict = _find_verdict(cleaned, known_labels) if known_labels else None
        if verdict:
            return verdict

    # Fallback: first alphabetic word from the (cleaned) first line
    first_line = cleaned.splitlines()[0] if cleaned.splitlines() else ""
    first_token = first_line.split()[0] if first_line.split() else ""
    label = "".join(ch for ch in first_token.upper() if ch.isalpha())
    return label or "UNKNOWN"


def label_to_score(label: str, choice_scores: List[Dict[str, Any]]) -> float:
    """
    Map a label (e.g. "PASS") to its numeric score from the config.
    If label not found, default to 0.0.
    """
    for choice in choice_scores:
        if (choice.get("label") or "").strip().upper() == label.strip().upper():
            return float(choice.get("score", 0.0))
    return 0.0


def _parse_threshold(value: Any, scorer_name: str) -> float:
    """A scorer's defaultThreshold as a float, defaulting to 0.5.

    A missing (None) threshold coalesces to 0.5 — the default the scorer UI,
    the auto-provisioned judge scorer, and run_evaluation all use — so a judge's
    explicit FAIL is never reported as passed (issue #4783).
    Numeric strings are accepted. Any other invalid value falls back to 0.5 with a
    warning, so the row is still judged instead of failing as a judge-model error.
    """
    if value is None:
        return 0.5
    if isinstance(value, (int, float, str)) and not isinstance(value, bool):
        try:
            number = float(value)
            if math.isfinite(number):  # rejects NaN and infinity
                return number
        except (ValueError, OverflowError):
            pass
    print(f"⚠️  Scorer {str(scorer_name)[:80]} has an invalid threshold {repr(value)[:80]}; using 0.5")
    return 0.5



# The UI's modelParams are camelCase; judgeModel.params and the runner use snake_case
_PARAM_ALIASES = {"maxTokens": "max_tokens", "topP": "top_p"}


def _judge_params(*sources: Any) -> Dict[str, Any]:
    """Judge sampling params from each source in turn, later ones winning."""
    params: Dict[str, Any] = {}
    for source in sources:
        if isinstance(source, dict):
            for key, value in source.items():
                if value is not None:
                    params[_PARAM_ALIASES.get(key, key)] = value
    return params

async def run_custom_scorer(
    scorer_config: Dict[str, Any],
    input_text: str,
    output_text: str,
    expected_text: str = "",
    metadata: Optional[Dict[str, Any]] = None,
    key_resolver: Optional[Callable[[str], Awaitable[Optional[str]]]] = None,
) -> ScorerResult:
    """
    Execute a custom LLM judge scorer.
    
    Args:
        scorer_config: Scorer configuration from database, including:
            - id, name, metricKey
            - config.judgeModel: model config object with name/params/provider
            - config.messages: list of message templates
            - config.choiceScores: list of {label, score} mappings
            - defaultThreshold: pass/fail threshold
        input_text: The input/prompt given to the model
        output_text: The model's actual output to evaluate
        expected_text: Optional expected/reference output
        metadata: Optional additional context
        key_resolver: For callers in the server process: returns the org's saved key for a
            provider. When given, the server environment is never read for a key.
        
    Returns:
        ScorerResult with label, score, and pass/fail status
    """
    if OpenAI is None:
        raise RuntimeError("OpenAI package not installed")
    
    scorer_id = scorer_config.get("id", "unknown")
    scorer_name = scorer_config.get("name", "Custom Scorer")
    config = scorer_config.get("config", {})

    # Normalize judge-model shape. Scorers may be persisted in any of three shapes
    # depending on which write path created them:
    #   1. Nested (Scorers page):
    #        config = {"provider": ..., "judgeModel": {"name", "provider", ...}, ...}
    #   2. Legacy string (very old records):
    #        config = {"judgeModel": "<model name>"}
    #   3. Flat (older useModelPreferences.savePreferences output — see PR fix):
    #        config = {"provider": ..., "model": ..., ...}  # no judgeModel key
    # We merge them into one canonical nested dict, with nested values taking
    # precedence over flat ones, so downstream code only has to deal with shape #1.
    raw_judge_model = config.get("judgeModel")
    if isinstance(raw_judge_model, dict):
        judge_model_config: Dict[str, Any] = {
            "name": raw_judge_model.get("name") or config.get("model"),
            "provider": raw_judge_model.get("provider") or config.get("provider"),
            # The UI saved only top_p under judgeModel.params; temperature and max
            # tokens live in modelParams, so merge both (nested wins)
            "params": _judge_params(config.get("modelParams"), raw_judge_model.get("params")),
            "endpointUrl": raw_judge_model.get("endpointUrl") or config.get("endpointUrl"),
            "apiKey": raw_judge_model.get("apiKey") or config.get("apiKey"),
        }
    elif isinstance(raw_judge_model, str):
        judge_model_config = {
            "name": raw_judge_model,
            "provider": config.get("provider"),
            "params": _judge_params(config.get("modelParams")),
            "endpointUrl": config.get("endpointUrl"),
            "apiKey": config.get("apiKey"),
        }
    else:
        judge_model_config = {
            "name": config.get("model"),
            "provider": config.get("provider"),
            "params": _judge_params(config.get("modelParams")),
            "endpointUrl": config.get("endpointUrl"),
            "apiKey": config.get("apiKey"),
        }

    model_name = judge_model_config.get("name")
    model_params = judge_model_config.get("params") or {}

    if not model_name:
        raise ValueError(
            f"Scorer {scorer_name} has no judge model configured "
            "(checked config.judgeModel.name, config.judgeModel (str), and config.model)"
        )

    # Get the provider from config (user explicitly selects provider + model)
    provider, endpoint_url, config_api_key = get_provider_from_config(judge_model_config)
    print(f"   🔍 Using provider: {provider} for model: {model_name}")
    
    # Get temperature, max_tokens and top_p from params, with defaults
    temperature = model_params.get("temperature", 0.0)
    max_tokens = model_params.get("max_tokens", 256)
    top_p = model_params.get("top_p")
    
    messages_templates = config.get("messages", [])
    choice_scores = config.get("choiceScores", [])
    threshold = _parse_threshold(scorer_config.get("defaultThreshold", 0.5), scorer_name)
    # The pass line stored with every result. A scorer with no configured threshold
    # is judged against the same 0.5 default used everywhere else.
    pass_line = threshold
    
    if not messages_templates:
        raise ValueError(f"Scorer {scorer_name} has no message templates configured")

    has_output_placeholder = any(
        "{{output}}" in (msg.get("content") or msg.get("template", ""))
        for msg in messages_templates
    )
    if not has_output_placeholder:
        print(
            f"⚠️  Warning: Scorer '{scorer_name}' has no {{{{output}}}} placeholder in its "
            f"messages. The model response will not be sent to the judge LLM."
        )

    # Render message templates with actual values
    values = {
        "input": input_text,
        "output": output_text,
        "expected": expected_text,
        **(metadata or {}),
    }
    
    rendered_messages = render_messages(messages_templates, values)
    
    # Get the appropriate client for this provider
    try:
        if key_resolver is not None and not config_api_key and provider not in SELF_HOSTED_PROVIDERS:
            config_api_key = await key_resolver(provider)
        client, api_key = get_provider_client(
            provider, endpoint_url=endpoint_url, api_key=config_api_key, env_fallback=key_resolver is None
        )
        print(f"   ✅ Judge provider ready: {provider}")
    except RuntimeError as e:
        # Stored in the experiment's results, shown to the organization.
        init_error = f"Failed to initialize model: {redact_secrets(str(e))}"
        return ScorerResult(
            scorer_id=scorer_id,
            scorer_name=scorer_name,
            label="ERROR",
            score=0.0,
            raw_response=init_error,
            passed=False,
            threshold=pass_line,
            error=init_error,
        )
    
    try:
        from utils.gateway_litellm_client import gateway_completion_sync, to_litellm_model, top_p_to_send

        # Inside the try: malformed choice scores give an error result
        rendered_messages = with_verdict_format(rendered_messages, messages_templates, choice_scores)

        if provider not in SELF_HOSTED_PROVIDERS:
            litellm_model = to_litellm_model(provider, model_name)
            completion = gateway_completion_sync(
                litellm_model,
                rendered_messages,
                api_key,
                max_tokens=max_tokens,
                temperature=temperature,
                top_p=top_p,
            )
            raw_response = completion.text.strip()
            # Same token attributes as the OpenAI SDK's usage object, plus LiteLLM's cost
            usage = completion
        else:
            response = client.chat.completions.create(
                model=model_name,
                messages=rendered_messages,
                temperature=temperature,
                max_tokens=max_tokens,
                **({"top_p": top_p} if top_p_to_send(top_p) is not None else {}),
            )

            raw_response = response.choices[0].message.content.strip()
            usage = response.usage

        json_label, extracted_reason = read_json_verdict(raw_response, choice_scores)

        # Extract label and map to score
        label = json_label if json_label else extract_label(raw_response, choice_scores)
        score = label_to_score(label, choice_scores)
        passed = score >= threshold

        return ScorerResult(
            scorer_id=scorer_id,
            scorer_name=scorer_name,
            label=label,
            score=score,
            raw_response=raw_response,
            passed=passed,
            threshold=pass_line,
            reason=extracted_reason,
            prompt_tokens=getattr(usage, "prompt_tokens", None),
            completion_tokens=getattr(usage, "completion_tokens", None),
            total_tokens=getattr(usage, "total_tokens", None),
            cost_usd=getattr(usage, "cost_usd", None),
        )

    except Exception as e:
        # Return a failed result on error
        call_error = f"Error calling judge model ({provider}): {redact_secrets(str(e))}"
        return ScorerResult(
            scorer_id=scorer_id,
            scorer_name=scorer_name,
            label="ERROR",
            score=0.0,
            raw_response=call_error,
            passed=False,
            threshold=pass_line,
            error=call_error,
        )


async def run_custom_scorers_batch(
    scorer_configs: List[Dict[str, Any]],
    input_text: str,
    output_text: str,
    expected_text: str = "",
    metadata: Optional[Dict[str, Any]] = None,
) -> List[ScorerResult]:
    """
    Run multiple custom scorers on a single input/output pair.
    
    Args:
        scorer_configs: List of scorer configurations from database
        input_text: The input/prompt given to the model
        output_text: The model's actual output to evaluate
        expected_text: Optional expected/reference output
        metadata: Optional additional context
        
    Returns:
        List of ScorerResult for each scorer
    """
    results = []
    for config in scorer_configs:
        result = await run_custom_scorer(
            scorer_config=config,
            input_text=input_text,
            output_text=output_text,
            expected_text=expected_text,
            metadata=metadata,
        )
        results.append(result)
    return results

