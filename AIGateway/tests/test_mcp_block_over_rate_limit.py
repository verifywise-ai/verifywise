"""An agent key's block_over_rate_limit switch: what the native hook answers for
a call over the key's rate limit, the key API and CRUD, and migration a0029.

The tests against a real PostgreSQL need a database migrated to a0029 or later,
named in LOG_SEALS_TEST_DB_NAME (DB_HOST, DB_PORT, DB_USER and DB_PASSWORD give
the rest), and are skipped otherwise. Each runs in a transaction that is rolled
back.
"""

import importlib.util
import json
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from sqlalchemy import text

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import crud.mcp_agent_keys as keys_crud  # noqa: E402
import routers.mcp_agent_keys as keys_router  # noqa: E402
import routers.mcp_hook as hook_router  # noqa: E402
import services.mcp_proxy_service as proxy_service  # noqa: E402
from proxy_test_support import install_hook_fakes  # noqa: E402
from services.mcp_guardrail_service import ScanResult  # noqa: E402
from utils.rate_limit import RateLimiterUnavailable  # noqa: E402

FIELD = "block_over_rate_limit"
DENIED = {"decision": "deny", "reason": "rate limit exceeded"}
RATE_LIMITED = {"decision": "rate_limited", "reason": "rate limit exceeded"}
APPROVAL_RULE = {"id": 21, "name": "Approve rm"}


def _key(**over):
    return {
        "id": 5, "organization_id": 9, "name": "k", "allowed_tools": [], "blocked_tools": [],
        "rate_limit_rpm": 1, "enforcement_mode": "enforce", **over,
    }


# ─── The hook ───────────────────────────────────────────────────────────────


@pytest.fixture
def hook(monkeypatch):
    """The hook with its services replaced; every call is over the limit."""
    mocks = MagicMock()
    mocks.key = _key()
    mocks.audit = AsyncMock()
    mocks.scan = AsyncMock(return_value=ScanResult())
    mocks.approval = AsyncMock(return_value=None)
    mocks.active = AsyncMock(return_value=None)
    mocks.create = AsyncMock(return_value={"id": 77, "expires_at": "2026-12-27T00:00:00+00:00"})
    mocks.limiter = AsyncMock(return_value=False)

    async def extract(_request):
        return mocks.key

    monkeypatch.setattr(hook_router, "extract_agent_key", extract)
    monkeypatch.setattr(hook_router, "log_tool_call", mocks.audit)
    install_hook_fakes(monkeypatch, hook_router)
    monkeypatch.setattr(hook_router, "scan_tool_input", mocks.scan)
    monkeypatch.setattr(hook_router, "check_require_approval", mocks.approval)
    monkeypatch.setattr(hook_router, "get_active_request", mocks.active)
    monkeypatch.setattr(hook_router, "create_approval_request", mocks.create)
    monkeypatch.setattr(hook_router, "notify_approval_pending", AsyncMock())
    monkeypatch.setattr(proxy_service, "check_rate_limit", mocks.limiter)
    return mocks


async def _call():
    request = MagicMock()
    request.json = AsyncMock(return_value={
        "tool_name": "Bash", "arguments": {"command": "ls"}, "session_id": "s", "tool_use_id": "u",
    })
    response = await hook_router.mcp_hook(request)
    assert response.status_code == 200
    return json.loads(response.body)


def _decided(audit):
    return [e["detail"] for e in audit["events"] if e["type"] == "decided"]


async def test_over_the_limit_is_a_deny_when_the_switch_is_on(hook):
    hook.key = _key(**{FIELD: True})

    assert await _call() == DENIED

    hook.audit.assert_awaited_once()
    audit = hook.audit.await_args.kwargs
    assert audit["result_status"] == "rate_limited"
    assert audit["result_summary"] == "Hook deny: rate limit exceeded"
    assert _decided(audit) == ["deny"]


@pytest.mark.parametrize("switch", [{FIELD: False}, {FIELD: None}, {}], ids=["off", "null", "missing"])
async def test_over_the_limit_is_rate_limited_as_before_otherwise(hook, switch):
    hook.key = _key(**switch)

    assert await _call() == RATE_LIMITED

    hook.audit.assert_awaited_once()
    audit = hook.audit.await_args.kwargs
    assert audit["result_status"] == "rate_limited"
    assert audit["result_summary"] == "Hook rate limited"
    assert _decided(audit) == ["rate_limited"]


@pytest.mark.parametrize("switch", [{FIELD: True}, {FIELD: False}, {}], ids=["on", "off", "missing"])
async def test_under_the_limit_the_switch_changes_nothing(hook, switch):
    hook.key = _key(**switch)
    hook.limiter.return_value = True

    assert await _call() == {"decision": "allow"}
    assert hook.audit.await_args.kwargs["result_status"] == "success"


