"""MCP tool roles and server approval tables against a real PostgreSQL (migration a0023).

Needs a database migrated to a0023 or later, named in TOOL_ROLES_TEST_DB_NAME
(the DB_HOST, DB_PORT, DB_USER and DB_PASSWORD variables give the rest);
skipped otherwise. Every test runs in a transaction that is rolled back, with
organizations of its own, so the database is left as it was.
"""

import os

import pytest

asyncpg = pytest.importorskip("asyncpg")

DB_NAME = os.getenv("TOOL_ROLES_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="TOOL_ROLES_TEST_DB_NAME not set")


@pytest.fixture
async def conn():
    c = await asyncpg.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "5432")),
        user=os.getenv("DB_USER"),
        password=os.getenv("DB_PASSWORD"),
        database=DB_NAME,
        server_settings={"search_path": "verifywise"},
    )
    tx = c.transaction()
    await tx.start()
    try:
        yield c
    finally:
        await tx.rollback()
        await c.close()


async def _org(conn) -> int:
    return await conn.fetchval("INSERT INTO organizations (name) VALUES ('tool roles test') RETURNING id")


async def _server(conn, org, **extra) -> int:
    cols = ["organization_id", "name", "slug", "url"] + list(extra)
    vals = [org, "srv", "srv", "https://example.test/mcp"] + list(extra.values())
    placeholders = ", ".join(f"${i + 1}" for i in range(len(cols)))
    return await conn.fetchval(
        f"INSERT INTO ai_gateway_mcp_servers ({', '.join(cols)}) VALUES ({placeholders}) RETURNING id",
        *vals,
    )


async def _role(conn, org, name="ops", max_risk_level="low") -> int:
    return await conn.fetchval(
        "INSERT INTO ai_gateway_mcp_tool_roles (organization_id, name, max_risk_level) "
        "VALUES ($1, $2, $3) RETURNING id",
        org,
        name,
        max_risk_level,
    )


async def _key(conn, org) -> int:
    return await conn.fetchval(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES ($1, md5(random()::text) || md5(random()::text), 'vwk_test', 'k') RETURNING id",
        org,
    )


async def _link(conn, org, key, role):
    await conn.execute(
        "INSERT INTO ai_gateway_mcp_agent_key_roles (organization_id, agent_key_id, role_id) "
        "VALUES ($1, $2, $3)",
        org,
        key,
        role,
    )


async def _links(conn, key) -> int:
    return await conn.fetchval(
        "SELECT count(*) FROM ai_gateway_mcp_agent_key_roles WHERE agent_key_id = $1", key
    )


async def test_existing_servers_stay_active(conn):
    org = await _org(conn)
    server = await _server(conn, org)
    status = await conn.fetchval("SELECT approval_status FROM ai_gateway_mcp_servers WHERE id = $1", server)
    assert status == "active"


async def test_bad_approval_status_refused(conn):
    org = await _org(conn)
    with pytest.raises(asyncpg.CheckViolationError):
        await _server(conn, org, approval_status="maybe")


async def test_bad_risk_ceiling_refused(conn):
    org = await _org(conn)
    with pytest.raises(asyncpg.CheckViolationError):
        await _role(conn, org, max_risk_level="extreme")


async def test_role_name_unique_per_org(conn):
    org = await _org(conn)
    await _role(conn, org, "ops")
    with pytest.raises(asyncpg.UniqueViolationError):
        await _role(conn, org, "ops")


async def test_same_role_name_allowed_in_second_org(conn):
    await _role(conn, await _org(conn), "ops")
    assert await _role(conn, await _org(conn), "ops")


async def test_deleting_role_or_key_cascades(conn):
    org = await _org(conn)
    key = await _key(conn, org)
    role = await _role(conn, org)
    await _link(conn, org, key, role)
    assert await _links(conn, key) == 1

    await conn.execute("DELETE FROM ai_gateway_mcp_tool_roles WHERE id = $1", role)
    assert await _links(conn, key) == 0

    role = await _role(conn, org, "ops2")
    await _link(conn, org, key, role)
    assert await _links(conn, key) == 1
    await conn.execute("DELETE FROM ai_gateway_mcp_agent_keys WHERE id = $1", key)
    assert await conn.fetchval(
        "SELECT count(*) FROM ai_gateway_mcp_agent_key_roles WHERE role_id = $1", role
    ) == 0
