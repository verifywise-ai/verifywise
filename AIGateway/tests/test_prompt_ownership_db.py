"""Prompt labels against a real PostgreSQL (migration a0001).

Needs a migrated database, named in PROMPTS_TEST_DB_NAME (the DB_HOST, DB_PORT,
DB_USER and DB_PASSWORD variables give the rest); skipped otherwise. Every test
runs in a transaction that is rolled back, with organizations of its own, so the
database is left as it was.
"""

import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import pytest

pytest.importorskip("asyncpg")

DB_NAME = os.getenv("PROMPTS_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="PROMPTS_TEST_DB_NAME not set")

CONTENT = [{"role": "user", "content": "hi"}]


@pytest.fixture
async def crud(monkeypatch):
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

    src = str(Path(__file__).parent.parent / "src")
    if src not in sys.path:
        sys.path.insert(0, src)
    import crud.prompts as crud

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

    monkeypatch.setattr(crud, "get_db", test_db)

    async def org():
        statement = text("INSERT INTO organizations (name) VALUES ('prompt test') RETURNING id")
        return (await connection.execute(statement)).scalar()

    crud.org = org
    crud.run = lambda sql, **values: connection.execute(text(sql), values)
    try:
        yield crud
    finally:
        await outer.rollback()
        await connection.close()
        await engine.dispose()


async def _prompt(crud, org, slug="p", versions=1):
    prompt = await crud.create_prompt(org_id=org, slug=slug, name=slug)
    made = [await crud.create_version(org_id=org, prompt_id=prompt["id"], content=CONTENT)
            for _ in range(versions)]
    return prompt["id"], [v["id"] for v in made]


async def _labels(crud, org, prompt_id):
    return [(r["label_name"], r["version_id"], r["organization_id"])
            for r in await crud.get_labels(org, prompt_id)]


async def test_a_prompts_own_version_is_labelled_and_moved(crud):
    org = await crud.org()
    prompt, [first, second] = await _prompt(crud, org, versions=2)
    made = await crud.assign_label(org, prompt, "production", first)
    assert (made["version_id"], made["organization_id"], made["assigned_by"]) == (first, org, None)
    assert (await crud.assign_label(org, prompt, "production", second))["version_id"] == second
    assert await _labels(crud, org, prompt) == [("production", second, org)]


async def test_another_organization_cannot_move_or_add_a_label(crud):
    owner, other = await crud.org(), await crud.org()
    prompt, [version] = await _prompt(crud, owner)
    _, [theirs] = await _prompt(crud, other)
    await crud.assign_label(owner, prompt, "production", version)

    for version_id in (theirs, version):
        assert await crud.assign_label(other, prompt, "production", version_id) is None
        assert await crud.assign_label(other, prompt, "staging", version_id) is None
    assert await _labels(crud, owner, prompt) == [("production", version, owner)]


async def test_a_version_of_another_prompt_is_refused(crud):
    owner, other = await crud.org(), await crud.org()
    prompt, _ = await _prompt(crud, owner)
    _, [sibling] = await _prompt(crud, owner, slug="q")
    _, [foreign] = await _prompt(crud, other)

    for version_id in (sibling, foreign, 2_000_000_000):
        assert await crud.assign_label(owner, prompt, "production", version_id) is None
    assert await _labels(crud, owner, prompt) == []


async def test_the_owner_takes_back_a_label_stored_under_another_organization(crud):
    owner, other = await crud.org(), await crud.org()
    prompt, [version] = await _prompt(crud, owner)
    await crud.assign_label(owner, prompt, "production", version)
    await crud.run("UPDATE ai_gateway_prompt_labels SET organization_id = :other WHERE prompt_id = :prompt",
                   other=other, prompt=prompt)

    await crud.assign_label(owner, prompt, "production", version)
    assert await _labels(crud, owner, prompt) == [("production", version, owner)]
