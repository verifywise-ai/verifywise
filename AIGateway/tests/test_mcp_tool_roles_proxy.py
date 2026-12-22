"""Tool roles, prefixed names and argument checks on the MCP proxy.

What an agent key sees in tools/list must be exactly what it may call in
tools/call. The proxy resolves names with the real resolve_tool against a fake
database that applies the query's three name conditions, so collisions and the
bare-name fallback run through the production code. No live services.
"""

import json
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-32-chars-long!!")
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

import pytest

import routers.mcp_proxy as proxy
import routers.mcp_tools as tools_router
import services.mcp_proxy_service as proxy_svc
from proxy_test_support import install_proxy_fakes
from services.guardrail_service import ScanResult
from services.mcp_argument_worker import shutdown_argument_workers
from services.mcp_tool_names import exposed_name

pytestmark = pytest.mark.asyncio

LONG_SLUG = "analytics-warehouse-production"
LONG_TOOL = "summarise_quarterly_revenue_by_region_and_product_line"


def _tool(id, slug, name, server_id, risk="low", **over):
    row = {
        "id": id,
        "tool_name": name,
        "server_id": server_id,
        "server_slug": slug,
        "description": "",
        "input_schema": {},
        "risk_level": risk,
        "requires_approval": False,
        "url": f"https://{slug}.example/mcp",
        "auth_type": "none",
        "auth_config": {},
        "review_state": "approved",
    }
    row.update(over)
    return row


def _key(mode="enforce", **over):
    base = {
        "id": 5,
        "organization_id": 1,
        "name": "agent",
        "allowed_tools": [],
        "blocked_tools": [],
        "allowed_server_ids": [],
        "rate_limit_rpm": 60,
        "enforcement_mode": mode,
        "role_ids": [],
    }
    base.update(over)
    return base


def _role(id, max_risk="critical", servers=None, tools=None):
    return {
        "id": id,
        "name": f"role {id}",
        "max_risk_level": max_risk,
        "allowed_server_ids": servers or [],
        "allowed_tools": tools or [],
    }


def _db_rows(tools, name, short):
    """The resolve_tool WHERE clause, in Python."""
    out = []
    for t in tools:
        full = f"{t['server_slug']}-{t['tool_name']}"
        if t["tool_name"] == name or full == name or (short is not None and full[:55] == short):
            out.append(dict(t))
    return out


@pytest.fixture
def fakes(monkeypatch):
    state = SimpleNamespace(
        key=_key(),
        tools=[
            _tool(1, "github", "read_file", 8),
            _tool(2, "github", "delete_repo", 8, risk="critical"),
            _tool(3, "jira", "search", 9, risk="medium"),
        ],
        roles=[],
        audits=[],
        forwarded=[],
        queries=[],
        get_roles=None,
        get_approved=AsyncMock(return_value={"id": 70, "status": "approved"}),
        get_pending=AsyncMock(return_value=None),
        create_approval=AsyncMock(return_value={"id": 88, "expires_at": "2026-12-20T00:00:00+00:00"}),
    )

    async def extract(_request):
        return state.key

    async def get_roles(org_id, role_ids):
        return [r for r in state.roles if r["id"] in role_ids]

    state.get_roles = AsyncMock(side_effect=get_roles)

    async def get_all_tools(org_id, active_servers_only=False):
        return [dict(t) for t in state.tools]

    async def log(**kwargs):
        state.audits.append(kwargs)
        return kwargs

    async def forward(**kwargs):
        state.forwarded.append(kwargs)
        return {"content": [{"type": "text", "text": "done"}]}, None

    db = MagicMock()

    async def execute(stmt, params=None):
        state.queries.append((str(stmt), params))
        result = MagicMock()
        rows = _db_rows(state.tools, params["name"], params["short"])
        result.mappings.return_value.all.return_value = rows
        return result

    db.execute = execute

    @asynccontextmanager
    async def get_db():
        yield db

    breaker = MagicMock()
    breaker.is_open = AsyncMock(return_value=False)
    breaker.record_success = AsyncMock()
    breaker.record_failure = AsyncMock()

    monkeypatch.setattr(proxy_svc, "get_db", get_db)
    monkeypatch.setattr(proxy, "extract_agent_key", extract)
    monkeypatch.setattr(proxy, "get_roles_by_ids", state.get_roles)
    monkeypatch.setattr(proxy, "get_all_tools", get_all_tools)
    monkeypatch.setattr(proxy, "enforce_mcp_rate_limits", AsyncMock())
    monkeypatch.setattr(proxy, "scan_tool_input", AsyncMock(return_value=ScanResult()))
    monkeypatch.setattr(proxy, "log_tool_call", log)
    install_proxy_fakes(monkeypatch, proxy)
    monkeypatch.setattr(proxy, "forward_tool_call", forward)
    monkeypatch.setattr(proxy, "CircuitBreaker", breaker)
    monkeypatch.setattr(proxy, "check_anomaly", AsyncMock(return_value=False))
    monkeypatch.setattr(proxy, "get_backend_session", AsyncMock(return_value=None))
    monkeypatch.setattr(proxy, "set_backend_session", AsyncMock())
    monkeypatch.setattr(proxy, "check_arguments", AsyncMock(return_value=None))
    monkeypatch.setattr(proxy, "get_approved_request", state.get_approved)
    monkeypatch.setattr(proxy, "get_pending_request", state.get_pending)
    monkeypatch.setattr(proxy, "create_approval_request", state.create_approval)
    monkeypatch.setattr(proxy, "notify_approval_pending", AsyncMock())
    return state


