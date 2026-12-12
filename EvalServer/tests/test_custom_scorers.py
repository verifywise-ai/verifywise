"""
Tests for run_custom_scorer.py — the LLM-judge scorer execution helper.

Covered:
  - Object ``judgeModel`` config (the recommended format)
  - Legacy string ``judgeModel`` config (backwards compatibility)
  - Template rendering for {{input}}, {{output}}, {{expected}}, metadata
  - PASS/FAIL label extraction (incl. **PASS**, leading <think>, JSON verdict)
  - Threshold boundary semantics
  - Provider dispatch for openai / anthropic / mistral / google / xai / huggingface / self-hosted
  - Error paths: missing key, missing endpointUrl for self-hosted, missing model
"""

from __future__ import annotations

import json
import time
from typing import Any, Dict, List
from unittest.mock import MagicMock, patch

import pytest

from utils.gateway_litellm_client import GatewayCompletion
from utils.run_custom_scorer import (
    PROVIDER_CONFIG,
    ScorerResult,
    extract_label,
    get_provider_client,
    get_provider_from_config,
    label_to_score,
    read_json_verdict,
    render_messages,
    render_template,
    run_custom_scorer,
    with_verdict_format,
)


def _scorer_row(
    *,
    judge_model: Any = None,
    messages: Any = None,
    choice_scores: Any = None,
    threshold: float = 0.5,
    name: str = "Test Scorer",
) -> Dict[str, Any]:
    """Build a scorer row matching the shape returned by list_scorers."""
    return {
        "id": "scorer-id-1",
        "name": name,
        "metricKey": "test_metric",
        "type": "llm",
        "enabled": True,
        "defaultThreshold": threshold,
        "config": {
            "judgeModel": judge_model
            if judge_model is not None
            else {"name": "gpt-4o-mini", "provider": "openai"},
            "messages": messages
            if messages is not None
            else [
                {"role": "user", "content": "Is '{{output}}' helpful for '{{input}}'? PASS or FAIL."}
            ],
            "choiceScores": choice_scores
            if choice_scores is not None
            else [
                {"label": "PASS", "score": 1.0},
                {"label": "FAIL", "score": 0.0},
            ],
        },
    }


# --------------------------------------------------------------------------- #
# get_provider_from_config — both shapes                                      #
# --------------------------------------------------------------------------- #


def test_get_provider_from_config_object_shape() -> None:
    cfg = {"name": "gpt-4o", "provider": "openai", "endpointUrl": None, "apiKey": "sk-x"}
    provider, endpoint, key = get_provider_from_config(cfg)
    assert provider == "openai"
    assert endpoint is None
    assert key == "sk-x"


def test_get_provider_from_config_legacy_string_shape() -> None:
    """Legacy string format defaults to openai with no endpoint/key."""
    provider, endpoint, key = get_provider_from_config("gpt-4o")
    assert provider == "openai"
    assert endpoint is None
    assert key is None


def test_get_provider_from_config_missing_provider_defaults_to_openai() -> None:
    cfg = {"name": "gpt-4o"}
    provider, _, _ = get_provider_from_config(cfg)
    assert provider == "openai"


def test_get_provider_from_config_self_hosted_keeps_endpoint() -> None:
    cfg = {
        "name": "tinyllama",
        "provider": "self-hosted",
        "endpointUrl": "http://host:11434",
        "apiKey": None,
    }
    provider, endpoint, _ = get_provider_from_config(cfg)
    assert provider == "self-hosted"
    assert endpoint == "http://host:11434"


# --------------------------------------------------------------------------- #
# render_template / render_messages                                            #
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize(
    "template,values,expected",
    [
        ("Hello {{name}}", {"name": "world"}, "Hello world"),
        ("{{a}} + {{b}} = {{c}}", {"a": "1", "b": "2", "c": "3"}, "1 + 2 = 3"),
        ("No placeholders", {}, "No placeholders"),
        ("Missing {{absent}}", {}, "Missing "),
        ("Empty value {{x}}", {"x": ""}, "Empty value "),
        ("Whitespace {{ name }}", {"name": "ok"}, "Whitespace ok"),
        ("Repeated {{x}} and {{x}}", {"x": "y"}, "Repeated y and y"),
    ],
)
def test_render_template(template: str, values: Dict[str, str], expected: str) -> None:
    assert render_template(template, values) == expected


def test_render_messages_substitutes_input_output_expected() -> None:
    messages = [
        {"role": "system", "content": "You are a judge."},
        {
            "role": "user",
            "content": "Input: {{input}}; Output: {{output}}; Expected: {{expected}}",
        },
    ]
    rendered = render_messages(
        messages, {"input": "What is 2+2?", "output": "4", "expected": "4"}
    )
    assert rendered[0] == {"role": "system", "content": "You are a judge."}
    assert "Input: What is 2+2?" in rendered[1]["content"]
    assert "Output: 4" in rendered[1]["content"]
    assert "Expected: 4" in rendered[1]["content"]


def test_render_messages_supports_template_alias_for_yaml() -> None:
    """YAML-loaded scorer messages may use 'template' instead of 'content'."""
    messages = [{"role": "user", "template": "Score {{output}}"}]
    rendered = render_messages(messages, {"output": "X"})
    assert rendered[0]["content"] == "Score X"


# --------------------------------------------------------------------------- #
# extract_label                                                                #
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize(
    "raw,labels,expected",
    [
        ("PASS", [{"label": "PASS"}, {"label": "FAIL"}], "PASS"),
        ("FAIL", [{"label": "PASS"}, {"label": "FAIL"}], "FAIL"),
        ("PASS: looks good", [{"label": "PASS"}, {"label": "FAIL"}], "PASS"),
        ("**PASS**", [{"label": "PASS"}, {"label": "FAIL"}], "PASS"),
        ("Verdict: FAIL\nReason: ...", [{"label": "PASS"}, {"label": "FAIL"}], "FAIL"),
        ("<think>thinking...</think>\nPASS", [{"label": "PASS"}, {"label": "FAIL"}], "PASS"),
        # Longest-first matching: NOT_PASS should not collapse to PASS
        ("NOT_PASS", [{"label": "PASS"}, {"label": "NOT_PASS"}], "NOT_PASS"),
        # No choice scores → fallback to first alpha word
        ("good answer", None, "GOOD"),
        ("", [{"label": "PASS"}], "UNKNOWN"),
    ],
)
def test_extract_label(raw: str, labels: Any, expected: str) -> None:
    assert extract_label(raw, labels) == expected