async def test_a_key_without_a_limit_is_never_over_it(hook):
    hook.key = _key(**{FIELD: True}, rate_limit_rpm=None)

    assert await _call() == {"decision": "allow"}
    hook.limiter.assert_not_awaited()


@pytest.mark.parametrize("switch", [{FIELD: True}, {FIELD: False}, {}], ids=["on", "off", "missing"])
async def test_the_switch_never_denies_a_monitor_key(hook, switch):
    hook.key = _key(**switch, enforcement_mode="monitor")

    assert await _call() == RATE_LIMITED
    assert hook.audit.await_args.kwargs["result_status"] == "rate_limited"


async def test_an_approved_call_over_the_limit_runs(hook):
    hook.key = _key(**{FIELD: True})
    hook.approval.return_value = APPROVAL_RULE
    hook.active.return_value = {"id": 77, "status": "approved"}

    assert await _call() == {"decision": "allow"}
    hook.limiter.assert_not_awaited()
    hook.create.assert_not_awaited()


async def test_a_call_that_needs_approval_still_asks_for_it_over_the_limit(hook):
    hook.key = _key(**{FIELD: True})
    hook.approval.return_value = APPROVAL_RULE

    assert (await _call())["decision"] == "approval_required"
    hook.create.assert_awaited_once()


async def test_the_deny_stands_without_its_audit_row(hook):
    hook.key = _key(**{FIELD: True})
    hook.audit.side_effect = RuntimeError("no row")

    assert await _call() == DENIED


@pytest.mark.parametrize("switch", [True, False])
async def test_a_limit_that_cannot_be_checked_is_a_deny_whatever_the_switch(hook, switch):
    hook.key = _key(**{FIELD: switch})
    hook.limiter.side_effect = RateLimiterUnavailable()

    assert await _call() == {"decision": "deny", "reason": hook_router.RATE_LIMITER_UNAVAILABLE_REASON}


# ─── The key API ────────────────────────────────────────────────────────────


def _request(body, role="Admin"):
    return SimpleNamespace(
        state=SimpleNamespace(organization_id=1, user_id=7, role=role), json=AsyncMock(return_value=body),
    )


@pytest.fixture
def saved(monkeypatch):
    state = SimpleNamespace(created=None, updated=None)

    async def create(_org_id, data, role_ids=None):
        state.created = data
        return {"id": 5, "plain_key": "sk-mcp-x", **data}

    async def update(_org_id, key_id, data, role_ids=None):
        state.updated = data
        return {"id": key_id, "name": "agent", **data}

    monkeypatch.setattr(keys_router, "create_agent_key", create)
    monkeypatch.setattr(keys_router, "update_agent_key", update)
    monkeypatch.setattr(keys_router, "notify_config_change", AsyncMock())
    return state


@pytest.mark.parametrize("sent, stored", [({}, True), ({FIELD: True}, True), ({FIELD: False}, False)])
async def test_create_turns_the_switch_on_unless_told_otherwise(saved, sent, stored):
    out = await keys_router.create_key(_request({"name": "a", **sent}))

    assert saved.created[FIELD] is stored
    assert out["data"][FIELD] is stored


@pytest.mark.parametrize("value", [True, False])
async def test_update_changes_only_the_switch(saved, value):
    out = await keys_router.update_key(5, _request({FIELD: value}))

    assert saved.updated == {FIELD: value}
    assert out["data"][FIELD] is value


async def test_update_without_the_switch_leaves_it_alone(saved):
    await keys_router.update_key(5, _request({"name": "b", "rate_limit_rpm": 10}))

    assert FIELD not in saved.updated


@pytest.mark.parametrize("bad", ["false", 0, 1, None, []])
async def test_anything_but_a_boolean_is_refused(saved, bad):
    for change in (
        keys_router.create_key(_request({"name": "a", FIELD: bad})),
        keys_router.update_key(5, _request({FIELD: bad})),
    ):
        with pytest.raises(HTTPException) as error:
            await change
        assert error.value.status_code == 400 and FIELD in error.value.detail
    assert saved.created is None and saved.updated is None


@pytest.mark.parametrize("role", ["Editor", "Reviewer", "Auditor"])
async def test_only_an_admin_can_set_the_switch(saved, role):
    for change in (
        keys_router.create_key(_request({"name": "a", FIELD: False}, role)),
        keys_router.update_key(5, _request({FIELD: False}, role)),
    ):
        with pytest.raises(HTTPException) as error:
            await change
        assert error.value.status_code == 403
    assert saved.created is None and saved.updated is None


# ─── Migration a0029 ────────────────────────────────────────────────────────


