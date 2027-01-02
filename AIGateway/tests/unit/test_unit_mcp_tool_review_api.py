"""The Admin's side of the MCP tool definition checks.

There is no database in CI. ``decide_definitions`` runs against ``FakeStore``, which
stands in for the statements around it and records their order; the statements
themselves are checked with a recording session, and against a real PostgreSQL in
tests/test_mcp_tool_review_db.py.
"""

import inspect
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

import crud.mcp_approvals as approvals
import crud.mcp_audit as audit
import crud.mcp_servers as servers_crud
import crud.mcp_tool_definitions as defs
import crud.mcp_tools as tools_crud
import routers.mcp_servers as servers_router
import routers.mcp_tools as tools_router
import services.mcp_tool_review as review_rules
from conftest import FakeResult, FakeSession, make_get_db

pytestmark = pytest.mark.asyncio

ORG, ADMIN = 1, 7
SCHEMA = {"type": "object", "properties": {"q": {"type": "string"}}}
OLD, NEW = "a" * 64, "b" * 64
STALE_DETAIL = "The definition changed. Reload and review it again"


def _request(body=None, role="Admin"):
    return SimpleNamespace(
        state=SimpleNamespace(organization_id=ORG, user_id=ADMIN, role=role),
        json=AsyncMock(return_value=body),
    )


def _json(response):
    return json.loads(response.body)


class FakeStore:
    """Tools by id. Another organization's tools are simply not in it."""

    def __init__(self):
        self.tools, self.calls, self.logs = {}, [], []
        self.quiet_period_checked = []
        self.session = FakeSession()

    def add(self, tool_id, name, state, server_id=5, **over):
        self.tools[tool_id] = {
            "id": tool_id, "server_id": server_id, "tool_name": name, "is_active": True,
            "review_state": state, "hold_on_change": False, "offered_definition_id": tool_id * 10,
            "offered_hash": NEW, "approved_hash": None if state == "new" else OLD,
            "definition": {"name": name, "description": "new text", "inputSchema": SCHEMA},
            "description": "old text", "input_schema": {}, "risk_level": "low", "requires_approval": False,
            **over,
        }

    def wrote(self):
        return [name for name, *_ in self.calls if name not in ("lock_server", "lock_tools", "get_tool_servers")]

    async def get_tool_servers(self, db, org_id, tool_ids):
        self.calls.append(("get_tool_servers", tool_ids))
        return {i: self.tools[i]["server_id"] for i in tool_ids if i in self.tools}

    async def lock_server(self, db, org_id, server_id):
        self.calls.append(("lock_server", server_id))
        return {"id": server_id}

    async def lock_tools(self, db, org_id, tool_ids):
        self.calls.append(("lock_tools", tool_ids))
        return [dict(self.tools[i]) for i in tool_ids]

    async def get_display_name(self, db, user_id):
        return "Ada Lovelace"

    async def approve_definition(self, db, org_id, tool_id, definition_id, user_id, description, input_schema):
        self.calls.append(("approve_definition", tool_id, definition_id, user_id))
        self.tools[tool_id].update(
            review_state="approved", hold_on_change=False, description=description, input_schema=input_schema
        )

    async def reject_definition(self, db, org_id, tool_id, definition_id, user_id):
        self.calls.append(("reject_definition", tool_id, definition_id, user_id))
        self.tools[tool_id].update(review_state="rejected", hold_on_change=True)

    async def set_governance(self, db, org_id, tool_id, risk_level, requires_approval):
        self.calls.append(("set_governance", tool_id))
        self.tools[tool_id].update(
            {k: v for k, v in (("risk_level", risk_level), ("requires_approval", requires_approval)) if v is not None}
        )

    async def end_quiet_period(self, db, org_id, server_id):
        assert self.session.commits == 0  # in the transaction of the decision
        self.quiet_period_checked.append(server_id)

    async def insert_tool_log(self, db, org_id, server_id, entry):
        self.calls.append(("insert_tool_log", server_id))
        self.logs.append(entry)

    async def get_decided_tools(self, db, org_id, tool_ids):
        return [{k: v for k, v in self.tools[i].items() if k != "definition"} for i in tool_ids]


