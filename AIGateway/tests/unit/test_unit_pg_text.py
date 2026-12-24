"""Text PostgreSQL refuses is cleaned on its way into a spend row, and nothing else is changed."""

import copy
import json

import pytest

from services.proxy_service import spend_params
from utils.pg_text import storable_json, storable_text

ROW = dict(
    organization_id=1, endpoint_id=7, virtual_key_id=3, provider="openai", model="gpt-4o",
    prompt_tokens=5, completion_tokens=1, total_tokens=6, cost_usd=0.001, latency_ms=20,
)
HALF = "\ud83d"


@pytest.mark.parametrize("sent, stored", [
    ("a\x00b", "ab"), ("\x00", ""), (f"a{HALF}b", "a?b"), ("\ude00", "?"), ("é\x00" + HALF, "é?"),
    ("\ud83d" + "\ude00", "\U0001f600"),  # two halves, as from two parts of a stream
])
def test_what_postgres_refuses_is_replaced(sent, stored):
    assert storable_text(sent) == stored
    assert json.loads(storable_json({sent: [{"deep": sent}]})) == {stored: [{"deep": stored}]}


@pytest.mark.parametrize("value", [
    "", "plain", "é \U0001f600 \n\t\x01\\", "\\u0000", "\\\\u0000", "\\ud83d", "\\\\ud83d", "C:\\users\\ud83d", None, 5,
])
def test_anything_else_stays_as_it_is(value):
    assert storable_text(value) is value or storable_text(value) == value
    nested = {"a": [value, {"b": value, str(value): 1.5}], "c": True}
    assert storable_json(nested) == json.dumps(nested)


def test_an_ordinary_row_is_unchanged():
    messages = [{"role": "user", "content": "Grüße \U0001f600 \\u0000"}]
    params = spend_params(
        **ROW, agent_run_id="run-1", metadata={"team": "risk"}, request_messages=messages, response_text="ça \U0001f600",
    )
    assert params["request_messages"] == json.dumps(messages)
    assert params["metadata"] == '{"team": "risk"}'
    assert (params["response_text"], params["model"], params["provider"]) == ("ça \U0001f600", "gpt-4o", "openai")
    assert params["agent_run_id"] == "run-1"
    assert spend_params(**ROW)["request_messages"] is None and spend_params(**ROW)["metadata"] == "{}"


def test_the_objects_of_the_call_are_not_changed():
    spend = {**ROW, "metadata": {"a\x00": [HALF]}, "request_messages": [{"content": "\x00"}]}
    before = copy.deepcopy(spend)
    spend_params(**spend)
    assert spend == before