def _rpc(method, params=None):
    return SimpleNamespace(
        json=AsyncMock(return_value={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}),
        headers={"mcp-session-id": "gw-1"},
    )


def _call(name, arguments=None):
    return _rpc("tools/call", {"name": name, "arguments": arguments if arguments is not None else {}})


def _body(response):
    return json.loads(response.body)


async def _listed(fakes):
    body = _body(await proxy.mcp_jsonrpc(_rpc("tools/list")))
    return [t["name"] for t in body["result"]["tools"]]


async def _called(fakes, name):
    """The call's JSON-RPC error code, or None when it was forwarded."""
    fakes.forwarded.clear()
    body = _body(await proxy.mcp_jsonrpc(_call(name)))
    if "error" in body:
        return body["error"]["code"]
    assert len(fakes.forwarded) == 1
    return None


class TestNames:
    async def test_list_uses_prefixed_names(self, fakes):
        assert await _listed(fakes) == ["github-read_file", "github-delete_repo", "jira-search"]

    async def test_long_name_listed_short_and_callable(self, fakes):
        fakes.tools = [_tool(4, LONG_SLUG, LONG_TOOL, 11)]
        expected = exposed_name(LONG_SLUG, LONG_TOOL)
        assert len(expected) == 64

        assert await _listed(fakes) == [expected]
        assert await _called(fakes, expected) is None
        assert fakes.forwarded[0]["tool_name"] == LONG_TOOL
        # The short form binds only the first 55 characters.
        assert fakes.queries[-1][1]["short"] == expected[:55]

    async def test_bare_name_unique_still_works(self, fakes):
        assert await _called(fakes, "search") is None
        assert fakes.forwarded[0]["tool_name"] == "search"
        assert fakes.queries[-1][1]["short"] is None

    async def test_bare_name_ambiguous_is_refused(self, fakes):
        fakes.tools.append(_tool(5, "confluence", "search", 10))

        response = await proxy.mcp_jsonrpc(_call("search"))
        body = _body(response)

        assert body["error"]["code"] == -32602
        assert body["error"]["message"] == (
            "Tool name 'search' is on more than one server; call one of: confluence-search, jira-search"
        )
        raw = response.body.decode()
        for leak in ("Traceback", "AmbiguousToolName", "ValueError"):
            assert leak not in raw
        assert fakes.forwarded == []
        (audit,) = fakes.audits
        assert audit["result_status"] == "error"
        assert audit["tool_name"] == "search"
        assert audit["server_id"] is None

    @pytest.mark.parametrize(
        ("exc", "expected_code", "expected_message"),
        [
            (ValueError("secret internal detail"), -32602, "Invalid params"),
            (RuntimeError("db password=xyz\nTraceback (most recent call last)"), -32603, "Internal error"),
        ],
    )
    async def test_unexpected_exceptions_do_not_leak_details_or_stack_traces(
        self, fakes, monkeypatch, exc, expected_code, expected_message
    ):
        async def fail_resolve(*args, **kwargs):
            raise exc

        monkeypatch.setattr(proxy, "resolve_tool", fail_resolve)

        response = await proxy.mcp_jsonrpc(_call("search"))
        body = _body(response)
        raw = response.body.decode()

        assert body["error"] == {"code": expected_code, "message": expected_message}
        for leak in ("secret", "db password", "Traceback", type(exc).__name__):
            assert leak not in raw
        assert fakes.forwarded == []
        (audit,) = fakes.audits
        assert audit["result_status"] == "error"
        assert audit["result_summary"] == str(exc)

    async def test_bare_name_resolves_to_only_reachable_server(self, fakes):
        fakes.tools.append(_tool(5, "confluence", "search", 10))
        fakes.key = _key(allowed_server_ids=[10])

        assert await _called(fakes, "search") is None
        assert fakes.forwarded[0]["server_url"] == "https://confluence.example/mcp"

    async def test_bare_name_ambiguous_unreachable_discloses_nothing(self, fakes):
        fakes.tools.append(_tool(5, "confluence", "search", 10))
        fakes.key = _key(allowed_server_ids=[8])  # neither jira (9) nor confluence (10)

        response = await proxy.mcp_jsonrpc(_call("search"))
        body = _body(response)

        assert body["error"]["code"] == -32602
        raw = response.body.decode()
        for slug in ("jira", "confluence"):
            assert slug not in raw
        assert fakes.forwarded == []
        (audit,) = fakes.audits
        assert audit["result_summary"] == "Tool not found: search"
        assert "jira" not in audit["result_summary"] and "confluence" not in audit["result_summary"]

    async def test_single_unreachable_bare_name_gives_only_the_name(self, fakes):
        fakes.key = _key(allowed_server_ids=[8])

        response = await proxy.mcp_jsonrpc(_call("search"))

        # The reason names the server's slug, so the agent gets its own name.
        assert _body(response)["error"] == {"code": -32003, "message": "Tool not allowed: search"}
        assert "jira" not in response.body.decode()
        (audit,) = fakes.audits
        assert audit["result_status"] == "blocked"
        assert audit["result_summary"] == "Agent key does not allow the server hosting tool: jira-search"

    async def test_unreachable_prefixed_name_gives_the_access_reason(self, fakes):
        fakes.key = _key(allowed_server_ids=[8])

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search")))

        assert body["error"] == {
            "code": -32003,
            "message": "Tool not allowed: Agent key does not allow the server hosting tool: jira-search",
        }

    async def test_unknown_name_is_not_found(self, fakes):
        body = _body(await proxy.mcp_jsonrpc(_call("nope")))

        assert body["error"]["code"] == -32602
        (audit,) = fakes.audits
        assert audit["tool_name"] == "nope"


