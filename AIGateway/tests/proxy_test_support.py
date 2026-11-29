"""Shared fakes for tests that drive the MCP proxy's tools/call handler.

The handler loads the call's guardrail rules once (load_input_rules), masks
the stored result summary (mask_result_text), and writes the audit row of a
forwarded call after the reply (a background task on the response). Tests
that fake the scan replace the first two and run the reply's background task
right after the handler returns, so the audit row is there to inspect.
"""

from unittest.mock import AsyncMock

from services.mcp_guardrail_service import InputRules


def install_proxy_fakes(monkeypatch, proxy, rules: InputRules | None = None) -> None:
    monkeypatch.setattr(proxy, "load_input_rules", AsyncMock(return_value=rules or InputRules()))
    monkeypatch.setattr(proxy, "mask_result_text", AsyncMock(side_effect=lambda org_id, blob, **_kw: blob))
    run_reply_tasks(monkeypatch, proxy)


def run_reply_tasks(monkeypatch, proxy) -> None:
    """Make proxy.mcp_jsonrpc run the response's background task before it
    returns, as Starlette does once the reply is sent."""
    handler = proxy.mcp_jsonrpc

    async def handle(request):
        response = await handler(request)
        if getattr(response, "background", None) is not None:
            await response.background()
        return response

    monkeypatch.setattr(proxy, "mcp_jsonrpc", handle)
