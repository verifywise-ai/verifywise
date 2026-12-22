"""MCP server approval: Editors submit, Admins approve or reject, and only
approved servers are discovered or serve tools to agents.

No live services: CRUD, discovery and notifications are replaced with fakes;
the SQL tests capture the statement and its parameters."""

import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-32-chars-long!!")
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

import pytest
from fastapi import HTTPException

import crud.mcp_servers as servers_crud
import crud.mcp_tools as tools_crud
import routers.mcp_servers as router
import services.mcp_proxy_service as proxy_svc
from utils.notifications import config_event

pytestmark = pytest.mark.asyncio

OK = {"status": "success", "tools_discovered": 2, "changes": None, "error": None}


def _request(body=None, role="Admin", user_id=7):
    return SimpleNamespace(
        state=SimpleNamespace(organization_id=1, user_id=user_id, role=role),
        json=AsyncMock(return_value=body or {}),
    )


def _row(**over):
    base = {
        "id": 9, "name": "S", "slug": "s", "url": "https://a/mcp", "auth_type": "none",
        "auth_config": {}, "is_active": True, "health_status": "unknown", "tool_count": 0,
        "last_discovery_error": None, "approval_status": "active",
        "submitted_by": None, "submitted_by_name": None, "submitted_at": None,
        "reviewed_by": None, "reviewed_by_name": None, "reviewed_at": None, "review_notes": None,
    }
    base.update(over)
    return base


@pytest.fixture
def fakes(monkeypatch):
    state = SimpleNamespace(
        row=_row(), saved=None, updated=None, discovery=[], approvals=[],
        withdrawn=[], refs=[], withdraw_result=None, scopes=[],
    )

    async def get_one(org_id, server_id, **scope):
        state.scopes.append(scope)
        return dict(state.row)

    async def get_all(org_id, **scope):
        state.scopes.append(scope)
        return [dict(state.row)]

    async def create(org_id, data):
        state.saved = data
        state.row = {**_row(), **data, "id": 9}
        return dict(state.row)

    async def update(org_id, server_id, data):
        state.updated = data
        state.row = {**state.row, **data}
        return dict(state.row)

    async def set_approval(org_id, server_id, status, reviewer_id, notes):
        state.approvals.append((org_id, server_id, status, reviewer_id, notes))
        state.row = {**state.row, "approval_status": status, "reviewed_by": reviewer_id,
                     "review_notes": notes}
        return dict(state.row)

    async def withdraw(org_id, server_id, user_id):
        state.withdrawn.append((org_id, server_id, user_id))
        return state.withdraw_result

    async def refs(org_id, slug):
        state.refs_asked = (org_id, slug)
        return list(state.refs)

    async def discover(org_id, server, budget, *, actor_user_id):
        state.discovery_actor = actor_user_id
        state.discovery.append(server["id"])
        return OK

    monkeypatch.setattr(router.mcp_servers_crud, "get_mcp_server", get_one)
    monkeypatch.setattr(router.mcp_servers_crud, "get_all_mcp_servers", get_all)
    monkeypatch.setattr(router.mcp_servers_crud, "create_mcp_server", create)
    monkeypatch.setattr(router.mcp_servers_crud, "update_mcp_server", update)
    monkeypatch.setattr(router.mcp_servers_crud, "set_server_approval", set_approval)
    monkeypatch.setattr(router.mcp_servers_crud, "withdraw_submission", withdraw)
    monkeypatch.setattr(router.mcp_servers_crud, "prefixed_references", refs)
    monkeypatch.setattr(router, "run_discovery", discover)
    state.notify = AsyncMock()
    monkeypatch.setattr(router, "notify_config_change", state.notify)
    return state


def _events(state):
    return [c.args[2] for c in state.notify.call_args_list]