# Each case: key overrides, roles. For every enforce key a tool is listed iff
# its call is not refused with -32003.
AGREEMENT_CASES = {
    "no roles": ({}, []),
    "role grants": ({"role_ids": [1]}, [_role(1, "critical")]),
    "role ceiling too low": ({"role_ids": [1]}, [_role(1, "medium")]),
    "role limited to a server": ({"role_ids": [1]}, [_role(1, "critical", servers=[9])]),
    "role limited to tools": ({"role_ids": [1]}, [_role(1, "critical", tools=["github-read_*", "search"])]),
    "key blocked list": ({"blocked_tools": ["delete_*"]}, []),
    "key allowed list prefixed": ({"allowed_tools": ["jira-search"]}, []),
    "server scope": ({"allowed_server_ids": [9]}, []),
    "unknown role ceiling": ({"role_ids": [1]}, [_role(1, "whatever")]),
}


class TestListAndCallAgree:
    @pytest.mark.parametrize("case", list(AGREEMENT_CASES))
    async def test_list_and_call_agree(self, fakes, case):
        over, roles = AGREEMENT_CASES[case]
        fakes.key = _key(**over)
        fakes.roles = roles
        all_names = [exposed_name(t["server_slug"], t["tool_name"]) for t in fakes.tools]

        listed = await _listed(fakes)
        for name in all_names:
            code = await _called(fakes, name)
            assert (name in listed) == (code is None), (case, name, code)

    async def test_role_ceiling_refusal_message(self, fakes):
        fakes.key = _key(role_ids=[1])
        fakes.roles = [_role(1, "medium")]

        body = _body(await proxy.mcp_jsonrpc(_call("github-delete_repo")))

        assert body["error"] == {
            "code": -32003,
            "message": "Tool not allowed: Tool github-delete_repo is critical risk; "
            "this key's tool roles allow up to medium",
        }
        (audit,) = fakes.audits
        assert audit["result_status"] == "blocked"
        assert audit["result_summary"].startswith("Tool github-delete_repo is critical risk")
        assert audit["tool_name"] == "delete_repo"

    async def test_key_list_refusal_is_blocked_not_invalid_params(self, fakes):
        fakes.key = _key(blocked_tools=["delete_*"])

        body = _body(await proxy.mcp_jsonrpc(_call("github-delete_repo")))

        assert body["error"] == {"code": -32003, "message": "Tool not allowed: Agent key blocks tool: github-delete_repo"}
        assert fakes.audits[0]["result_status"] == "blocked"
        assert fakes.audits[0]["is_error"] is False

    @pytest.mark.parametrize("scope", [[], [12], [13]])
    async def test_list_and_call_agree_on_collision(self, fakes, scope):
        # "a-b" + "c" and "a" + "b-c" both expose "a-b-c": the longer slug wins
        # the prefixed name; the other is reachable by its bare name "b-c".
        fakes.tools = [_tool(20, "a-b", "c", 12), _tool(21, "a", "b-c", 13)]
        fakes.key = _key(allowed_server_ids=scope)

        body = _body(await proxy.mcp_jsonrpc(_rpc("tools/list")))
        listed = {t["name"] for t in body["result"]["tools"]}

        for name in ("a-b-c", "b-c"):
            code = await _called(fakes, name)
            assert (name in listed) == (code is None), (scope, name, code, listed)

        if scope == [13]:
            # The winner is out of scope, so "a-b-c" is not listed; the loser
            # is listed and called by its bare name.
            assert listed == {"b-c"}
            await _called(fakes, "b-c")
            assert fakes.forwarded[0]["server_url"] == "https://a.example/mcp"
            assert fakes.forwarded[0]["tool_name"] == "b-c"

    async def test_collision_loser_not_listed_bare_when_bare_is_shared(self, fakes):
        fakes.tools = [_tool(20, "a-b", "c", 12), _tool(21, "a", "b-c", 13), _tool(22, "z", "b-c", 14)]

        listed = await _listed(fakes)

        assert listed.count("b-c") == 0
        assert "z-b-c" in listed and "a-b-c" in listed