@pytest.fixture
def store(monkeypatch):
    fake = FakeStore()
    for name, replacement in inspect.getmembers(fake, inspect.iscoroutinefunction):
        assert list(inspect.signature(replacement).parameters) == list(
            inspect.signature(getattr(defs, name)).parameters
        )
        monkeypatch.setattr(defs, name, replacement)

    async def end_open_requests(db, org_id, tool_id):
        fake.calls.append(("end_open_requests", tool_id))

    async def get_server(org_id, server_id, **_scope):
        return {"id": server_id, "name": "GitHub"} if server_id in (5, 6) else None

    monkeypatch.setattr(approvals, "end_open_requests", end_open_requests)
    monkeypatch.setattr(defs, "get_db", make_get_db(fake.session))
    monkeypatch.setattr(servers_router.mcp_servers_crud, "get_mcp_server", get_server)
    fake.notify = AsyncMock()
    monkeypatch.setattr(tools_router, "notify_config_change", fake.notify)
    monkeypatch.setattr(servers_router, "notify_config_change", fake.notify)
    return fake


def _approve(tool_id=1, role="Admin", **body):
    return tools_router.approve_tool_definition(tool_id, _request({"offered_hash": NEW, **body}, role))


def _reject(tool_id=1, role="Admin", **body):
    return tools_router.reject_tool_definition(tool_id, _request({"offered_hash": NEW, **body}, role))


def _approve_all(tools, server_id=5, role="Admin"):
    return servers_router.approve_server_definitions(server_id, _request({"tools": tools}, role))


async def test_approving_a_single_tool_from_the_server_page(store):
    store.add(1, "search", "new")
    await _approve_all([{"tool_id": 1, "offered_hash": NEW}])
    assert store.notify.await_args.args[2]["detail"] == "1 tool definition"


@pytest.mark.parametrize("approve", [True, False])
async def test_a_decision_may_end_the_quiet_period_of_its_server(store, approve):
    store.add(1, "search", "changed", server_id=6)
    await defs.decide_definitions(ORG, ADMIN, [{"tool_id": 1, "offered_hash": NEW}], approve=approve)
    assert store.quiet_period_checked == [6] and store.session.commits == 1


class TestApprove:
    @pytest.mark.parametrize("state", ["new", "changed", "rejected"])
    async def test_offered_definition_becomes_the_approved_one(self, store, state):
        store.add(1, "search", state, hold_on_change=True)
        out = await _approve()

        assert out["tool"]["review_state"] == "approved" and out["tool"]["hold_on_change"] is False
        assert (out["tool"]["description"], out["tool"]["input_schema"]) == ("new text", SCHEMA)
        assert ("approve_definition", 1, 10, ADMIN) in store.calls
        assert ("end_open_requests", 1) in store.calls
        assert store.session.commits == 1
        [entry] = store.logs
        assert entry == {
            "tool_name": "search",
            "status": "tool_approved",
            "summary": f"Definition approved by Ada Lovelace: search ({NEW[:12]})",
            "metadata": {
                "tool_id": 1, "approved_hash": NEW,
                "previous_hash": None if state == "new" else OLD, "decided_by": ADMIN,
            },
        }

    async def test_server_is_locked_before_the_tool_is_read_for_the_decision(self, store):
        store.add(1, "search", "changed")
        await _approve()
        assert [name for name, *_ in store.calls[:3]] == ["get_tool_servers", "lock_server", "lock_tools"]

    async def test_wrong_typed_fields_leave_the_columns_empty(self, store):
        store.add(1, "search", "new", definition={"name": "search", "description": 5, "inputSchema": "x"})
        out = await _approve()
        assert (out["tool"]["description"], out["tool"]["input_schema"]) == ("", {})

    async def test_governance_fields_are_optional(self, store):
        store.add(1, "search", "new")
        out = await _approve(risk_level="high", requires_approval=True)
        assert (out["tool"]["risk_level"], out["tool"]["requires_approval"]) == ("high", True)

    @pytest.mark.parametrize(
        "body", [{"risk_level": "x"}, {"requires_approval": "yes"}, {"offered_hash": None}, {"offered_hash": 5}]
    )
    async def test_bad_body_is_refused(self, store, body):
        store.add(1, "search", "new")
        with pytest.raises(HTTPException) as error:
            await _approve(**body)
        assert error.value.status_code == 400 and store.calls == []

    @pytest.mark.parametrize("body", [None, [], "x"])
    async def test_body_must_be_an_object(self, store, body):
        with pytest.raises(HTTPException) as error:
            await tools_router.approve_tool_definition(1, _request(body))
        assert error.value.status_code == 400

    async def test_stale_hash_writes_nothing(self, store):
        store.add(1, "search", "changed")
        response = await _approve(offered_hash=OLD)
        assert response.status_code == 409
        assert _json(response) == {"detail": STALE_DETAIL, "tools": ["search"]}
        assert store.wrote() == [] and store.session.commits == 0
        store.notify.assert_not_called()

    @pytest.mark.parametrize("over", [{"review_state": "approved"}, {"is_active": False}, {"offered_hash": None}])
    async def test_nothing_to_approve(self, store, over):
        store.add(1, "search", "changed")
        store.tools[1].update(over)
        assert (await _approve()).status_code == 409
        assert store.wrote() == []

    async def test_tool_of_another_organization_is_not_found(self, store):
        with pytest.raises(HTTPException) as error:
            await _approve(99)
        assert error.value.status_code == 404 and store.wrote() == []

    async def test_notice_is_in_app_only(self, store):
        store.add(1, "search", "new")
        await _approve()
        org_id, user_id, event = store.notify.await_args.args
        assert (org_id, user_id) == (ORG, ADMIN)
        assert (event["entityType"], event["entityName"]) == ("MCP tool", "search")
        assert (event["action"], event["email"]) == ("definition_approved", False)


