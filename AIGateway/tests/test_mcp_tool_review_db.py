"""Tool discovery and the Admin's decisions against a real PostgreSQL (migration a0027).

Needs a database migrated to a0027 or later, named in TOOL_REVIEW_TEST_DB_NAME
(the DB_HOST, DB_PORT, DB_USER and DB_PASSWORD variables give the rest);
skipped otherwise. Every test has an organization of its own and runs in a
transaction that is rolled back; only the last one, about two transactions at
once, commits its rows and deletes them. The rules themselves are tested without a
database in unit/test_unit_mcp_tool_review_store.py and test_unit_mcp_tool_review_api.py.
"""

import asyncio
import os
import sys
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

from services.mcp_tool_definitions import ToolListError  # noqa: E402

DB_NAME = os.getenv("TOOL_REVIEW_TEST_DB_NAME")
pytestmark = [
    pytest.mark.skipif(not DB_NAME, reason="TOOL_REVIEW_TEST_DB_NAME not set"),
    pytest.mark.asyncio,
]

FETCHED = {"url": "https://a.test/mcp", "auth_type": "none", "auth_config": {}, "approval_status": "active"}
BIG = 1.7976931348623157e308


class Env:
    def __init__(self, conn, svc, defs, org, user, server):
        self.conn, self.svc, self.defs = conn, svc, defs
        self.org, self.user, self.server = org, user, server

    async def rows(self, sql, **params):
        from sqlalchemy import text

        result = await self.conn.execute(text(sql), {"org": self.org, "server": self.server, **params})
        return [dict(r) for r in result.mappings().all()] if result.returns_rows else []

    async def discover(self, *tools, actor=None):
        return await self.svc.store_discovered_tools(
            self.org, self.server, list(tools), actor_user_id=actor, fetched_for=FETCHED
        )

    async def tool(self, name="t"):
        [row] = await self.rows(
            "SELECT * FROM ai_gateway_mcp_tools WHERE server_id = :server AND tool_name = :name", name=name
        )
        return row

    async def decide(self, *names, approve=True, hashes=None, **kwargs):
        tools = [await self.tool(name) for name in names]
        decisions = [
            {"tool_id": t["id"], "offered_hash": (hashes or {}).get(t["tool_name"]) or await self.offered_hash(t)}
            for t in tools
        ]
        return await self.defs.decide_definitions(self.org, self.user, decisions, approve=approve, **kwargs)

    async def offered_hash(self, tool):
        [row] = await self.rows(
            "SELECT definition_hash FROM ai_gateway_mcp_tool_definitions WHERE id = :id",
            id=tool["offered_definition_id"],
        )
        return row["definition_hash"]

    async def definitions(self, name="t"):
        rows = await self.rows(
            "SELECT d.*, d.definition->>'description' AS text FROM ai_gateway_mcp_tool_definitions d "
            "JOIN ai_gateway_mcp_tools t ON t.id = d.tool_id WHERE t.server_id = :server AND t.tool_name = :name",
            name=name,
        )
        return {row["text"]: row for row in rows}

    async def logs(self):
        return await self.rows("SELECT * FROM ai_gateway_mcp_audit_logs WHERE organization_id = :org ORDER BY id")


def _engine():
    from sqlalchemy.engine import URL
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool

    return create_async_engine(
        URL.create(
            "postgresql+asyncpg", username=os.getenv("DB_USER"), password=os.getenv("DB_PASSWORD"),
            host=os.getenv("DB_HOST", "localhost"), port=int(os.getenv("DB_PORT", "5432")), database=DB_NAME,
        ),
        connect_args={"server_settings": {"search_path": "verifywise"}},
        poolclass=NullPool,
    )


@pytest.fixture
async def env(monkeypatch):
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import AsyncSession

    import crud.mcp_approvals as approvals
    import crud.mcp_audit as audit
    import crud.mcp_servers as servers
    import crud.mcp_tool_definitions as defs
    import crud.mcp_tools as tools
    import services.mcp_proxy_service as svc
    import services.mcp_tool_check as check

    engine = _engine()
    async with engine.connect() as conn:
        outer = await conn.begin()

        async def scalar(sql, **params):
            return (await conn.execute(text(sql), params)).scalar_one()

        org = await scalar("INSERT INTO organizations (name) VALUES ('tool review test') RETURNING id")
        user = (await conn.execute(text("SELECT id FROM users ORDER BY id LIMIT 1"))).scalar()
        if user is None:
            user = await scalar("INSERT INTO users (name, surname) VALUES ('Ada', 'Lovelace') RETURNING id")
        server = await scalar(
            "INSERT INTO ai_gateway_mcp_servers (organization_id, name, slug, url) "
            "VALUES (:org, 's', 's', :url) RETURNING id",
            org=org, url=FETCHED["url"],
        )

        @asynccontextmanager
        async def get_db():
            # commit() ends a savepoint only; the outer transaction is rolled back.
            async with AsyncSession(bind=conn, join_transaction_mode="create_savepoint") as session:
                yield session

        for module in (svc, check, defs, approvals, audit, servers, tools):
            monkeypatch.setattr(module, "get_db", get_db)
        try:
            yield Env(conn, svc, defs, org, user, server)
        finally:
            await outer.rollback()
    await engine.dispose()


