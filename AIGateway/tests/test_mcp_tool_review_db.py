"""store_discovered_tools against a real PostgreSQL (migration a0027).

Needs a database migrated to a0027 or later, named in TOOL_REVIEW_TEST_DB_NAME
(the DB_HOST, DB_PORT, DB_USER and DB_PASSWORD variables give the rest);
skipped otherwise. Every test runs in a transaction that is rolled back, with an
organization of its own, so the database is left as it was. The rules themselves
are tested without a database in unit/test_unit_mcp_tool_review_store.py.
"""

import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

DB_NAME = os.getenv("TOOL_REVIEW_TEST_DB_NAME")
pytestmark = [
    pytest.mark.skipif(not DB_NAME, reason="TOOL_REVIEW_TEST_DB_NAME not set"),
    pytest.mark.asyncio,
]

FETCHED = {"url": "https://a.test/mcp", "auth_type": "none", "auth_config": {}, "approval_status": "active"}
BIG = 1.7976931348623157e308


class Env:
    def __init__(self, conn, svc, org, user, server):
        self.conn, self.svc, self.org, self.user, self.server = conn, svc, org, user, server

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

    async def logs(self):
        return await self.rows("SELECT * FROM ai_gateway_mcp_audit_logs WHERE organization_id = :org ORDER BY id")


@pytest.fixture
async def env(monkeypatch):
    from sqlalchemy import text
    from sqlalchemy.engine import URL
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
    from sqlalchemy.pool import NullPool

    import services.mcp_proxy_service as svc

    engine = create_async_engine(
        URL.create(
            "postgresql+asyncpg", username=os.getenv("DB_USER"), password=os.getenv("DB_PASSWORD"),
            host=os.getenv("DB_HOST", "localhost"), port=int(os.getenv("DB_PORT", "5432")), database=DB_NAME,
        ),
        connect_args={"server_settings": {"search_path": "verifywise"}},
        poolclass=NullPool,
    )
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

        monkeypatch.setattr(svc, "get_db", get_db)
        try:
            yield Env(conn, svc, org, user, server)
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

    count = len(await env.logs())
    await env.discover(_tool("x"), _tool(name="fresh"))
    assert len(await env.logs()) == count

    await env.rows(
        "UPDATE ai_gateway_mcp_tool_definitions SET decision = 'rejected' WHERE id = :id",
        id=changed["offered_definition_id"],
    )
    await env.discover(odd)
    await env.discover(_tool("x"))
    assert (await env.tool())["review_state"] == "rejected"
    summaries = [row["result_summary"] for row in await env.logs()]
    assert summaries[-2] == "Approved definition is back: t"
    assert summaries[-1].startswith("Definition changed: t: description, annotations (")
    assert summaries[-1].endswith(") rejected before")

    _, changes, _ = await env.discover()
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
    await env.discover(actor=env.user)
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


async def test_one_failing_tool_leaves_nothing_behind(env):
    from sqlalchemy.exc import DBAPIError

    with pytest.raises(DBAPIError):
        await env.discover(_tool(), _tool(name="n" * 300), actor=env.user)
    assert await env.rows("SELECT id FROM ai_gateway_mcp_tools WHERE server_id = :server") == []
    assert await env.logs() == []
