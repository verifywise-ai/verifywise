"""Text PostgreSQL refuses is cleaned on its way into a spend row, and nothing else is changed."""

import copy
import json

import pytest

from services.proxy_service import spend_params
from utils.agent_run_id import storable_run_id
from utils.pg_text import malformed_numbers, refused_for_its_data, storable_json, storable_text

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


def test_numbers_json_does_not_have_become_null():
    sent = {"a": [float("nan"), (float("inf"), {"b": -float("inf")})], "c": 1.5, float("nan"): 1}
    assert storable_json(sent) == '{"a": [null, [null, {"b": null}]], "c": 1.5, "null": 1}'
    assert storable_json(float("nan")) == "null"


@pytest.mark.parametrize("run", ["r" * 129, "r\x00", "r" + HALF])
def test_the_spend_row_stores_a_run_id_as_the_audit_log_does(run):
    stored = spend_params(**{**ROW, "agent_run_id": run})["agent_run_id"]
    assert stored == storable_run_id(run) == storable_run_id(stored) and len(stored) == 64
    assert spend_params(**{**ROW, "agent_run_id": "r" * 128})["agent_run_id"] == "r" * 128


class _Driver(Exception):
    def __init__(self, sqlstate):
        self.sqlstate = sqlstate


@pytest.mark.parametrize("error, refused", [
    (_Driver("22P05"), True), (_Driver("23514"), True), (_Driver("54000"), True), (ValueError(), True), (RecursionError(), True),
    (_Driver("40001"), False), (_Driver("08006"), False), (_Driver("57P01"), False),
    (ConnectionRefusedError(), False), (TimeoutError(), False), (RuntimeError(), False),
])
def test_only_the_data_of_a_row_counts_as_a_reason_to_change_it(error, refused):
    assert refused_for_its_data(error) is refused


def test_a_deeply_nested_value_with_such_a_number_is_encoded():
    text = "[" * 3000 + "%s, {\"a\": %s}" + "]" * 3000
    assert storable_json(json.loads(text % ("NaN", "1e999"))) == text % ("null", "null")


def test_a_value_that_holds_itself_is_an_error():
    value = [float("nan")]
    value.append(value)
    with pytest.raises(ValueError):
        storable_json(value)


@pytest.mark.parametrize("sent, count", [
    ('{"a": [NaN, {"b": -Infinity}], "c": 1e999}', 3), ("1" + "0" * 308, 0), ("1" + "0" * 309, 1),
    ('[1.7e308, 5, true, null, "NaN", {"Infinity": 1}]', 0),
])
def test_numbers_that_are_shown_as_null_are_counted(sent, count):
    assert malformed_numbers(json.loads(sent)) == count