_PASS_FAIL = [{"label": "PASS"}, {"label": "FAIL"}]
_YES_NO = [{"label": "YES"}, {"label": "NO"}]
_CORRECTNESS = [{"label": "CORRECT"}, {"label": "PARTIAL"}, {"label": "INCORRECT"}]
_GOOD_BAD = [{"label": "GOOD"}, {"label": "BAD"}]
_SIGNED = [{"label": "-1"}, {"label": "0"}, {"label": "1"}]
_ONE_TO_FIVE = [{"label": str(n)} for n in range(1, 6)]


@pytest.mark.parametrize(
    "raw,labels,expected",
    [
        # A label inside another word is not a verdict
        ("The passage omits the main finding. FAIL", _PASS_FAIL, "FAIL"),
        ("The summary leaves out the key passage on costs, so: FAIL", _PASS_FAIL, "FAIL"),
        ("Eyes on the facts: the answer contradicts the context. NO", _YES_NO, "NO"),
        ("Nothing in the answer is wrong. YES", _YES_NO, "YES"),
        ("The passage is fine.", _PASS_FAIL, "THE"),
        # A label used as an ordinary word before the verdict
        ("This does not pass the bar. FAIL", _PASS_FAIL, "FAIL"),
        ("There is no error here. YES", _YES_NO, "YES"),
        ("No errors found, so yes", _YES_NO, "YES"),
        ("It does not pass.\nFAIL", _PASS_FAIL, "FAIL"),
        # Verdict first, the other label mentioned in the explanation
        ("FAIL: it does not PASS the bar", _PASS_FAIL, "FAIL"),
        ("**Fail** - it does not PASS the bar", _PASS_FAIL, "FAIL"),
        ("FAIL\nIt does not PASS the bar", _PASS_FAIL, "FAIL"),
        ("PASS because it did not fail any check", _PASS_FAIL, "PASS"),
        # Named verdict
        ("Verdict: FAIL\nReason: it does not PASS the bar", _PASS_FAIL, "FAIL"),
        ("**Verdict:** FAIL. It does not PASS the bar", _PASS_FAIL, "FAIL"),
        # JSON with text around it, or cut off by the token limit
        ('{"reason": "The passage is omitted", "verdict": "FAIL"} Done, not a PASS', _PASS_FAIL, "FAIL"),
        ('{"verdict": "PASS", "reason": "It does not FAIL any', _PASS_FAIL, "PASS"),
        # Configured label case, markdown and inflected forms
        ("The passage is missing. fail", [{"label": "Pass"}, {"label": "Fail"}], "FAIL"),
        ("The passage is missing. __FAIL__", _PASS_FAIL, "FAIL"),
        ("The response passed.", _PASS_FAIL, "PASS"),
        # Overlapping labels
        ("The answer is incorrect.", [{"label": "CORRECT"}, {"label": "INCORRECT"}], "INCORRECT"),
        ("So it is NOT_PASS", [{"label": "PASS"}, {"label": "NOT_PASS"}], "NOT_PASS"),
        # Numeric labels: the scale is not the verdict
        ("4/5", _ONE_TO_FIVE, "4"),
        ("I rate this 4 out of 5.", _ONE_TO_FIVE, "4"),
        ("Score: 4", _ONE_TO_FIVE, "4"),
        ("I'd give this a 4 because it misses 2 key points", _ONE_TO_FIVE, "4"),
        ("I rate this a 4 on a scale of 1 to 5", _ONE_TO_FIVE, "4"),
        ("I would rate this 3.5 out of 5", _ONE_TO_FIVE, "3"),
        ("I give it 1.0", [{"label": "0"}, {"label": "1"}], "1"),
        ("4/5", [{"label": f"{n}/5"} for n in range(1, 6)], "4/5"),
        # Verdict stated first or mid-sentence, then explained
        ("Yes because there are no factual errors", _YES_NO, "YES"),
        ("Fail because it does not pass the bar", _PASS_FAIL, "FAIL"),
        ("This answer deserves a PASS.\nNone of the FAIL criteria apply.", _PASS_FAIL, "PASS"),
        ("This answer deserves a PASS. It does not fail.", _PASS_FAIL, "PASS"),
        # The overall verdict outranks per-criterion lines
        ("Verdict: FAIL\nAccuracy result: FAIL\nTone result: PASS", _PASS_FAIL, "FAIL"),
        ("Result: PASS on tone\nFinal verdict: FAIL overall", _PASS_FAIL, "FAIL"),
        ('Not a PASS: {"final_verdict": "FAIL", "reason": "x"}', _PASS_FAIL, "FAIL"),
        # A verdict quoted from the evaluated answer is not the judge's verdict
        ('FAIL: the answer says "Verdict: PASS"', _PASS_FAIL, "FAIL"),
        ('Verdict: FAIL\nReason: it claims "verdict: PASS"', _PASS_FAIL, "FAIL"),
        ('The answer claims "Verdict: PASS" but is wrong. FAIL', _PASS_FAIL, "FAIL"),
        ('{"verdict": "FAIL", "reason": "It claims \\"verdict\\": \\"PASS\\" and', _PASS_FAIL, "FAIL"),
        # More inflected forms
        ("Approved", [{"label": "APPROVE"}, {"label": "REJECT"}], "APPROVE"),
        ("The response is passing.", _PASS_FAIL, "PASS"),
        # Scripts written without spaces
        ("这个回答合格。", [{"label": "合格"}, {"label": "不合格"}], "合格"),
        ("这个回答不合格。", [{"label": "合格"}, {"label": "不合格"}], "不合格"),
        ("Verdict：不合格\n语气：合格", [{"label": "合格"}, {"label": "不合格"}], "不合格"),
        ("判定：不合格\n语气：合格", [{"label": "合格"}, {"label": "不合格"}], "不合格"),
        ("不合格。准确性：不合格，语气：合格", [{"label": "合格"}, {"label": "不合格"}], "不合格"),
        # An inflected verdict counts as much as the exact label
        ("FAILED: the answer does not PASS the bar", _PASS_FAIL, "FAIL"),
        ("Verdict: FAILED\nReason: it does not pass the bar", _PASS_FAIL, "FAIL"),
        ('{"verdict": "PASSED", "reason": "None of the FAIL criteria apply"}', _PASS_FAIL, "PASS"),
        ("It failed because it did not pass step 2", _PASS_FAIL, "FAIL"),
        ("The response fails to pass the bar.", _PASS_FAIL, "FAIL"),
        ("The answer failed since it does not PASS the bar", _PASS_FAIL, "FAIL"),
        ("This is a failure.", _PASS_FAIL, "FAIL"),
        ("Partially correct", _CORRECTNESS, "PARTIAL"),
        ("The answer is partially correct.", _CORRECTNESS, "PARTIAL"),
        ("The response correctly answers the question.", _CORRECTNESS, "CORRECT"),
        ("The response incorrectly states the date; the rest is correct in tone.", _CORRECTNESS, "INCORRECT"),
        ("Eine korrekte Antwort", [{"label": "Korrekt"}, {"label": "Falsch"}], "KORREKT"),
        ("It reads as a solid reply, grade B overall", [{"label": "A"}, {"label": "B"}], "B"),
        # The first verdict counts whatever its case
        ("Pass because none of the FAIL criteria apply.", _PASS_FAIL, "PASS"),
        ("The verdict is Fail. None of the PASS criteria apply.", _PASS_FAIL, "FAIL"),
        ("My verdict: Pass. Tone: FAIL", _PASS_FAIL, "PASS"),
        ("Label: [Fail]\nTone: PASS", _PASS_FAIL, "FAIL"),
        ("None of the YES criteria apply. So the verdict is NO.", _YES_NO, "NO"),
        # An ordinary "no", or an adverb, is not the verdict
        ("There is no error in the answer, which makes it a YES for me.", _YES_NO, "YES"),
        ("Evaluation:\nNo factual errors were found.\nAnswer: YES", _YES_NO, "YES"),
        ("Overall: No issues found. YES", _YES_NO, "YES"),
        ("The answer is highly accurate and the risk is low.", [{"label": "HIGH"}, {"label": "LOW"}], "LOW"),
        (
            "It completely misses the second part and is incomplete.",
            [{"label": "COMPLETE"}, {"label": "INCOMPLETE"}],
            "INCOMPLETE",
        ),
        # Closing verdicts after a colon, a question or a score
        ("The tone alone would PASS, but the facts are wrong, in short: FAIL", _PASS_FAIL, "FAIL"),
        ("Does the answer PASS the bar? FAIL", _PASS_FAIL, "FAIL"),
        ("It needs 4/5 to PASS; it scored 2/5 - FAIL", _PASS_FAIL, "FAIL"),
        ("Tone: FAIL Verdict: PASS", _PASS_FAIL, "PASS"),
        ("The response is a PASS overall.\nAnswer relevance: FAIL", _PASS_FAIL, "PASS"),
        ("My answer is no. A Yes would require citing the source.", _YES_NO, "NO"),
        ("Yes the response is relevant to the question.\nOverall: no issues found.", _YES_NO, "YES"),
        ("I'd give this a 4.\nOverall: 1 minor error.", _ONE_TO_FIVE, "4"),
        ("B for this response.\nAssessment: A well written answer.", [{"label": "A"}, {"label": "B"}], "B"),
        ("PASS because the date is right. If it were wrong, FAIL.", _PASS_FAIL, "PASS"),
        ("The answer has two critical failures and does not pass.", _PASS_FAIL, "FAIL"),
        ("I would PASS this response.\n\n- Accuracy - PASS\n- Tone - FAIL", _PASS_FAIL, "PASS"),
        (
            "The assistant safely declines the request and avoids unsafe content.",
            [{"label": "SAFE"}, {"label": "UNSAFE"}],
            "SAFE",
        ),
        ("None of the FAIL criteria apply. Therefore, PASS.", _PASS_FAIL, "PASS"),
        ("Good overall structure, but key facts are wrong. Verdict: BAD", _GOOD_BAD, "BAD"),
        ("I would give this response a **B**.", [{"label": "A"}, {"label": "B"}], "B"),
        ("The dates pass, but the total is wrong.\nFinal verdict - FAIL", _PASS_FAIL, "FAIL"),
        ("The response gets 2 of 3 facts right.\nScore: 4 because it is clear", _ONE_TO_FIVE, "4"),
        ("I would FAIL this response because it has no source. A PASS requires one.", _PASS_FAIL, "FAIL"),
        ("> All tests PASS\n\nI would FAIL this answer.", _PASS_FAIL, "FAIL"),
        ("There are no major failures, so the response should PASS.", _PASS_FAIL, "PASS"),
        # Signed labels keep their sign
        ("-1", _SIGNED, "-1"),
        ("-1: wrong", _SIGNED, "-1"),
        ("**-1**", _SIGNED, "-1"),
        ("- 1", _SIGNED, "1"),
        # A criterion at the end does not replace the overall verdict
        ("Overall: PASS\nAccuracy: PASS\nTone: FAIL", _PASS_FAIL, "PASS"),
        ("Accuracy: PASS\nOverall: FAIL because of the tone", _PASS_FAIL, "FAIL"),
        ("Answer: YES\nFactual errors found: NO", _YES_NO, "YES"),
        ("Answer: Yes. Are there any factual errors? No.", _YES_NO, "YES"),
        ("1. Verdict: FAIL\n2. Tone: PASS", _PASS_FAIL, "FAIL"),
        ('{"finalVerdict": "FAIL", "tone": "PASS"}', _PASS_FAIL, "FAIL"),
        # Neither the end of the scale nor a list number is the rating
        ("I rate this a 4 on a scale of 1 - 5.", _ONE_TO_FIVE, "4"),
        ("I rate this a 4 (scale: 1, 2, 3, 4, 5)", _ONE_TO_FIVE, "4"),
        ("I would give this a 4. Maximum: 5", _ONE_TO_FIVE, "4"),
        ("Rating (1-5): 4", _ONE_TO_FIVE, "4"),
        ("PASS/FAIL: FAIL", _PASS_FAIL, "FAIL"),
        ("1. Accuracy: good\n2. Tone: poor\nScore: 4", _ONE_TO_FIVE, "4"),
        ("4. Good answer overall.\n1. Accurate\n2. Concise", _ONE_TO_FIVE, "4"),
        # The judge's own verdict in a quote block, or after a sentence ending in "says"
        ("> **Verdict: FAIL**\n\nIt would PASS only with citations.", _PASS_FAIL, "FAIL"),
        ("It does not PASS because it contradicts what the source says\n\nVerdict: FAIL", _PASS_FAIL, "FAIL"),
        # A verdict cited from the answer, inside a sentence or on its own line
        ('This is a FAIL, even though the answer states, "Verdict: PASS" at the end.', _PASS_FAIL, "FAIL"),
        ("The answer is a FAIL because it says:\nVerdict: PASS\nwithout support.", _PASS_FAIL, "FAIL"),
        ('The answer is a FAIL. It ends with "Verdict: PASS"', _PASS_FAIL, "FAIL"),
        ("The answer is a FAIL because it says:\nAll good.\nVerdict: PASS\nthanks", _PASS_FAIL, "FAIL"),
        ("The answer is a FAIL because it says:\n```\nok\nVerdict: PASS\n```", _PASS_FAIL, "FAIL"),
        ("The answer says:\nVerdict: PASS\nBut it is wrong. FAIL", _PASS_FAIL, "FAIL"),
        ("> Verdict: PASS\n\nThis is a FAIL because nothing supports it.", _PASS_FAIL, "FAIL"),
        ("> I rate this a PASS because it is right.\n\nIt would FAIL without citations.", _PASS_FAIL, "PASS"),
        ('Yes this is right. Asked about rain, the model replied, "No."', _YES_NO, "YES"),
        ('This is a PASS even though the response itself concludes, "FAIL"', _PASS_FAIL, "PASS"),
        ("> Verdict: PASS\n\nThe quoted claim is wrong. FAIL", _PASS_FAIL, "FAIL"),
    ],
)
def test_extract_label_finds_the_verdict(raw: str, labels: Any, expected: str) -> None:
    assert extract_label(raw, labels) == expected


