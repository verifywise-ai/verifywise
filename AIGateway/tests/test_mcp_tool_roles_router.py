"""Tool roles API (/mcp/tool-roles) and role assignment on agent keys.

No live services: the CRUD functions and notifications are replaced with
fakes, and requests go through the app with the headers the backend sends."""

import os
import sys
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.mcp_agent_keys as keys_router  # noqa: E402
import routers.mcp_tool_roles as roles_router  # noqa: E402
import utils.mcp_validation as mcp_validation  # noqa: E402
from app import app  # noqa: E402
from config import settings  # noqa: E402

KEY = "tool-roles-test-key"
ROLES = {
    1: {"id": 1, "name": "readers", "max_risk_level": "low", "allowed_server_ids": [], "allowed_tools": []},
    2: {"id": 2, "name": "deployers", "max_risk_level": "high", "allowed_server_ids": [], "allowed_tools": []},
    3: {"id": 3, "name": "auditors", "max_risk_level": "medium", "allowed_server_ids": [], "allowed_tools": []},
}


def _headers(role="Admin"):
    return {
        "x-internal-key": KEY,
        "x-organization-id": "1",
        "x-user-id": "7",
        "x-role": role,
    }


def _events(mock):
    return [c.kwargs["event"] for c in mock.await_args_list]


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(settings, "ai_gateway_internal_key", KEY)
    return TestClient(app)


@pytest.fixture
def roles(monkeypatch):
    """Fake role CRUD. Records the writes it is asked for."""
    state = {"created": None, "updated": None, "deleted": None, "create_error": None}

    async def list_tool_roles(org_id):
        return [{**ROLES[1], "agent_keys": []}]

    async def get_tool_role(org_id, role_id):
        return {**ROLES[role_id], "agent_keys": []} if role_id in ROLES else None

    async def create_tool_role(org_id, data):
        if state["create_error"]:
            raise state["create_error"]
        state["created"] = (org_id, data)
        return {"id": 10, **data, "agent_keys": []}

    async def update_tool_role(org_id, role_id, data):
        state["updated"] = (org_id, role_id, data)
        return {**ROLES[role_id], **data, "agent_keys": []} if role_id in ROLES else None

    async def delete_tool_role(org_id, role_id):
        state["deleted"] = (org_id, role_id)
        if role_id not in ROLES:
            return None
        return {**ROLES[role_id], "agent_keys": [{"id": 4, "name": "build-bot"}, {"id": 5, "name": "ci"}]}

    async def existing_server_ids(org_id, ids):
        return {i for i in ids if i in (20, 21)}

    for name, fn in {
        "list_tool_roles": list_tool_roles,
        "get_tool_role": get_tool_role,
        "create_tool_role": create_tool_role,
        "update_tool_role": update_tool_role,
        "delete_tool_role": delete_tool_role,
    }.items():
        monkeypatch.setattr(roles_router, name, fn)
    monkeypatch.setattr(mcp_validation, "get_existing_server_ids", existing_server_ids)
    notify = AsyncMock()
    monkeypatch.setattr(roles_router, "notify_config_change", notify)
    state["notify"] = notify
    return state


@pytest.fixture
def keys(monkeypatch):
    """Fake agent key and key-role CRUD."""
    state = {"key_roles": {4: [1]}, "set_calls": [], "created": None, "updated": None}

    async def existing_role_ids(org_id, ids):
        return {i for i in ids if i in ROLES}

    async def get_roles_by_ids(org_id, ids):
        return [ROLES[i] for i in sorted(set(ids)) if i in ROLES]

    async def get_key_roles(org_id, key_id):
        return [{"id": i, "name": ROLES[i]["name"]} for i in state["key_roles"].get(key_id, [])]

    def store_roles(org_id, key_id, role_ids):
        state["set_calls"].append((org_id, key_id, list(role_ids)))
        state["key_roles"][key_id] = list(role_ids)

    async def create_agent_key(org_id, data, role_ids=None):
        state["created"] = data
        if role_ids:
            store_roles(org_id, 4, role_ids)
        return {"id": 4, "name": data["name"], "plain_key": "sk-mcp-x"}

    async def update_agent_key(org_id, key_id, data, role_ids=None):
        state["updated"] = (data, role_ids)
        if key_id != 4 or (not data and role_ids is None):
            return None
        if role_ids is not None:
            store_roles(org_id, key_id, role_ids)
        return {"id": 4, "name": "build-bot", **data}

    for name, fn in {
        "existing_role_ids": existing_role_ids,
        "get_roles_by_ids": get_roles_by_ids,
        "get_key_roles": get_key_roles,
        "create_agent_key": create_agent_key,
        "update_agent_key": update_agent_key,
    }.items():
        monkeypatch.setattr(keys_router, name, fn)
    notify = AsyncMock()
    monkeypatch.setattr(keys_router, "notify_config_change", notify)
    state["notify"] = notify
    return state


