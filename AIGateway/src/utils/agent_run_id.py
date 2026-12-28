"""The agent run a request belongs to, and ids that are safe to store."""

import hashlib
import re
from typing import Any, Optional

from fastapi import Request

from utils.acl import matches_acl
from utils.pg_text import storable_text

# The first one present wins. The aliases are intentional: agents already
# instrumented for Helicone or LangSmith, and Google ADK agents (whose LiteLlm
# model sends the LiteLLM one), correlate without changes. Claude Code sends its
# session id with every model call, the same one its hooks report.
AGENT_RUN_ID_HEADERS = (
    "x-vw-agent-run-id",
    "x-session-id",
    "helicone-session-id",
    "x-litellm-session-id",
    "x-claude-code-session-id",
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
_CONVERTED_NAME = re.compile(r"\.\.\. \([0-9a-f]{64}\)\Z")
# Characters that show nothing although str.isprintable() accepts them
_BLANK = re.compile(
    "[\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180d\u180f\u2800\u3164\ufe00-\ufe0f\uffa0\U000e0100-\U000e01ef]"
)


def approval_tool_name(name: str) -> str:
    """The tool name an approval is stored and looked up under.

    A printable name that fits its column is used as it is. Any other becomes its
    start and the SHA-256 of the whole name: cut alone, two tools could share an
    approval, and with a character or space that does not show a name reads like another tool's.
    A name that already looks converted is converted too, for the same reason, so
    a name must be converted once only: use shown_tool_name for that of a call.
    """
    stored = "".join(c if c.isprintable() else "\ufffd" for c in _BLANK.sub("\ufffd", storable_text(name)))
    if stored == name == name.strip() and len(name) <= MAX_TOOL_NAME_LENGTH and not _CONVERTED_NAME.search(name):
        return name
    digest = hashlib.sha256(name.encode("utf-8", "surrogatepass")).hexdigest()
    return f"{stored[:180]}... ({digest})"


UNKNOWN_TOOL = "unknown"  # the tool of a call whose own name cannot be read


class ShownToolName(str):
    """A converted name that remembers the one it was made from."""

    sent: str


def shown_tool_name(name: Any) -> str:
    """The name a call has from where it comes in: in its approval, its audit row,
    messages and notifications. The name as sent, or that of approval_tool_name.

    Rules and tool lists read both (matched_tool_names, is_listed_tool), and what
    is forwarded has the name of the registered tool. A name that was converted
    here is returned as it is."""
    if isinstance(name, ShownToolName):
        return name
    if not isinstance(name, str):
        return UNKNOWN_TOOL
    converted = approval_tool_name(name)
    if converted == name:
        return name
    shown = ShownToolName(converted)
    shown.sent = name
    return shown


def matched_tool_names(shown: str) -> list[str]:
    """The names under which a rule or a blocked list may have a call's tool: as
    it is shown, which is what an Admin copies from the log, and as it was sent."""
    sent = getattr(shown, "sent", shown)
    return list(dict.fromkeys([str(shown), storable_text(sent)]))


def is_listed_tool(shown: str, patterns: list[str], *, to_allow: bool) -> bool:
    """Whether a list of a key has a call's tool. To allow it, a sent name that
    looks converted does not count: the list then means the tool that is shown
    under it, not one that took its name."""
    names = matched_tool_names(shown)
    if to_allow and len(names) > 1 and (_CONVERTED_NAME.search(names[1]) or names[1] != shown.sent):
        names = names[:1]
    return any(matches_acl(name, patterns) for name in names)


def extract_run_id(request: Request) -> Optional[str]:
    """The agent run/session id sent with the request, or None."""
    for header in AGENT_RUN_ID_HEADERS:
        value = (request.headers.get(header) or "").strip()
        if value:
            return storable_run_id(value)
    return None
