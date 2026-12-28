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


# ---------------------------------------------------------------------------
# crud/mcp_tool_roles.py round trips. The CRUD functions commit, so each one
# runs in a session that joins an outer transaction through a savepoint; the
# outer transaction is rolled back at the end.
# ---------------------------------------------------------------------------


@pytest.fixture
async def roles_crud(monkeypatch):
    import sys
    from contextlib import asynccontextmanager
    from pathlib import Path

    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

    src = str(Path(__file__).parent.parent / "src")
    if src not in sys.path:
        sys.path.insert(0, src)
    import crud.mcp_tool_roles as crud

    url = "postgresql+asyncpg://{u}:{p}@{h}:{port}/{db}".format(
        u=os.getenv("DB_USER"),
        p=os.getenv("DB_PASSWORD") or "",
        h=os.getenv("DB_HOST", "localhost"),
        port=os.getenv("DB_PORT", "5432"),
        db=DB_NAME,
    )
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": "verifywise"}})
    connection = await engine.connect()
    outer = await connection.begin()

    @asynccontextmanager
    async def test_db():
        session = AsyncSession(
            bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False
        )
        try:
            yield session
        finally:
            await session.close()

    import crud.mcp_agent_keys as keys_crud
    import crud.mcp_servers as servers_crud
    import services.mcp_proxy_service as proxy_service

    for module in (crud, keys_crud, servers_crud, proxy_service):
        monkeypatch.setattr(module, "get_db", test_db)

    async def sql(statement, **params):
        from sqlalchemy import text

        return (await connection.execute(text(statement), params)).scalar()

    crud.sql = sql
    try:
        yield crud
    finally:
        await outer.rollback()
        await connection.close()
        await engine.dispose()


async def _sa_org(crud) -> int:
    return await crud.sql("INSERT INTO organizations (name) VALUES ('tool roles crud') RETURNING id")


async def _sa_key(crud, org, name="bot") -> int:
    return await crud.sql(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES (:org, md5(random()::text) || md5(random()::text), 'vwk_test', :name) RETURNING id",
        org=org,
        name=name,
    )


async def test_crud_create_list_update_delete(roles_crud):
    crud = roles_crud
    org = await _sa_org(crud)
    role = await crud.create_tool_role(
        org, {"name": "ops", "max_risk_level": "medium", "allowed_tools": ["deploy"]}
    )
    assert role["name"] == "ops" and role["allowed_tools"] == ["deploy"] and role["agent_keys"] == []

    key = await _sa_key(crud, org)
    await crud.set_key_roles(org, key, [role["id"]])
    [listed] = await crud.list_tool_roles(org)
    assert listed["agent_keys"] == [{"id": key, "name": "bot"}]
    assert (await crud.get_tool_role(org, role["id"]))["agent_keys"] == [{"id": key, "name": "bot"}]

    updated = await crud.update_tool_role(org, role["id"], {"max_risk_level": "high", "allowed_tools": None})
    assert updated["max_risk_level"] == "high" and updated["allowed_tools"] == []
    assert updated["name"] == "ops"  # fields not given stay as they were

    described = await crud.update_tool_role(org, role["id"], {"description": "d", "allowed_server_ids": None})
    assert described["description"] == "d" and described["max_risk_level"] == "high"
    cleared = await crud.update_tool_role(org, role["id"], {"description": None, "name": "ops2"})
    assert cleared["description"] is None and cleared["name"] == "ops2"
    assert await crud.update_tool_role(org, role["id"], {}) is None

    deleted = await crud.delete_tool_role(org, role["id"])
    assert deleted["name"] == "ops2" and deleted["agent_keys"] == [{"id": key, "name": "bot"}]
    assert await crud.get_tool_role(org, role["id"]) is None
    assert await crud.get_key_roles(org, key) == []
    assert await crud.delete_tool_role(org, role["id"]) is None


async def test_crud_duplicate_name_raises(roles_crud):
    from sqlalchemy.exc import IntegrityError

    crud = roles_crud
    org = await _sa_org(crud)
    await crud.create_tool_role(org, {"name": "ops", "max_risk_level": "low"})
    with pytest.raises(IntegrityError):
        await crud.create_tool_role(org, {"name": "ops", "max_risk_level": "low"})