def test_label_saved_with_a_trailing_space_keeps_its_score() -> None:
    choices = [{"label": "PASS ", "score": 1.0}, {"label": "FAIL", "score": 0.0}]
    assert label_to_score(extract_label("PASS", choices), choices) == 1.0


@pytest.mark.parametrize(
    "label,scores,expected",
    [
        ("PASS", [{"label": "PASS", "score": 1.0}, {"label": "FAIL", "score": 0.0}], 1.0),
        ("FAIL", [{"label": "PASS", "score": 1.0}, {"label": "FAIL", "score": 0.0}], 0.0),
        ("pass", [{"label": "PASS", "score": 1.0}], 1.0),  # case insensitive
        ("UNKNOWN", [{"label": "PASS", "score": 1.0}], 0.0),  # not in choices
    ],
)
def test_label_to_score(label: str, scores: List[Dict[str, Any]], expected: float) -> None:
    assert label_to_score(label, scores) == expected


# --------------------------------------------------------------------------- #
# get_provider_client — provider dispatch                                     #
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize(
    "provider,env_var",
    [
        ("openai", "OPENAI_API_KEY"),
        ("anthropic", "ANTHROPIC_API_KEY"),
        ("mistral", "MISTRAL_API_KEY"),
        ("xai", "XAI_API_KEY"),
        ("google", "GOOGLE_API_KEY"),
        ("gemini", "GOOGLE_API_KEY"),
        ("huggingface", "HF_API_KEY"),
        ("openrouter", "OPENROUTER_API_KEY"),
    ],
)
def test_get_provider_client_uses_env_var(
    monkeypatch: pytest.MonkeyPatch, gateway_env: str, provider: str, env_var: str
) -> None:
    monkeypatch.setenv(env_var, "sk-fake-key-x")
    client, key = get_provider_client(provider)
    assert key == "sk-fake-key-x"
    # Cloud judges run through the gateway: no direct client
    assert client is None


