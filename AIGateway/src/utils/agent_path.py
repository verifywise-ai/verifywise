"""Which agent made a call, as the client states it: the agents from the first to
the one that made it, "planner/researcher:a1b2". A step is an agent's name, then
":" and its id when it has one; "%", "/" and ":" in a name are percent-encoded.

It is shown in the logs and decides nothing: no rule, limit or permission may
read it, since the client can write what it wants."""

from typing import Any, Optional
from urllib.parse import unquote

from fastapi import Request

from utils.agent_run_id import storable_run_id
from utils.pg_text import storable_text

AGENT_PATH_HEADER = "x-vw-agent-path"

MAX_NAME_LENGTH = 100
MAX_STEPS = 16
LEFT_OUT = "..."  # stands for the steps between the first and the last ones

# Tools of Claude Code that start another agent; "Task" is the older name.
AGENT_TOOLS = ("Agent", "Task")


def shown_agent_name(name: Any) -> Optional[str]:
    """An agent's name as it can be stored and shown, or None without one."""
    if not isinstance(name, str):
        return None
    name = "".join(c if c.isprintable() else "\ufffd" for c in storable_text(name)).strip()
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
    """The path sent with a request, or None."""
    return storable_agent_path(request.headers.get(AGENT_PATH_HEADER))


def hook_agent_path(body: dict) -> Optional[str]:
    """The path in the body of a hook call: agent_path, or the agent_id and
    agent_type that Claude Code gives a hook that runs inside a sub-agent."""
    return storable_agent_path(body.get("agent_path")) or agent_step(body.get("agent_type"), body.get("agent_id"))


def called_agent(body: dict, tool_name: Any, arguments: Any) -> Optional[str]:
    """The agent that a hook call hands work to, or None for any other call.
    `arguments` are the masked ones that the log stores."""
    stated = shown_agent_name(body.get("called_agent"))
    if stated:
        return stated
    if tool_name in AGENT_TOOLS and isinstance(arguments, dict) and isinstance(arguments.get("prompt"), str):
        return shown_agent_name(arguments.get("subagent_type")) or "unnamed"
    return None