def _tool(description="d", name="t", **extra):
    return {"name": name, "description": description, "inputSchema": {"type": "object"}, **extra}


async def test_life_of_a_tool(env):
    assert (await env.discover(_tool()))[0] == []
    assert await env.rows("SELECT id FROM ai_gateway_mcp_tools WHERE server_id = :server") == []

    odd = _tool(annotations={"a\x00": float("nan")})
    _, changes, review = await env.discover(odd, _tool(name="gone"), actor=env.user)
    assert review["baseline"] and changes["added"] == 2
    approved = await env.tool()
    assert (approved["review_state"], approved["description"]) == ("approved", "d")
    [server] = await env.rows("SELECT * FROM ai_gateway_mcp_servers WHERE id = :server")
    assert server["baseline_at"] and server["last_tool_check_at"]
    [decision] = await env.rows(
        "SELECT * FROM ai_gateway_mcp_tool_definitions WHERE id = :id", id=approved["approved_definition_id"]
    )
    assert (decision["decision"], decision["decided_by"]) == ("approved", env.user) and decision["decided_at"]
    log = (await env.logs())[0]
    assert log["result_status"] == "tool_approved" and log["server_id"] == env.server
    assert log["agent_key_id"] is None and log["arguments"] is None and log["is_error"] is False

    _, _, review = await env.discover(_tool("x"), _tool(name="fresh"))
    assert review["changed"] == ["t"] and review["new"] == ["fresh"] and len(review["to_announce"]) == 2
    changed = await env.tool()
    assert (changed["review_state"], changed["description"]) == ("changed", "d")
    assert changed["approved_definition_id"] == approved["approved_definition_id"]
    fresh = await env.tool("fresh")
    assert (fresh["review_state"], fresh["description"], fresh["risk_level"]) == ("new", None, "low")
    assert (await env.tool("gone"))["is_active"] is False

    logs = await env.logs()
    assert [(r["result_status"], r["result_summary"]) for r in logs][-1] == (
        "tool_removed", "Tool no longer offered by s: gone"
    )
    await env.discover(_tool("x"), _tool(name="fresh"))
    assert len(await env.logs()) == len(logs)

    await env.rows(
        "UPDATE ai_gateway_mcp_tool_definitions SET decision = 'rejected' WHERE id = :id",
        id=changed["offered_definition_id"],
    )
    await env.discover(odd)
    await env.discover(_tool("x"))
    assert (await env.tool())["review_state"] == "rejected"
    summaries = [row["result_summary"] for row in await env.logs() if row["result_status"] != "tool_removed"]
    assert summaries[-2] == "Approved definition is back: t"
    assert summaries[-1].startswith("Definition changed: t: description, annotations (")
    assert summaries[-1].endswith(") rejected before")

    with pytest.raises(ToolListError):
        await env.discover()  # the regular check does not believe an empty list
    assert (await env.tool())["is_active"] is True
    _, changes, _ = await env.discover(actor=env.user)
    assert changes["removed"] == 1 and (await env.tool())["is_active"] is False


async def test_upgraded_tool_matches_after_the_number_was_rewritten(env):
    """jsonb gives 1.8e308 back as an integer, which must not look like a change."""
    schema = {"type": "object", "properties": {"n": {"type": "number", "maximum": BIG}}}
    [tool] = await env.rows(
        "INSERT INTO ai_gateway_mcp_tools (organization_id, server_id, tool_name, description, input_schema) "
        "VALUES (:org, :server, 't', 'd', CAST(:schema AS jsonb)) RETURNING id",
        schema=env.svc.json.dumps(schema),
    )
    await env.rows(
        "WITH d AS (INSERT INTO ai_gateway_mcp_tool_definitions (organization_id, tool_id, definition, decision) "
        "SELECT organization_id, id, jsonb_build_object('name', tool_name, 'description', description, "
        "'inputSchema', input_schema), 'approved' FROM ai_gateway_mcp_tools WHERE id = :id RETURNING id) "
        "UPDATE ai_gateway_mcp_tools SET approved_definition_id = d.id, offered_definition_id = d.id "
        "FROM d WHERE ai_gateway_mcp_tools.id = :id",
        id=tool["id"],
    )
    await env.rows("UPDATE ai_gateway_mcp_servers SET baseline_at = NOW() WHERE id = :server")

    _, changes, _ = await env.discover({"name": "t", "title": "T", "description": "d", "inputSchema": schema})
    assert changes["unchanged"] == 1 and await env.logs() == []
    [row] = await env.rows("SELECT * FROM ai_gateway_mcp_tool_definitions WHERE tool_id = :id", id=tool["id"])
    assert row["definition_hash"] and row["definition"]["title"] == "T"


