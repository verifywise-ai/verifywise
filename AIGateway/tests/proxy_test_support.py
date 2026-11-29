"""Shared fakes for tests that drive the MCP proxy's tools/call handler or
the native hook.

Both load the call's guardrail rules (load_input_rules) to mask the stored
arguments. The proxy also masks error and result summaries
(mask_result_text) and fills in a forwarded call's summary after the reply
(update_tool_call_summary, run as the response's background task). Tests
that fake the scan replace these and run the reply's background task right
after the handler returns. A log_tool_call fake that returns its row dict
gets the summary written into it.
"""

from unittest.mock import AsyncMock

from services.mcp_guardrail_service import InputRules


def install_hook_fakes(monkeypatch, hook, rules: InputRules | None = None) -> None:
    monkeypatch.setattr(hook, "load_input_rules", AsyncMock(return_value=rules or InputRules()))


def install_proxy_fakes(monkeypatch, proxy, rules: InputRules | None = None) -> None:
    monkeypatch.setattr(proxy, "load_input_rules", AsyncMock(return_value=rules or InputRules()))
    monkeypatch.setattr(proxy, "mask_result_text", AsyncMock(side_effect=lambda org_id, blob, **_kw: blob))
    monkeypatch.setattr(proxy, "update_tool_call_summary", fill_summary)
    run_reply_tasks(monkeypatch, proxy)


async def fill_summary(org_id, row, summary):
    """update_tool_call_summary for a log_tool_call fake that returned its row."""
    if isinstance(row, dict):
        row["result_summary"] = summary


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
