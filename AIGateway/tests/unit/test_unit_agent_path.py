"""The agent path of a call: what is stored for what a client sent."""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from utils.agent_path import MAX_STEPS, agent_step, called_agent, hook_agent_path, storable_agent_path  # noqa: E402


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