async def test_keeps_the_newest_other_definitions(env):
    await env.discover(_tool(), _tool(name="other"), actor=env.user)
    for i in range(25):
        await env.discover(_tool(f"v{i}"), _tool(name="other"))
        if i == 0:
            await env.rows(
                "UPDATE ai_gateway_mcp_tool_definitions SET decision = 'rejected' WHERE id = :id",
                id=(await env.tool())["offered_definition_id"],
            )
    rows = await env.rows(
        "SELECT d.definition->>'description' AS description FROM ai_gateway_mcp_tool_definitions d "
        "JOIN ai_gateway_mcp_tools t ON t.id = d.tool_id WHERE t.server_id = :server AND t.tool_name = 't' "
        "ORDER BY d.id"
    )
    assert [r["description"] for r in rows] == ["d", "v0"] + [f"v{i}" for i in range(4, 25)]
    assert (await env.tool("other"))["approved_definition_id"]


async def test_rows_without_a_definition(env):
    await env.rows("UPDATE ai_gateway_mcp_servers SET baseline_at = NOW() WHERE id = :server")
    await env.rows(
        "INSERT INTO ai_gateway_mcp_tools (organization_id, server_id, tool_name, description, input_schema) VALUES "
        "(:org, :server, 'same', 'd', '{\"type\": \"object\"}'), (:org, :server, 'differs', 'old', NULL), "
        "(:org, :server, 'schema only', NULL, '{\"type\": \"object\"}'), "
        "(:org, :server, 'empty', '', '{}'), (:org, :server, 'null schema', NULL, 'null')"
    )
    names = ["same", "differs", "schema only", "empty", "null schema"]
    _, _, review = await env.discover(*[_tool(name=name) for name in names])
    states = {name: (await env.tool(name))["review_state"] for name in names}
    assert states == {
        "same": "approved", "differs": "changed", "schema only": "changed", "empty": "new", "null schema": "new",
    }
    assert (await env.tool("differs"))["description"] == "old"
    assert review["changed"] == ["differs", "schema only"] and review["new"] == ["empty", "null schema"]
    [row] = await env.rows(
        "SELECT * FROM ai_gateway_mcp_tool_definitions WHERE id = :id",
        id=(await env.tool("differs"))["approved_definition_id"],
    )
    assert row["definition"] == {"name": "differs", "description": "old", "inputSchema": None}
    assert (row["definition_hash"], row["decision"], row["decided_by"]) == (None, "approved", None)


async def test_one_failing_tool_leaves_nothing_behind(env, monkeypatch):
    from sqlalchemy.exc import DBAPIError

    insert_tool = env.defs.insert_tool

    async def insert(db, org_id, server_id, tool_name):
        # A name the column refuses; discovery itself no longer lets one through.
        return await insert_tool(db, org_id, server_id, tool_name * 300 if tool_name == "n" else tool_name)

    monkeypatch.setattr(env.defs, "insert_tool", insert)
    with pytest.raises(DBAPIError):
        await env.discover(_tool(), _tool(name="n"), actor=env.user)
    assert await env.rows("SELECT id FROM ai_gateway_mcp_tools WHERE server_id = :server") == []
    assert await env.logs() == []


async def test_approve(env):
    await env.discover(_tool("v1"), actor=env.user)
    first = await env.offered_hash(await env.tool())
    await env.discover(_tool("v2"))
    await env.rows("UPDATE ai_gateway_mcp_tool_definitions SET announced_at = NOW() WHERE organization_id = :org")
    await env.decide("t", approve=False)
    await env.discover(_tool("v3"))
    await env.discover(_tool("v4", title="T"))
    await env.rows("UPDATE ai_gateway_mcp_tool_definitions SET announced_at = NOW() WHERE organization_id = :org")
    assert (await env.tool())["hold_on_change"] is True
    offered = await env.offered_hash(await env.tool())

    [out] = await env.decide("t", overrides={"risk_level": "high", "requires_approval": True})
    tool = await env.tool()
    assert (tool["review_state"], tool["description"], tool["hold_on_change"]) == ("approved", "v4", False)
    assert (tool["risk_level"], tool["requires_approval"], tool["input_schema"]) == ("high", True, {"type": "object"})
    assert tool["approved_definition_id"] == tool["offered_definition_id"] == out["approved_definition_id"]
    assert out["input_schema"] == {"type": "object"} and out["risk_level"] == "high"

    rows = await env.definitions()
    assert {text: row["decision"] for text, row in rows.items()} == {
        "v1": None, "v2": "rejected", "v3": None, "v4": "approved",
    }
    assert {text for text, row in rows.items() if row["announced_at"]} == {"v2", "v4"}
    assert {text for text, row in rows.items() if row["decided_by"] or row["decided_at"]} == {"v2", "v4"}
    log = (await env.logs())[-1]
    assert log["result_status"] == "tool_approved" and log["agent_key_id"] is None
    assert log["result_summary"].endswith(f": t ({offered[:12]})")
    assert log["metadata"] == {
        "tool_id": tool["id"], "approved_hash": offered, "previous_hash": first, "decided_by": env.user,
    }

    # Going back to the definition approved before is a change again.
    _, _, review = await env.discover(_tool("v1"))
    assert review["changed"] == ["t"] and [a["tool_name"] for a in review["to_announce"]] == ["t"]