def _capture_db(monkeypatch, module, rows=None, first=None):
    """Replace module.get_db; record every (sql, params) executed."""
    queries = []
    db = MagicMock()

    async def execute(stmt, params=None):
        queries.append((str(stmt), params))
        result = MagicMock()
        result.mappings.return_value.all.return_value = rows or []
        result.mappings.return_value.first.return_value = first
        result.fetchall.return_value = [(r,) for r in (rows or [])]
        return result

    db.execute = execute
    db.commit = AsyncMock()

    @asynccontextmanager
    async def get_db():
        yield db

    monkeypatch.setattr(module, "get_db", get_db)
    return queries


NEW = {"name": "S", "slug": "s", "url": "https://a/mcp", "auth_type": "none"}


class TestSubmit:
    async def test_editor_submits_pending_no_discovery(self, fakes):
        body = {**NEW, "approval_status": "active", "reviewed_by": 1}
        out = await router.submit_mcp_server(_request(body, role="Editor"))
        assert fakes.saved["approval_status"] == "pending_review"
        assert fakes.saved["submitted_by"] == 7 and fakes.saved["created_by"] == 7
        assert fakes.saved["submitted_at"] is not None
        assert "reviewed_by" not in fakes.saved
        assert fakes.discovery == []
        assert out["server"]["approval_status"] == "pending_review"
        assert [e["action"] for e in _events(fakes)] == ["submitted"]

    async def test_submit_validates_like_create(self, fakes):
        with pytest.raises(HTTPException) as e:
            await router.submit_mcp_server(_request({**NEW, "slug": "Bad Slug"}, role="Editor"))
        assert e.value.status_code == 400 and fakes.saved is None

    async def test_auditor_cannot_submit(self, fakes):
        with pytest.raises(HTTPException) as e:
            await router.submit_mcp_server(_request(NEW, role="Auditor"))
        assert e.value.status_code == 403

    async def test_editor_cannot_use_admin_create(self, fakes):
        with pytest.raises(HTTPException) as e:
            await router.create_mcp_server(_request(NEW, role="Editor"))
        assert e.value.status_code == 403
        assert fakes.saved is None

    async def test_admin_create_is_active_whatever_the_body_says(self, fakes):
        body = {**NEW, "approval_status": "pending_review", "submitted_by": 3}
        await router.create_mcp_server(_request(body))
        assert fakes.saved["approval_status"] == "active"
        assert fakes.saved.get("submitted_by") is None
        assert fakes.discovery == [9]

    async def test_submit_event_emails(self):
        assert config_event("mcp_server", "submitted", "S", 9)["email"] is True
        assert config_event("mcp_server", "rejected", "S", 9)["email"] is True
        assert config_event("mcp_server", "approved", "S", 9)["email"] is False
        assert config_event("mcp_server", "withdrawn", "S", 9)["email"] is False

    async def test_editor_may_discover_oauth(self, fakes, monkeypatch):
        monkeypatch.setattr(router, "discover_token_endpoint", AsyncMock(return_value={"token_url": "t"}))
        out = await router.discover_oauth(_request({"url": "https://a/mcp"}, role="Editor"))
        assert out == {"token_url": "t"}
        with pytest.raises(HTTPException) as e:
            await router.discover_oauth(_request({"url": "https://a/mcp"}, role="Auditor"))
        assert e.value.status_code == 403


