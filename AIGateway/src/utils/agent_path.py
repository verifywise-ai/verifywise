"""Which agent made a call, as the client states it: the agents from the first to
the one that made it, "planner/researcher:a1b2". A step is an agent's name, then
":" and its id when it has one; "%", "/" and ":" in a name are percent-encoded.

It is shown in the logs and decides nothing: no rule, limit or permission may
read it, since the client can write what it wants."""

import json
from typing import Any, Optional
from urllib.parse import unquote

from fastapi import Request

from utils.agent_run_id import storable_run_id
from utils.pg_text import storable_text

AGENT_PATH_HEADER = "x-vw-agent-path"

MAX_NAME_LENGTH = 100
MAX_STEPS = 16
# A longer path is cut in its middle before its steps are read: a body can hold 10 MB.
MAX_READ_LENGTH = 20_000
LEFT_OUT = "..."  # stands for the steps between the first and the last ones

# Tools of Claude Code that start another agent; "Task" is the older name.
AGENT_TOOLS = ("Agent", "Task")


def shown_agent_name(name: Any) -> Optional[str]:
    """An agent's name as it can be stored and shown, or None without one."""
    if not isinstance(name, str):
        return None
    name = storable_text(name.strip()[:4 * MAX_NAME_LENGTH])
    name = "".join(c if c.isprintable() else "\ufffd" for c in name).strip()
    return f"{name[:MAX_NAME_LENGTH]}..." if len(name) > MAX_NAME_LENGTH else name or None


def _encoded(part: str) -> str:
    return part.replace("%", "%25").replace("/", "%2F").replace(":", "%3A")


def agent_step(name: Any, agent_id: Any = None) -> Optional[str]:
    """One step of a path, or None when neither its name nor its id is known."""
    name = shown_agent_name(name)
    agent_id = storable_run_id(agent_id.strip()) if isinstance(agent_id, str) else None
    if not agent_id:
        return _encoded(name) if name else None
    return f"{_encoded(name or 'unnamed')}:{_encoded(agent_id)}"


def storable_agent_path(value: Any) -> Optional[str]:
    """A path a client sent, with every step made storable. None for anything
    that names no agent: a call is never refused for its path."""
    if not isinstance(value, str):
        return None
    if len(value) > MAX_READ_LENGTH:
        half = MAX_READ_LENGTH // 2
        value = f"{value[:half]}/{LEFT_OUT}/{value[-half:]}"
    steps = []
    for raw in value.split("/"):
        name, _, agent_id = raw.partition(":")
        step = agent_step(unquote(name), unquote(agent_id))
        if step:
            steps.append(step)
    if len(steps) > MAX_STEPS:
        steps = [steps[0], LEFT_OUT, *steps[-(MAX_STEPS - 2):]]
    return "/".join(steps) or None


def extract_agent_path(request: Request) -> Optional[str]:
    """The path sent with a request, or None. Claude Code names the sub-agent that
    makes a model call in headers of its own, with the id its hooks report."""
    headers = request.headers
    return storable_agent_path(headers.get(AGENT_PATH_HEADER)) or agent_step(
        headers.get("x-claude-code-agent-type"), headers.get("x-claude-code-agent-id"),
    )


def hook_agent_path(body: dict) -> Optional[str]:
    """The path in the body of a hook call: agent_path, or the agent_id and
    agent_type that Claude Code gives a hook that runs inside a sub-agent."""
    return storable_agent_path(body.get("agent_path")) or agent_step(body.get("agent_type"), body.get("agent_id"))


def agent_answer(tool_name: Any, response: Any, max_length: int) -> Any:
    """What to store of a tool's result so that an agent's answer can be read:
    without the prompt that Claude Code repeats in it, which the call has, and as
    plain text when it is too long to be stored whole. Cut JSON cannot be read back."""
    if not isinstance(response, dict):
        return response
    text = None
    if tool_name in AGENT_TOOLS:
        response = {key: value for key, value in response.items() if key != "prompt"}
        parts = response.get("content")
        if isinstance(parts, list) and parts and all(
            isinstance(part, dict) and isinstance(part.get("text"), str) for part in parts
        ):
            text = "\n\n".join(part["text"] for part in parts)
    elif response.keys() == {"output"}:  # how the Python package reports a result
        text = response["output"]
    if isinstance(text, str) and len(json.dumps(response, ensure_ascii=False).encode("utf-8", "replace")) > max_length:
        return text
    return response


def called_agent(body: dict, tool_name: Any, arguments: Any) -> Optional[str]:
    """The agent that a hook call hands work to, or None for any other call.
    `arguments` are the masked ones that the log stores."""
    stated = shown_agent_name(body.get("called_agent"))
    if stated:
        return stated
    if tool_name in AGENT_TOOLS and isinstance(arguments, dict) and isinstance(arguments.get("prompt"), str):
        return shown_agent_name(arguments.get("subagent_type")) or "unnamed"
    return None