async def test_reject_and_approve_after_all(env):
    await env.discover(_tool("v1"), actor=env.user)
    await env.discover(_tool("v2"), _tool(name="fresh"))
    await env.decide("t", "fresh", approve=False)
    for name, description in (("t", "v1"), ("fresh", None)):
        tool = await env.tool(name)
        assert (tool["review_state"], tool["hold_on_change"], tool["description"]) == ("rejected", True, description)
    row = (await env.definitions())["v2"]
    assert (row["decision"], row["decided_by"]) == ("rejected", env.user) and row["decided_at"]
    assert [r["result_status"] for r in (await env.logs())[-2:]] == ["tool_rejected"] * 2
    with pytest.raises(env.defs.StaleOffer):
        await env.decide("t", approve=False)

    await env.decide("t")
    assert (await env.tool())["review_state"] == "approved"
    assert {text: r["decision"] for text, r in (await env.definitions()).items()} == {"v1": None, "v2": "approved"}


async def test_approve_all_is_all_or_nothing(env):
    await env.discover(_tool(name="gone"), actor=env.user)
    await env.discover(_tool(name="a"), _tool(name="b"), _tool("x", name="gone"))
    await env.discover(_tool(name="a"), _tool(name="b"))
    before = len(await env.logs())
    for names, hashes, stale in (
        (("a", "b"), {"b": "0" * 64}, ["b"]),
        (("a", "gone"), None, ["gone"]),  # no longer offered: approving must not switch it on
    ):
        with pytest.raises(env.defs.StaleOffer) as error:
            await env.decide(*names, hashes=hashes)
        assert error.value.tool_names == stale
    with pytest.raises(env.defs.ToolNotFound):
        await env.decide("a", server_id=env.server + 1)
    with pytest.raises(env.defs.ToolNotFound):
        await env.defs.decide_definitions(
            env.org + 1, env.user, [{"tool_id": (await env.tool("a"))["id"], "offered_hash": "x"}], approve=True
        )
    assert (await env.tool("a"))["review_state"] == "new" and len(await env.logs()) == before
    assert (await env.tool("gone"))["is_active"] is False

    await env.decide("a", "b", server_id=env.server)
    assert {(await env.tool(name))["review_state"] for name in ("a", "b")} == {"approved"}
    assert len(await env.logs()) == before + 2


async def test_approve_ends_open_requests_of_that_tool_only(env):
    import crud.mcp_approvals as approvals

    await env.discover(_tool("v1"), _tool(name="other"), actor=env.user)
    await env.discover(_tool("v2"), _tool(name="other"))
    tool, other = await env.tool(), await env.tool("other")
    [key] = await env.rows(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES (:org, 'h', 'p', 'k') RETURNING id"
    )
    await env.rows(
        "INSERT INTO ai_gateway_mcp_approval_requests "
        "(organization_id, agent_key_id, tool_id, tool_name, arguments_hash, status, expires_at) "
        "SELECT :org, :key, tool_id, 't', kind, status, NOW() + INTERVAL '1 hour' * hours FROM (VALUES "
        "(CAST(:tool AS int), 'p', 'pending', 1), (:tool, 'a', 'approved', 1), (:tool, 'd', 'denied', 1), "
        "(:tool, 'e', 'approved', -1), (CAST(:other AS int), 'o', 'approved', 1), (NULL, 'n', 'approved', 1)"
        ") AS v(tool_id, kind, status, hours)",
        key=key["id"], tool=tool["id"], other=other["id"],
    )
    select = "SELECT arguments_hash, status, expires_at FROM ai_gateway_mcp_approval_requests WHERE organization_id = :org"
    before = {r["arguments_hash"]: r for r in await env.rows(select)}
    args = (env.org, key["id"], "t")
    assert await approvals.get_approved_request(*args, "a", tool_id=tool["id"])
    assert await approvals.get_pending_request(*args, "p", tool_id=tool["id"])

    await env.decide("t")
    after = {r["arguments_hash"]: r for r in await env.rows(select)}
    assert {kind for kind in after if after[kind] != before[kind]} == {"p", "a"}
    assert all(after[kind]["status"] == before[kind]["status"] for kind in after)
    assert not await approvals.get_approved_request(*args, "a", tool_id=tool["id"])
    assert not await approvals.get_pending_request(*args, "p", tool_id=tool["id"])
    assert not await approvals.get_active_request(*args, "a") and not await approvals.get_active_request(*args, "p")
    assert await approvals.get_approved_request(*args, "o", tool_id=other["id"])
    assert await approvals.get_active_request(*args, "n", native=True)