class TestReview:
    async def test_admin_approves_runs_discovery(self, fakes):
        fakes.row = _row(approval_status="pending_review", submitted_by=5)
        out = await router.approve_mcp_server(9, _request())
        assert fakes.approvals == [(1, 9, "active", 7, None)]
        assert fakes.discovery == [9]
        assert fakes.discovery_actor == 7
        assert out["discovery"] == OK
        assert [e["action"] for e in _events(fakes)] == ["approved"]

    async def test_approve_rejected_server_is_allowed(self, fakes):
        fakes.row = _row(approval_status="rejected")
        await router.approve_mcp_server(9, _request())
        assert fakes.approvals[0][2] == "active"

    async def test_approve_inactive_server_skips_discovery(self, fakes):
        fakes.row = _row(approval_status="pending_review", is_active=False)
        out = await router.approve_mcp_server(9, _request())
        assert fakes.discovery == [] and out["discovery"]["status"] == "skipped"

    async def test_approve_active_is_409(self, fakes):
        with pytest.raises(HTTPException) as e:
            await router.approve_mcp_server(9, _request())
        assert e.value.status_code == 409
        assert fakes.approvals == [] and fakes.discovery == []

    async def test_editor_cannot_approve_or_reject(self, fakes):
        fakes.row = _row(approval_status="pending_review")
        for call in (router.approve_mcp_server, router.reject_mcp_server):
            with pytest.raises(HTTPException) as e:
                await call(9, _request(role="Editor"))
            assert e.value.status_code == 403
        assert fakes.approvals == []

    async def test_reject_active_server_takes_tools_out(self, fakes, monkeypatch):
        out = await router.reject_mcp_server(9, _request({"notes": "  Unknown vendor "}))
        assert fakes.approvals == [(1, 9, "rejected", 7, "Unknown vendor")]
        assert out["server"]["approval_status"] == "rejected"
        event = _events(fakes)[0]
        assert event["action"] == "rejected" and event["email"] is True

        # Agent-facing tools/list and tools/call both skip unapproved servers.
        listed = _capture_db(monkeypatch, tools_crud)
        await tools_crud.get_all_tools(1, active_servers_only=True)
        assert "s.approval_status = 'active'" in listed[0][0]
        assert listed[0][1]["active_servers_only"] is True

        resolved = _capture_db(monkeypatch, proxy_svc)
        with pytest.raises(ValueError):
            await proxy_svc.resolve_tool(1, "s-search", reachable=lambda r: True)
        assert "s.approval_status = 'active'" in resolved[0][0]

    async def test_reject_pending_without_notes(self, fakes):
        fakes.row = _row(approval_status="pending_review")
        await router.reject_mcp_server(9, _request())
        assert fakes.approvals == [(1, 9, "rejected", 7, None)]

    async def test_reject_rejected_is_409(self, fakes):
        fakes.row = _row(approval_status="rejected")
        with pytest.raises(HTTPException) as e:
            await router.reject_mcp_server(9, _request())
        assert e.value.status_code == 409

    @pytest.mark.parametrize("notes", ["x" * 1001, 42])
    async def test_reject_bad_notes_is_400(self, fakes, notes):
        with pytest.raises(HTTPException) as e:
            await router.reject_mcp_server(9, _request({"notes": notes}))
        assert e.value.status_code == 400 and fakes.approvals == []

    async def test_review_lost_race_is_409(self, fakes, monkeypatch):
        fakes.row = _row(approval_status="pending_review")
        monkeypatch.setattr(router.mcp_servers_crud, "set_server_approval", AsyncMock(return_value=None))
        with pytest.raises(HTTPException) as e:
            await router.approve_mcp_server(9, _request())
        assert e.value.status_code == 409 and fakes.discovery == []

    async def test_review_unknown_server_is_404(self, fakes, monkeypatch):
        monkeypatch.setattr(router.mcp_servers_crud, "get_mcp_server", AsyncMock(return_value=None))
        with pytest.raises(HTTPException) as e:
            await router.approve_mcp_server(9, _request())
        assert e.value.status_code == 404