async def test_crud_scoped_to_organization(roles_crud):
    crud = roles_crud
    org, other = await _sa_org(crud), await _sa_org(crud)
    role = await crud.create_tool_role(other, {"name": "theirs", "max_risk_level": "low"})
    assert await crud.list_tool_roles(org) == []
    assert await crud.get_tool_role(org, role["id"]) is None
    assert await crud.update_tool_role(org, role["id"], {"name": "x"}) is None
    assert await crud.delete_tool_role(org, role["id"]) is None
    assert await crud.existing_role_ids(org, [role["id"]]) == set()
    assert await crud.get_roles_by_ids(org, [role["id"]]) == []
    assert await crud.existing_role_ids(other, [role["id"]]) == {role["id"]}


async def test_set_key_roles_replaces_the_set(roles_crud):
    crud = roles_crud
    org = await _sa_org(crud)
    key = await _sa_key(crud, org)
    a = await crud.create_tool_role(org, {"name": "a", "max_risk_level": "low"})
    b = await crud.create_tool_role(org, {"name": "b", "max_risk_level": "high"})
    await crud.set_key_roles(org, key, [a["id"], b["id"]])
    assert [r["name"] for r in await crud.get_key_roles(org, key)] == ["a", "b"]
    await crud.set_key_roles(org, key, [b["id"]])
    assert [r["name"] for r in await crud.get_key_roles(org, key)] == ["b"]
    await crud.set_key_roles(org, key, [])
    assert await crud.get_key_roles(org, key) == []


async def test_set_key_roles_refuses_other_organizations(roles_crud):
    crud = roles_crud
    org, other = await _sa_org(crud), await _sa_org(crud)
    key = await _sa_key(crud, org)
    other_key = await _sa_key(crud, other)
    mine = await crud.create_tool_role(org, {"name": "mine", "max_risk_level": "low"})
    theirs = await crud.create_tool_role(other, {"name": "theirs", "max_risk_level": "critical"})
    await crud.set_key_roles(org, key, [mine["id"]])

    # Another organization's role: refused, and the key keeps its roles.
    with pytest.raises(ValueError):
        await crud.set_key_roles(org, key, [mine["id"], theirs["id"]])
    assert [r["id"] for r in await crud.get_key_roles(org, key)] == [mine["id"]]

    # Another organization's key: refused, nothing written.
    with pytest.raises(LookupError):
        await crud.set_key_roles(org, other_key, [mine["id"]])
    links = await crud.sql(
        "SELECT count(*) FROM ai_gateway_mcp_agent_key_roles WHERE agent_key_id = :k", k=other_key
    )
    assert links == 0


async def test_key_reads_carry_role_ids(roles_crud):
    import crud.mcp_agent_keys as keys_crud
    from services.mcp_proxy_service import authenticate_agent_key, hash_agent_key

    crud = roles_crud
    org = await _sa_org(crud)
    plain = "sk-mcp-tool-roles-db-test"
    key = await crud.sql(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES (:org, :hash, 'sk-mcp-tool...', 'bot') RETURNING id",
        org=org,
        hash=hash_agent_key(plain),
    )
    b = await crud.create_tool_role(org, {"name": "b", "max_risk_level": "low"})
    a = await crud.create_tool_role(org, {"name": "a", "max_risk_level": "low"})
    assert (await authenticate_agent_key(plain))["role_ids"] == []

    await crud.set_key_roles(org, key, [a["id"], b["id"]])
    expected = sorted([a["id"], b["id"]])
    [listed] = await keys_crud.get_all_agent_keys(org)
    assert listed["role_ids"] == expected
    assert (await authenticate_agent_key(plain))["role_ids"] == expected