async def test_a_request_is_only_stored_for_the_definition_the_call_saw(env):
    import crud.mcp_approvals as approvals

    await env.discover(_tool("v1"), actor=env.user)
    tool = await env.tool()
    [key] = await env.rows(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES (:org, 'h2', 'p', 'k') RETURNING id"
    )
    [expiry] = await env.rows("SELECT NOW() + INTERVAL '1 hour' AS at")
    data = {
        "agent_key_id": key["id"], "tool_id": tool["id"], "tool_name": "t", "arguments": {},
        "arguments_hash": "h", "expires_at": expiry["at"], "approved_definition_id": tool["approved_definition_id"],
    }
    assert (await approvals.create_approval_request(env.org, data))["status"] == "pending"
    await env.discover(_tool("v2"))
    await env.decide("t")
    with pytest.raises(approvals.DefinitionChanged):
        await approvals.create_approval_request(env.org, data)
    # The native hook stores requests without a tool.
    native = {**data, "tool_id": None, "approved_definition_id": None}
    assert (await approvals.create_approval_request(env.org, native))["tool_id"] is None


async def test_a_log_row_left_out_is_written_a_day_later(env):
    async def written():
        return [r["result_status"] for r in await env.logs()].count("tool_changed")

    await env.discover(_tool(), actor=env.user)
    for text in ("x", None, "y", "y"):
        await env.discover(_tool(text) if text else _tool())
    assert await written() == 1
    await env.rows(
        "UPDATE ai_gateway_mcp_tools SET logged_at = (SELECT jsonb_object_agg(key, NOW() - INTERVAL '24 hours') "
        "FROM jsonb_each(logged_at)) WHERE server_id = :server"
    )
    await env.discover(_tool("y"))
    await env.discover(_tool("y"))
    assert await written() == 2
    assert "skipped" not in (await env.tool())["logged_at"]


async def test_a_flapping_tool_is_logged_once_a_day(env):
    async def flap():
        for i in range(3):
            await env.discover(_tool(f"v{i}"), _tool(name="kept"))
            await env.discover(_tool(), _tool(name="kept"))
            await env.discover(_tool(name="kept"))

    async def written():
        rows = [r["result_status"] for r in await env.logs() if r["result_status"] != "tool_approved"]
        return {status: rows.count(status) for status in rows}

    await env.discover(_tool(), _tool(name="kept"), actor=env.user)
    await flap()
    assert await written() == {"tool_changed": 1, "tool_restored": 1, "tool_removed": 1}
    await env.rows(
        "UPDATE ai_gateway_mcp_tools SET logged_at = (SELECT jsonb_object_agg(key, NOW() - INTERVAL '23 hours') "
        "FROM jsonb_each(logged_at)) WHERE server_id = :server AND logged_at IS NOT NULL"
    )
    await flap()
    assert await written() == {"tool_changed": 1, "tool_restored": 1, "tool_removed": 1}
    await env.rows(
        "UPDATE ai_gateway_mcp_tools SET logged_at = (SELECT jsonb_object_agg(key, NOW() - INTERVAL '24 hours') "
        "FROM jsonb_each(logged_at)) WHERE server_id = :server AND logged_at IS NOT NULL"
    )
    await flap()
    assert await written() == {"tool_changed": 2, "tool_restored": 2, "tool_removed": 2}

    await env.discover(_tool("last"), _tool(name="kept"))
    await env.decide("t", approve=False)
    assert (await env.tool())["logged_at"] is None
    await env.discover(_tool("other"), _tool(name="kept"))
    assert (await written())["tool_changed"] == 3


async def test_an_empty_first_discovery_is_no_baseline(env):
    async def server():
        return (await env.rows("SELECT * FROM ai_gateway_mcp_servers WHERE id = :server"))[0]

    await env.discover(actor=env.user)
    assert (await server())["baseline_at"] is None and (await server())["last_tool_check_at"]
    await env.discover(_tool(), actor=env.user)
    assert (await env.tool())["review_state"] == "approved"
    first = (await server())["baseline_at"]
    assert first
    await env.rows("UPDATE ai_gateway_mcp_servers SET baseline_at = NOW() - INTERVAL '1 day' WHERE id = :server")
    kept = (await server())["baseline_at"]
    await env.discover(actor=env.user)
    await env.discover(_tool(), actor=env.user)
    assert (await server())["baseline_at"] == kept


async def test_accepted_at_upgrade_is_read_from_the_approved_definition(env):
    import crud.mcp_tools as tools

    await env.discover(_tool("v1"), actor=env.user)
    assert [t["from_upgrade"] for t in await tools.get_all_tools(env.org)] == [False]
    await env.rows("UPDATE ai_gateway_mcp_tool_definitions SET from_upgrade = TRUE WHERE organization_id = :org")
    assert [t["from_upgrade"] for t in await tools.get_all_tools(env.org)] == [True]
    assert [t["from_upgrade"] for t in await tools.get_tools_by_server(env.org, env.server)] == [True]