class TestWithdraw:
    async def test_editor_withdraws_only_own(self, fakes, monkeypatch):
        # Not theirs, or not pending (active or rejected): the CRUD matches nothing -> 404.
        with pytest.raises(HTTPException) as e:
            await router.withdraw_mcp_server_submission(9, _request(role="Editor", user_id=5))
        assert e.value.status_code == 404
        assert e.value.detail == "Pending submission not found"
        assert fakes.withdrawn == [(1, 9, 5)] and fakes.notify.call_count == 0

        fakes.withdraw_result = {"id": 9, "name": "S"}
        out = await router.withdraw_mcp_server_submission(9, _request(role="Editor", user_id=5))
        assert out == {"deleted": True, "server_id": 9}
        assert [e["action"] for e in _events(fakes)] == ["withdrawn"]

        with pytest.raises(HTTPException) as e:
            await router.withdraw_mcp_server_submission(9, _request(role="Auditor"))
        assert e.value.status_code == 403

    async def test_withdraw_sql_is_scoped_to_own_pending(self, monkeypatch):
        queries = _capture_db(monkeypatch, servers_crud, first=None)
        assert await servers_crud.withdraw_submission(1, 9, 5) is None
        sql, params = queries[0]
        assert "DELETE FROM ai_gateway_mcp_servers" in sql
        for clause in ("organization_id = :org_id", "id = :server_id",
                       "submitted_by = :user_id", "approval_status = 'pending_review'"):
            assert clause in sql
        assert "<> 'active'" not in sql
        assert params == {"org_id": 1, "server_id": 9, "user_id": 5}


class TestDiscoveryGate:
    async def test_discover_refused_when_not_approved(self, fakes):
        fakes.row = _row(approval_status="pending_review")
        with pytest.raises(HTTPException) as e:
            await router.discover_server_tools(9, _request())
        assert e.value.status_code == 409
        assert e.value.detail == "This server is not approved"
        assert fakes.discovery == []

    async def test_patch_of_unapproved_server_does_not_discover(self, fakes):
        fakes.row = _row(approval_status="rejected")
        out = await router.update_mcp_server(9, _request({"url": "https://b/mcp"}))
        assert fakes.discovery == [] and out["discovery"]["status"] == "skipped"

    async def test_patch_of_approved_server_still_discovers(self, fakes):
        await router.update_mcp_server(9, _request({"url": "https://b/mcp"}))
        assert fakes.discovery == [9]

    async def test_patch_cannot_set_approval_fields(self, monkeypatch):
        queries = _capture_db(monkeypatch, servers_crud, first=None)
        await servers_crud.update_mcp_server(1, 9, {
            "approval_status": "active", "reviewed_by": 1, "submitted_by": 2, "review_notes": "x",
        })
        # No updatable field: only the read-back SELECT runs, no UPDATE.
        assert len(queries) == 1 and "UPDATE" not in queries[0][0]


class TestSlugEdit:
    async def test_slug_change_refused_with_prefixed_refs(self, fakes):
        fakes.refs = ["Read only", "build-bot"]
        with pytest.raises(HTTPException) as e:
            await router.update_mcp_server(9, _request({"slug": "new"}))
        assert e.value.status_code == 409
        assert e.value.detail == (
            "Tool lists still name tools as 's-…': Read only, build-bot. Update them first."
        )
        assert fakes.refs_asked == (1, "s")
        assert fakes.updated is None

    async def test_slug_change_allowed_without_refs(self, fakes):
        await router.update_mcp_server(9, _request({"slug": "new"}))
        assert fakes.updated["slug"] == "new"

    async def test_slug_change_to_a_taken_slug_is_409(self, fakes, monkeypatch):
        from sqlalchemy.exc import IntegrityError

        async def taken(org_id, server_id, data):
            raise IntegrityError("UPDATE", {}, Exception("duplicate key"))

        monkeypatch.setattr(router.mcp_servers_crud, "update_mcp_server", taken)
        with pytest.raises(HTTPException) as e:
            await router.update_mcp_server(9, _request({"slug": "jira"}))
        assert e.value.status_code == 409
        assert e.value.detail == "Slug 'jira' already exists"
        assert fakes.notify.call_count == 0

    async def test_unchanged_slug_skips_the_check(self, fakes):
        fakes.refs = ["Read only"]
        await router.update_mcp_server(9, _request({"slug": "s", "name": "T"}))
        assert fakes.updated["name"] == "T"

    async def test_prefixed_references_sql_matches_literal_prefix(self, monkeypatch):
        queries = _capture_db(monkeypatch, servers_crud, rows=["Read only", "build-bot"])
        names = await servers_crud.prefixed_references(1, "my_srv%")
        assert names == ["Read only", "build-bot"]
        sql, params = queries[0]
        assert params == {"org_id": 1, "prefix": "my_srv%-"}
        assert "LIKE" not in sql
        assert "left(e, length(:prefix)) = :prefix" in sql
        assert sql.count("organization_id = :org_id") == 2
        for column in ("r.allowed_tools", "k.allowed_tools", "k.blocked_tools"):
            assert column in sql


