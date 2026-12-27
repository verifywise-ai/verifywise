"""The agent run a request belongs to, and ids that are safe to store."""

import hashlib
import re
from typing import Optional

from fastapi import Request

from utils.storable_json import storable

# The first one present wins. The aliases are intentional: agents already
# instrumented for Helicone or LangSmith, and Google ADK agents (whose LiteLlm
# model sends the LiteLLM one), correlate without changes.
AGENT_RUN_ID_HEADERS = (
    "x-vw-agent-run-id",
    "x-session-id",
    "helicone-session-id",
    "x-litellm-session-id",
)


MAX_RUN_ID_LENGTH = 128  # ai_gateway_mcp_audit_logs.session_id is VARCHAR(128)


def storable_run_id(value: Optional[str]) -> Optional[str]:
    """A caller's run, session or call id, or its SHA-256 when it can't be stored.

    PostgreSQL refuses the whole row when an id is too long for its column or
    index, which would lose the call's log entry. The Python package
    hashes ids over the same length the same way, so its calls still match.
    """
    if not value or (len(value) <= MAX_RUN_ID_LENGTH and value.isprintable()):
        return value
    return hashlib.sha256(value.encode("utf-8", "surrogatepass")).hexdigest()


MAX_TOOL_NAME_LENGTH = 255  # ai_gateway_mcp_audit_logs.tool_name is VARCHAR(255)


def storable_tool_name(name: str) -> str:
    """The tool name for the log: control characters replaced, cut to its column.

    Policies are checked against the name as sent; this is only the stored copy.
    """
    return "".join(c if c.isprintable() else "\ufffd" for c in name)[:MAX_TOOL_NAME_LENGTH]


_CONVERTED_NAME = re.compile(r"\.\.\. \([0-9a-f]{64}\)\Z")


def approval_tool_name(name: str) -> str:
    """The tool name an approval is stored and looked up under.

    A name that fits its column is used as it is. Any other becomes its start and
    the SHA-256 of the whole name: cut alone, two tools could share an approval.
    A name that already looks converted is converted too, for the same reason.
    """
    stored = storable(name)
    if stored == name and len(name) <= MAX_TOOL_NAME_LENGTH and not _CONVERTED_NAME.search(name):
        return name
    digest = hashlib.sha256(name.encode("utf-8", "surrogatepass")).hexdigest()
    return f"{stored[:180]}... ({digest})"


def extract_run_id(request: Request) -> Optional[str]:
    """The agent run/session id sent with the request, or None."""
    for header in AGENT_RUN_ID_HEADERS:
        value = (request.headers.get(header) or "").strip()
        if value:
            return storable_run_id(value)
    return None