# ---------------------------------------------------------------------------
# Tool roles
# ---------------------------------------------------------------------------


def test_editor_cannot_write_roles(client, roles):
    body = {"name": "ops", "max_risk_level": "low"}
    assert client.post("/internal/mcp/tool-roles", json=body, headers=_headers("Editor")).status_code == 403
    assert client.patch("/internal/mcp/tool-roles/1", json=body, headers=_headers("Editor")).status_code == 403
    assert client.delete("/internal/mcp/tool-roles/1", headers=_headers("Editor")).status_code == 403
    assert roles["created"] is None and roles["updated"] is None and roles["deleted"] is None
    roles["notify"].assert_not_awaited()


def test_reader_can_list(client, roles):
    res = client.get("/internal/mcp/tool-roles", headers=_headers("Auditor"))
    assert res.status_code == 200, res.text
    assert res.json()["data"] == [{**ROLES[1], "agent_keys": []}]


def test_reader_can_get_by_id(client, roles):
    res = client.get("/internal/mcp/tool-roles/2", headers=_headers("Editor"))
    assert res.status_code == 200, res.text
    assert res.json()["data"]["name"] == "deployers"
    assert client.get("/internal/mcp/tool-roles/99", headers=_headers("Auditor")).status_code == 404


def test_key_role_removed_after_validation_saves_nothing(client, keys, monkeypatch):
    """The key CRUD's own check (in the key's transaction) refuses a role
    deleted since validation: 400, and the router sends no event."""

    async def refuse(*args, **kwargs):
        raise ValueError("unknown tool roles: [2]")

    monkeypatch.setattr(keys_router, "create_agent_key", refuse)
    monkeypatch.setattr(keys_router, "update_agent_key", refuse)
    res = client.post("/internal/mcp/agent-keys", json={"name": "bot", "role_ids": [2]}, headers=_headers())
    assert res.status_code == 400
    res = client.patch("/internal/mcp/agent-keys/4", json={"role_ids": [2]}, headers=_headers())
    assert res.status_code == 400
    keys["notify"].assert_not_awaited()


@pytest.mark.parametrize(
    "body",
    [
        {"name": "ops"},
        {"name": "ops", "max_risk_level": "extreme"},
        {"name": "ops", "max_risk_level": "low", "allowed_tools": "deploy"},
        {"name": "x" * 256, "max_risk_level": "low"},
        {"name": "", "max_risk_level": "low"},
        {"name": "ops", "max_risk_level": "low", "allowed_tools": [""]},
        {"name": "ops", "max_risk_level": "low", "allowed_tools": [f"t{i}" for i in range(501)]},
        {"name": "ops", "max_risk_level": "low", "allowed_server_ids": [99]},
        {"name": "ops", "max_risk_level": "low", "description": "d" * 1001},
    ],
)
def test_create_validates(client, roles, body):
    res = client.post("/internal/mcp/tool-roles", json=body, headers=_headers())
    assert res.status_code == 400, res.text
    assert roles["created"] is None


def test_create_stores_role_and_notifies(client, roles):
    body = {
        "name": "ops",
        "description": "Runs deploys",
        "max_risk_level": "high",
        "allowed_server_ids": [20, 20, 21],
        "allowed_tools": ["deploy", "github-create_issue"],
    }
    res = client.post("/internal/mcp/tool-roles", json=body, headers=_headers())
    assert res.status_code == 201, res.text
    org_id, data = roles["created"]
    assert org_id == 1
    assert data["allowed_server_ids"] == [20, 21]
    assert data["created_by"] == 7
    [event] = _events(roles["notify"])
    assert (event["entityType"], event["action"], event["entityName"]) == ("Tool role", "created", "ops")
    assert event["email"] is False


