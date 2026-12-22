"""The MCP proxy hides and refuses tools whose definition is not approved.

tools/list and tools/call run through the production router and the real
resolve_tool; the database, rate limiter, guardrails, approvals and upstream
servers are fakes.
"""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

import crud.mcp_tools as tools_crud
import routers.mcp_proxy as proxy
import routers.mcp_tools as tools_router
import services.mcp_proxy_service as proxy_svc
from conftest import FakeSession, make_get_db
from crud.mcp_approvals import DefinitionChanged
from services.guardrail_service import ScanResult
from services.mcp_guardrail_service import InputRules
from services.mcp_tool_definitions import definition_block, definition_refusal
from services.mcp_tool_names import exposed_name

pytestmark = pytest.mark.asyncio

WAITING = "Tool not available: its definition is waiting for review"
REJECTED = "Tool not available: its definition was rejected"
REVIEW_COLUMNS = (
    "t.review_state",
    "t.hold_on_change",
    "t.approved_definition_id",
    "t.offered_definition_id",
    "s.on_tool_change",
)
SCHEMA = {"type": "object", "properties": {"q": {"type": "string"}}}


def _tool(id, slug, name, server_id, state="approved", mode="hold", hold=False, **over):
    never_approved = state == "new"
    row = {
        "id": id,
        "tool_name": name,
        "server_id": server_id,
        "server_slug": slug,
        "description": "" if never_approved else f"approved {name}",
        "input_schema": {} if never_approved else SCHEMA,
        "risk_level": "low",
        "requires_approval": False,
        "url": f"https://{slug}.test/mcp",
        "auth_type": "none",
        "auth_config": {},
        "review_state": state,
        "hold_on_change": hold,
        "approved_definition_id": None if never_approved else id * 10,
        "offered_definition_id": id * 10 + 1,
        "on_tool_change": mode,
    }
    row.update(over)
    return row


def _key(mode="enforce", **over):
    return {
        "id": 5,
        "organization_id": 1,
        "name": "agent",
        "allowed_tools": [],
        "blocked_tools": [],
        "allowed_server_ids": [],
        "rate_limit_rpm": 60,
        "enforcement_mode": mode,
        "role_ids": [],
        **over,
    }


@pytest.fixture
def fakes(monkeypatch):
    state = SimpleNamespace(
        key=_key(),
        tools=[],
        audits=[],
        forwarded=[],
        rate=AsyncMock(),
        check_arguments=AsyncMock(return_value=None),
        scan=AsyncMock(return_value=ScanResult()),
        get_approved=AsyncMock(return_value=None),
        get_pending=AsyncMock(return_value=None),
        create_approval=AsyncMock(return_value={"id": 88, "expires_at": "2027-01-01T00:00:00+00:00"}),
        notify=AsyncMock(),
    )

    async def extract(_request):
        return state.key

    async def get_all_tools(org_id, active_servers_only=False):
        assert active_servers_only is True
        return [dict(t) for t in state.tools]

    async def log(**kwargs):
        state.audits.append(kwargs)
        return len(state.audits)

    async def forward(**kwargs):
        state.forwarded.append(kwargs)
        return {"content": [{"type": "text", "text": "done"}]}, None

    class Db:
        async def execute(self, _stmt, params):
            # The three name conditions of the resolve_tool query.
            name, short = params["name"], params["short"]
            rows = []
            for t in sorted(state.tools, key=lambda t: (t["server_id"], t["id"])):
                full = f"{t['server_slug']}-{t['tool_name']}"
                if name in (t["tool_name"], full) or (short is not None and full[:55] == short):
                    rows.append(dict(t))
            result = MagicMock()
            result.mappings.return_value.all.return_value = rows
            return result

    breaker = MagicMock()
    breaker.is_open = AsyncMock(return_value=False)
    breaker.record_success = AsyncMock()
    breaker.record_failure = AsyncMock()

    monkeypatch.setattr(proxy_svc, "get_db", make_get_db(Db()))
    for name, fake in {
        "extract_agent_key": extract,
        "get_all_tools": get_all_tools,
        "log_tool_call": log,
        "forward_tool_call": forward,
        "enforce_mcp_rate_limits": state.rate,
        "check_arguments": state.check_arguments,
        "scan_tool_input": state.scan,
        "load_input_rules": AsyncMock(return_value=InputRules()),
        "mask_result_text": AsyncMock(side_effect=lambda org_id, blob, **_kw: blob),
        "update_tool_call_summary": AsyncMock(),
        "CircuitBreaker": breaker,
        "check_anomaly": AsyncMock(return_value=False),
        "get_backend_session": AsyncMock(return_value=None),
        "set_backend_session": AsyncMock(),
        "get_approved_request": state.get_approved,
        "get_pending_request": state.get_pending,
        "create_approval_request": state.create_approval,
        "notify_approval_pending": state.notify,
    }.items():
        monkeypatch.setattr(proxy, name, fake)
    return state