class TestReject:
    @pytest.mark.parametrize("state", ["new", "changed"])
    async def test_tool_is_blocked_and_holds_on_later_changes(self, store, state):
        store.add(1, "search", state)
        out = await _reject()
        assert out["tool"]["review_state"] == "rejected" and out["tool"]["hold_on_change"] is True
        assert out["tool"]["description"] == "old text"
        assert ("reject_definition", 1, 10, ADMIN) in store.calls and store.session.commits == 1
        assert not {"end_open_requests", "approve_definition"} & set(store.wrote())
        [entry] = store.logs
        assert entry["status"] == "tool_rejected"
        assert entry["summary"] == f"Definition rejected by Ada Lovelace: search ({NEW[:12]})"
        assert entry["metadata"] == {
            "tool_id": 1, "rejected_hash": NEW,
            "previous_hash": None if state == "new" else OLD, "decided_by": ADMIN,
        }
        event = store.notify.await_args.args[2]
        assert (event["action"], event["email"]) == ("definition_rejected", False)

    @pytest.mark.parametrize("state", ["approved", "rejected"])
    async def test_nothing_to_reject(self, store, state):
        store.add(1, "search", state)
        assert (await _reject()).status_code == 409
        assert store.wrote() == []

    async def test_stale_hash(self, store):
        store.add(1, "search", "changed")
        assert (await _reject(offered_hash=OLD)).status_code == 409
        assert store.wrote() == []


class TestApproveAll:
    async def test_all_are_approved_in_one_transaction(self, store):
        store.add(1, "a", "new")
        store.add(2, "b", "changed")
        out = await _approve_all([{"tool_id": 2, "offered_hash": NEW}, {"tool_id": 1, "offered_hash": NEW}])
        assert [t["review_state"] for t in out["tools"]] == ["approved", "approved"]
        assert store.session.commits == 1 and len(store.logs) == 2
        assert ("lock_tools", [1, 2]) in store.calls
        store.notify.assert_awaited_once()
        event = store.notify.await_args.args[2]
        assert (event["entityType"], event["entityName"], event["action"]) == (
            "MCP server", "GitHub", "definitions_approved",
        )
        assert (event["detail"], event["email"]) == ("2 tool definitions", False)
        assert store.quiet_period_checked == [5]

    async def test_one_stale_tool_stops_all(self, store):
        store.add(1, "a", "new")
        store.add(2, "b", "changed")
        response = await _approve_all([{"tool_id": 1, "offered_hash": NEW}, {"tool_id": 2, "offered_hash": OLD}])
        assert response.status_code == 409
        assert _json(response) == {"detail": STALE_DETAIL, "tools": ["b"]}
        assert store.wrote() == [] and store.session.commits == 0

    async def test_tool_of_another_server_is_not_found(self, store):
        store.add(1, "a", "new")
        store.add(2, "b", "new", server_id=6)
        with pytest.raises(HTTPException) as error:
            await _approve_all([{"tool_id": 1, "offered_hash": NEW}, {"tool_id": 2, "offered_hash": NEW}])
        assert error.value.status_code == 404 and store.wrote() == []

    async def test_unknown_server(self, store):
        with pytest.raises(HTTPException) as error:
            await _approve_all([{"tool_id": 1, "offered_hash": NEW}], server_id=9)
        assert error.value.status_code == 404

    @pytest.mark.parametrize(
        "tools",
        [None, [], "x", ["x"], [{}], [{"tool_id": "1", "offered_hash": NEW}], [{"tool_id": True, "offered_hash": NEW}],
         [{"tool_id": 2**31, "offered_hash": NEW}], [{"tool_id": 1}], [{"tool_id": 1, "offered_hash": NEW}] * 2],
    )
    async def test_bad_body(self, store, tools):
        with pytest.raises(HTTPException) as error:
            await _approve_all(tools)
        assert error.value.status_code == 400 and store.calls == []

    async def test_servers_are_locked_in_id_order(self, store):
        store.add(1, "a", "new", server_id=6)
        store.add(2, "b", "new", server_id=5)
        await defs.decide_definitions(
            ORG, ADMIN, [{"tool_id": i, "offered_hash": NEW} for i in (1, 2)], approve=True
        )
        assert [call[1] for call in store.calls if call[0] == "lock_server"] == [5, 6]