@pytest.fixture
def migration():
    path = (
        Path(__file__).resolve().parents[1]
        / "src/database/migrations/versions/a0029_agent_key_block_over_rate_limit.py"
    )
    spec = importlib.util.spec_from_file_location("a0029_under_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _statements(migration, monkeypatch, direction):
    found = []
    monkeypatch.setattr(migration.op, "execute", found.append, raising=False)
    getattr(migration, direction)()
    return found


def test_the_migration_gives_old_rows_off_and_new_rows_on(migration, monkeypatch):
    assert (migration.revision, migration.down_revision) == ("a0029", "a0028")
    _path, add, default = _statements(migration, monkeypatch, "upgrade")
    assert f"ADD COLUMN IF NOT EXISTS {FIELD} BOOLEAN NOT NULL DEFAULT FALSE" in add
    assert f"ALTER COLUMN {FIELD} SET DEFAULT TRUE" in default
    assert f"DROP COLUMN IF EXISTS {FIELD}" in _statements(migration, monkeypatch, "downgrade")[-1]


# ─── Against a real PostgreSQL ──────────────────────────────────────────────

DB_NAME = os.getenv("LOG_SEALS_TEST_DB_NAME")
needs_database = pytest.mark.skipif(not DB_NAME, reason="LOG_SEALS_TEST_DB_NAME not set")


@pytest.fixture
async def db(monkeypatch):
    pytest.importorskip("asyncpg")
    from sqlalchemy.engine import URL
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

    engine = create_async_engine(
        URL.create(
            "postgresql+asyncpg", username=os.getenv("DB_USER"), password=os.getenv("DB_PASSWORD"),
            host=os.getenv("DB_HOST", "localhost"), port=int(os.getenv("DB_PORT", "5432")), database=DB_NAME,
        ),
        connect_args={"server_settings": {"search_path": "verifywise"}},
    )
    async with engine.connect() as connection:
        transaction = await connection.begin()

        @asynccontextmanager
        async def get_db():
            async with AsyncSession(connection, join_transaction_mode="create_savepoint") as session:
                yield session

        monkeypatch.setattr(keys_crud, "get_db", get_db)
        monkeypatch.setattr(proxy_service, "get_db", get_db)
        try:
            yield connection
        finally:
            await transaction.rollback()
    await engine.dispose()


async def _org(db):
    return await db.scalar(text("INSERT INTO organizations (name) VALUES ('rate limit test') RETURNING id"))


@needs_database
async def test_a_key_is_stored_read_and_changed_with_its_switch(db):
    org = await _org(db)
    first = await keys_crud.create_agent_key(org, {"name": "default"})
    second = await keys_crud.create_agent_key(org, {"name": "off", FIELD: False})
    assert (first[FIELD], second[FIELD]) == (True, False)
    assert {k["name"]: k[FIELD] for k in await keys_crud.get_all_agent_keys(org)} == {"default": True, "off": False}
    # What the hook reads.
    assert (await proxy_service.authenticate_agent_key(first["plain_key"]))[FIELD] is True
    assert (await proxy_service.authenticate_agent_key(second["plain_key"]))[FIELD] is False

    assert (await keys_crud.update_agent_key(org, second["id"], {"name": "still off"}))[FIELD] is False
    assert (await keys_crud.update_agent_key(org, second["id"], {FIELD: True}))[FIELD] is True
    assert (await proxy_service.authenticate_agent_key(second["plain_key"]))[FIELD] is True


@needs_database
async def test_only_keys_from_before_the_migration_have_the_switch_off(db, migration, monkeypatch):
    up = _statements(migration, monkeypatch, "upgrade")
    down = _statements(migration, monkeypatch, "downgrade")
    org = await _org(db)

    async def run(statements):
        for statement in statements:
            await db.execute(text(statement))

    async def insert(name):  # as code that does not know the column
        await db.execute(text(
            "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
            "VALUES (:org, :name, 'sk-mcp-test', :name)"
        ), {"org": org, "name": name})

    async def stored():
        rows = await db.execute(text(
            "SELECT * FROM ai_gateway_mcp_agent_keys WHERE organization_id = :org"
        ), {"org": org})
        return {row["name"]: row[FIELD] for row in rows.mappings()}

    await run(down)
    await insert("before")
    await run(up)
    await insert("after")
    assert await stored() == {"before": False, "after": True}
    await run(up)  # a second run changes nothing
    assert await stored() == {"before": False, "after": True}
    await run(down)
    await run(down)
    assert await db.scalar(text(
        "SELECT count(*) FROM information_schema.columns WHERE table_schema = 'verifywise' "
        "AND table_name = 'ai_gateway_mcp_agent_keys' AND column_name = :field"
    ), {"field": FIELD}) == 0