async def test_an_admins_approval_ends_accepted_at_upgrade(env):
    import crud.mcp_tools as tools
    from routers.mcp_tools import _present

    async def accepted_at_upgrade():
        [tool] = await tools.get_all_tools(env.org)
        return _present(tool, True)["accepted_at_upgrade"]

    [tool] = await env.rows(
        "INSERT INTO ai_gateway_mcp_tools (organization_id, server_id, tool_name, description, input_schema) "
        "VALUES (:org, :server, 't', 'v1', '{}') RETURNING id"
    )
    # As migration a0027 leaves it: approved, without a hash.
    await env.rows(
        "WITH d AS (INSERT INTO ai_gateway_mcp_tool_definitions "
        "(organization_id, tool_id, definition, decision, decided_at, from_upgrade) "
        "SELECT organization_id, id, jsonb_build_object('name', tool_name, 'description', description, "
        "'inputSchema', input_schema), 'approved', NOW(), TRUE FROM ai_gateway_mcp_tools WHERE id = :id RETURNING id) "
        "UPDATE ai_gateway_mcp_tools SET approved_definition_id = d.id, offered_definition_id = d.id "
        "FROM d WHERE ai_gateway_mcp_tools.id = :id",
        id=tool["id"],
    )
    await env.rows("UPDATE ai_gateway_mcp_servers SET baseline_at = NOW() WHERE id = :server")
    upgraded = (await env.tool())["approved_definition_id"]

    await env.discover(_tool("v1", inputSchema={}))  # the regular check fills in the hash
    assert (await env.definitions())["v1"]["definition_hash"]
    assert await accepted_at_upgrade() is True

    await env.discover(_tool("v2", inputSchema={}))
    await env.decide("t")
    assert await accepted_at_upgrade() is False
    await env.discover(_tool("v1", inputSchema={}))
    await env.decide("t")
    assert (await env.tool())["approved_definition_id"] == upgraded
    assert await accepted_at_upgrade() is False


async def test_approving_over_an_upgraded_definition(env):
    await env.rows("UPDATE ai_gateway_mcp_servers SET baseline_at = NOW() WHERE id = :server")
    await env.rows(
        "INSERT INTO ai_gateway_mcp_tools (organization_id, server_id, tool_name, description) "
        "VALUES (:org, :server, 't', 'old')"
    )
    await env.discover(_tool("v2"))
    await env.decide("t")
    assert (await env.logs())[-1]["metadata"]["previous_hash"] is None
    assert {text: r["decision"] for text, r in (await env.definitions()).items()} == {"old": None, "v2": "approved"}


async def test_lists_and_counts(env):
    import crud.mcp_audit as audit
    import crud.mcp_servers as servers
    import crud.mcp_tools as tools

    await env.discover(_tool("v1"), actor=env.user)
    await env.discover(_tool("v2"), _tool(name="fresh"))
    listed = {t["tool_name"]: t for t in await tools.get_all_tools(env.org, with_definitions=True)}
    assert listed["t"]["approved_definition"]["description"] == "v1" == listed["t"]["description"]
    assert listed["t"]["offered_definition"]["description"] == "v2"
    assert listed["t"]["offered_hash"] == await env.offered_hash(await env.tool())
    assert listed["fresh"]["approved_definition"] is None and listed["fresh"]["description"] is None
    assert listed["fresh"]["offered_definition"]["name"] == "fresh"
    for rows in (await tools.get_all_tools(env.org), await tools.get_tools_by_server(env.org, env.server)):
        assert len(rows) == 2 and all(r["offered_definition"] is None and r["offered_hash"] for r in rows)

    server = await servers.get_mcp_server(env.org, env.server)
    assert (server["tools_to_review"], server["on_tool_change"]) == (2, "hold")
    assert isinstance(server["baseline_at"], str) and isinstance(server["last_tool_check_at"], str)
    server = await servers.update_mcp_server(env.org, env.server, {"on_tool_change": "alert"})
    assert server["on_tool_change"] == "alert"
    new = {"name": "n", "slug": "n", "url": "https://n.test", "created_by": env.user}
    assert (await servers.create_mcp_server(env.org, new))["on_tool_change"] == "hold"

    assert len(await env.logs()) == 3
    assert (await audit.get_audit_stats(env.org))["total_calls"] == 0
    assert await audit.get_audit_stats_by_tool(env.org) == await audit.get_audit_stats_by_agent(env.org) == []