class TestMonitor:
    async def test_monitor_sees_all_and_records_role_would_block(self, fakes):
        fakes.key = _key("monitor", role_ids=[1])
        fakes.roles = [_role(1, "low")]

        assert await _listed(fakes) == ["github-read_file", "github-delete_repo", "jira-search"]

        body = _body(await proxy.mcp_jsonrpc(_call("github-delete_repo")))

        assert "error" not in body
        assert len(fakes.forwarded) == 1
        outcomes = body["result"]["_meta"]["verifywise.ai/monitored"]["outcomes"]
        assert [o["source"] for o in outcomes] == ["tool_role"]
        (audit,) = fakes.audits
        assert audit["result_status"] == "would_block"

    async def test_monitor_ambiguous_bare_name_is_still_refused(self, fakes):
        fakes.key = _key("monitor")
        fakes.tools.append(_tool(5, "confluence", "search", 10))

        body = _body(await proxy.mcp_jsonrpc(_call("search")))

        assert body["error"]["code"] == -32602


class TestKeyWithoutRoles:
    async def test_key_without_roles_unchanged(self, fakes):
        fakes.key = _key(allowed_tools=["read_*", "search"], blocked_tools=["delete_*"])
        del fakes.key["role_ids"]

        assert await _listed(fakes) == ["github-read_file", "jira-search"]
        assert await _called(fakes, "read_file") is None
        assert await _called(fakes, "search") is None
        assert await _called(fakes, "github-delete_repo") == -32003
        fakes.get_roles.assert_not_awaited()