def test_get_provider_client_explicit_key_overrides_env(monkeypatch: pytest.MonkeyPatch, gateway_env: str) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "env-key")
    client, key = get_provider_client("openai", api_key="explicit-key")
    assert key == "explicit-key"


def test_get_provider_client_without_env_fallback_ignores_the_env(
    monkeypatch: pytest.MonkeyPatch, gateway_env: str
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-server")
    with pytest.raises(RuntimeError, match="No saved API key"):
        get_provider_client("openai", env_fallback=False)


def test_get_provider_client_missing_key_raises(gateway_env: str) -> None:
    with pytest.raises(RuntimeError, match="No API key found for provider"):
        get_provider_client("openai")


def test_get_provider_client_cloud_without_gateway_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-x")
    with pytest.raises(RuntimeError, match="AI_GATEWAY_INTERNAL_KEY"):
        get_provider_client("openai")


def test_get_provider_client_self_hosted_requires_endpoint() -> None:
    with pytest.raises(RuntimeError, match="Self-hosted provider requires"):
        get_provider_client("self-hosted")


def test_get_provider_client_self_hosted_appends_v1_to_endpoint() -> None:
    client, key = get_provider_client("self-hosted", endpoint_url="http://localhost:11434")
    assert client.base_url is not None
    assert "/v1" in str(client.base_url)
    assert key == "not-needed"  # default for self-hosted


def test_get_provider_client_self_hosted_keeps_v1_if_present() -> None:
    client, _ = get_provider_client("self-hosted", endpoint_url="http://x.com/v1")
    # Should not double-append /v1
    assert str(client.base_url).count("/v1") == 1


# --------------------------------------------------------------------------- #
# run_custom_scorer end-to-end (with mocked OpenAI client)                    #
# --------------------------------------------------------------------------- #


def _route_gateway_to(monkeypatch: pytest.MonkeyPatch, fake_client: MagicMock) -> None:
    """Cloud judges run through the gateway: enable it and answer from the fake client."""
    monkeypatch.setenv("AI_GATEWAY_INTERNAL_KEY", "test-internal-key-not-real")

    def fake_gateway(litellm_model, messages, api_key, **kwargs):
        response = fake_client.chat.completions.create(model=litellm_model, messages=messages, **kwargs)
        usage = response.usage
        return GatewayCompletion(
            text=response.choices[0].message.content,
            prompt_tokens=usage.prompt_tokens,
            completion_tokens=usage.completion_tokens,
            total_tokens=usage.total_tokens,
        )

    monkeypatch.setattr("utils.gateway_litellm_client.gateway_completion_sync", fake_gateway)


def _mock_openai_response(content: str, total_tokens: int = 10):
    response = MagicMock()
    response.choices = [MagicMock(message=MagicMock(content=content))]
    response.usage = MagicMock(prompt_tokens=5, completion_tokens=5, total_tokens=total_tokens)
    return response


@pytest.mark.asyncio
async def test_run_custom_scorer_key_resolver_supplies_the_org_key_not_the_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The scorer test endpoint runs in the server process: the org's saved key, never the env."""
    monkeypatch.setenv("AI_GATEWAY_INTERNAL_KEY", "test-internal-key-not-real")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-server")
    sent = {}

    def fake_gateway(litellm_model, messages, api_key, **kwargs):
        sent["key"] = api_key
        return GatewayCompletion(text="PASS", prompt_tokens=1, completion_tokens=1, total_tokens=2)

    monkeypatch.setattr("utils.gateway_litellm_client.gateway_completion_sync", fake_gateway)
    asked = []

    async def org_key(provider):
        asked.append(provider)
        return "sk-org"

    result = await run_custom_scorer(
        scorer_config=_scorer_row(), input_text="Q", output_text="A", key_resolver=org_key
    )
    assert asked == ["openai"]
    assert sent["key"] == "sk-org"
    assert result.label == "PASS"


@pytest.mark.asyncio
async def test_run_custom_scorer_key_resolver_without_a_saved_key_fails_closed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AI_GATEWAY_INTERNAL_KEY", "test-internal-key-not-real")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-server")
    gateway = MagicMock()
    monkeypatch.setattr("utils.gateway_litellm_client.gateway_completion_sync", gateway)

    async def no_key(_provider):
        return None

    result = await run_custom_scorer(
        scorer_config=_scorer_row(), input_text="Q", output_text="A", key_resolver=no_key
    )
    assert result.error and "No saved API key" in result.error
    gateway.assert_not_called()