async def test_regular_check_and_notice(env, monkeypatch):
    from unittest.mock import AsyncMock

    import services.mcp_tool_check as check

    notify = AsyncMock()
    monkeypatch.setattr(check, "notify_tool_definitions", notify)
    server = {"id": env.server, "name": "s"}

    async def candidates():
        # The database may hold servers of other organizations.
        return [c["id"] for c in await check._list_candidates() if c["organization_id"] == env.org]

    async def discover_and_announce(*tools, exclude=None):
        _, _, review = await env.discover(*tools)
        return await check.announce(env.org, server, review, exclude_user_id=exclude)

    async def start():
        async with check.get_db() as db:
            started = await env.defs.start_tool_check(db, env.org, env.server)
            await db.commit()
        return started

    assert await candidates() == [] and await start() is None  # no baseline
    await env.discover(_tool("v1"), actor=env.user)
    [other] = await env.rows(
        "INSERT INTO ai_gateway_mcp_servers (organization_id, name, slug, url, baseline_at) "
        "VALUES (:org, 'o', 'o', :url, NOW()) RETURNING id", url=FETCHED["url"],
    )
    assert await candidates() == [env.server, other["id"]]
    assert await start() == {"id": env.server, "name": "s", **FETCHED}
    assert await candidates() == [other["id"], env.server]  # the longest untried first
    for column, off, on in (("is_active", "false", "true"), ("approval_status", "'rejected'", "'active'")):
        await env.rows(f"UPDATE ai_gateway_mcp_servers SET {column} = {off} WHERE id = :server")
        assert await candidates() == [other["id"]] and await start() is None
        await env.rows(f"UPDATE ai_gateway_mcp_servers SET {column} = {on} WHERE id = :server")

    # A discovery by an Admin marks what it found but does not start the quiet day.
    assert await discover_and_announce(_tool("v0"), exclude=env.user) is True
    assert notify.await_args.args[1] == env.user
    assert (await env.definitions())["v0"]["announced_at"] is not None
    [row] = await env.rows("SELECT last_tool_notice_at FROM ai_gateway_mcp_servers WHERE id = :server")
    assert row["last_tool_notice_at"] is None
    notify.reset_mock()

    assert await discover_and_announce(_tool("v2")) is True
    assert notify.await_args.args == (env.org, None, {
        "server_id": env.server, "server_name": "s", "more": 0,
        "tools": [{"name": "t", "state": "changed", "held": True}],
    })
    assert await discover_and_announce(_tool("v2")) is False  # announced before

    # Nor does a server that changes every time send more.
    for text in ("v2a", "v2b", "v2"):
        assert await discover_and_announce(_tool(text)) is False
    assert await discover_and_announce(_tool("v1"), _tool("x", name="x")) is False

    # Within a day of the notice a new tool waits; its definition stays unmarked.
    assert await discover_and_announce(_tool("v2"), _tool("n", name="n")) is False
    assert (await env.definitions("n"))["n"]["announced_at"] is None
    await env.rows(
        "UPDATE ai_gateway_mcp_servers SET last_tool_notice_at = NOW() - INTERVAL '24 hours' WHERE id = :server"
    )
    assert await discover_and_announce(_tool("v2"), _tool("n", name="n")) is True
    assert [t["name"] for t in notify.await_args.args[2]["tools"]] == ["n"]

    # Once everything announced is decided, the next finding is sent at once.
    await env.decide("t", "n")
    assert await discover_and_announce(_tool("v3"), _tool("n", name="n")) is True
    assert notify.await_count == 3

    # A partial decision keeps the day, and so does a server that takes its changes back.
    assert await discover_and_announce(_tool("v3"), _tool("n2", name="n")) is False
    await env.decide("t", approve=False)
    assert await discover_and_announce(_tool("v3"), _tool("n3", name="n")) is False
    assert await discover_and_announce(_tool("v2"), _tool("n", name="n")) is False
    [row] = await env.rows("SELECT last_tool_notice_at FROM ai_gateway_mcp_servers WHERE id = :server")
    assert row["last_tool_notice_at"] is not None
    assert await discover_and_announce(_tool("v2"), _tool("n4", name="n")) is False
    assert (await env.tool("n"))["review_state"] == "changed"
    await env.rows(
        "UPDATE ai_gateway_mcp_servers SET last_tool_notice_at = NOW() - INTERVAL '24 hours' WHERE id = :server"
    )
    assert await discover_and_announce(_tool("v2"), _tool("n4", name="n")) is True
    assert notify.await_count == 4


async def test_only_one_check_runs_at_a_time(monkeypatch):
    import services.mcp_tool_check as check

    engine = _engine()
    monkeypatch.setattr(check, "engine", engine)
    monkeypatch.setattr(check, "TOOL_CHECK_LOCK_KEY", check.TOOL_CHECK_LOCK_KEY + 1)  # not the real one
    async with check._run_lock() as first:
        assert first is True
        assert (await check.run_tool_check())["status"] == "busy"
    async with check._run_lock() as again:
        assert again is True
    await engine.dispose()