class TestArguments:
    async def test_schema_failure_enforce(self, fakes, monkeypatch):
        check = AsyncMock(return_value="$.repo: 'repo' is a required property")
        monkeypatch.setattr(proxy, "check_arguments", check)

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": "secret-value-123"})))

        assert body["error"]["code"] == -32602
        assert body["error"]["message"].startswith("Invalid arguments: $.")
        assert "secret-value-123" not in body["error"]["message"]
        assert fakes.forwarded == []
        (audit,) = fakes.audits
        assert audit["result_status"] == "blocked"
        assert audit["result_summary"] == "Schema: $.repo: 'repo' is a required property"
        check.assert_awaited_once_with(1, 3, {}, {"q": "secret-value-123"})

    async def test_schema_failure_monitor_forwards(self, fakes, monkeypatch):
        monkeypatch.setattr(proxy, "check_arguments", AsyncMock(return_value="$: argument check timed out"))
        fakes.key = _key("monitor")

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": "x"})))

        assert fakes.forwarded[0]["arguments"] == {"q": "x"}
        outcomes = body["result"]["_meta"]["verifywise.ai/monitored"]["outcomes"]
        assert [o["source"] for o in outcomes] == ["schema"]
        assert fakes.audits[0]["result_status"] == "would_block"

    async def test_real_worker_refuses_bad_arguments(self, fakes, monkeypatch):
        from services.mcp_argument_worker import check_arguments

        monkeypatch.setattr(proxy, "check_arguments", check_arguments)
        schema = {"type": "object", "properties": {"q": {"type": "string"}}, "required": ["q"]}
        fakes.tools = [_tool(3, "jira", "search", 9, input_schema=schema)]
        try:
            body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": 42})))
            assert body["error"]["code"] == -32602
            assert body["error"]["message"].startswith("Invalid arguments: $.q")
            assert fakes.forwarded == []
            assert await _called(fakes, "jira-search") == -32602  # q missing
            fakes.forwarded.clear()
            body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": "ok"})))
            assert "error" not in body
        finally:
            await shutdown_argument_workers()

    async def test_schema_refusal_summary_is_masked_reply_is_not(self, fakes, monkeypatch):
        problem = "$.secret-email@x.com: type 'integer'"
        monkeypatch.setattr(proxy, "check_arguments", AsyncMock(return_value=problem))
        monkeypatch.setattr(
            proxy,
            "mask_result_text",
            AsyncMock(side_effect=lambda org_id, blob, **_kw: blob.replace("secret-email@x.com", "[EMAIL]")),
        )

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"secret-email@x.com": "x"})))

        assert body["error"] == {"code": -32602, "message": f"Invalid arguments: {problem}"}
        (audit,) = fakes.audits
        assert audit["result_summary"] == "Schema: $.[EMAIL]: type 'integer'"

    async def test_schema_would_block_reason_is_masked(self, fakes, monkeypatch):
        problem = "$.secret-email@x.com: type 'integer'"
        monkeypatch.setattr(proxy, "check_arguments", AsyncMock(return_value=problem))
        monkeypatch.setattr(
            proxy,
            "mask_result_text",
            AsyncMock(side_effect=lambda org_id, blob, **_kw: blob.replace("secret-email@x.com", "[EMAIL]")),
        )
        fakes.key = _key("monitor")

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": "x"})))

        (meta,) = body["result"]["_meta"]["verifywise.ai/monitored"]["outcomes"]
        assert meta["reason"] == "Schema: $.[EMAIL]: type 'integer'"
        (audit,) = fakes.audits
        assert [e["detail"] for e in audit["events"] if e["source"] == "schema"] == [
            "Schema: $.[EMAIL]: type 'integer'"
        ]
        assert "secret-email@x.com" not in json.dumps(audit["events"])

    @pytest.mark.parametrize("params", [{"name": "jira-search", "arguments": None}, {"name": "jira-search"}])
    async def test_null_or_missing_arguments_are_an_empty_object(self, fakes, monkeypatch, params):
        check = AsyncMock(return_value=None)
        monkeypatch.setattr(proxy, "check_arguments", check)

        body = _body(await proxy.mcp_jsonrpc(_rpc("tools/call", params)))

        assert "error" not in body
        check.assert_awaited_once_with(1, 3, {}, {})
        assert fakes.forwarded[0]["arguments"] == {}

    async def test_real_worker_takes_null_arguments(self, fakes, monkeypatch):
        from services.mcp_argument_worker import check_arguments

        monkeypatch.setattr(proxy, "check_arguments", check_arguments)
        fakes.tools = [_tool(3, "jira", "search", 9, input_schema={"type": "object", "properties": {}})]
        try:
            body = _body(await proxy.mcp_jsonrpc(_rpc("tools/call", {"name": "jira-search", "arguments": None})))
            assert "error" not in body
            assert fakes.forwarded[0]["arguments"] == {}
        finally:
            await shutdown_argument_workers()

    async def test_check_unavailable_is_an_internal_error(self, fakes, monkeypatch):
        monkeypatch.setattr(proxy, "check_arguments", AsyncMock(return_value="$: argument check unavailable"))

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": "x"})))

        assert body["error"] == {"code": -32603, "message": "Argument check unavailable, try again later"}
        assert fakes.forwarded == []
        (audit,) = fakes.audits
        assert audit["result_status"] == "error"
        assert audit["is_error"] is True
        assert audit["result_summary"] == "Schema: $: argument check unavailable"

    async def test_check_unavailable_monitor_is_would_block(self, fakes, monkeypatch):
        monkeypatch.setattr(proxy, "check_arguments", AsyncMock(return_value="$: argument check unavailable"))
        fakes.key = _key("monitor")

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": "x"})))

        assert len(fakes.forwarded) == 1
        (meta,) = body["result"]["_meta"]["verifywise.ai/monitored"]["outcomes"]
        assert meta["source"] == "schema"
        assert meta["reason"] == "Schema: $: argument check unavailable"
        assert fakes.audits[0]["result_status"] == "would_block"

    async def test_timed_out_stays_invalid_params(self, fakes, monkeypatch):
        monkeypatch.setattr(proxy, "check_arguments", AsyncMock(return_value="$: argument check timed out"))

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": "x"})))

        assert body["error"] == {"code": -32602, "message": "Invalid arguments: $: argument check timed out"}


