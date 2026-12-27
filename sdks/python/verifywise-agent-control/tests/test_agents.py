"""Which agent made a call, and which agent a call hands work to."""

import asyncio

import pytest
from conftest import HOOK, RESULT, body_of

from verifywise_agent_control import current_agent_path, governed, vw_agent


def _allow(gateway):
    gateway.post(RESULT).respond(200, json={})
    return gateway.post(HOOK).respond(200, json={"decision": "allow"})


def _agents(hook):
    return [(b["tool_name"], b.get("agent_path"), b.get("called_agent")) for b in map(body_of, hook.calls)]


def test_blocks_nest_and_restore():
    assert current_agent_path() is None
    with vw_agent("planner") as outer:
        with vw_agent("researcher") as inner:
            assert (outer, inner) == ("planner", "planner/researcher")
        assert current_agent_path() == "planner"
    assert current_agent_path() is None


@pytest.mark.parametrize(
    ("name", "step"),
    [("a/b:c%", "a%2Fb%3Ac%25"), ("café\n", "caf%C3%A9"), ("", "unnamed"), ("x" * 300, "x" * 100)],
)
def test_a_name_is_sent_as_one_step(name, step):
    with vw_agent(name) as path:
        assert path == step


def test_an_agent_that_calls_itself_without_end_keeps_the_path_short():
    def deeper(level):
        with vw_agent(f"a{level}") as path:
            return deeper(level + 1) if level < 60 else path.split("/")

    steps = deeper(0)
    assert len(steps) == 16
    assert steps[:2] == ["a0", "..."] and steps[-2:] == ["a59", "a60"]


def test_a_call_to_another_agent_and_what_that_agent_does(gateway, make_client):
    hook = _allow(gateway)
    client = make_client()

    @governed(client=client)
    def search(query):
        return "found"

    @governed(client=client, calls_agent="researcher")
    def ask_researcher(question):
        return search(question)

    with vw_agent("planner"):
        assert ask_researcher("why?") == "found"
        search("again")
    search("last")

    assert _agents(hook) == [
        ("ask_researcher", "planner", "researcher"),
        ("search", "planner/researcher", None),
        ("search", "planner", None),
        ("search", None, None),
    ]


async def test_agents_that_work_at_the_same_time_are_kept_apart(gateway, make_async_client):
    hook = _allow(gateway)
    client = make_async_client()

    @governed(client=client)
    async def search(query):
        await asyncio.sleep(0)
        return query

    def agent(name):
        @governed(client=client, calls_agent=name)
        async def ask(question):
            await asyncio.sleep(0)
            return await search(name)

        return ask

    await asyncio.gather(agent("one")("?"), agent("two")("?"))

    sent = [b for b in map(body_of, hook.calls) if b["tool_name"] == "search"]
    made = {b["arguments"]["query"]: b["agent_path"] for b in sent}
    assert made == {"one": "one", "two": "two"}