async def test_key_create_and_update_with_bad_role_save_nothing(roles_crud):
    """create_agent_key and update_agent_key write the key and its roles in
    one transaction: an unknown or foreign role id leaves no partial write."""
    import crud.mcp_agent_keys as keys_crud

    crud = roles_crud
    org, other = await _sa_org(crud), await _sa_org(crud)
    mine = await crud.create_tool_role(org, {"name": "mine", "max_risk_level": "low"})
    theirs = await crud.create_tool_role(other, {"name": "theirs", "max_risk_level": "critical"})

    for bad in (theirs["id"], 999999999):
        with pytest.raises(ValueError):
            await keys_crud.create_agent_key(org, {"name": "never"}, role_ids=[mine["id"], bad])
    assert await keys_crud.get_all_agent_keys(org) == []

    created = await keys_crud.create_agent_key(org, {"name": "bot"}, role_ids=[mine["id"]])
    key = created["id"]
    assert [r["id"] for r in await crud.get_key_roles(org, key)] == [mine["id"]]

    for bad in (theirs["id"], 999999999):
        with pytest.raises(ValueError):
            await keys_crud.update_agent_key(org, key, {"name": "renamed"}, role_ids=[bad])
    [listed] = await keys_crud.get_all_agent_keys(org)
    assert listed["name"] == "bot" and listed["role_ids"] == [mine["id"]]

    # Another organization's key: no row matches, nothing written.
    other_key = await _sa_key(crud, other)
    assert await keys_crud.update_agent_key(org, other_key, {}, role_ids=[mine["id"]]) is None
    assert await crud.get_key_roles(other, other_key) == []

    # Fields and roles together, and a roles-only change.
    updated = await keys_crud.update_agent_key(org, key, {"name": "renamed"}, role_ids=[])
    assert updated["name"] == "renamed"
    assert await crud.get_key_roles(org, key) == []
    assert await keys_crud.update_agent_key(org, key, {}, role_ids=[mine["id"]]) is not None
    assert [r["id"] for r in await crud.get_key_roles(org, key)] == [mine["id"]]


async def test_server_visibility_by_role(roles_crud):
    """Admins see every server; Editors and Auditors see approved servers plus
    their own submissions, never a colleague's pending or rejected one."""
    import crud.mcp_servers as servers

    sql = roles_crud.sql
    editor = await sql("SELECT id FROM users ORDER BY id LIMIT 1")
    colleague = await sql("SELECT id FROM users WHERE id <> :e ORDER BY id LIMIT 1", e=editor)
    if editor is None or colleague is None:
        pytest.skip("needs two users in the test database")
    org = await _sa_org(roles_crud)

    async def server(slug, status, submitted_by=None):
        return await sql(
            "INSERT INTO ai_gateway_mcp_servers (organization_id, name, slug, url, approval_status, submitted_by) "
            "VALUES (:org, :slug, :slug, 'https://example.test/mcp', :status, :by) RETURNING id",
            org=org, slug=slug, status=status, by=submitted_by,
        )

    live = await server("live", "active")
    mine = await server("mine", "pending_review", editor)
    mine_rejected = await server("mine-rejected", "rejected", editor)
    theirs = await server("theirs", "pending_review", colleague)
    theirs_rejected = await server("theirs-rejected", "rejected", colleague)

    async def ids(**scope):
        return {s["id"] for s in await servers.get_all_mcp_servers(org, **scope)}

    assert await ids(viewer_id=editor, is_admin=True) == {live, mine, mine_rejected, theirs, theirs_rejected}
    assert await ids(viewer_id=editor, is_admin=False) == {live, mine, mine_rejected}
    assert await servers.get_mcp_server(org, mine, viewer_id=editor, is_admin=False) is not None
    assert await servers.get_mcp_server(org, theirs, viewer_id=editor, is_admin=False) is None
    assert await servers.get_mcp_server(org, theirs_rejected, viewer_id=editor, is_admin=False) is None
    assert await servers.get_mcp_server(org, theirs, viewer_id=editor, is_admin=True) is not None
    # An Auditor who submitted nothing sees only approved servers.
    auditor = await sql("SELECT id FROM users WHERE id NOT IN (:e, :c) ORDER BY id LIMIT 1", e=editor, c=colleague)
    assert await ids(viewer_id=auditor, is_admin=False) == {live}
    assert await ids(viewer_id=None, is_admin=False) == {live}


# ---------------------------------------------------------------------------
# crud/mcp_servers.py approval functions against the real tables.
# ---------------------------------------------------------------------------


async def _two_users(sql):
    first = await sql("SELECT id FROM users ORDER BY id LIMIT 1")
    second = await sql("SELECT id FROM users WHERE id <> :a ORDER BY id LIMIT 1", a=first)
    if first is None or second is None:
        pytest.skip("needs two users in the test database")
    return first, second


async def _sa_server(sql, org, slug, status="active", submitted_by=None) -> int:
    return await sql(
        "INSERT INTO ai_gateway_mcp_servers (organization_id, name, slug, url, approval_status, submitted_by) "
        "VALUES (:org, :slug, :slug, 'https://example.test/mcp', :status, :by) RETURNING id",
        org=org, slug=slug, status=status, by=submitted_by,
    )