def test_duplicate_name_409(client, roles):
    roles["create_error"] = IntegrityError("INSERT", {}, Exception("duplicate key"))
    res = client.post("/internal/mcp/tool-roles", json={"name": "ops", "max_risk_level": "low"}, headers=_headers())
    assert res.status_code == 409
    assert res.json()["detail"] == "A tool role named 'ops' already exists"
    roles["notify"].assert_not_awaited()


def test_patch_updates_given_fields(client, roles):
    res = client.patch("/internal/mcp/tool-roles/2", json={"max_risk_level": "critical"}, headers=_headers())
    assert res.status_code == 200, res.text
    assert roles["updated"] == (1, 2, {"max_risk_level": "critical"})
    [event] = _events(roles["notify"])
    assert (event["action"], event["entityName"]) == ("updated", "deployers")


def test_patch_unknown_role_404(client, roles):
    res = client.patch("/internal/mcp/tool-roles/99", json={"name": "x"}, headers=_headers())
    assert res.status_code == 404


def test_patch_null_risk_level_refused(client, roles):
    res = client.patch("/internal/mcp/tool-roles/2", json={"max_risk_level": None}, headers=_headers())
    assert res.status_code == 400
    assert roles["updated"] is None


def test_delete_role_reports_keys(client, roles):
    res = client.delete("/internal/mcp/tool-roles/2", headers=_headers())
    assert res.status_code == 200, res.text
    assert res.json() == {
        "deleted": True,
        "agent_keys": [{"id": 4, "name": "build-bot"}, {"id": 5, "name": "ci"}],
    }
    [event] = _events(roles["notify"])
    assert (event["action"], event["entityName"]) == ("deleted", "deployers")
    assert event["email"] is True


def test_delete_unknown_role_404(client, roles):
    res = client.delete("/internal/mcp/tool-roles/99", headers=_headers())
    assert res.status_code == 404
    roles["notify"].assert_not_awaited()


# ---------------------------------------------------------------------------
# Agent keys: role_ids
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "role_ids, detail",
    [
        ([1, 99], "role_ids contains unknown tool roles: [99]"),
        ([True], "role_ids must be an array of integers"),
        ("1", "role_ids must be an array"),
    ],
)
def test_key_role_ids_validated(client, keys, role_ids, detail):
    res = client.post(
        "/internal/mcp/agent-keys", json={"name": "bot", "role_ids": role_ids}, headers=_headers()
    )
    assert res.status_code == 400
    assert res.json()["detail"] == detail
    assert keys["created"] is None

    res = client.patch("/internal/mcp/agent-keys/4", json={"role_ids": role_ids}, headers=_headers())
    assert res.status_code == 400
    assert res.json()["detail"] == detail
    assert keys["set_calls"] == []


def test_key_create_assigns_roles(client, keys):
    res = client.post(
        "/internal/mcp/agent-keys", json={"name": "bot", "role_ids": [2, 1, 2]}, headers=_headers()
    )
    assert res.status_code == 201, res.text
    assert keys["set_calls"] == [(1, 4, [2, 1])]
    assert res.json()["data"]["role_ids"] == [1, 2]


def test_key_role_change_detail(client, keys):
    res = client.patch("/internal/mcp/agent-keys/4", json={"role_ids": [2, 3]}, headers=_headers())
    assert res.status_code == 200, res.text
    assert keys["set_calls"] == [(1, 4, [2, 3])]
    assert res.json()["data"]["role_ids"] == [2, 3]
    [event] = _events(keys["notify"])
    assert event["action"] == "updated"
    assert event["detail"] == "Tool roles: readers to auditors, deployers"


def test_key_role_cleared_detail(client, keys):
    res = client.patch("/internal/mcp/agent-keys/4", json={"role_ids": []}, headers=_headers())
    assert res.status_code == 200, res.text
    [event] = _events(keys["notify"])
    assert event["detail"] == "Tool roles: readers to none"


def test_key_patch_unknown_key_404(client, keys):
    res = client.patch("/internal/mcp/agent-keys/99", json={"role_ids": [1]}, headers=_headers())
    assert res.status_code == 404
    assert keys["set_calls"] == []


def test_key_patch_without_role_ids_keeps_roles(client, keys):
    res = client.patch("/internal/mcp/agent-keys/4", json={"name": "renamed"}, headers=_headers())
    assert res.status_code == 200, res.text
    assert keys["set_calls"] == []
    [event] = _events(keys["notify"])
    assert "detail" not in event
