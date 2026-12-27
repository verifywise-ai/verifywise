"""The current agent run (session) id, kept in a context variable.

Every tool call checked inside ``with vw_session(...)`` is recorded under the same
run in Agent Control. Send the same id as the ``x-vw-agent-run-id`` header on model
calls through the AI Gateway to correlate model and tool calls.
"""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from urllib.parse import quote

_current_session: ContextVar[str | None] = ContextVar("verifywise_session_id", default=None)
_current_path: ContextVar[str | None] = ContextVar("verifywise_agent_path", default=None)


MAX_RUN_ID_LENGTH = 128  # the width of the gateway's session_id column


def safe_run_id(value: str) -> str:
    """``value`` when it can be sent as a header and stored, else its SHA-256.

    A run id can come from outside (an ADK caller may pick its session id). A line
    break would make the request unsendable and a very long id can't be stored, so
    such an id is replaced by a digest: the same id still gives the same run. The
    gateway hashes ids over the same length the same way.
    """
    if value.isascii() and value.isprintable() and value == value.strip() and len(value) <= MAX_RUN_ID_LENGTH:
        return value
    return hashlib.sha256(value.encode("utf-8", "surrogatepass")).hexdigest()


def new_session_id() -> str:
    return str(uuid.uuid4())


def current_session_id() -> str | None:
    """The session id set by the innermost ``vw_session``, or None."""
    return _current_session.get()


@contextmanager
def vw_session(session_id: str | None = None) -> Iterator[str]:
    """Group the tool calls made inside the block into one run.

    Args:
        session_id: The run id to use; a new uuid4 when omitted.

    The ``as`` target is the session id in effect inside the block.
    """
    value = session_id or new_session_id()
    token = _current_session.set(value)
    try:
        yield value
    finally:
        _current_session.reset(token)


MAX_AGENT_NAME = 100
MAX_AGENTS = 16  # in one path, as on the gateway


def current_agent_path() -> str | None:
    """The agents set by the ``vw_agent`` blocks around this code, or None."""
    return _current_path.get()


@contextmanager
def vw_agent(name: str) -> Iterator[str]:
    """Record the tool calls made inside the block as made by the agent ``name``.

    Blocks nest: an agent that runs inside another agent's block is recorded
    under it. The ``as`` target is the path in effect inside the block. Send it as
    the ``x-vw-agent-path`` header on model calls through the AI Gateway to
    record them under the same agent. It is for the logs only and changes no
    decision.
    """
    step = quote(str(name).strip()[:MAX_AGENT_NAME], safe=" ", errors="replace") or "unnamed"
    steps = [*(_current_path.get() or "").split("/"), step]
    steps = [s for s in steps if s]
    if len(steps) > MAX_AGENTS:
        steps = [steps[0], "...", *[s for s in steps[1:] if s != "..."][-(MAX_AGENTS - 2) :]]
    path = "/".join(steps)
    token = _current_path.set(path)
    try:
        yield path
    finally:
        _current_path.reset(token)