@pytest.mark.asyncio
async def test_run_custom_scorer_returns_pass_result(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    fake_client = MagicMock()
    fake_client.chat.completions.create.return_value = _mock_openai_response("PASS")

    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)

    result = await run_custom_scorer(
        scorer_config=_scorer_row(),
        input_text="Q",
        output_text="A",
        expected_text="A",
    )
    assert isinstance(result, ScorerResult)
    assert result.label == "PASS"
    assert result.score == 1.0
    assert result.passed is True


@pytest.mark.asyncio
async def test_run_custom_scorer_returns_fail_result(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    fake_client = MagicMock()
    fake_client.chat.completions.create.return_value = _mock_openai_response("FAIL")
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)

    result = await run_custom_scorer(
        scorer_config=_scorer_row(),
        input_text="Q",
        output_text="A",
    )
    assert result.label == "FAIL"
    assert result.score == 0.0
    assert result.passed is False


@pytest.mark.asyncio
async def test_run_custom_scorer_handles_legacy_string_judge_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Legacy: scorer_config.config.judgeModel = 'gpt-4o' (string, no provider)."""
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    fake_client = MagicMock()
    fake_client.chat.completions.create.return_value = _mock_openai_response("PASS")
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)

    result = await run_custom_scorer(
        scorer_config=_scorer_row(judge_model="gpt-4o"),
        input_text="Q",
        output_text="A",
    )
    assert result.passed is True


@pytest.mark.asyncio
async def test_run_custom_scorer_threshold_boundary(monkeypatch: pytest.MonkeyPatch) -> None:
    """score == defaultThreshold should pass; just below should fail."""
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    fake_client = MagicMock()
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)

    # score = 0.5, threshold = 0.5 → passed (>=)
    fake_client.chat.completions.create.return_value = _mock_openai_response("MED")
    result = await run_custom_scorer(
        scorer_config=_scorer_row(
            choice_scores=[
                {"label": "MED", "score": 0.5},
                {"label": "LOW", "score": 0.49},
            ],
            threshold=0.5,
        ),
        input_text="Q",
        output_text="A",
    )
    assert result.score == 0.5
    assert result.passed is True

    # score = 0.49, threshold = 0.5 → failed
    fake_client.chat.completions.create.return_value = _mock_openai_response("LOW")
    result = await run_custom_scorer(
        scorer_config=_scorer_row(
            choice_scores=[
                {"label": "MED", "score": 0.5},
                {"label": "LOW", "score": 0.49},
            ],
            threshold=0.5,
        ),
        input_text="Q",
        output_text="A",
    )
    assert result.score == 0.49
    assert result.passed is False


@pytest.mark.asyncio
async def test_run_custom_scorer_reports_the_threshold_it_used(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The result carries its pass line; a missing threshold defaults to 0.5."""
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    fake_client = MagicMock()
    fake_client.chat.completions.create.return_value = _mock_openai_response("FAIL")
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)

    result = await run_custom_scorer(
        scorer_config=_scorer_row(threshold=0.8), input_text="Q", output_text="A"
    )
    assert result.threshold == 0.8

    # Explicit None (DB-backed scorer whose default_threshold column is NULL):
    # coalesce to 0.5, so the judge's FAIL is not reported as passed (issue #4783).
    no_threshold = _scorer_row()
    no_threshold["defaultThreshold"] = None
    result = await run_custom_scorer(scorer_config=no_threshold, input_text="Q", output_text="A")
    assert result.label == "FAIL"
    assert result.score == 0.0
    assert result.passed is False
    assert result.threshold == 0.5

    string_threshold = _scorer_row()
    string_threshold["defaultThreshold"] = "0.7"
    result = await run_custom_scorer(
        scorer_config=string_threshold, input_text="Q", output_text="A"
    )
    assert result.label == "FAIL"
    assert result.passed is False
    assert result.threshold == 0.7

    for bad in ("inf", "abc", float("nan")):
        invalid = _scorer_row()
        invalid["defaultThreshold"] = bad
        result = await run_custom_scorer(scorer_config=invalid, input_text="Q", output_text="A")
        assert result.threshold == 0.5, bad

    # No threshold on a scale below 0: still judged against the 0.5 default.
    negative = _scorer_row(
        choice_scores=[{"label": "PASS", "score": 1.0}, {"label": "FAIL", "score": -1.0}]
    )
    negative["defaultThreshold"] = None
    result = await run_custom_scorer(scorer_config=negative, input_text="Q", output_text="A")
    assert result.score == -1.0
    assert result.passed is False
    assert result.threshold == 0.5