class TestReadShape:
    async def test_reads_select_approval_fields(self, monkeypatch):
        queries = _capture_db(monkeypatch, servers_crud, rows=[], first=None)
        await servers_crud.get_all_mcp_servers(1)
        await servers_crud.get_mcp_server(1, 9)
        await servers_crud.get_mcp_server_by_slug(1, "s")
        for sql, _ in queries:
            for column in ("s.approval_status", "s.submitted_by", "submitted_by_name",
                           "s.submitted_at", "s.reviewed_by", "reviewed_by_name",
                           "s.reviewed_at", "s.review_notes"):
                assert column in sql
            assert "s.organization_id = :org_id" in sql

    async def test_set_approval_sql_checks_the_from_state(self, monkeypatch):
        queries = _capture_db(monkeypatch, servers_crud, first=None)
        assert await servers_crud.set_server_approval(1, 9, "active", 7, None) is None
        sql, params = queries[0]
        assert "organization_id = :org_id" in sql and "id = :server_id" in sql
        assert "approval_status = ANY(CAST(:from_statuses AS text[]))" in sql
        assert params["from_statuses"] == ["pending_review", "rejected"]
        assert params["status"] == "active" and params["reviewer_id"] == 7

        await servers_crud.set_server_approval(1, 9, "rejected", 7, "n")
        assert queries[1][1]["from_statuses"] == ["pending_review", "active"]

        with pytest.raises(ValueError):
            await servers_crud.set_server_approval(1, 9, "pending_review", 7, None)


class TestVisibility:
    """GET scope: Admins see every server; other roles see approved servers and
    their own submissions. The rule itself runs in SQL (see the reads test
    below and test_tool_roles_db.py::test_server_visibility_by_role)."""

    @pytest.mark.parametrize("role,is_admin", [("Admin", True), ("Editor", False), ("Auditor", False)])
    async def test_reads_pass_the_viewer_scope(self, fakes, role, is_admin):
        await router.list_mcp_servers(_request(role=role, user_id=5))
        await router.get_mcp_server(9, _request(role=role, user_id=5))
        assert fakes.scopes == [{"viewer_id": 5, "is_admin": is_admin}] * 2

    async def test_hidden_server_by_id_is_404(self, fakes, monkeypatch):
        monkeypatch.setattr(router.mcp_servers_crud, "get_mcp_server", AsyncMock(return_value=None))
        with pytest.raises(HTTPException) as e:
            await router.get_mcp_server(9, _request(role="Editor", user_id=5))
        assert e.value.status_code == 404 and e.value.detail == "MCP server not found"

    async def test_read_sql_scopes_non_admins(self, monkeypatch):
        queries = _capture_db(monkeypatch, servers_crud, rows=[], first=None)
        await servers_crud.get_all_mcp_servers(1, viewer_id=5, is_admin=False)
        await servers_crud.get_mcp_server(1, 9, viewer_id=5, is_admin=False)
        for sql, params in queries:
            assert "CAST(:is_admin AS boolean)" in sql
            assert "OR s.approval_status = 'active'" in sql
            assert "OR s.submitted_by = CAST(:viewer_id AS integer)" in sql
            assert params["is_admin"] is False and params["viewer_id"] == 5

    async def test_internal_reads_default_to_the_admin_view(self, monkeypatch):
        queries = _capture_db(monkeypatch, servers_crud, rows=[], first=None)
        await servers_crud.get_mcp_server(1, 9)
        assert queries[0][1]["is_admin"] is True