@pytest.mark.parametrize("role", ["Editor", "Reviewer", "Auditor", ""])
async def test_only_admins_decide(store, role):
    store.add(1, "search", "new")
    for call in (_approve(role=role), _reject(role=role), _approve_all([{"tool_id": 1, "offered_hash": NEW}], role=role)):
        with pytest.raises(HTTPException) as error:
            await call
        assert error.value.status_code == 403
    assert store.calls == []


@pytest.mark.parametrize("tool_id", [0, -1, 2**31, 10**30])
@pytest.mark.parametrize("decide", [_approve, _reject])
async def test_an_id_outside_the_range_is_not_found(store, decide, tool_id):
    with pytest.raises(HTTPException) as error:
        await decide(tool_id)
    assert (error.value.status_code, error.value.detail) == (404, "Tool not found")
    assert store.calls == []


class TestApprovalRequest:
    """A request for a call is only stored for the tool as the call found it."""

    DATA = {"agent_key_id": 5, "tool_id": 2, "tool_name": "t", "arguments": {}, "approved_definition_id": 20}

    def _session(self, monkeypatch, tool):
        rows = SimpleNamespace(first=lambda: tool)
        created = SimpleNamespace(first=lambda: {"id": 88})
        session = FakeSession(
            [SimpleNamespace(mappings=lambda: rows), SimpleNamespace(mappings=lambda: created)]
        )
        monkeypatch.setattr(approvals, "get_db", make_get_db(session))
        return session

    async def test_stored_while_the_definition_is_the_same(self, monkeypatch):
        session = self._session(monkeypatch, {"approved_definition_id": 20})
        assert await approvals.create_approval_request(ORG, self.DATA) == {"id": 88}
        (check, params), (insert, _) = session.queries
        # Waits for a decision under way, which holds the row FOR UPDATE.
        assert "FOR SHARE" in check and "organization_id = :org_id" in check
        assert params == {"org_id": ORG, "tool_id": 2}
        assert "INSERT INTO ai_gateway_mcp_approval_requests" in insert and session.commits == 1

    @pytest.mark.parametrize("tool", [{"approved_definition_id": 21}, {"approved_definition_id": None}, None])
    async def test_refused_after_another_approval(self, monkeypatch, tool):
        session = self._session(monkeypatch, tool)
        with pytest.raises(approvals.DefinitionChanged):
            await approvals.create_approval_request(ORG, self.DATA)
        assert len(session.queries) == 1 and session.commits == 0

    async def test_a_native_call_has_no_tool_to_compare(self, monkeypatch):
        session = FakeSession([SimpleNamespace(mappings=lambda: SimpleNamespace(first=lambda: {"id": 9}))])
        monkeypatch.setattr(approvals, "get_db", make_get_db(session))
        assert await approvals.create_approval_request(ORG, {"tool_id": None, "tool_name": "Bash"}) == {"id": 9}


