"""A call whose text PostgreSQL refuses still has its spend recorded, against a
real PostgreSQL.

Needs a migrated database, named in LOG_SEALS_TEST_DB_NAME (the DB_HOST,
DB_PORT, DB_USER and DB_PASSWORD variables give the rest); skipped otherwise.
Every test runs in a transaction that is rolled back, with an organization of
its own, so the database is left as it was.
"""

import os
import sys
from contextlib import asynccontextmanager

import pytest
from sqlalchemy import text
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

pytest.importorskip("asyncpg")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services import proxy_service, spend_writer  # noqa: E402

DB_NAME = os.getenv("LOG_SEALS_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="LOG_SEALS_TEST_DB_NAME not set")

BAD = "a\x00b\ud83dc"
GOOD = "ab?c"
PLACES = {
    "model": ({"model": BAD}, "model", GOOD),
    "provider": ({"provider": BAD}, "provider", GOOD),
    "agent run id": ({"agent_run_id": BAD}, "agent_run_id", GOOD),
    "response": ({"response_text": BAD}, "response_text", GOOD),
    "messages": (
        {"request_messages": [{"role": "user", "content": [{"text": BAD, BAD: 1}]}]},
        "request_messages", [{"role": "user", "content": [{"text": GOOD, GOOD: 1}]}],
    ),
    "a text for the messages": ({"request_messages": BAD}, "request_messages", GOOD),
    "metadata": ({"metadata": {"team": BAD, BAD: [{BAD: BAD}]}}, "metadata", {"team": GOOD, GOOD: [{GOOD: GOOD}]}),
}


@pytest.fixture
async def db(monkeypatch):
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

        monkeypatch.setattr(proxy_service, "get_db", get_db)
        monkeypatch.setattr(spend_writer, "get_db", get_db)
        try:
            yield connection
        finally:
            await transaction.rollback()
    await engine.dispose()


@pytest.fixture
async def call(db):
    """The arguments of an ordinary spend row, for a key of a new organization."""
    org = await db.scalar(text("INSERT INTO organizations (name) VALUES ('spend text test') RETURNING id"))
    key = await db.scalar(text(
        "INSERT INTO ai_gateway_virtual_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES (:org, 'spend-text-test', 'sk-vw-test', 'k') RETURNING id"
    ), {"org": org})
    return dict(
        organization_id=org, endpoint_id=None, virtual_key_id=key, provider="openai", model="gpt-4o",
        prompt_tokens=5, completion_tokens=1, total_tokens=6, cost_usd=0.25, latency_ms=20,
    )


async def _spent(db, call):
    return float(await db.scalar(
        text("SELECT current_spend_usd FROM ai_gateway_virtual_keys WHERE id = :id"), {"id": call["virtual_key_id"]},
    ))


@pytest.mark.parametrize("fields, column, stored", PLACES.values(), ids=PLACES)
async def test_the_row_is_written_and_the_key_charged(db, call, fields, column, stored):
    await proxy_service.log_spend(**{**call, **fields})
    rows = (await db.execute(
        text(f"SELECT {column} FROM ai_gateway_spend_logs WHERE organization_id = :org"),
        {"org": call["organization_id"]},
    )).scalars().all()
    assert rows == [stored]
    assert await _spent(db, call) == 0.25


async def test_a_batch_with_such_calls_is_stored_together(db, call):
    await spend_writer._write_together([
        spend_writer.Settlement({**call, **fields}, 0) for fields, _column, _stored in PLACES.values()
    ])
    number = await db.scalar(
        text("SELECT count(*) FROM ai_gateway_spend_logs WHERE organization_id = :org"),
        {"org": call["organization_id"]},
    )
    assert number == len(PLACES)
    assert await _spent(db, call) == 0.25 * len(PLACES)
