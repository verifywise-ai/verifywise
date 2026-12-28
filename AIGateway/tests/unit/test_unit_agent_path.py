"""The agent path of a call: what is stored for what a client sent."""

import os
import sys
import time

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from utils.agent_path import MAX_STEPS, agent_answer, agent_step, called_agent, hook_agent_path, storable_agent_path  # noqa: E402


@pytest.mark.parametrize("sent, stored", [
    ("planner/researcher:a1", "planner/researcher:a1"),
    (" planner / researcher ", "planner/researcher"),
    ("a%2Fb%3Ac", "a%2Fb%3Ac"),
    ("50%25", "50%25"),
    ("my-plugin%3Areviewer:id", "my-plugin%3Areviewer:id"),
    ("caf%C3%A9", "caf\u00e9"),
    (":a1", "unnamed:a1"),
    ("a%00b%0Ac", "ab\ufffdc"),
    ("x" * 300, "x" * 100 + "..."),
    ("", None), ("//", None), ("  ", None), (None, None), (5, None), (["a"], None),
])
def test_a_path_is_stored_so_that_it_can_be_read_back(sent, stored):
    assert storable_agent_path(sent) == stored
    assert storable_agent_path(stored) == stored


def test_a_long_path_keeps_the_first_agent_and_the_last_ones():
    steps = storable_agent_path("/".join(f"a{i}" for i in range(50))).split("/")

    assert len(steps) == MAX_STEPS
    assert steps[:2] == ["a0", "..."] and steps[-1] == "a49"


def test_ten_megabytes_of_steps_take_no_time():
    started = time.perf_counter()
    path = storable_agent_path("first/" + "a/" * 5_000_000 + "last")
    names = [hook_agent_path({"agent_type": "\n" * 10_000_000}), hook_agent_path({"agent_type": "é" * 10_000_000})]

    assert time.perf_counter() - started < 0.5
    assert len(path.split("/")) == MAX_STEPS
    assert path.startswith("first/...") and path.endswith("/a/last")
    assert names == [None, "é" * 100 + "..."]


def _agent_result(text, **fields):
    return {"status": "completed", "content": [{"type": "text", "text": text}], **fields}


@pytest.mark.parametrize("tool, response, stored", [
    ("Agent", _agent_result("ok", prompt="p" * 500), _agent_result("ok")),
    ("Task", _agent_result("a" * 200, prompt="p"), "a" * 200),
    ("Agent", {"status": "async_launched", "prompt": "p" * 500}, {"status": "async_launched"}),
    ("Agent", {"content": [{"type": "image", "data": "a" * 200}]}, {"content": [{"type": "image", "data": "a" * 200}]}),
    ("ask", {"output": "a" * 200}, "a" * 200),
    ("ask", {"output": "ok"}, {"output": "ok"}),
    ("ask", {"output": "a" * 200, "exit": 1}, {"output": "a" * 200, "exit": 1}),
    ("ask", {"output": ["a" * 200]}, {"output": ["a" * 200]}),
    ("Bash", {"prompt": "p" * 200}, {"prompt": "p" * 200}),
    ("ask", "text", "text"), ("ask", None, None),
])
def test_an_agents_answer_is_stored_so_that_it_can_be_read(tool, response, stored):
    assert agent_answer(tool, response, 100) == stored


def test_a_long_id_is_stored_as_its_digest():
    assert len(agent_step("a", "i" * 5000)) == len("a:") + 64


def test_the_agent_of_a_claude_code_hook():
    assert hook_agent_path({"agent_id": "a1", "agent_type": "my-plugin:reviewer"}) == "my-plugin%3Areviewer:a1"
    assert hook_agent_path({"agent_type": "reviewer"}) == "reviewer"
    assert hook_agent_path({"agent_path": "a/b", "agent_type": "c"}) == "a/b"
    assert hook_agent_path({"agent_id": 5, "agent_type": {}, "agent_path": []}) is None
    assert hook_agent_path({}) is None


@pytest.mark.parametrize("body, tool, arguments, agent", [
    ({}, "Agent", {"prompt": "find it", "subagent_type": "Explore"}, "Explore"),
    ({}, "Task", {"prompt": "find it", "subagent_type": "Explore"}, "Explore"),
    ({}, "Agent", {"prompt": "find it"}, "unnamed"),
    ({}, "Task", {"title": "not an agent"}, None),
    ({}, "Bash", {"prompt": "x", "subagent_type": "Explore"}, None),
    ({}, "Agent", None, None),
    ({"called_agent": "researcher"}, "ask_researcher", {}, "researcher"),
    ({"called_agent": 5}, "ask_researcher", {}, None),
])
def test_the_agent_that_a_call_hands_work_to(body, tool, arguments, agent):
    assert called_agent(body, tool, arguments) == agent