class TestBareNameDownstream:
    async def test_upstream_gets_bare_name(self, fakes):
        await proxy.mcp_jsonrpc(_call("github-read_file"))

        assert fakes.forwarded[0]["tool_name"] == "read_file"

    async def test_audit_row_has_bare_name_and_server(self, fakes):
        await proxy.mcp_jsonrpc(_call("github-read_file"))

        (audit,) = fakes.audits
        assert (audit["tool_name"], audit["server_id"]) == ("read_file", 8)

    async def test_approval_does_not_cross_servers(self, fakes):
        fakes.tools.append(_tool(6, "confluence", "search", 10, requires_approval=True))
        fakes.tools[2]["requires_approval"] = True

        await proxy.mcp_jsonrpc(_call("confluence-search", {"q": "x"}))

        args, kwargs = fakes.get_approved.await_args
        assert args[2] == "search"
        assert kwargs["tool_id"] == 6
        assert len(fakes.forwarded) == 1

    async def test_pending_lookup_uses_tool_id(self, fakes):
        fakes.tools[2]["requires_approval"] = True
        fakes.get_approved.return_value = None

        body = _body(await proxy.mcp_jsonrpc(_call("jira-search", {"q": "x"})))

        assert body["error"]["code"] == -32001
        assert fakes.get_pending.await_args.kwargs["tool_id"] == 3
        created = fakes.create_approval.await_args.args[1]
        assert (created["tool_id"], created["tool_name"]) == (3, "search")


class TestCatalog:
    async def test_catalog_has_agent_name(self, monkeypatch):
        rows = [
            {"id": 1, "tool_name": "read_file", "server_slug": "github"},
            {"id": 2, "tool_name": LONG_TOOL, "server_slug": LONG_SLUG},
        ]
        monkeypatch.setattr(tools_router, "get_all_tools", AsyncMock(return_value=rows))
        monkeypatch.setattr(tools_router, "get_org_id", lambda _r: 1)

        out = await tools_router.list_tools(SimpleNamespace(state=SimpleNamespace(role="Editor")))

        assert [t["agent_name"] for t in out["tools"]] == [
            "github-read_file",
            exposed_name(LONG_SLUG, LONG_TOOL),
        ]


class TestApprovalCrud:
    async def test_tool_id_filter(self, monkeypatch):
        import crud.mcp_approvals as approvals

        seen = []
        db = MagicMock()

        async def execute(stmt, params=None):
            seen.append((str(stmt), params))
            result = MagicMock()
            result.mappings.return_value.first.return_value = None
            return result

        db.execute = execute

        @asynccontextmanager
        async def get_db():
            yield db

        monkeypatch.setattr(approvals, "get_db", get_db)
        await approvals.get_approved_request(1, 5, "search", "h", tool_id=6)
        await approvals.get_pending_request(1, 5, "search", "h", tool_id=6)
        await approvals.get_approved_request(1, 5, "search", "h")
        await approvals.get_pending_request(1, 5, "search", "h", native=True, tool_id=6)

        for sql, params in seen[:2]:
            assert "AND tool_id = :tool_id" in sql
            assert params["tool_id"] == 6
        assert "AND tool_id IS NOT NULL" in seen[2][0]
        assert "tool_id = :tool_id" not in seen[2][0]
        assert "AND tool_id IS NULL" in seen[3][0]
        assert "tool_id = :tool_id" not in seen[3][0]