async def test_withdraw_submission_only_own_pending(roles_crud):
    import crud.mcp_servers as servers

    sql = roles_crud.sql
    editor, colleague = await _two_users(sql)
    org, other = await _sa_org(roles_crud), await _sa_org(roles_crud)
    mine = await _sa_server(sql, org, "mine", "pending_review", editor)
    mine_rejected = await _sa_server(sql, org, "mine-rejected", "rejected", editor)
    mine_active = await _sa_server(sql, org, "mine-active", "active", editor)
    theirs = await _sa_server(sql, org, "theirs", "pending_review", colleague)
    other_org = await _sa_server(sql, other, "elsewhere", "pending_review", editor)

    for server_id in (mine_rejected, mine_active, theirs, other_org):
        assert await servers.withdraw_submission(org, server_id, editor) is None
    # Another organization's id for the editor's own pending one.
    assert await servers.withdraw_submission(other, mine, editor) is None

    assert await servers.withdraw_submission(org, mine, editor) == {"id": mine, "name": "mine", "slug": "mine"}
    left = await sql(
        "SELECT count(*) FROM ai_gateway_mcp_servers WHERE id IN (:a, :b, :c, :d, :e)",
        a=mine, b=mine_rejected, c=mine_active, d=theirs, e=other_org,
    )
    assert left == 4  # only the own pending one is gone


async def test_set_server_approval_from_states(roles_crud):
    import crud.mcp_servers as servers

    sql = roles_crud.sql
    reviewer, _ = await _two_users(sql)
    org, other = await _sa_org(roles_crud), await _sa_org(roles_crud)
    server = await _sa_server(sql, org, "srv", "pending_review")
    theirs = await _sa_server(sql, other, "srv", "pending_review")

    async def move(status, server_id=server, org_id=org):
        row = await servers.set_server_approval(org_id, server_id, status, reviewer, "n")
        return row and row["approval_status"]

    assert await move("active", theirs) is None  # another organization's server
    assert await move("active") == "active"  # pending -> active
    assert await move("active") is None  # already active
    assert await move("rejected") == "rejected"  # active -> rejected
    assert await move("rejected") is None  # already rejected
    assert await move("active") == "active"  # rejected -> active
    reviewed = await sql("SELECT reviewed_by FROM ai_gateway_mcp_servers WHERE id = :id", id=server)
    assert reviewed == reviewer
    assert await sql("SELECT approval_status FROM ai_gateway_mcp_servers WHERE id = :id", id=theirs) == "pending_review"

    fresh = await _sa_server(sql, org, "fresh", "pending_review")
    assert await move("rejected", fresh) == "rejected"  # pending -> rejected
    with pytest.raises(ValueError):
        await servers.set_server_approval(org, fresh, "pending_review", reviewer, None)


async def test_prefixed_references_literal_prefix_and_org_scope(roles_crud):
    import crud.mcp_servers as servers

    crud = roles_crud
    org, other = await _sa_org(crud), await _sa_org(crud)
    await crud.create_tool_role(org, {"name": "named", "max_risk_level": "low", "allowed_tools": ["my_srv-read"]})
    # '_' and '%' would match these under LIKE; compared literally they do not.
    await crud.create_tool_role(org, {"name": "lookalike", "max_risk_level": "low", "allowed_tools": ["myXsrv-read"]})
    await crud.create_tool_role(org, {"name": "bare", "max_risk_level": "low", "allowed_tools": ["read", "my_srv"]})
    await crud.create_tool_role(other, {"name": "theirs", "max_risk_level": "low", "allowed_tools": ["my_srv-read"]})
    await crud.sql(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name, blocked_tools) "
        "VALUES (:org, md5(random()::text) || md5(random()::text), 'vwk_test', 'blocker', :blocked) RETURNING id",
        org=org, blocked=["my_srv-delete_*"],
    )
    await crud.sql(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name, allowed_tools) "
        "VALUES (:org, md5(random()::text) || md5(random()::text), 'vwk_test', 'their key', :allowed) RETURNING id",
        org=other, allowed=["my_srv-read"],
    )

    assert sorted(await servers.prefixed_references(org, "my_srv")) == ["blocker", "named"]
    assert await servers.prefixed_references(org, "my%") == []
    assert sorted(await servers.prefixed_references(other, "my_srv")) == ["their key", "theirs"]