class TestStatements:
    async def test_approving_clears_older_approvals_and_announcements(self):
        session = FakeSession()
        await defs.approve_definition(session, ORG, 2, 3, ADMIN, "", {})
        [(sql, params)] = [(" ".join(s.split()), p) for s, p in session.queries if "announced_at = NULL" in s]
        assert "decision = NULL, decided_by = NULL, decided_at = NULL, announced_at = NULL" in sql
        assert "id <> :definition_id" in sql and "tool_id = :tool_id" in sql
        assert "decision IS DISTINCT FROM 'rejected'" in sql
        assert params == {"org_id": ORG, "tool_id": 2, "definition_id": 3}

    async def test_approving_clears_the_upgrade_mark_of_that_definition_only(self):
        session = FakeSession()
        await defs.approve_definition(session, ORG, 2, 3, ADMIN, "", {})
        [(sql, params)] = [(" ".join(s.split()), p) for s, p in session.queries if "from_upgrade" in s]
        assert "SET decision = 'approved'" in sql and "from_upgrade = FALSE" in sql
        assert "organization_id = :org_id AND id = :definition_id AND tool_id = :tool_id" in sql
        assert params == {"org_id": ORG, "tool_id": 2, "definition_id": 3, "user_id": ADMIN}

    async def test_open_requests_of_the_tool_end_now(self):
        session = FakeSession()
        await approvals.end_open_requests(session, ORG, 2)
        [(sql, params)] = session.queries
        sql = " ".join(sql.split())
        assert "SET expires_at = NOW()" in sql and "organization_id = :org_id AND tool_id = :tool_id" in sql
        assert "status IN ('pending', 'approved') AND expires_at > NOW()" in sql
        assert params == {"org_id": ORG, "tool_id": 2} and session.commits == 0

    async def test_tool_rows_are_locked(self):
        class Session(FakeSession):
            async def execute(self, statement, params=None):
                await super().execute(statement, params)
                return SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: []))

        session = Session()
        await defs.lock_tools(session, ORG, [1])
        assert "FOR UPDATE OF t" in session.queries[0][0]

    async def test_stats_leave_out_definition_rows(self, monkeypatch):
        assert set(audit.DEFINITION_STATUSES) == {
            review_rules.TOOL_NEW, review_rules.TOOL_CHANGED, review_rules.TOOL_RESTORED,
            review_rules.TOOL_APPROVED, review_rules.TOOL_REJECTED, review_rules.TOOL_REMOVED,
        }
        assert audit.NON_CALL_STATUSES == audit.DECISION_STATUSES + audit.DEFINITION_STATUSES

        class Session(FakeSession):
            async def execute(self, statement, params=None):
                await super().execute(statement, params)
                rows = SimpleNamespace(first=lambda: None, all=lambda: [], fetchone=lambda: None)
                return SimpleNamespace(mappings=lambda: rows)

        session = Session()
        monkeypatch.setattr(audit, "get_db", make_get_db(session))
        for call in (audit.get_audit_stats(ORG), audit.get_audit_stats_by_tool(ORG),
                     audit.get_audit_stats_by_agent(ORG), audit.get_agent_activity(ORG, 3)):
            await call
        assert len(session.queries) == 6
        for sql, params in session.queries:
            assert "result_status <> ALL(:non_call_statuses)" in sql
            assert params["non_call_statuses"] == list(audit.NON_CALL_STATUSES)


def _row(tool_id=1, state="changed", **over):
    return {
        "id": tool_id, "tool_name": "search", "server_slug": "s", "is_active": True, "review_state": state,
        "hold_on_change": False, "on_tool_change": "hold", "offered_hash": NEW,
        "approved_definition": {"description": "old"}, "offered_definition": {"description": "offered text"}, **over,
    }