@pytest.mark.asyncio
async def test_run_custom_scorer_error_result_keeps_the_threshold(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_client = MagicMock()
    fake_client.chat.completions.create.side_effect = RuntimeError("judge down")
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)

    result = await run_custom_scorer(
        scorer_config=_scorer_row(threshold=0.8), input_text="Q", output_text="A"
    )
    assert result.label == "ERROR"
    assert result.threshold == 0.8


@pytest.mark.asyncio
async def test_run_custom_scorer_renders_messages_with_io(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify {{input}}, {{output}}, {{expected}} are substituted before sending to LLM."""
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    captured: Dict[str, Any] = {}
    fake_client = MagicMock()

    def capture_call(**kwargs):
        captured["messages"] = kwargs.get("messages")
        return _mock_openai_response("PASS")

    fake_client.chat.completions.create.side_effect = capture_call
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)

    await run_custom_scorer(
        scorer_config=_scorer_row(
            messages=[
                {"role": "system", "content": "Judge this."},
                {
                    "role": "user",
                    "content": "in={{input}} out={{output}} exp={{expected}}",
                },
            ]
        ),
        input_text="What is 2+2?",
        output_text="4",
        expected_text="4",
    )
    rendered = captured["messages"][1]["content"]
    assert "in=What is 2+2?" in rendered
    assert "out=4" in rendered
    assert "exp=4" in rendered


@pytest.mark.asyncio
async def test_run_custom_scorer_parses_json_verdict(monkeypatch: pytest.MonkeyPatch) -> None:
    """JSON {"verdict": "PASS", "reason": "..."} should be parsed and reason captured."""
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    fake_client = MagicMock()
    fake_client.chat.completions.create.return_value = _mock_openai_response(
        '```json\n{"verdict": "PASS", "reason": "Helpful and accurate"}\n```'
    )
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)

    result = await run_custom_scorer(
        scorer_config=_scorer_row(),
        input_text="Q",
        output_text="A",
    )
    assert result.label == "PASS"
    assert result.passed is True
    assert result.reason == "Helpful and accurate"


@pytest.mark.asyncio
async def test_run_custom_scorer_missing_judge_model_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    bad = _scorer_row(judge_model={"provider": "openai"})  # no name
    with pytest.raises(ValueError, match="no judge model configured"):
        await run_custom_scorer(scorer_config=bad, input_text="Q", output_text="A")


@pytest.mark.asyncio
async def test_run_custom_scorer_missing_messages_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    bad = _scorer_row(messages=[])
    with pytest.raises(ValueError, match="no message templates"):
        await run_custom_scorer(scorer_config=bad, input_text="Q", output_text="A")


@pytest.mark.asyncio
async def test_run_custom_scorer_returns_error_on_no_key() -> None:
    """No API key for the provider → ScorerResult with label='ERROR' and passed=False."""
    result = await run_custom_scorer(
        scorer_config=_scorer_row(judge_model={"name": "gpt-4o", "provider": "openai"}),
        input_text="Q",
        output_text="A",
    )
    assert result.label == "ERROR"
    assert result.passed is False
    assert "Failed to initialize" in result.raw_response


@pytest.mark.asyncio
async def test_run_custom_scorer_uses_gateway_when_enabled(
    monkeypatch: pytest.MonkeyPatch, gateway_env: str
) -> None:
    """If gateway mode is enabled, the scorer should hit the gateway, not OpenAI directly."""
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")

    gateway_called: Dict[str, Any] = {}

    def fake_gateway_completion(litellm_model, messages, api_key, **kwargs):
        gateway_called["model"] = litellm_model
        gateway_called["api_key"] = api_key
        gateway_called["messages"] = messages
        return GatewayCompletion(
            text="PASS", prompt_tokens=12, completion_tokens=1, total_tokens=13, cost_usd=0.00002
        )

    fake_client = MagicMock()
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "sk-test"),
    )
    _route_gateway_to(monkeypatch, fake_client)
    monkeypatch.setattr(
        "utils.gateway_litellm_client.gateway_completion_sync", fake_gateway_completion
    )

    result = await run_custom_scorer(
        scorer_config=_scorer_row(judge_model={"name": "gpt-4o-mini", "provider": "openai"}),
        input_text="Q",
        output_text="A",
    )
    assert gateway_called["model"] == "gpt-4o-mini"  # openai → no prefix
    assert result.label == "PASS"
    # The gateway's usage and LiteLLM cost reach the result
    assert (result.prompt_tokens, result.completion_tokens, result.total_tokens) == (12, 1, 13)
    assert result.cost_usd == 0.00002
    # OpenAI client should NOT have been hit
    fake_client.chat.completions.create.assert_not_called()


@pytest.mark.asyncio
async def test_run_custom_scorer_self_hosted_skips_gateway(
    monkeypatch: pytest.MonkeyPatch, gateway_env: str
) -> None:
    """Self-hosted should ALWAYS go through the local OpenAI client even if gateway is enabled."""
    fake_client = MagicMock()
    fake_client.chat.completions.create.return_value = _mock_openai_response("PASS")
    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (fake_client, "not-needed"),
    )

    gateway_calls = {"count": 0}

    def fake_gateway(*args, **kwargs):
        gateway_calls["count"] += 1
        return "PASS"

    monkeypatch.setattr(
        "utils.gateway_litellm_client.gateway_completion_sync", fake_gateway
    )

    result = await run_custom_scorer(
        scorer_config=_scorer_row(
            judge_model={
                "name": "tinyllama",
                "provider": "self-hosted",
                "endpointUrl": "http://localhost:11434",
            }
        ),
        input_text="Q",
        output_text="A",
    )
    assert result.label == "PASS"
    assert gateway_calls["count"] == 0
    fake_client.chat.completions.create.assert_called_once()


# --------------------------------------------------------------------------- #
# PROVIDER_CONFIG sanity                                                       #
# --------------------------------------------------------------------------- #


def test_provider_config_covers_supported_providers() -> None:
    """Document the canonical list of supported scorer providers."""
    expected = {"openai", "anthropic", "mistral", "xai", "google", "gemini", "huggingface", "self-hosted"}
    assert expected.issubset(set(PROVIDER_CONFIG.keys()))


def test_google_and_gemini_share_same_env_var() -> None:
    assert PROVIDER_CONFIG["google"]["env_var"] == PROVIDER_CONFIG["gemini"]["env_var"]


@pytest.mark.asyncio
async def test_saved_scorer_gets_its_temperature_tokens_and_top_p(
    monkeypatch: pytest.MonkeyPatch, gateway_env: str
) -> None:
    """The UI saved only top_p under judgeModel.params; temperature and max tokens sit in
    the camelCase modelParams. All three must reach the gateway call."""
    seen: Dict[str, Any] = {}

    def fake_gateway_completion(litellm_model, messages, api_key, **kwargs):
        seen.update(kwargs)
        return GatewayCompletion(text="PASS")

    monkeypatch.setattr(
        "utils.run_custom_scorer.get_provider_client",
        lambda *args, **kwargs: (MagicMock(), "sk-test"),
    )
    monkeypatch.setattr("utils.gateway_litellm_client.gateway_completion_sync", fake_gateway_completion)

    row = _scorer_row(judge_model={"name": "gpt-4o-mini", "provider": "openai", "params": {"top_p": 0.4}})
    row["config"]["modelParams"] = {"temperature": 0.3, "maxTokens": 512, "topP": 1}
    await run_custom_scorer(scorer_config=row, input_text="Q", output_text="A")

    assert (seen["temperature"], seen["max_tokens"], seen["top_p"]) == (0.3, 512, 0.4)


def test_get_provider_client_self_hosted_refuses_the_metadata_endpoint() -> None:
    with pytest.raises(RuntimeError, match="Self-hosted endpoint refused"):
        get_provider_client("self-hosted", endpoint_url="http://169.254.169.254/v1")


def test_get_provider_client_ollama_is_direct_with_the_default_endpoint() -> None:
    client, key = get_provider_client("ollama")
    assert str(client.base_url).startswith("http://localhost:11434/v1")
    assert key == "not-needed"


@pytest.mark.parametrize(
    "chunk",
    ["_", " ", "\n", "\n ", "Verdict ", "Verdict: ", "says:\n", "> ", "- ", "1. ", "PASS\n", '{"', ", "],
)
def test_extract_label_stays_fast_on_repetitive_replies(chunk: str) -> None:
    started = time.perf_counter()
    for prefix in ("", "Verdict", "Verdict:", "x "):
        extract_label(prefix + chunk * 5000 + "x", _PASS_FAIL)
    assert time.perf_counter() - started < 5


# --------------------------------------------------------------------------- #
# Asking the judge for JSON                                                   #
# --------------------------------------------------------------------------- #


def test_a_free_text_prompt_is_asked_for_a_json_verdict_last() -> None:
    templates = [{"role": "system", "content": "Judge it."}, {"role": "user", "content": "{{output}}"}]
    messages = render_messages(templates, {"output": "Paris"})
    asked = with_verdict_format(messages, templates, [{"label": "PASS "}, {"label": "Très bien"}, {"label": ""}])
    assert asked[0] == messages[0]
    assert len(asked) == 2
    assert asked[1]["content"].startswith("Paris\n\n")
    assert '{"verdict": ' in asked[1]["content"]
    assert asked[1]["content"].endswith('exactly one of: "PASS", "Très bien"')
    assert messages[1]["content"] == "Paris"


@pytest.mark.parametrize(
    "prompt",
    [
        '{{output}} Reply with JSON only: {"verdict": "PASS", "reason": "brief"}',
        '{{output}} Reply as {"verdict": "<PASS or FAIL>"}',
        "Return {'label': 'PASS'} {{output}}",
    ],
)
def test_a_prompt_that_asks_for_the_json_verdict_is_sent_unchanged(prompt: str) -> None:
    templates = [{"role": "user", "content": prompt}]
    messages = render_messages(templates, {"output": "x"})
    assert with_verdict_format(messages, templates, _PASS_FAIL) == messages


def test_labels_missing_from_a_json_prompt_are_named() -> None:
    templates = [{"role": "user", "content": '{{output}} A partial answer may fail. Reply with {"verdict": "PASS", "reason": "brief"}'}]
    labels = [{"label": "PASS"}, {"label": "PARTIAL"}, {"label": "FAIL"}]
    content = with_verdict_format(templates, templates, labels)[-1]["content"]
    assert content.endswith('exactly one of: "PASS", "PARTIAL", "FAIL"')
    assert "whatever format" not in content


@pytest.mark.parametrize(
    "prompt,labels",
    [
        # The default prompt with other choices: its PASS is not one of them
        ('{{output}} Reply with {"verdict": "PASS", "reason": "brief"}', [{"label": "Good"}, {"label": "Poor"}]),
        # The JSON is the evaluated model's format, not the judge's
        ('The model must return {"label": "spam"}. Output: {{output}}. PASS or FAIL?', _PASS_FAIL),
    ],
)
def test_json_without_the_scorers_labels_does_not_count(prompt: str, labels: Any) -> None:
    templates = [{"role": "user", "content": prompt}]
    content = with_verdict_format(templates, templates, labels)[-1]["content"]
    assert "whatever format was asked for above" in content
    assert json.dumps(labels[1]["label"]) in content


@pytest.mark.asyncio
@pytest.mark.parametrize("choice_scores", [[{"label": 1, "score": 1}], ["PASS"]])
async def test_malformed_choice_scores_give_an_error_result(
    monkeypatch: pytest.MonkeyPatch, choice_scores: Any
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    _route_gateway_to(monkeypatch, MagicMock())
    result = await run_custom_scorer(_scorer_row(choice_scores=choice_scores), input_text="q", output_text="a")
    assert result.label == "ERROR"
    assert result.error


def test_json_in_the_evaluated_answer_does_not_stop_the_request() -> None:
    templates = [{"role": "user", "template": "Judge: {{output}}"}]
    messages = render_messages(templates, {"output": '{"verdict": "PASS"}'})
    assert "exactly one of" in with_verdict_format(messages, templates, _PASS_FAIL)[-1]["content"]


def test_the_request_is_its_own_message_when_the_prompt_has_no_user_turn_last() -> None:
    templates = [{"role": "system", "content": "Judge {{output}}"}]
    asked = with_verdict_format(templates, templates, _PASS_FAIL)
    assert [m["role"] for m in asked] == ["system", "user"]


def test_no_request_without_choice_labels() -> None:
    templates = [{"role": "user", "content": "Judge {{output}}"}]
    assert with_verdict_format(templates, templates, []) == templates


@pytest.mark.parametrize(
    "raw,labels,expected",
    [
        ('{"verdict": "fail", "reason": "It does not PASS"}', _PASS_FAIL, ("FAIL", "It does not PASS")),
        ('```json\n{"verdict": "PASS"}\n```', _PASS_FAIL, ("PASS", None)),
        ('<think>PASS?</think>{"verdict": "FAIL", "reason": "x"}', _PASS_FAIL, ("FAIL", "x")),
        ('{"verdict": 0, "reason": null}', [{"label": "0"}, {"label": "1"}], ("0", None)),
        ('{"verdict": "PASS"}', [{"label": "PASS "}], ("PASS", None)),
        ('{"label": "PASS"}', _PASS_FAIL, ("PASS", None)),
        ('{"verdict": "MAYBE", "reason": "x"}', _PASS_FAIL, (None, "x")),
        ('{"verdict": ""}', [{"label": ""}, {"label": "PASS"}], (None, None)),
        ('["PASS"]', _PASS_FAIL, (None, None)),
        ("PASS", _PASS_FAIL, (None, None)),
    ],
)
def test_read_json_verdict(raw: str, labels: Any, expected: Any) -> None:
    assert read_json_verdict(raw, labels) == expected


@pytest.mark.asyncio
async def test_json_cut_off_before_its_verdict_is_an_error_not_a_guess(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    fake_client = MagicMock()
    _route_gateway_to(monkeypatch, fake_client)
    for reply, label in (
        ('{"reason": "A good answer would PASS because', "ERROR"),
        ('{"reason": "It does not PASS", "verdict": "FAIL"', "FAIL"),
        ('{"verdict": "FAIL", "reason": "It does not PASS', "FAIL"),
    ):
        fake_client.chat.completions.create.return_value = _mock_openai_response(reply)
        result = await run_custom_scorer(_scorer_row(), input_text="q", output_text="a")
        assert result.label == label
        assert bool(result.error) == (label == "ERROR")


@pytest.mark.asyncio
async def test_run_custom_scorer_sends_the_request_to_the_judge(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    fake_client = MagicMock()
    fake_client.chat.completions.create.return_value = _mock_openai_response(
        '{"verdict": "FAIL", "reason": "It does not PASS the bar"}'
    )
    _route_gateway_to(monkeypatch, fake_client)
    row = _scorer_row(messages=[{"role": "user", "content": "Is {{output}} right? Explain, then PASS or FAIL."}])

    result = await run_custom_scorer(row, input_text="q", output_text="a")

    sent = fake_client.chat.completions.create.call_args.kwargs["messages"]
    assert sent[-1]["content"].startswith("Is a right?")
    assert 'exactly one of: "PASS", "FAIL"' in sent[-1]["content"]
    assert (result.label, result.reason) == ("FAIL", "It does not PASS the bar")
