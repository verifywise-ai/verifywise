"""The agent run a request belongs to, read from its headers."""

from typing import Optional

from fastapi import Request

# The first one present wins. The aliases are intentional: agents already
# instrumented for Helicone or LangSmith, and Google ADK agents (whose LiteLlm
# model sends the LiteLLM one), correlate without changes.
AGENT_RUN_ID_HEADERS = (
    "x-vw-agent-run-id",
    "x-session-id",
    "helicone-session-id",
    "x-litellm-session-id",
)


def extract_run_id(request: Request) -> Optional[str]:
    """The agent run/session id sent with the request, or None."""
    for header in AGENT_RUN_ID_HEADERS:
        value = (request.headers.get(header) or "").strip()
        if value:
            return value
    return None
