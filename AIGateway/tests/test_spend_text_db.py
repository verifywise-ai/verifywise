"""A call with values PostgreSQL refuses still has its spend recorded, against a
real PostgreSQL.

Needs a migrated database, named in LOG_SEALS_TEST_DB_NAME (the DB_HOST,
DB_PORT, DB_USER and DB_PASSWORD variables give the rest); skipped otherwise.
Every test runs in a transaction that is rolled back, with an organization of
its own, so the database is left as it was.
"""

import hashlib
import json
import os
import secrets
import sys
from contextlib import asynccontextmanager

import pytest
from sqlalchemy import text
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

pytest.importorskip("asyncpg")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from crud import mcp_runs  # noqa: E402
from routers import proxy  # noqa: E402
from services import mcp_audit_service, proxy_service, spend_writer  # noqa: E402
from utils.agent_run_id import storable_run_id  # noqa: E402

DB_NAME = os.getenv("LOG_SEALS_TEST_DB_NAME")
pytestmark = pytest.mark.skipif(not DB_NAME, reason="LOG_SEALS_TEST_DB_NAME not set")

BAD = "a\x00b\ud83dc"
GOOD = "ab?c"
PLACES = {
    "model": ({"model": BAD}, "model", GOOD),
    "provider": ({"provider": BAD}, "provider", GOOD),
    "agent run id": ({"agent_run_id": BAD}, "agent_run_id", storable_run_id(BAD)),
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

        for module in (proxy_service, spend_writer, mcp_audit_service, mcp_runs):
            monkeypatch.setattr(module, "get_db", get_db)
        monkeypatch.setattr(proxy.budget_alerts, "after_spend", lambda *_args: None)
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
    await db.execute(text(
        "INSERT INTO ai_gateway_budgets (organization_id, monthly_limit_usd, current_spend_usd) VALUES (:org, 100, 10)"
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


# ─── Values that are no text ─────────────────────────────────────────────────

ESTIMATE = 1.0


async def _write_inline(rows):
    for row in rows:
        await proxy._settle(ESTIMATE, **row)  # the spend writer is not running


async def _write_queued(rows):
    await spend_writer.write([spend_writer.Settlement(row, ESTIMATE) for row in rows])


both_ways = pytest.mark.parametrize("write", [_write_inline, _write_queued], ids=["inline", "queued"])


async def _rows(db, call, columns="model, metadata, request_messages, response_text, agent_run_id"):
    return (await db.execute(
        text(f"SELECT {columns} FROM ai_gateway_spend_logs WHERE organization_id = :org ORDER BY id"),
        {"org": call["organization_id"]},
    )).mappings().all()


async def _budget(db, call):
    return float(await db.scalar(
        text("SELECT current_spend_usd FROM ai_gateway_budgets WHERE organization_id = :org"),
        {"org": call["organization_id"]},
    ))


async def _all_charged(db, call, calls):
    assert await _spent(db, call) == 0.25 * calls
    assert await _budget(db, call) == 10 + (0.25 - ESTIMATE) * calls


@both_ways
async def test_numbers_json_does_not_have_become_null(db, call, write):
    sent = json.loads('{"a": [NaN, {"b": Infinity}], "c": -Infinity, "d": 1e400, "e": 1.5, "NaN": "NaN"}')
    stored = {"a": [None, {"b": None}], "c": None, "d": None, "e": 1.5, "NaN": "NaN"}
    await write([call, {**call, "request_messages": [sent], "metadata": sent}])
    row = (await _rows(db, call))[1]
    assert row["request_messages"] == [stored] and row["metadata"] == stored
    await _all_charged(db, call, 2)


@both_ways
async def test_a_long_run_id_is_shortened_and_still_finds_its_run(db, call, write):
    run = secrets.token_hex(5000)  # random: the index compresses what repeats
    await write([{**call, "agent_run_id": run}, {**call, "agent_run_id": run}, {**call, "agent_run_id": run + "x"}])
    stored = hashlib.sha256(run.encode()).hexdigest()
    ids = [row["agent_run_id"] for row in await _rows(db, call)]
    assert ids[:2] == [stored, stored]
    assert ids[2] not in ids[:2]
    await _all_charged(db, call, 3)

    # The tool calls of the run carry the same id, and both ids open it.
    org = call["organization_id"]
    audit_id = await mcp_audit_service.log_tool_call(
        organization_id=org, agent_key_id=None, server_id=None, tool_name="t", arguments={},
        result_status="success", result_summary=None, is_error=False, latency_ms=1, session_id=run, tool_use_id="u",
    )
    assert audit_id is not None
    for asked in (run, stored):
        assert [e["kind"] for e in (await mcp_runs.get_run(org, asked))["entries"]].count("model") == 2
        assert [e["kind"] for e in (await mcp_runs.get_run(org, asked))["entries"]].count("tool") == 1
    assert await mcp_audit_service.update_tool_result(
        organization_id=org, session_id=run, tool_use_id="u", agent_key_id=None, result_response={"a": 1},
        result_truncated=False, outcome_event={"type": "completed", "at": "now"},
    ) == "ok"


@both_ways
async def test_names_longer_than_their_columns_are_cut(db, call, write):
    await write([{**call, "model": "m" * 300, "provider": "p" * 300}])
    (row,) = await _rows(db, call, "model, provider")
    assert (row["model"], row["provider"]) == ("m" * 255, "p" * 100)
    await _all_charged(db, call, 1)


# ─── A row that is refused all the same ──────────────────────────────────────

def _nested(depth=100_000):
    value = []
    for _ in range(depth):
        value = [value]
    return value


@pytest.fixture
async def refuses(db):
    """The database refuses an answer for a reason nobody thought of."""
    await db.execute(text(
        "ALTER TABLE ai_gateway_spend_logs ADD CONSTRAINT spend_text_test CHECK (response_text <> 'Joanna Doe') NOT VALID"
    ))


@both_ways
@pytest.mark.parametrize("content", [
    {"response_text": "Joanna Doe"}, {"request_messages": _nested()}, {"metadata": {"team": _nested(), "timed_out": True}},
], ids=["refused by the database", "messages without a JSON form", "metadata without one"])
async def test_a_refused_row_is_stored_without_its_content(db, call, refuses, write, content, caplog):
    good = {**call, "request_messages": [{"role": "user", "content": "hi"}], "response_text": "good"}
    bad = {
        **call, "request_messages": [{"role": "user", "content": "Joanna Doe"}], "agent_run_id": "run-1",
        "metadata": {"team": "risk", "virtual_key_id": "3", "timed_out": True}, **content,
    }
    await write([good, bad, good])
    rows = await _rows(db, call)
    assert [row["response_text"] for row in rows] == ["good", None, "good"]
    assert rows[1]["request_messages"] is None and rows[1]["agent_run_id"] == "run-1"
    kept = {"timed_out": True} if "metadata" in content else {"virtual_key_id": "3", "timed_out": True}
    assert rows[1]["metadata"] == kept
    await _all_charged(db, call, 3)
    assert "without its content" in caplog.text and "Joanna" not in caplog.text


@both_ways
async def test_the_key_is_charged_when_no_row_can_be_stored(db, call, write, caplog):
    await write([call, {**call, "total_tokens": 2**40, "response_text": "Joanna Doe"}, call])
    assert len(await _rows(db, call)) == 2
    await _all_charged(db, call, 3)
    assert "only its spend" in caplog.text and "Joanna" not in caplog.text
