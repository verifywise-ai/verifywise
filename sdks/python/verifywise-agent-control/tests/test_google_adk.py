"""``@governed`` functions as Google ADK tools, run by ADK's own runner."""

import pytest
from conftest import HOOK, RESULT, body_of

from verifywise_agent_control import governed, vw_session

pytest.importorskip("google.adk")

from google.adk.agents import LlmAgent  # noqa: E402
from google.adk.models.base_llm import BaseLlm  # noqa: E402
from google.adk.models.llm_response import LlmResponse  # noqa: E402
from google.adk.runners import InMemoryRunner  # noqa: E402
from google.adk.tools import FunctionTool, ToolContext  # noqa: E402
from google.genai import types  # noqa: E402


class ScriptedModel(BaseLlm):
    """Calls one tool, then finishes."""

    tool: str
    args: dict

    async def generate_content_async(self, llm_request, stream=False):
        answered = any(p.function_response for c in llm_request.contents for p in c.parts)
        part = (
            types.Part(text="done")
            if answered
            else types.Part(function_call=types.FunctionCall(name=self.tool, args=self.args))
        )
        yield LlmResponse(content=types.Content(role="model", parts=[part]))


async def run_agent(tool, args):
    """Run one tool call through ADK. Returns (ADK session id, tool response)."""
    agent = LlmAgent(
        name="agent", model=ScriptedModel(model="m", tool=tool.__name__, args=args), tools=[tool]
    )
    runner = InMemoryRunner(agent=agent, app_name="app")
    session = await runner.session_service.create_session(app_name="app", user_id="u")
    responses = []
    message = types.Content(role="user", parts=[types.Part(text="go")])
    async for event in runner.run_async(user_id="u", session_id=session.id, new_message=message):
        responses += [p.function_response.response for p in event.content.parts if p.function_response]
    assert len(responses) == 1
    return session.id, responses[0]


def allow(gateway):
    return (
        gateway.post(HOOK).respond(200, json={"decision": "allow"}),
        gateway.post(RESULT).respond(200, json={}),
    )


async def test_tool_context_is_passed_to_the_tool_but_not_sent(gateway, make_client):
    hook, result = allow(gateway)

    @governed(client=make_client())
    def refund(order: str, tool_context: ToolContext, amount: int = 5) -> dict:
        """Refund an order."""
        tool_context.state["refunded"] = order
        return {"session": tool_context.session.id}

    session_id, response = await run_agent(refund, {"order": "A1"})

    assert response == {"session": session_id}
    sent = body_of(hook.calls.last)
    assert sent["arguments"] == {"order": "A1", "amount": 5}
    assert sent["session_id"] == session_id
    assert body_of(result.calls.last)["session_id"] == session_id


async def test_async_tool_with_a_differently_named_context(gateway, make_async_client):
    hook, _ = allow(gateway)

    @governed(client=make_async_client())
    async def lookup(order: str, ctx: ToolContext) -> dict:
        """Look up an order."""
        return {"order": order}

    session_id, response = await run_agent(lookup, {"order": "A1"})

    assert response == {"order": "A1"}
    assert body_of(hook.calls.last)["arguments"] == {"order": "A1"}
    assert body_of(hook.calls.last)["session_id"] == session_id


async def test_denied_tool_does_not_run_and_the_agent_continues(gateway, make_client):
    gateway.post(HOOK).respond(200, json={"decision": "deny", "reason": "not allowed"})
    ran = []

    @governed(client=make_client())
    def delete(order: str, tool_context: ToolContext) -> dict:
        """Delete an order."""
        ran.append(order)
        return {}

    _, response = await run_agent(delete, {"order": "A1"})

    assert ran == []
    assert response == {"result": "Blocked by VerifyWise policy: not allowed"}


async def test_vw_session_sets_the_run_id_for_tools_with_and_without_context(gateway, make_client):
    hook, _ = allow(gateway)

    @governed(client=make_client())
    def plain(order: str) -> dict:
        """No context."""
        return {}

    @governed(client=make_client())
    def with_context(order: str, tool_context: ToolContext) -> dict:
        """Context."""
        return {}

    for tool in (plain, with_context):
        with vw_session("run-1"):
            await run_agent(tool, {"order": "A1"})
        assert body_of(hook.calls.last)["session_id"] == "run-1"


async def test_a_model_supplied_tool_context_is_never_dropped_unchecked(gateway, make_client):
    """The context is recognised by its type, so text under that name is still sent."""
    hook, _ = allow(gateway)

    @governed(client=make_client())
    def note(tool_context: str) -> dict:
        return {}

    note("rm -rf /")

    assert body_of(hook.calls.last)["arguments"] == {"tool_context": "rm -rf /"}


def test_governed_keeps_the_tool_declaration():
    def refund(order: str, tool_context: ToolContext, amount: int = 5) -> dict:
        """Refund an order."""
        return {}

    assert FunctionTool(governed(refund))._get_declaration() == FunctionTool(refund)._get_declaration()
