"""The prompt attached to an endpoint is read from a real PostgreSQL (migration
a0001): by its label, else the published version, with @prompt: references.

Needs a migrated database, named in PROMPTS_TEST_DB_NAME; skipped otherwise.
Runs in a transaction that is rolled back.
"""

import json
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

import pytest

pytest.importorskip("asyncpg")

DB_NAME = os.getenv("PROMPTS_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="PROMPTS_TEST_DB_NAME not set")


async def test_the_endpoints_prompt_is_prepended(monkeypatch):
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

    src = str(Path(__file__).parent.parent / "src")
    if src not in sys.path:
        sys.path.insert(0, src)
    import services.tenant_proxy as tenant_proxy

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
        session = AsyncSession(bind=connection, join_transaction_mode="create_savepoint")
        try:
            yield session
        finally:
            await session.close()

    monkeypatch.setattr(tenant_proxy, "get_db", test_db)

    async def scalar(sql, **params):
        return (await connection.execute(text(sql), params)).scalar()

    async def version(org, prompt, number, content, status, model=None):
        return await scalar(
            "INSERT INTO ai_gateway_prompt_versions (organization_id, prompt_id, version, content, status, model)"
            " VALUES (:o, :p, :v, CAST(:c AS jsonb), :s, :m) RETURNING id",
            o=org, p=prompt, v=number, s=status, m=model,
            c=json.dumps([{"role": "system", "content": content}]),
        )

    async def prompt(org, slug):
        return await scalar(
            "INSERT INTO ai_gateway_prompts (organization_id, slug, name) VALUES (:o, :s, :s) RETURNING id",
            o=org, s=slug,
        )

    try:
        org = await scalar("INSERT INTO organizations (name) VALUES ('prompt template test') RETURNING id")
        rules = await prompt(org, "rules")
        await version(org, rules, 1, "Be brief.", "published")
        main = await prompt(org, "main")
        await version(org, main, 1, "Published. @prompt:rules", "published", model="gpt-4o")
        labelled = await version(org, main, 2, "Labelled draft.", "draft")
        await connection.execute(
            text("INSERT INTO ai_gateway_prompt_labels (organization_id, prompt_id, label_name, version_id)"
                 " VALUES (:o, :p, 'staging', :v)"),
            {"o": org, "p": main, "v": labelled},
        )

        async def sent(label):
            endpoint = {"id": 1, "prompt_id": main, "prompt_label": label, "system_prompt": "SYSTEM"}
            messages, _ = await tenant_proxy.build_final_messages(org, endpoint, [])
            return [m["content"] for m in messages]

        assert await sent("staging") == ["Labelled draft."]
        assert await sent("production") == ["Published. Be brief."]
        assert (await tenant_proxy._resolve_prompt_by_label(org, main, "production"))["model_override"] == "gpt-4o"
    finally:
        await outer.rollback()
        await connection.close()
        await engine.dispose()