class TestLists:
    async def _list(self, monkeypatch, rows, role="Admin", by_server=False):
        seen = {}

        async def fetch(*args, with_definitions=False):
            seen["with_definitions"] = with_definitions
            # As the query does: no definitions unless they are asked for.
            hidden = {} if with_definitions else {"approved_definition": None, "offered_definition": None}
            return [{**row, **hidden} for row in rows]

        monkeypatch.setattr(tools_router, "get_all_tools", fetch)
        monkeypatch.setattr(tools_router, "get_tools_by_server", fetch)
        call = tools_router.list_tools_by_server(5, _request(role=role)) if by_server else tools_router.list_tools(
            _request(role=role)
        )
        out = (await call)["tools"]
        assert seen["with_definitions"] is (role == "Admin")
        return out

    @pytest.mark.parametrize("by_server", [False, True])
    async def test_admin_sees_both_definitions(self, monkeypatch, by_server):
        [tool] = await self._list(monkeypatch, [_row()], by_server=by_server)
        assert tool["offered_definition"] == {"description": "offered text"}
        assert tool["approved_definition"] == {"description": "old"}
        assert (tool["offered_hash"], tool["review_state"]) == (NEW, "changed")

    @pytest.mark.parametrize("by_server", [False, True])
    @pytest.mark.parametrize("role", ["Editor", "Reviewer", "Auditor", ""])
    async def test_other_roles_see_the_state_only(self, monkeypatch, role, by_server):
        [tool] = await self._list(monkeypatch, [_row(state="new")], role, by_server)
        assert "offered_definition" not in tool and "approved_definition" not in tool
        assert (tool["review_state"], tool["available"], tool["needs_review"]) == ("new", False, True)

    @pytest.mark.parametrize(
        "over, available, needs_review",
        [
            ({"state": "approved"}, True, False),
            ({"state": "changed"}, False, True),
            ({"state": "changed", "on_tool_change": "alert"}, True, True),
            ({"state": "changed", "on_tool_change": "alert", "hold_on_change": True}, False, True),
            ({"state": "new", "on_tool_change": "alert"}, False, True),
            ({"state": "rejected"}, False, False),
            ({"state": "approved", "is_active": False}, False, False),
            ({"state": "changed", "is_active": False}, False, False),
        ],
    )
    async def test_available_and_needs_review(self, monkeypatch, over, available, needs_review):
        [tool] = await self._list(monkeypatch, [_row(**over)])
        assert (tool["available"], tool["needs_review"]) == (available, needs_review)

    @pytest.mark.parametrize("by_server", [False, True])
    @pytest.mark.parametrize("role", ["Admin", "Auditor"])
    @pytest.mark.parametrize(
        "state, from_upgrade, accepted",
        [("approved", True, True), ("approved", False, False), ("approved", None, False),
         ("changed", True, False), ("rejected", True, False), ("new", None, False)],
    )
    async def test_accepted_at_upgrade(self, monkeypatch, state, from_upgrade, accepted, role, by_server):
        [tool] = await self._list(monkeypatch, [_row(state=state, from_upgrade=from_upgrade)], role, by_server)
        assert tool["accepted_at_upgrade"] is accepted and "from_upgrade" not in tool

    async def test_definitions_are_read_only_on_request(self, monkeypatch):
        class Session(FakeSession):
            async def execute(self, statement, params=None):
                await super().execute(statement, params)
                return SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: []))

        session = Session()
        monkeypatch.setattr(tools_crud, "get_db", make_get_db(session))
        await tools_crud.get_all_tools(ORG, active_servers_only=True)
        await tools_crud.get_all_tools(ORG, with_definitions=True)
        await tools_crud.get_tools_by_server(ORG, 5)
        assert [params["with_definitions"] for _, params in session.queries] == [False, True, False]
        for sql, _ in session.queries:
            assert "review_state =" not in sql  # tools in every state are returned
            assert "a.from_upgrade" in sql
            for alias in ("a", "o"):
                assert f"{alias}.organization_id = t.organization_id" in sql


@pytest.fixture
def servers(monkeypatch):
    state = SimpleNamespace(saved=None, existing={"id": 9, "name": "S", "slug": "s", "url": "https://a/mcp",
                                                  "auth_type": "none", "auth_config": {}, "is_active": True,
                                                  "approval_status": "active", "on_tool_change": "hold"})

    async def save(org_id, *args):
        state.saved = args[-1]
        return {**state.existing, **args[-1]}

    crud = servers_router.mcp_servers_crud
    monkeypatch.setattr(crud, "get_mcp_server", AsyncMock(side_effect=lambda *a, **k: dict(state.existing)))
    monkeypatch.setattr(crud, "create_mcp_server", save)
    monkeypatch.setattr(crud, "update_mcp_server", save)
    monkeypatch.setattr(servers_router, "run_discovery", AsyncMock(return_value=servers_router.SKIPPED))
    monkeypatch.setattr(servers_router, "_safe_url", AsyncMock(side_effect=lambda url: url))
    state.notify = AsyncMock()
    monkeypatch.setattr(servers_router, "notify_config_change", state.notify)
    return state


BODY = {"name": "S", "slug": "s", "url": "https://a/mcp"}