async def test_discovery_and_decision_run_one_after_the_other(monkeypatch):
    """Each waits for the other's commit, so a decision is never made on, or
    overwritten by, something read before it."""
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import AsyncSession

    import crud.mcp_approvals as approvals
    import crud.mcp_tool_definitions as defs
    import services.mcp_proxy_service as svc

    async def no_log(*_args):
        """Committed log rows could not be deleted again (migration a0022)."""

    monkeypatch.setattr(defs, "insert_tool_log", no_log)
    engine = _engine()

    def get_db(at_commit=None, go=None):
        @asynccontextmanager
        async def _get_db():
            async with AsyncSession(engine) as session:
                if at_commit is not None:
                    commit = session.commit

                    async def paused():
                        at_commit.set()
                        await go.wait()
                        await commit()

                    session.commit = paused
                yield session

        return _get_db

    async def run(sql, **params):
        async with engine.begin() as conn:
            result = await conn.execute(text(sql), params)
            return [dict(r) for r in result.mappings().all()] if result.returns_rows else []

    async def finish_first(first_module, first, second_module, second):
        """Run ``first`` up to its commit, start ``second``, then let both end."""
        at_commit, go = asyncio.Event(), asyncio.Event()
        monkeypatch.setattr(first_module, "get_db", get_db(at_commit, go))
        monkeypatch.setattr(second_module, "get_db", get_db())
        one = asyncio.create_task(first())
        await asyncio.wait_for(at_commit.wait(), 10)
        two = asyncio.create_task(second())
        done, _ = await asyncio.wait({two}, timeout=0.5)
        go.set()  # before the assert, so that no transaction stays open
        results = await asyncio.wait_for(asyncio.gather(one, two, return_exceptions=True), 10)
        assert not done, "the second transaction did not wait"
        return results

    [org] = await run("INSERT INTO organizations (name) VALUES ('tool review race') RETURNING id")
    [user] = await run("INSERT INTO users (name, surname) VALUES ('Ada', 'Race') RETURNING id")
    org, user = org["id"], user["id"]
    try:
        [server] = await run(
            "INSERT INTO ai_gateway_mcp_servers (organization_id, name, slug, url) VALUES (:org, 's', 's', :url) RETURNING id",
            org=org, url=FETCHED["url"],
        )

        def discover(tool, actor=None):
            return lambda: svc.store_discovered_tools(
                org, server["id"], [tool], actor_user_id=actor, fetched_for=FETCHED
            )

        async def tool():
            [row] = await run(
                "SELECT t.id, t.review_state, t.description, o.definition_hash AS offered_hash "
                "FROM ai_gateway_mcp_tools t JOIN ai_gateway_mcp_tool_definitions o ON o.id = t.offered_definition_id "
                "WHERE t.organization_id = :org", org=org,
            )
            return row

        async def approve(row):
            return await defs.decide_definitions(
                org, user, [{"tool_id": row["id"], "offered_hash": row["offered_hash"]}], approve=True
            )

        monkeypatch.setattr(svc, "get_db", get_db())
        await discover(_tool("v1"), user)()
        await discover(_tool("v2"))()

        # The server offers v3 while the Admin approves v2.
        reviewed = await tool()
        found, decided = await finish_first(svc, discover(_tool("v3")), defs, lambda: approve(reviewed))
        assert not isinstance(found, BaseException) and isinstance(decided, defs.StaleOffer)
        assert ((await tool())["review_state"], (await tool())["description"]) == ("changed", "v1")

        # The Admin approves v3 while a check finds v3 again.
        reviewed = await tool()
        decided, found = await finish_first(defs, lambda: approve(reviewed), svc, discover(_tool("v3")))
        assert not isinstance(decided, BaseException) and found[1]["unchanged"] == 1
        assert ((await tool())["review_state"], (await tool())["description"]) == ("approved", "v3")

        # An agent's call asks for approval while the Admin approves v4.
        [key] = await run(
            "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
            "VALUES (:org, 'race', 'p', 'k') RETURNING id", org=org,
        )

        async def request():
            [row] = await run("SELECT id, approved_definition_id FROM ai_gateway_mcp_tools WHERE organization_id = :org", org=org)
            data = {
                "agent_key_id": key["id"], "tool_id": row["id"], "tool_name": "t", "arguments": {},
                "arguments_hash": "h", "expires_at": datetime.now(timezone.utc) + timedelta(hours=1),
                "approved_definition_id": row["approved_definition_id"],
            }
            return await approvals.create_approval_request(org, data)

        async def open_requests():
            return await run(
                "SELECT id FROM ai_gateway_mcp_approval_requests WHERE organization_id = :org AND expires_at > NOW()", org=org
            )

        await discover(_tool("v4"))()
        reviewed = await tool()
        decided, asked = await finish_first(defs, lambda: approve(reviewed), approvals, request)
        assert not isinstance(decided, BaseException) and isinstance(asked, approvals.DefinitionChanged)
        assert await open_requests() == []

        # The other way round, the decision ends the request.
        await discover(_tool("v5"))()
        reviewed = await tool()
        asked, decided = await finish_first(approvals, request, defs, lambda: approve(reviewed))
        assert asked["status"] == "pending" and not isinstance(decided, BaseException)
        assert await open_requests() == []
    finally:
        for table in ("ai_gateway_mcp_approval_requests", "ai_gateway_mcp_agent_keys"):
            await run(f"DELETE FROM {table} WHERE organization_id = :org", org=org)
        for table in ("ai_gateway_mcp_tool_definitions", "ai_gateway_mcp_tools", "ai_gateway_mcp_servers"):
            await run(f"DELETE FROM {table} WHERE organization_id = :org", org=org)
        await run("DELETE FROM organizations WHERE id = :org", org=org)
        await run("DELETE FROM users WHERE id = :user", user=user)
        await engine.dispose()