async def _rpc(method, params=None):
    request = SimpleNamespace(
        json=AsyncMock(
            return_value={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
        ),
        headers={"mcp-session-id": "gw-1"},
    )
    response = await proxy.mcp_jsonrpc(request)
    assert response.status_code == 200
    return json.loads(response.body)


async def _listed():
    return [t["name"] for t in (await _rpc("tools/list"))["result"]["tools"]]


async def _call(name):
    return await _rpc("tools/call", {"name": name, "arguments": {"q": "x"}})


def _assert_refused(fakes, body, message, state, server_id=1):
    """Refused with nothing consumed, asked for or sent."""
    assert body["error"] == {"code": -32003, "message": message}
    (audit,) = fakes.audits
    assert audit["result_status"] == "blocked"
    assert audit["result_summary"] == f"Tool definition: {state}"
    assert audit["is_error"] is False
    assert audit["server_id"] == server_id
    assert fakes.forwarded == []
    for untouched in (
        fakes.rate, fakes.check_arguments, fakes.scan, fakes.get_approved,
        fakes.get_pending, fakes.create_approval, fakes.notify,
    ):
        untouched.assert_not_awaited()


# (state, server mode, hold_on_change) -> block reason
CASES = [
    ("approved", "hold", False, None),
    ("approved", "hold", True, None),
    ("changed", "hold", False, "changed"),
    ("changed", "alert", False, None),
    ("changed", "alert", True, "changed"),
    ("new", "hold", False, "new"),
    ("new", "alert", False, "new"),
    ("rejected", "hold", True, "rejected"),
    ("rejected", "alert", True, "rejected"),
]


class TestRules:
    @pytest.mark.parametrize("state,mode,hold,expected", CASES)
    async def test_definition_block(self, state, mode, hold, expected):
        assert definition_block(_tool(1, "a", "search", 1, state, mode, hold)) == expected

    async def test_missing_review_columns_hold_the_tool(self):
        assert definition_block({}) == "new"
        assert definition_block({"review_state": None}) == "new"
        assert definition_refusal({}, monitor=True) == "new"
        changed = {"review_state": "changed"}
        assert definition_block({**changed, "hold_on_change": False}) == "changed"
        assert definition_block({**changed, "on_tool_change": "alert"}) == "changed"
        assert definition_block({"review_state": "approved"}) is None

    async def test_monitor_key_is_refused_only_without_an_approved_definition(self):
        changed = _tool(1, "a", "search", 1, "changed")
        assert definition_refusal(changed, monitor=False) == "changed"
        assert definition_refusal(changed, monitor=True) is None
        for state in ("new", "rejected"):
            never = _tool(1, "a", "search", 1, state, approved_definition_id=None)
            assert definition_refusal(never, monitor=True) == state
        # A blocked tool without the id at all counts as never approved.
        assert definition_refusal({"review_state": "changed"}, monitor=True) == "changed"

    async def test_approved_row_without_a_definition_row_runs(self):
        # Rows written straight to the table (demo data) have no definition row.
        seeded = _tool(1, "a", "search", 1, approved_definition_id=None)
        assert definition_refusal(seeded, monitor=False) is None
        assert definition_refusal(seeded, monitor=True) is None


class TestList:
    @pytest.mark.parametrize("state,mode,hold,block", CASES)
    async def test_enforce_key_sees_only_what_it_may_call(self, fakes, state, mode, hold, block):
        fakes.tools = [_tool(1, "a", "search", 1, state, mode, hold), _tool(2, "a", "read", 1)]
        expected = ["a-read"] if block else ["a-search", "a-read"]
        assert await _listed() == expected

    async def test_monitor_key_sees_blocked_tools_with_the_approved_definition(self, fakes):
        fakes.key = _key("monitor")
        fakes.tools = [
            _tool(1, "a", "changed", 1, "changed"),
            _tool(2, "a", "rejected", 1, "rejected", hold=True),
            _tool(3, "a", "new", 1, "new"),
            _tool(4, "a", "refused_new", 1, "rejected", hold=True, approved_definition_id=None),
        ]
        tools = (await _rpc("tools/list"))["result"]["tools"]
        assert [t["name"] for t in tools] == ["a-changed", "a-rejected"]
        assert tools[0]["description"] == "approved changed"
        assert tools[0]["inputSchema"] == SCHEMA


class TestCall:
    @pytest.mark.parametrize("name", ["a-search", "search"])
    @pytest.mark.parametrize("state,mode,hold,block", CASES)
    async def test_enforce_key(self, fakes, name, state, mode, hold, block):
        fakes.tools = [_tool(1, "a", "search", 1, state, mode, hold, requires_approval=bool(block))]
        body = await _call(name)
        if block is None:
            assert "error" not in body
            assert len(fakes.forwarded) == 1
            fakes.rate.assert_awaited_once()
            assert fakes.audits[0]["result_status"] == "success"
        else:
            _assert_refused(fakes, body, REJECTED if block == "rejected" else WAITING, block)

    async def test_missing_mode_on_the_key_means_enforce(self, fakes):
        fakes.key.pop("enforcement_mode")
        fakes.tools = [_tool(1, "a", "search", 1, "changed")]
        _assert_refused(fakes, await _call("a-search"), WAITING, "changed")

    async def test_access_denial_comes_first(self, fakes):
        fakes.key = _key(blocked_tools=["search"])
        fakes.tools = [_tool(1, "a", "search", 1, "new")]
        body = await _call("a-search")
        assert body["error"]["message"].startswith("Tool not allowed")
        assert "definition" not in fakes.audits[0]["result_summary"]

    async def test_no_request_for_a_tool_approved_anew_during_the_call(self, fakes):
        fakes.tools = [_tool(1, "a", "search", 1, requires_approval=True)]
        fakes.create_approval.side_effect = DefinitionChanged()
        body = await _call("search")
        assert body["error"] == {"code": -32003, "message": WAITING}
        # The definition the call was checked against.
        assert fakes.create_approval.await_args.args[1]["approved_definition_id"] == 10
        (audit,) = fakes.audits
        assert (audit["result_status"], audit["result_summary"]) == ("blocked", "Tool definition: changed")
        assert fakes.forwarded == []
        fakes.notify.assert_not_awaited()

    async def test_an_earlier_approval_of_the_call_does_not_open_a_held_tool(self, fakes):
        fakes.get_approved.return_value = {"id": 70, "status": "approved"}
        fakes.tools = [_tool(1, "a", "search", 1, "changed", requires_approval=True)]
        _assert_refused(fakes, await _call("a-search"), WAITING, "changed")


class TestMonitorCall:
    @pytest.mark.parametrize("state", ["changed", "rejected"])
    async def test_runs_on_the_approved_definition_and_is_recorded(self, fakes, state):
        fakes.key = _key("monitor")
        fakes.tools = [_tool(1, "a", "search", 1, state)]
        body = await _call("a-search")

        assert len(fakes.forwarded) == 1
        fakes.rate.assert_awaited_once()
        assert fakes.check_arguments.await_args.args[2] == SCHEMA
        (audit,) = fakes.audits
        assert audit["result_status"] == "would_block"
        (event,) = audit["events"]
        assert event["type"] == "would_block"
        assert event["source"] == "tool_definition"
        assert event["detail"] == f"Tool definition: {state}"
        assert body["result"]["_meta"][proxy.MONITORED_META_KEY]["source"] == "tool_definition"

    async def test_changed_on_an_alert_server_records_nothing(self, fakes):
        fakes.key = _key("monitor")
        fakes.tools = [_tool(1, "a", "search", 1, "changed", "alert")]
        body = await _call("a-search")
        assert "_meta" not in body["result"]
        assert len(fakes.forwarded) == 1
        assert fakes.audits[0]["result_status"] == "success"
        assert fakes.audits[0]["events"] is None

    @pytest.mark.parametrize("state,message", [("new", WAITING), ("rejected", REJECTED)])
    async def test_never_approved_is_refused_and_unlisted(self, fakes, state, message):
        fakes.key = _key("monitor")
        fakes.tools = [_tool(1, "a", "search", 1, state, approved_definition_id=None)]
        assert await _listed() == []
        _assert_refused(fakes, await _call("a-search"), message, state)

    async def test_access_denial_and_never_approved_refuse_once(self, fakes):
        fakes.key = _key("monitor", blocked_tools=["search"])
        fakes.tools = [_tool(1, "a", "search", 1, "new")]
        # One blocked row for the definition; the would-be access denial stays
        # visible in its events.
        _assert_refused(fakes, await _call("a-search"), WAITING, "new")
        (event,) = fakes.audits[0]["events"]
        assert event["type"] == "would_block"
        assert event["source"] == "tool_acl"
        assert event["detail"] == "Agent key blocks tool: a-search"


class TestNameLookup:
    @pytest.mark.parametrize("state", ["new", "changed", "rejected"])
    @pytest.mark.parametrize("held_server", [1, 3])
    async def test_blocked_tool_never_makes_a_bare_name_ambiguous(self, fakes, state, held_server):
        fakes.tools = [_tool(1, "good", "search", 2), _tool(2, "held", "search", held_server, state)]
        assert "result" in await _call("search")
        assert fakes.forwarded[0]["server_url"] == "https://good.test/mcp"

    async def test_two_usable_tools_stay_ambiguous_and_do_not_name_the_held_one(self, fakes):
        fakes.tools = [
            _tool(1, "a", "search", 1), _tool(2, "b", "search", 2), _tool(3, "held", "search", 3, "new"),
        ]
        body = await _call("search")
        assert body["error"]["code"] == -32602
        assert body["error"]["message"].endswith("call one of: a-search, b-search")

    async def test_several_held_carriers_are_refused_not_ambiguous(self, fakes):
        fakes.tools = [_tool(1, "a", "search", 1, "new"), _tool(2, "b", "search", 2, "changed")]
        _assert_refused(fakes, await _call("search"), WAITING, "new")

    async def test_unreachable_usable_tool_does_not_hide_the_held_one(self, fakes):
        fakes.key = _key(allowed_server_ids=[2])
        fakes.tools = [_tool(1, "a", "search", 1), _tool(2, "b", "search", 2, "changed")]
        _assert_refused(fakes, await _call("search"), WAITING, "changed", server_id=2)

    async def test_unreachable_held_tool_does_not_change_the_access_refusal(self, fakes):
        fakes.key = _key(allowed_server_ids=[9])
        fakes.tools = [_tool(1, "a", "search", 1), _tool(2, "b", "search", 2, "new")]
        body = await _call("search")
        assert body["error"] == {"code": -32003, "message": "Tool not allowed: search"}
        assert fakes.audits[0]["server_id"] == 1

    async def test_monitor_key_prefers_a_tool_with_an_approved_definition(self, fakes):
        fakes.key = _key("monitor")
        fakes.tools = [_tool(1, "a", "search", 1, "new"), _tool(2, "b", "search", 2, "changed")]
        assert await _listed() == ["b-search"]
        assert "result" in await _call("search")
        assert fakes.forwarded[0]["server_url"] == "https://b.test/mcp"

    async def test_monitor_key_counts_a_changed_tool_as_usable(self, fakes):
        # Both are listed for this key and both were approved, so the bare name
        # is as ambiguous as it was before the change.
        fakes.key = _key("monitor")
        fakes.tools = [_tool(1, "a", "search", 1, "changed"), _tool(2, "b", "search", 2)]
        assert await _listed() == ["a-search", "b-search"]
        body = await _call("search")
        assert body["error"]["message"].endswith("call one of: a-search, b-search")


class TestExposedNames:
    """A call that names a tool with its server prefix gets that tool or a
    refusal, never another server's tool. What is listed can be called and
    reaches the tool it was listed for."""

    async def _assert_listed_is_callable(self, fakes, expected):
        """expected: listed name -> the server its call must reach."""
        assert await _listed() == list(expected)
        for name, slug in expected.items():
            fakes.forwarded.clear()
            assert "result" in await _call(name)
            assert fakes.forwarded[0]["server_url"] == f"https://{slug}.test/mcp"
        for spy in (fakes.rate, fakes.check_arguments, fakes.scan):
            spy.reset_mock()
        fakes.forwarded.clear()
        fakes.audits.clear()

    @pytest.mark.parametrize("state,message", [("changed", WAITING), ("rejected", REJECTED)])
    async def test_held_tool_is_not_replaced_by_a_matching_bare_name(self, fakes, state, message):
        # Server b names its tool like the exposed name of a's tool.
        fakes.tools = [_tool(1, "a", "search", 1, state), _tool(2, "b", "a-search", 2)]
        await self._assert_listed_is_callable(fakes, {"b-a-search": "b"})
        _assert_refused(fakes, await _call("a-search"), message, state)

    @pytest.mark.parametrize("state,message", [("changed", WAITING), ("rejected", REJECTED)])
    async def test_held_tool_keeps_a_collided_name(self, fakes, state, message):
        # Both are exposed as "a-b-c"; the longer slug owns the name.
        fakes.tools = [_tool(1, "a", "b-c", 1), _tool(2, "a-b", "c", 2, state)]
        # Listed as it was while a-b's tool was still approved.
        await self._assert_listed_is_callable(fakes, {"b-c": "a"})
        _assert_refused(fakes, await _call("a-b-c"), message, state, server_id=2)

    async def test_loser_is_listed_the_same_before_and_after_the_change(self, fakes):
        fakes.tools = [_tool(1, "a", "b-c", 1), _tool(2, "a-b", "c", 2)]
        assert await _listed() == ["b-c", "a-b-c"]
        fakes.tools[1] = _tool(2, "a-b", "c", 2, "changed")
        assert await _listed() == ["b-c"]

    async def test_loser_whose_bare_name_is_reserved_is_not_listed(self, fakes):
        # "a-b-c" is exposed by held a-b/c and wanted by a/b-c; the bare name
        # "b-c" is the exposed name of held b/c.
        fakes.tools = [
            _tool(1, "a", "b-c", 1), _tool(2, "a-b", "c", 2, "changed"), _tool(3, "b", "c", 3, "changed"),
        ]
        assert await _listed() == []
        _assert_refused(fakes, await _call("b-c"), WAITING, "changed", server_id=3)

    @pytest.mark.parametrize("state", ["new", "rejected"])
    async def test_never_approved_tool_yields_to_a_bare_name(self, fakes, state):
        fakes.tools = [
            _tool(1, "a", "search", 1, state, approved_definition_id=None), _tool(2, "b", "a-search", 2),
        ]
        await self._assert_listed_is_callable(fakes, {"b-a-search": "b"})
        assert "result" in await _call("a-search")
        assert fakes.forwarded[0]["server_url"] == "https://b.test/mcp"

    @pytest.mark.parametrize("state", ["new", "rejected"])
    async def test_never_approved_tool_yields_a_collided_name(self, fakes, state):
        fakes.tools = [
            _tool(1, "a", "b-c", 1), _tool(2, "a-b", "c", 2, state, approved_definition_id=None),
        ]
        await self._assert_listed_is_callable(fakes, {"a-b-c": "a"})

    async def test_never_approved_tool_yields_to_the_held_owner_of_the_name(self, fakes):
        # a-b/c is new and yields; "a-b-c" then belongs to a/b-c, which is held,
        # so the call is refused and not sent to z's tool of that bare name.
        fakes.tools = [
            _tool(1, "a", "b-c", 1, "changed"),
            _tool(2, "a-b", "c", 2, "new"),
            _tool(3, "z", "a-b-c", 3),
        ]
        await self._assert_listed_is_callable(fakes, {"z-a-b-c": "z"})
        _assert_refused(fakes, await _call("a-b-c"), WAITING, "changed", server_id=1)

    async def test_monitor_key_still_runs_the_changed_owner_of_the_name(self, fakes):
        fakes.key = _key("monitor")
        fakes.tools = [_tool(1, "a", "search", 1, "changed"), _tool(2, "b", "a-search", 2)]
        await self._assert_listed_is_callable(fakes, {"a-search": "a", "b-a-search": "b"})

    async def test_shortened_name_of_a_held_tool_is_refused(self, fakes):
        slug, bare = "analytics-warehouse-production", "summarise_quarterly_revenue_by_region_and_line"
        name = exposed_name(slug, bare)
        assert len(name) == 64 and name != f"{slug}-{bare}"
        fakes.tools = [_tool(1, slug, bare, 1, "changed"), _tool(2, "b", name, 2)]
        _assert_refused(fakes, await _call(name), WAITING, "changed")


class TestQueries:
    """Every query that feeds the proxy selects the review columns; without
    them definition_block would hold every tool."""

    async def _sql(self, monkeypatch, module, call):
        class Session(FakeSession):
            async def execute(self, statement, params=None):
                self.queries.append((str(statement), params))
                result = MagicMock()
                result.mappings.return_value.all.return_value = []
                result.mappings.return_value.first.return_value = None
                return result

        session = Session()
        monkeypatch.setattr(module, "get_db", make_get_db(session))
        await call()
        ((sql, params),) = session.queries
        return sql, params

    @pytest.mark.parametrize(
        "call",
        [
            lambda: tools_crud.get_all_tools(1, active_servers_only=True),
            lambda: tools_crud.get_tool_by_name(1, "search"),
            lambda: tools_crud.get_tools_by_server(1, 2),
        ],
        ids=["get_all_tools", "get_tool_by_name", "get_tools_by_server"],
    )
    async def test_tool_queries_select_the_review_columns(self, monkeypatch, call):
        sql, params = await self._sql(monkeypatch, tools_crud, call)
        selected = sql.split("FROM ai_gateway_mcp_tools")[0]
        for column in REVIEW_COLUMNS:
            assert column in selected
        assert "t.organization_id = :org_id" in sql
        assert "s.organization_id = :org_id" in sql
        assert params["org_id"] == 1

    async def test_resolve_tool_selects_the_review_columns(self, monkeypatch):
        async def call():
            with pytest.raises(ValueError):
                await proxy_svc.resolve_tool(1, "search", reachable=lambda _t: True)

        sql, _ = await self._sql(monkeypatch, proxy_svc, call)
        selected = sql.split("FROM ai_gateway_mcp_tools")[0]
        for column in REVIEW_COLUMNS:
            assert column in selected

    async def test_admin_catalog_still_lists_every_tool(self, monkeypatch):
        rows = [_tool(1, "a", "search", 1, "new"), _tool(2, "a", "read", 1)]
        monkeypatch.setattr(tools_router, "get_all_tools", AsyncMock(return_value=rows))
        monkeypatch.setattr(tools_router, "get_org_id", lambda _request: 1)
        out = await tools_router.list_tools(SimpleNamespace(state=SimpleNamespace(role="Admin")))
        assert [t["agent_name"] for t in out["tools"]] == ["a-search", "a-read"]
        json.dumps(out)