class TestOnToolChange:
    async def test_admin_chooses_it_for_a_new_server(self, servers):
        await servers_router.create_mcp_server(_request({**BODY, "on_tool_change": "alert"}))
        assert servers.saved["on_tool_change"] == "alert"

    @pytest.mark.parametrize("value", ["x", None, "", 1, ["hold"]])
    async def test_other_values_are_refused(self, servers, value):
        for call in (
            servers_router.create_mcp_server(_request({**BODY, "on_tool_change": value})),
            servers_router.update_mcp_server(9, _request({"on_tool_change": value})),
        ):
            with pytest.raises(HTTPException) as error:
                await call
            assert error.value.status_code == 400
        assert servers.saved is None

    @pytest.mark.parametrize("role", ["Editor", "Admin"])
    @pytest.mark.parametrize("value", ["alert", "x"])
    async def test_a_submission_always_starts_on_hold(self, servers, monkeypatch, role, value):
        await servers_router.submit_mcp_server(_request({**BODY, "on_tool_change": value}, role))
        assert "on_tool_change" not in servers.saved

        row = {"id": 1}
        session = FakeSession([FakeResult(row)])
        session.execute = AsyncMock(return_value=SimpleNamespace(mappings=lambda: SimpleNamespace(first=lambda: row)))
        monkeypatch.undo()
        monkeypatch.setattr(servers_crud, "get_db", make_get_db(session))
        await servers_crud.create_mcp_server(ORG, servers.saved)
        statement, params = session.execute.await_args.args
        assert ":on_tool_change" in str(statement) and params["on_tool_change"] == "hold"

    async def test_editor_cannot_change_it(self, servers):
        with pytest.raises(HTTPException) as error:
            await servers_router.update_mcp_server(9, _request({"on_tool_change": "alert"}, "Editor"))
        assert error.value.status_code == 403

    @pytest.mark.parametrize("body, actions", [
        ({"on_tool_change": "alert"}, ["tool_change_mode_changed"]),
        ({"on_tool_change": "alert", "name": "T"}, ["updated", "tool_change_mode_changed"]),
        ({"on_tool_change": "hold"}, ["updated"]),
        ({"name": "T"}, ["updated"]),
    ])
    async def test_a_change_has_a_notice_of_its_own(self, servers, body, actions):
        await servers_router.update_mcp_server(9, _request(body))
        assert servers.saved == body
        events = [call.args[2] for call in servers.notify.await_args_list]
        assert [event["action"] for event in events] == actions
        if "tool_change_mode_changed" in actions:
            assert (events[-1]["oldMode"], events[-1]["newMode"], events[-1]["email"]) == ("hold", "alert", True)

    @pytest.mark.parametrize("body, mode", [
        ({}, "hold until approved"),
        ({"on_tool_change": "alert"}, "alert and keep the approved version"),
    ])
    async def test_the_notice_of_a_new_server_names_it(self, servers, body, mode):
        await servers_router.create_mcp_server(_request({**BODY, **body}))
        event = servers.notify.await_args.args[2]
        assert (event["action"], event["detail"]) == ("created", f"When a tool changes: {mode}")

    async def test_update_writes_the_column(self, monkeypatch):
        session = FakeSession()
        session.execute = AsyncMock(
            return_value=SimpleNamespace(mappings=lambda: SimpleNamespace(first=lambda: {"id": 9}))
        )
        monkeypatch.setattr(servers_crud, "get_db", make_get_db(session))
        await servers_crud.update_mcp_server(ORG, 9, {"on_tool_change": "alert", "baseline_at": "x"})
        statement, params = session.execute.await_args.args
        assert "on_tool_change = :on_tool_change" in str(statement) and "baseline_at" not in str(statement)
        assert params["on_tool_change"] == "alert"

    async def test_server_queries_return_the_review_fields(self, monkeypatch):
        seen = []

        async def execute(statement, params=None):
            seen.append(" ".join(str(statement).split()))
            return SimpleNamespace(mappings=lambda: SimpleNamespace(first=lambda: None, all=lambda: []))

        monkeypatch.setattr(servers_crud, "get_db", make_get_db(SimpleNamespace(execute=execute)))
        await servers_crud.get_all_mcp_servers(ORG)
        await servers_crud.get_mcp_server(ORG, 9)
        await servers_crud.get_mcp_server_by_slug(ORG, "s")
        for sql in seen:
            for column in ("s.on_tool_change", "s.baseline_at", "s.last_tool_check_at"):
                assert column in sql
            assert "t.is_active = true AND t.review_state IN ('new', 'changed') ) AS tools_to_review" in sql
