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
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from sqlalchemy import text
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

pytest.importorskip("asyncpg")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from crud import mcp_approvals, mcp_audit, mcp_runs  # noqa: E402
from middlewares.invalid_unicode import InvalidUnicodeMiddleware  # noqa: E402
from routers import mcp_hook, mcp_proxy, proxy  # noqa: E402
from services import (  # noqa: E402
    mcp_approval_match, mcp_audit_service, mcp_guardrail_service, proxy_service, spend_writer, tenant_proxy,
)
from utils.agent_run_id import approval_tool_name, shown_tool_name, storable_run_id  # noqa: E402
from utils.mcp_arguments import hash_arguments  # noqa: E402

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

        for module in (
            proxy_service, spend_writer, mcp_audit_service, mcp_audit, mcp_approvals, mcp_runs,
            mcp_guardrail_service, mcp_approval_match,
        ):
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
        text("SELECT * FROM ai_gateway_spend_logs WHERE organization_id = :org"),
        {"org": call["organization_id"]},
    )).mappings().all()
    assert [row[column] for row in rows] == [stored]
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
    rows = (await db.execute(
        text("SELECT * FROM ai_gateway_spend_logs WHERE organization_id = :org ORDER BY id"),
        {"org": call["organization_id"]},
    )).mappings().all()
    return [{name: row[name] for name in columns.split(", ")} for row in rows]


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


# ─── Runs stored before long ids were shortened ──────────────────────────────

async def _store_whole(db, org, run, model=None, tool=None):
    """Rows as they were written before, with the whole id."""
    if model:
        await db.execute(text(
            "INSERT INTO ai_gateway_spend_logs (organization_id, provider, model, agent_run_id, created_at) "
            "VALUES (:org, 'openai', :model, :run, NOW() - INTERVAL '1 day')"
        ), {"org": org, "model": model, "run": run})
    if tool:
        await db.execute(text(
            "INSERT INTO ai_gateway_mcp_audit_logs (organization_id, tool_name, result_status, agent_run_id, created_at) "
            "VALUES (:org, :tool, 'success', :run, NOW() - INTERVAL '1 day')"
        ), {"org": org, "tool": tool, "run": run})


async def _opened(org, asked):
    return [(e["kind"], e["model"]) for e in (await mcp_runs.get_run(org, asked))["entries"]]


async def test_a_run_stored_with_its_whole_id_opens(db, call):
    org, run = call["organization_id"], secrets.token_hex(300)
    await _store_whole(db, org, run, model="old-model", tool="old-tool")
    await _store_whole(db, org, run[:-1] + "x", model="other-model", tool="other-tool")
    listed = [r["agent_run_id"] for r in (await mcp_runs.list_runs(org))["data"]]
    assert run in listed
    assert sorted(await _opened(org, run)) == [("model", "old-model"), ("tool", "old-tool")]


@pytest.mark.parametrize("chars", [129, 600])
async def test_a_run_with_old_and_new_rows_shows_both(db, call, chars):
    org, run = call["organization_id"], ("Zürich " + secrets.token_hex(300))[:chars]
    await _store_whole(db, org, run, model="old-model", tool="old-tool")
    await _store_whole(db, org, run[:-1] + "x", model="other-model", tool="other-tool")
    await proxy_service.log_spend(**{**call, "agent_run_id": run, "model": "new-model"})
    assert await _tool_call(org, session_id=run, tool_name="new-tool")
    assert sorted(await _opened(org, run)) == [
        ("model", "new-model"), ("model", "old-model"), ("tool", "new-tool"), ("tool", "old-tool"),
    ]
    # The old rows are in the list as a run of their own, under the whole id.
    assert sorted(await _opened(org, storable_run_id(run))) == [("model", "new-model"), ("tool", "new-tool")]


async def test_a_short_run_stored_with_a_character_that_cannot_be_printed_opens(db, call):
    org, run = call["organization_id"], "caf\u00a0\u00e9"
    await _store_whole(db, org, run, model="old-model")
    await proxy_service.log_spend(**{**call, "agent_run_id": run, "model": "new-model"})
    assert sorted(await _opened(org, run)) == [("model", "new-model"), ("model", "old-model")]


async def test_the_digest_of_a_run_stored_as_it_is_does_not_open_it(db, call):
    org = call["organization_id"]
    await _store_whole(db, org, "run-1", model="m")
    assert await _opened(org, hashlib.sha256(b"run-1").hexdigest()) == []


async def test_a_run_of_another_organization_is_not_found(db, call):
    other = await db.scalar(text("INSERT INTO organizations (name) VALUES ('spend text other') RETURNING id"))
    run = secrets.token_hex(300)
    await _store_whole(db, other, run, model="m", tool="t")
    for asked in (run, storable_run_id(run)):
        assert await _opened(call["organization_id"], asked) == []


# ─── Tool calls ──────────────────────────────────────────────────────────────

BAD_ARGUMENTS = json.loads('{"a\\u0000b\\ud83dc": ["a\\u0000b\\ud83dc", NaN, {"x": Infinity}]}')
GOOD_ARGUMENTS = {GOOD: [GOOD, None, {"x": None}]}


async def _tool_call(org, tool_name="t", **fields):
    return await mcp_audit_service.log_tool_call(**{
        **dict(
            organization_id=org, agent_key_id=None, server_id=None, tool_name=shown_tool_name(tool_name), arguments={},
            result_status="success", result_summary=None, is_error=False, latency_ms=1,
        ), **fields,
    })


async def _tool_row(db, audit_id):
    return (await db.execute(
        text("SELECT * FROM ai_gateway_mcp_audit_logs WHERE id = :id"), {"id": audit_id}
    )).mappings().one()


async def _attach(org, session_id, tool_use_id, response=None, detail="d"):
    return await mcp_audit_service.update_tool_result(
        organization_id=org, session_id=session_id, tool_use_id=tool_use_id, agent_key_id=None,
        result_response=response, result_truncated=False, outcome_event={"type": "completed", "detail": detail},
    )


@pytest.mark.parametrize("fields, column, stored", [
    ({"arguments": BAD_ARGUMENTS}, "arguments", GOOD_ARGUMENTS),
    ({"metadata": BAD_ARGUMENTS}, "metadata", GOOD_ARGUMENTS),
    ({"events": [BAD_ARGUMENTS]}, "events", [GOOD_ARGUMENTS]),
    ({"result_summary": BAD}, "result_summary", GOOD),
    ({"result_summary": "\x00" * 600 + "a"}, "result_summary", "a"),
    ({"tool_name": BAD}, "tool_name", approval_tool_name(BAD)),
    ({"tool_name": "n" * 300}, "tool_name", approval_tool_name("n" * 300)),
    ({"matched_rule_name": BAD}, "matched_rule_name", GOOD),
    ({"session_id": BAD}, "session_id", storable_run_id(BAD)),
    ({"tool_use_id": BAD}, "tool_use_id", storable_run_id(BAD)),
    ({"tool_use_id": "u" * 128}, "tool_use_id", "u" * 128),
    ({"tool_use_id": "u" * 129}, "tool_use_id", storable_run_id("u" * 129)),
], ids=[
    "arguments", "metadata", "events", "summary", "summary of NULs", "tool name", "long tool name", "rule name",
    "session id", "tool use id", "id that fits", "long id",
])
async def test_a_tool_call_keeps_its_audit_row(db, call, fields, column, stored):
    audit_id = await _tool_call(call["organization_id"], **fields)
    assert audit_id is not None
    assert (await _tool_row(db, audit_id))[column] == stored


async def test_the_result_finds_the_call_with_the_same_long_id(db, call):
    """Ids that differ only after the place where they are cut stay apart."""
    org, long_id = call["organization_id"], "u" * 200
    first = await _tool_call(org, session_id="s", tool_use_id=long_id + "1")
    second = await _tool_call(org, session_id="s", tool_use_id=long_id + "2")
    assert await _attach(org, "s", long_id + "1", {"n": 1}) == "ok"
    assert (await _tool_row(db, first))["result_response"] == {"n": 1}
    assert (await _tool_row(db, second))["result_response"] is None
    assert await _attach(org, "s", long_id + "3", {"n": 3}) == "no_match"


async def test_a_result_with_such_values_is_stored(db, call):
    org = call["organization_id"]
    audit_id = await _tool_call(org, session_id=BAD, tool_use_id=BAD)
    assert await _attach(org, BAD, BAD, BAD_ARGUMENTS, detail=BAD) == "ok"
    row = await _tool_row(db, audit_id)
    assert row["result_response"] == GOOD_ARGUMENTS and row["events"][-1]["detail"] == GOOD
    await mcp_audit_service.update_tool_call_summary(org, audit_id, BAD)
    assert (await _tool_row(db, audit_id))["result_summary"] == GOOD


async def test_the_log_is_filtered_by_a_long_tool_name(db, call):
    org, name = call["organization_id"], "n" * 300
    audit_id = await _tool_call(org, tool_name=name)
    await _tool_call(org, tool_name=name + "x")
    for asked in (name, approval_tool_name(name)):  # as sent, and as the log shows it
        found = await mcp_audit.get_audit_logs(org, filters={"tool_name": asked})
        assert [row["id"] for row in found["data"]] == [audit_id]


async def test_an_error_in_the_audit_log_does_not_quote_the_call(db, call, caplog):
    assert await _tool_call(call["organization_id"], result_status="x" * 21, arguments={"a": "Joanna Doe"}) is None
    assert "Failed to log MCP tool call" in caplog.text and "Joanna" not in caplog.text


async def test_an_approval_is_never_that_of_a_call_with_a_similar_name_or_text(db, call):
    """Approvals compare the call as it was sent, not as the audit log stores it."""
    org = call["organization_id"]
    key = await db.scalar(text(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES (:org, 'spend-text-agent', 'sk-mcp-test', 'k') RETURNING id"
    ), {"org": org})
    sent = {"path": "/tmp/" + "a" * 300}
    await db.execute(text(
        "INSERT INTO ai_gateway_mcp_approval_requests "
        "(organization_id, agent_key_id, tool_name, arguments, arguments_hash, status, expires_at) "
        "VALUES (:org, :key, :tool, '{}', :hash, 'approved', NOW() + INTERVAL '1 hour')"
    ), {"org": org, "key": key, "tool": "n" * 250, "hash": hash_arguments(sent)})

    async def approved(tool, arguments):
        return await mcp_approvals.get_active_request(org, key, tool, hash_arguments(arguments), native=True)

    assert await approved("n" * 250, sent) is not None
    assert await approved("n" * 251, sent) is None
    for other in ({"path": sent["path"] + "b"}, {"path": sent["path"] + "\x00"}, {"path": sent["path"] + "\u200b"}):
        assert await approved("n" * 250, other) is None


# ─── Rules see the text that is stored ───────────────────────────────────────

HALF = "\ud83d"
HIDDEN = ["TCK\x00-4821", f"code{HALF}4821"]  # stored as TCK-4821 and code?4821


@pytest.fixture
async def agent(db, call, monkeypatch):
    """Both endpoints for an agent key, with real rules and a real log. The
    upstream answers with .result and keeps what it was sent in .sent."""
    org = call["organization_id"]
    key = await db.scalar(text(
        "INSERT INTO ai_gateway_mcp_agent_keys (organization_id, key_hash, key_prefix, name) "
        "VALUES (:org, 'spend-text-agent', 'sk-mcp-test', 'k') RETURNING id"
    ), {"org": org})
    state = SimpleNamespace(org=org, key=key, sent=[], result="ok")

    async def forward(**kwargs):
        state.sent.append(kwargs["arguments"])
        return {"content": [{"type": "text", "text": state.result}]}, None

    async def rule(action, pattern, kind="content_filter", tools=None):
        await db.execute(text(
            "INSERT INTO ai_gateway_mcp_guardrail_rules (organization_id, name, rule_type, action, config, scope, is_active, "
            "applies_to_tools) VALUES (:org, 'r', :kind, :action, CAST(:config AS jsonb), 'tool_input', true, :tools)"
        ), {"org": org, "tools": tools, "kind": kind, "action": action, "config": json.dumps({"type": "regex", "pattern": pattern})})

    async def last_row():
        return (await db.execute(text(
            "SELECT * FROM ai_gateway_mcp_audit_logs WHERE organization_id = :org ORDER BY id DESC LIMIT 1"
        ), {"org": org})).mappings().one()

    def request(body):
        return SimpleNamespace(json=AsyncMock(return_value=body), headers={"mcp-session-id": "s"})

    async def hook(arguments, tool_name="Bash"):
        response = await mcp_hook.mcp_hook(request(
            {"tool_name": tool_name, "arguments": arguments, "session_id": "s", "tool_use_id": "u"}
        ))
        return json.loads(response.body)

    async def report(tool_response):
        await mcp_hook.mcp_hook_result(request(
            {"tool_name": "Bash", "session_id": "s", "tool_use_id": "u", "tool_response": tool_response}
        ))

    async def proxied(arguments):
        response = await mcp_proxy.mcp_jsonrpc(request({
            "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "search", "arguments": arguments},
        }))
        if response.background is not None:
            await response.background()
        return json.loads(response.body)

    agent_key = {
        "id": key, "organization_id": org, "name": "k", "allowed_tools": [], "blocked_tools": [],
        "rate_limit_rpm": None, "enforcement_mode": "enforce",
    }
    tool = {"id": 1, "tool_name": "search", "server_id": None, "url": "http://upstream", "input_schema": None}
    breaker = SimpleNamespace(
        is_open=AsyncMock(return_value=False), record_success=AsyncMock(), record_failure=AsyncMock(),
    )
    for module in (mcp_hook, mcp_proxy):
        monkeypatch.setattr(module, "extract_agent_key", AsyncMock(return_value=agent_key))
        monkeypatch.setattr(module, "enforce_mcp_rate_limits", AsyncMock())
        monkeypatch.setattr(module, "notify_approval_pending", AsyncMock())
    for name, fake in {
        "resolve_tool": AsyncMock(return_value=tool), "definition_block": lambda _tool: None,
        "definition_refusal": lambda *_args: None, "check_arguments": AsyncMock(return_value=None),
        "forward_tool_call": forward, "CircuitBreaker": breaker, "check_anomaly": AsyncMock(return_value=False),
        "get_backend_session": AsyncMock(return_value=None), "set_backend_session": AsyncMock(),
        "_key_roles": AsyncMock(return_value=[]), "tool_access_denial": lambda *_args: None,
    }.items():
        monkeypatch.setattr(mcp_proxy, name, fake)
    state.agent_key, state.tool = agent_key, tool
    state.rule, state.last_row, state.hook, state.report, state.proxied = rule, last_row, hook, report, proxied
    return state


@pytest.mark.parametrize("value", HIDDEN)
async def test_the_proxy_stores_and_forwards_masked_values(agent, value):
    await agent.rule("mask", r"TCK-\d+|code\?\d+")
    agent.result = "found " + value.replace(HALF, "\\ud83d")  # a reply cannot hold half a pair
    assert "result" in await agent.proxied({"q": f"see {value}", "other": "a\x00b"})
    assert agent.sent == [{"q": "see [REDACTED]", "other": "a\x00b"}]
    row = await agent.last_row()
    assert row["arguments"] == {"q": "see [REDACTED]", "other": "ab"}
    assert row["result_summary"] == "found [REDACTED]"


@pytest.mark.parametrize("value", HIDDEN)
@pytest.mark.parametrize("wrap", [
    lambda v: {"a": [f"x {v}"]}, lambda v: f"x {v}", lambda v: {"a": json.dumps({"b": v})}, lambda v: {v: 1},
    lambda v: {"a\x00": v, "a": 1}, lambda v: {"a": 1, "a\x00": v},
], ids=["nested", "text", "JSON in a text", "name", "first of equal names", "second of equal names"])
async def test_a_reported_result_is_stored_masked(db, agent, value, wrap):
    await agent.hook({"command": "ls"})
    await agent.rule("mask", r"TCK-\d+|code\?\d+")
    await agent.report(wrap(value))
    stored = json.dumps((await agent.last_row())["result_response"])
    assert "[REDACTED]" in stored and "4821" not in stored


@pytest.mark.parametrize("value", HIDDEN)
async def test_a_block_rule_stops_the_call_on_both_ways(agent, value):
    await agent.rule("block", r"TCK-\d+|code\?\d+")
    assert (await agent.hook({"command": value}))["decision"] == "deny"
    assert (await agent.last_row())["result_status"] == "blocked"
    assert "Blocked by guardrail" in (await agent.proxied({"q": [value]}))["error"]["message"]
    assert agent.sent == []


@pytest.mark.parametrize("value", HIDDEN)
async def test_an_approval_belongs_to_the_arguments_as_they_were_sent(db, agent, value):
    await agent.rule("block", r"TCK-\d+|code\?\d+", kind="require_approval")
    clean = value.replace("\x00", "").replace(HALF, "?")
    first = await agent.hook({"command": value})
    assert first["decision"] == "approval_required"
    request = (await db.execute(text(
        "SELECT arguments, arguments_hash FROM ai_gateway_mcp_approval_requests WHERE id = :id"
    ), {"id": first["approval_id"]})).mappings().one()
    # Shown with what the log leaves out.
    assert request["arguments"] == {"command": value.replace("\x00", "<U+0000>").replace(HALF, "<U+D83D>")}
    assert request["arguments_hash"] == hash_arguments({"command": value})
    await db.execute(text(
        "UPDATE ai_gateway_mcp_approval_requests SET status = 'approved' WHERE id = :id"
    ), {"id": first["approval_id"]})
    assert (await agent.hook({"command": value}))["decision"] == "allow"
    second = await agent.hook({"command": clean})
    assert second["decision"] == "approval_required" and second["approval_id"] != first["approval_id"]


async def test_an_ordinary_call_is_decided_and_stored_as_before(agent):
    await agent.rule("mask", r"TCK-\d+")
    sent = {"q": "Zürich \U0001f600 C:\\u0000", "n": [1, 2.5, None, {"é": "a\nb"}]}
    agent.result = "Zürich \U0001f600 a\\b"
    assert "result" in await agent.proxied(sent)
    assert agent.sent == [sent]
    row = await agent.last_row()
    assert (row["arguments"], row["result_summary"], row["result_status"]) == (sent, agent.result, "success")
    assert (await agent.hook(sent))["decision"] == "allow"
    await agent.report({"out": [agent.result, 1.5, None]})
    row = await agent.last_row()
    assert (row["arguments"], row["result_response"]) == (sent, {"out": [agent.result, 1.5, None]})


NAMES = [
    lambda v: {"a\x00": v, "a": "ok"}, lambda v: {"a": "ok", "a\x00": v}, lambda v: {"a": v, "a\x00": "ok"},
    lambda v: {"x": [{f"a{HALF}": v}]},
]


@pytest.mark.parametrize("wrap", NAMES, ids=["first", "second", "the other one", "nested"])
@pytest.mark.parametrize("rule", ["block", "require_approval", None])
async def test_a_call_with_a_malformed_name_is_refused(db, agent, monkeypatch, wrap, rule):
    if rule:
        await agent.rule("block", "secret", kind="content_filter" if rule == "block" else rule)
    await agent.rule("mask", "zzz")
    reason = "1 argument name holds a NUL character or half of a surrogate pair"

    assert await agent.hook(wrap("secret")) == {"decision": "deny", "reason": reason, "detections": []}
    row = await agent.last_row()
    assert (row["result_status"], row["arguments"], row["matched_rule_id"]) == ("blocked", {}, None)
    assert row["result_summary"] == f"Hook deny: {reason}"

    agent.tool["requires_approval"] = True
    assert (await agent.proxied(wrap("secret")))["error"] == {"code": -32003, "message": f"Blocked by guardrail: {reason}"}
    row = await agent.last_row()
    assert (row["result_status"], row["arguments"]) == ("blocked", {})
    assert row["result_summary"] == f"Guardrail: {reason}"
    assert agent.sent == []
    assert await db.scalar(text(
        "SELECT count(*) FROM ai_gateway_mcp_approval_requests WHERE organization_id = :org"
    ), {"org": agent.org}) == 0


async def test_the_names_are_left_out_of_the_answer_and_the_row(agent):
    sent = {"TCK-4821\x00": 1, "x": [{"TCK-4821\x00": 1, f"TCK{HALF}": 2}]}
    reason = "3 argument names hold a NUL character or half of a surrogate pair"
    assert (await agent.hook(sent))["reason"] == reason
    hooked = await agent.last_row()
    assert (await agent.proxied(sent))["error"]["message"] == f"Blocked by guardrail: {reason}"
    for row in (hooked, await agent.last_row()):
        assert reason in row["result_summary"] and "TCK" not in str(dict(row))


async def test_a_monitor_key_records_a_malformed_name_and_lets_the_call_go(db, agent):
    agent.agent_key["enforcement_mode"] = "monitor"
    await agent.rule("block", "secret", kind="require_approval")
    sent = {"a\x00": "secret", "a": 1}
    assert (await agent.hook(sent))["decision"] == "allow"
    hooked = await agent.last_row()
    assert "result" in await agent.proxied(sent)
    assert agent.sent == [sent]
    for row in (hooked, await agent.last_row()):
        assert (row["result_status"], row["arguments"]) == ("would_block", {})
        assert any("1 argument name holds" in (e.get("detail") or "") for e in row["events"])


async def test_a_value_that_matches_only_as_sent_is_masked_everywhere(agent):
    await agent.rule("mask", r"\b\d{3}-\d\d-\d{4}\b")
    agent.result = "x\x00123-45-6789"
    assert "result" in await agent.proxied({"q": agent.result})
    assert agent.sent == [{"q": "x[REDACTED]"}]
    row = await agent.last_row()
    assert (row["arguments"], row["result_summary"]) == ({"q": "x[REDACTED]"}, "x[REDACTED]")
    assert (await agent.hook({"q": agent.result}))["decision"] == "deny"


async def test_equal_names_in_a_result_are_both_stored(agent):
    await agent.rule("mask", r"TCK-\d+")
    await agent.hook({"command": "ls"})
    await agent.report({"a\x00": "TCK-1", "a": "TCK\x00-2 b", "TCK-3": 3, "TCK-4": 4})
    assert (await agent.last_row())["result_response"] == {
        "a": "[REDACTED]", "a (2)": "[REDACTED] b", "[REDACTED]": 3, "[REDACTED] (2)": 4,
    }


CARD = "4111 1111 1111 1111"


@pytest.mark.parametrize("nuls", [0, 700, 1500, 9000])
@pytest.mark.parametrize("kept", [4, 9, 14, 18])
async def test_a_value_across_the_end_of_what_is_read_is_not_stored_in_part(agent, nuls, kept):
    await agent.rule("mask", CARD)
    await agent.hook({"command": "ls"})
    window = mcp_hook.MCP_RESULT_CAP_BYTES + mcp_hook.RESULT_MASK_MARGIN_CHARS
    before = "\x00" * nuls
    words = ("word " * window)[: window - nuls - kept - 1]  # and the quote
    await agent.report(before + words + CARD + " end" * 500)
    row = await agent.last_row()
    assert row["result_truncated"] is True
    assert "4111" not in json.dumps(row["result_response"])

    window = mcp_proxy.RESULT_SUMMARY_MASK_CHARS
    nuls = nuls * window // 11_000
    for nul in ("\x00", r"\u0000"):
        words = ("word " * window)[: window - nuls * len(nul) - kept] if nuls * len(nul) + kept < window else ""
        agent.result = nul * nuls + words + CARD + " end" * 500
        await agent.proxied({"q": "a"})
        assert "4111" not in (await agent.last_row())["result_summary"]


async def test_values_that_get_shorter_do_not_bring_the_end_in(agent):
    await agent.rule("mask", f"{CARD}|k{{900}}")
    await agent.hook({"command": "ls"})
    window = mcp_hook.MCP_RESULT_CAP_BYTES + mcp_hook.RESULT_MASK_MARGIN_CHARS
    text_in = ("k" * 900 + " ") * 12
    text_in += "w " * ((window - len(text_in) - 11) // 2)
    text_in += "w" * (window - len(text_in) - 11) + " "
    await agent.report(text_in[1:] + CARD + " end" * 500)
    stored = json.dumps((await agent.last_row())["result_response"])
    assert "[REDACTED]" in stored and "4111" not in stored


async def test_a_value_across_the_cap_is_still_stored_masked(agent):
    await agent.rule("mask", CARD)
    await agent.hook({"command": "ls"})
    cap = mcp_hook.MCP_RESULT_CAP_BYTES
    await agent.report(("word " * cap)[: cap - 15] + CARD + " end" * 500)
    raw = (await agent.last_row())["result_response"]["_raw"]
    assert raw.rstrip().endswith("[REDACTED]") and len(raw) > cap - 30


# ─── Calls the hook must answer, over HTTP ───────────────────────────────────

HOOK, PROXY = "/v1/mcp/hook", "/v1/mcp"
FAILED = "internal error during adjudication"


@pytest.fixture
async def http(db, agent):
    """agent, asked over HTTP with a raw body, behind the check for invalid text."""
    app = FastAPI()
    app.add_middleware(InvalidUnicodeMiddleware)
    app.include_router(mcp_hook.router)
    app.include_router(mcp_proxy.router)

    async def rows():
        return (await db.execute(text(
            "SELECT * FROM ai_gateway_mcp_audit_logs WHERE organization_id = :org ORDER BY id"
        ), {"org": agent.org})).mappings().all()

    async def requests():
        return (await db.execute(text(
            "SELECT arguments FROM ai_gateway_mcp_approval_requests WHERE organization_id = :org"
        ), {"org": agent.org})).scalars().all()

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://gateway") as client:

        async def post(path, body):
            """The answer and the one audit row of the call."""
            before = len(await rows())
            response = await client.post(path, content=body, headers={"content-type": "application/json"})
            assert response.status_code == 200, response.text
            new = (await rows())[before:]
            assert len(new) == 1
            return response.json(), new[0]

        async def hook(arguments, tool_name='"Bash"'):
            return await post(HOOK, f'{{"tool_name": {tool_name}, "arguments": {arguments}, "session_id": "s"}}')

        async def proxied(arguments, tool_name='"search"', id="1"):
            return await post(PROXY, (
                f'{{"jsonrpc": "2.0", "id": {id}, "method": "tools/call", '
                f'"params": {{"name": {tool_name}, "arguments": {arguments}}}}}'
            ))

        agent.client, agent.post, agent.requests = client, post, requests
        agent.http_hook, agent.http_proxied = hook, proxied
        yield agent


def _deep(depth, inner):
    return '{"a": ' + "[" * depth + inner + "]" * depth + "}"


INNER = {
    "value": '"secret"', "name": '{"secret": 1}',
    "value and number": '"secret", 1e999', "name and number": '{"secret": 1e999}',
}


@pytest.mark.parametrize("mode", ["enforce", "monitor"])
@pytest.mark.parametrize("rule", ["block", "require_approval", None])
@pytest.mark.parametrize("inner", INNER)
@pytest.mark.parametrize("depth", [100, 990, 3000])
async def test_a_deeply_nested_call_is_decided(http, depth, inner, rule, mode):
    http.agent_key["enforcement_mode"] = mode
    await http.rule("mask", "zzz")
    if rule:
        await http.rule("block", "secret", kind="content_filter" if rule == "block" else rule)
    answer, row = await http.http_hook(_deep(depth, INNER[inner]))
    enforced = {"block": ("deny", "blocked"), None: ("allow", "success"),
                "require_approval": ("approval_required", "approval_required")}[rule]
    if "number" in inner:
        enforced = ("deny", "blocked")
        assert "1 number in the arguments is NaN, infinite or too large" in str(answer)
        assert row["arguments"] == {}
    if mode == "enforce":
        assert (answer["decision"], row["result_status"]) == enforced
    else:
        recorded = {"deny": "would_block", "approval_required": "would_need_approval", "allow": "success"}
        assert (answer["decision"], row["result_status"]) == ("allow", recorded[enforced[0]])
    assert len(await http.requests()) == (mode == "enforce" and enforced[0] == "approval_required")


NUMBERS = ["NaN", "Infinity", "-Infinity", "1e999", "-1e999", "1" + "0" * 400]


@pytest.mark.parametrize("number", NUMBERS, ids=lambda n: n[:9])
@pytest.mark.parametrize("wrap", ['{"n": %s}', '{"a": [{"b": %s}]}'])
async def test_a_number_json_does_not_have_is_refused(http, number, wrap):
    await http.rule("block", "n", kind="require_approval")
    reason = "1 number in the arguments is NaN, infinite or too large"
    answer, row = await http.http_hook(wrap % number)
    assert answer == {"decision": "deny", "reason": reason, "detections": []}
    assert (row["result_status"], row["result_summary"], row["arguments"]) == ("blocked", f"Hook deny: {reason}", {})

    http.tool["requires_approval"] = True
    answer, row = await http.http_proxied(wrap % number)
    assert answer["error"] == {"code": -32003, "message": f"Blocked by guardrail: {reason}"}
    assert (row["result_status"], row["result_summary"], row["arguments"]) == ("blocked", f"Guardrail: {reason}", {})
    assert http.sent == [] and await http.requests() == []


async def test_ordinary_numbers_are_allowed(http):
    sent = '{"n": [0, -1, 1.5, 1e3, 123456789012345678901234567890, true, null]}'
    answer, row = await http.http_hook(sent)
    assert answer == {"decision": "allow"} and row["arguments"] == json.loads(sent)


TOOL_NAMES = {
    '"Ba\\u0000sh"': (approval_tool_name("Ba\x00sh"), "holds a NUL character or half of a surrogate pair"),
    '"Ba\\ud83dsh"': (approval_tool_name("Ba\ud83dsh"), "holds a NUL character or half of a surrogate pair"),
}


@pytest.mark.parametrize("name", TOOL_NAMES, ids=["NUL", "half a pair"])
@pytest.mark.parametrize("lists", [False, True])
async def test_a_malformed_tool_name_is_refused(http, name, lists):
    http.agent_key.update(apply_tool_lists_to_hook=lists, blocked_tools=["*"])
    stored, problem = TOOL_NAMES[name]
    reason = f"the tool name {problem}"
    answer, row = await http.http_hook('{"command": "ls"}', name)
    assert answer == {"decision": "deny", "reason": reason, "detections": []}
    assert (row["tool_name"], row["result_status"], row["result_summary"]) == (stored, "blocked", f"Hook deny: {reason}")

    answer, row = await http.http_proxied('{"q": "a"}', name)
    assert answer["error"] == {"code": -32003, "message": f"Blocked by guardrail: {reason}"}
    assert (row["tool_name"], row["result_status"], row["result_summary"]) == (stored, "blocked", f"Guardrail: {reason}")
    assert http.sent == []


@pytest.mark.parametrize("name", TOOL_NAMES, ids=["NUL", "half a pair"])
async def test_a_monitor_key_records_a_malformed_tool_name(http, name):
    http.agent_key.update(enforcement_mode="monitor", apply_tool_lists_to_hook=True, blocked_tools=["*"])
    await http.rule("block", "ls")
    answer, row = await http.http_hook('{"command": "ls"}', name)
    assert answer["decision"] == "allow"
    assert (row["tool_name"], row["result_status"]) == (TOOL_NAMES[name][0], "would_block")
    assert [o["source"] for o in answer["monitored"]["outcomes"]] == ["guardrail", "tool_acl", "guardrail"]
    # No tool can have such a name, so there is nothing to forward.
    answer, row = await http.http_proxied('{"q": "a"}', name)
    assert answer["error"]["code"] == -32003 and row["result_status"] == "blocked" and http.sent == []


async def test_a_name_of_255_characters_is_stored_as_it_is(http):
    answer, row = await http.http_hook("{}", '"' + "n" * 255 + '"')
    assert answer == {"decision": "allow"} and row["tool_name"] == "n" * 255


LONG = "n" * 300
SHOWN = approval_tool_name(LONG)


@pytest.mark.parametrize("listed", [LONG, SHOWN], ids=["as sent", "as shown"])
@pytest.mark.parametrize("kind, decision", [("content_filter", "deny"), ("require_approval", "approval_required")])
async def test_a_long_name_does_not_escape_a_rule_for_it(agent, listed, kind, decision):
    await agent.rule("block", "ls", kind=kind, tools=[listed])
    assert (await agent.hook({"command": "ls"}, LONG))["decision"] == decision
    assert (await agent.last_row())["tool_name"] == SHOWN
    assert (await agent.hook({"command": "ls"}, LONG + "n"))["decision"] == "allow"


@pytest.mark.parametrize("listed", [LONG, SHOWN, "n" * 200 + "*"], ids=["as sent", "as shown", "beginning"])
async def test_a_long_name_does_not_escape_a_blocked_list(agent, listed):
    agent.agent_key.update(apply_tool_lists_to_hook=True, blocked_tools=[listed])
    assert (await agent.hook({}, LONG))["decision"] == "deny"


@pytest.mark.parametrize("listed", [LONG, SHOWN], ids=["as sent", "as shown"])
async def test_an_allowed_long_name_is_allowed_and_its_imitation_is_not(agent, listed):
    agent.agent_key.update(apply_tool_lists_to_hook=True, allowed_tools=[listed])
    assert (await agent.hook({}, LONG))["decision"] == "allow"
    assert (await agent.hook({}, SHOWN))["decision"] == "deny"


async def test_an_approval_is_not_shared_with_a_tool_named_like_the_converted_name(db, agent):
    await agent.rule("block", "ls", kind="require_approval")
    first = await agent.hook({"command": "ls"}, LONG)
    await db.execute(text(
        "UPDATE ai_gateway_mcp_approval_requests SET status = 'approved' WHERE id = :id"
    ), {"id": first["approval_id"]})
    assert (await agent.hook({"command": "ls"}, LONG))["decision"] == "allow"
    others = [await agent.hook({"command": "ls"}, name) for name in (SHOWN, approval_tool_name(SHOWN), LONG + "n")]
    assert [other["decision"] for other in others] == ["approval_required"] * 3
    assert len({first["approval_id"], *(other["approval_id"] for other in others)}) == 4


async def test_the_proxy_calls_the_registered_name_and_records_the_shown_one(agent, monkeypatch):
    """A registered name may look converted itself."""
    called = []

    async def forward(**kwargs):
        called.append(kwargs["tool_name"])
        return {"content": []}, None

    monkeypatch.setattr(mcp_proxy, "forward_tool_call", forward)
    agent.tool["tool_name"] = SHOWN
    await agent.rule("block", "zzz", tools=[SHOWN])
    assert "result" in await agent.proxied({"q": "a"})
    assert called == [SHOWN] and (await agent.last_row())["tool_name"] == approval_tool_name(SHOWN)
    assert "Blocked by guardrail" in (await agent.proxied({"q": "zzz"}))["error"]["message"]


@pytest.mark.parametrize("value", [r"code\ud83d4821", r"TCK\u0000-4821"])
async def test_half_a_pair_in_a_value_is_checked_and_not_turned_away(http, value):
    await http.rule("block", r"code\?\d+|TCK-\d+")
    answer, row = await http.http_hook(f'{{"command": "{value}"}}')
    assert (answer["decision"], row["result_status"]) == ("deny", "blocked")


@pytest.mark.parametrize("id", ["NaN", "1e999"])
async def test_an_id_that_cannot_be_answered_is_an_invalid_request(http, id):
    response = await http.client.post(PROXY, content=f'{{"jsonrpc": "2.0", "id": {id}, "method": "ping"}}')
    assert response.status_code == 200
    assert response.json() == {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}


UNREADABLE = {"nested": "[" * 200_000 + "]" * 200_000, "digits": "1" * 5000}


@pytest.mark.parametrize("arguments", UNREADABLE.values(), ids=UNREADABLE)
@pytest.mark.parametrize("mode", ["enforce", "monitor"])
async def test_a_call_that_cannot_be_read_is_refused(http, arguments, mode):
    http.agent_key["enforcement_mode"] = mode
    reason = "the call is nested too deeply or holds a number with too many digits"
    answer, row = await http.http_hook(f'{{"a": {arguments}}}')
    assert (row["tool_name"], row["arguments"]) == ("unknown", {})
    if mode == "enforce":
        assert answer == {"decision": "deny", "reason": reason, "detections": []}
        assert row["result_status"] == "blocked"
    else:
        assert answer["decision"] == "allow" and answer["monitored"]["reason"] == reason
        assert row["result_status"] == "would_block"


NO_CALL = {
    "empty": b"", "no JSON": b"{", "cut off": b'{"tool_name": "Bash", "arg', "no UTF-8": b'{"tool_name": "Bash\xff"}',
    "list": b"[1]", "null": b"null", "text": b'"Joanna Doe"',
}
NOT_READ = "the call is not a JSON object"


@pytest.mark.parametrize("body", NO_CALL.values(), ids=NO_CALL)
@pytest.mark.parametrize("mode", ["enforce", "monitor"])
async def test_a_body_that_is_no_call_is_refused(http, body, mode):
    http.agent_key["enforcement_mode"] = mode
    answer, row = await http.post(HOOK, body)
    assert (row["tool_name"], row["arguments"], row["session_id"]) == ("unknown", {}, None)
    if mode == "enforce":
        assert answer == {"decision": "deny", "reason": NOT_READ, "detections": []}
        assert (row["result_status"], row["result_summary"]) == ("blocked", f"Hook deny: {NOT_READ}")
    else:
        assert answer["decision"] == "allow" and answer["monitored"]["reason"] == NOT_READ
        assert row["result_status"] == "would_block"
    mcp_hook.extract_agent_key.assert_awaited_once()


NAME = "tool_name must be a non-empty string"
MISSHAPEN = {
    "no name": ({}, NAME, "unknown"),
    "name null": ({"tool_name": None}, NAME, "unknown"),
    "name empty": ({"tool_name": ""}, NAME, "unknown"),
    "name a number": ({"tool_name": 1}, NAME, "unknown"),
    "name a list": ({"tool_name": ["Joanna Doe"]}, NAME, "unknown"),
    "arguments a text": ({"tool_name": "Bash", "arguments": "Joanna Doe"}, "arguments must be an object", "Bash"),
    "arguments a list": ({"tool_name": "Bash", "arguments": ["Joanna Doe"]}, "arguments must be an object", "Bash"),
    "arguments false": ({"tool_name": "Bash", "arguments": False}, "arguments must be an object", "Bash"),
    "session a number": ({"tool_name": "Bash", "session_id": 7}, "session_id must be a string", "Bash"),
    "id an object": ({"tool_name": "Bash", "tool_use_id": {"a": "Joanna Doe"}}, "tool_use_id must be a string", "Bash"),
}


@pytest.mark.parametrize("sent, reason, tool", MISSHAPEN.values(), ids=MISSHAPEN)
@pytest.mark.parametrize("mode", ["enforce", "monitor"])
async def test_a_call_of_the_wrong_shape_is_refused(http, sent, reason, tool, mode):
    http.agent_key["enforcement_mode"] = mode
    answer, row = await http.post(HOOK, json.dumps(sent))
    assert (row["tool_name"], row["arguments"], row["session_id"], row["tool_use_id"]) == (tool, {}, None, None)
    assert "Joanna" not in str(answer) + str(dict(row))
    if mode == "enforce":
        assert answer == {"decision": "deny", "reason": reason, "detections": []}
        assert (row["result_status"], row["result_summary"]) == ("blocked", f"Hook deny: {reason}")
    else:
        assert answer["decision"] == "allow" and answer["monitored"]["reason"] == reason
        assert row["result_status"] == "would_block"


async def test_the_rest_of_a_misshapen_call_is_kept(http):
    """A monitor-only key learns what its rules say to it, too."""
    http.agent_key["enforcement_mode"] = "monitor"
    await http.rule("block", "secret")
    answer, row = await http.post(HOOK, json.dumps(
        {"tool_name": "Bash", "arguments": {"command": "secret"}, "session_id": "s", "tool_use_id": 7}
    ))
    assert [o["would"] for o in answer["monitored"]["outcomes"]] == ["deny", "deny"]
    assert (row["arguments"], row["session_id"], row["tool_use_id"]) == ({"command": "secret"}, "s", None)


@pytest.mark.parametrize("body", [b"", b"{", b"[1]", b"{}", b'{"tool_name": "Bash"}'])
async def test_a_bad_key_is_still_a_401(http, monkeypatch, body):
    monkeypatch.setattr(mcp_hook, "extract_agent_key", AsyncMock(side_effect=HTTPException(401, "Invalid agent key")))
    assert (await http.client.post(HOOK, content=body)).status_code == 401


# ─── A check that fails ──────────────────────────────────────────────────────

STAGES = [
    "scan_tool_input", "check_require_approval", "hash_arguments", "get_active_request", "create_approval_request",
    "notify_approval_pending", "enforce_mcp_rate_limits",
]


def _fails(*_args, **_kwargs):
    raise RuntimeError("Joanna Doe")


@pytest.mark.parametrize("stage", STAGES)
async def test_an_error_in_a_check_is_a_deny(http, monkeypatch, caplog, stage):
    if stage != "enforce_mcp_rate_limits":
        await http.rule("block", "Joanna", kind="require_approval")
    monkeypatch.setattr(mcp_hook, stage, _fails)
    answer, row = await http.http_hook('{"command": "Joanna Doe"}')
    assert answer == {"decision": "deny", "reason": FAILED}
    assert (row["tool_name"], row["result_status"], row["is_error"], row["session_id"]) == ("Bash", "error", True, "s")
    if stage != "enforce_mcp_rate_limits":
        assert row["arguments"] == {} and "Joanna" not in str(dict(row))
    assert "RuntimeError" in caplog.text and "Joanna" not in caplog.text


@pytest.mark.parametrize("stage", ["scan_tool_input", "check_require_approval"])
async def test_a_monitor_key_records_a_failed_check(http, monkeypatch, stage):
    http.agent_key["enforcement_mode"] = "monitor"
    monkeypatch.setattr(mcp_hook, stage, _fails)
    answer, row = await http.http_hook('{"command": "Joanna Doe"}')
    assert answer["decision"] == "allow" and answer["monitored"]["reason"] == FAILED
    assert row["result_status"] == "would_block"
    mcp_hook.enforce_mcp_rate_limits.assert_awaited_once()  # still enforced


async def test_a_monitor_call_is_denied_when_its_rate_limit_fails(http, monkeypatch):
    http.agent_key["enforcement_mode"] = "monitor"
    monkeypatch.setattr(mcp_hook, "enforce_mcp_rate_limits", _fails)
    answer, row = await http.http_hook('{"command": "ls"}')
    assert (answer["decision"], row["result_status"]) == ("deny", "error")


@pytest.mark.parametrize("mode, decision", [("enforce", "deny"), ("monitor", "allow")])
async def test_an_error_in_the_log_as_well_is_still_answered(http, monkeypatch, caplog, mode, decision):
    http.agent_key["enforcement_mode"] = mode
    monkeypatch.setattr(mcp_hook, "log_tool_call", _fails)
    response = await http.client.post(HOOK, content='{"tool_name": "Bash", "arguments": {"command": "Joanna Doe"}}')
    assert response.status_code == 200 and response.json()["decision"] == decision
    assert "RuntimeError" in caplog.text and "Joanna" not in caplog.text


def _log_that_fails(monkeypatch, fails):
    """The real log, whose database refuses the writes that fails(parameters) picks."""
    real, tried = mcp_audit_service.get_db, []

    @asynccontextmanager
    async def get_db():
        async with real() as session:
            async def execute(statement, parameters=None):
                if "INSERT INTO ai_gateway_mcp_audit_logs" in str(statement):
                    tried.append(parameters)
                    if fails(parameters):
                        raise RuntimeError("Joanna Doe")
                return await session.execute(statement, parameters)

            yield SimpleNamespace(execute=execute, commit=session.commit)

    monkeypatch.setattr(mcp_audit_service, "get_db", get_db)
    return tried


@pytest.mark.parametrize("rule, decision, status", [
    (None, "allow", "success"), ("block", "deny", "blocked"),
    ("require_approval", "approval_required", "approval_required"),
])
@pytest.mark.parametrize("mode", ["enforce", "monitor"])
async def test_a_row_the_database_refuses_is_written_without_the_arguments(
    http, monkeypatch, caplog, rule, decision, status, mode
):
    http.agent_key["enforcement_mode"] = mode
    if rule:
        await http.rule("block", "Joanna", kind="content_filter" if rule == "block" else rule)
    tried = _log_that_fails(monkeypatch, lambda parameters: "Joanna" in parameters["arguments"])
    answer, row = await http.http_hook('{"command": "Joanna Doe"}')
    if mode == "monitor":
        decision, status = "allow", {"allow": "success", "deny": "would_block"}.get(decision, "would_need_approval")
    assert (answer["decision"], row["result_status"], row["arguments"]) == (decision, status, {})
    assert len(tried) == 2
    assert "RuntimeError" in caplog.text and "Joanna" not in caplog.text


@pytest.mark.parametrize("rule, enforced, reason", [
    (None, "deny", FAILED), ("require_approval", "deny", FAILED), ("block", "deny", "content"),
])
@pytest.mark.parametrize("mode", ["enforce", "monitor"])
async def test_a_call_that_cannot_be_logged_does_not_run(http, monkeypatch, caplog, rule, enforced, reason, mode):
    http.agent_key["enforcement_mode"] = mode
    if rule:
        await http.rule("block", "Joanna", kind="content_filter" if rule == "block" else rule)
    _log_that_fails(monkeypatch, lambda _parameters: True)
    body = '{"tool_name": "Bash", "arguments": {"command": "Joanna Doe"}}'
    answer = (await http.client.post(HOOK, content=body)).json()
    if mode == "monitor":
        assert answer["decision"] == "allow"
    else:
        assert answer["decision"] == enforced and reason in answer["reason"].lower()
    assert "RuntimeError" in caplog.text and "Joanna" not in caplog.text


async def test_a_rate_limited_call_that_cannot_be_logged_is_denied(http, monkeypatch):
    """Adapters let a call run on rate_limited."""
    monkeypatch.setattr(mcp_hook, "enforce_mcp_rate_limits", AsyncMock(side_effect=HTTPException(429, "limit")))
    answer, row = await http.http_hook('{"command": "ls"}')
    assert (answer["decision"], row["result_status"]) == ("rate_limited", "rate_limited")
    _log_that_fails(monkeypatch, lambda _parameters: True)
    answer = (await http.client.post(HOOK, content='{"tool_name": "Bash"}')).json()
    assert answer == {"decision": "deny", "reason": FAILED}


async def test_an_answer_that_cannot_be_built_is_a_deny(http, monkeypatch):
    async def hit(*_args, **_kwargs):
        return [mcp_hook.PolicyHit(kind="deny", reason=HALF)]

    monkeypatch.setattr(mcp_hook, "evaluate_hook_policies", hit)
    answer, row = await http.http_hook('{"command": "ls"}')
    assert answer == {"decision": "deny", "reason": FAILED} and row["result_status"] == "error"


@pytest.mark.parametrize("stage", ["scan_tool_input", "hash_arguments", "check_arguments", "create_approval_request"])
@pytest.mark.parametrize("mode", ["enforce", "monitor"])
async def test_an_error_in_a_check_stops_the_call_on_the_proxy(http, monkeypatch, stage, mode):
    http.agent_key["enforcement_mode"] = mode
    http.tool["requires_approval"] = stage in ("hash_arguments", "create_approval_request")
    if mode == "monitor" and http.tool["requires_approval"]:
        return  # a monitor key asks for no approval
    monkeypatch.setattr(mcp_proxy, stage, _fails)
    answer, row = await http.http_proxied('{"q": "a"}')
    assert answer["error"] == {"code": -32603, "message": "Internal error"}
    assert (row["result_status"], row["is_error"]) == ("error", True) and http.sent == []


@pytest.mark.parametrize("depth", [100, 990, 3000])
async def test_the_proxy_masks_and_forwards_a_deeply_nested_call(http, depth):
    await http.rule("mask", "secret")
    answer, row = await http.http_proxied(_deep(depth, '"a secret"'))
    assert "result" in answer and row["result_status"] == "success"
    expected = _deep(depth, '"a [REDACTED]"')
    assert [json.dumps(sent) for sent in http.sent] == [expected] and json.dumps(row["arguments"]) == expected


# ─── In-app chat ─────────────────────────────────────────────────────────────

@pytest.mark.parametrize("messages, logged", [
    ([{"role": "user", "content": BAD}], [{"role": "user", "content": GOOD}]),
    (BAD, GOOD),  # one text for all messages, when they could not be redacted
], ids=["messages", "one text"])
async def test_an_in_app_call_is_recorded_and_settled(db, call, monkeypatch, messages, logged):
    org, settled = call["organization_id"], AsyncMock()
    monkeypatch.setattr(tenant_proxy, "get_db", proxy_service.get_db)
    monkeypatch.setattr(tenant_proxy, "reconcile_budget", settled)
    await db.execute(text(
        "INSERT INTO ai_gateway_guardrail_settings (organization_id, log_request_body, log_response_body) "
        "VALUES (:org, true, true)"
    ), {"org": org})
    await tenant_proxy._finalize_spend(
        org, None, None, BAD * 100, BAD * 100, {"prompt_tokens": 5}, 0.25, 20, 200, 0.5,
        metadata={"team": BAD, "raw_prompt_ref": "r"}, request_messages=messages, response_text=BAD,
        error_message=BAD, redacted_with=([], {}),
    )
    row = (await db.execute(text(
        "SELECT provider, model, metadata, request_messages, response_text, error_message "
        "FROM ai_gateway_spend_logs WHERE organization_id = :org"
    ), {"org": org})).mappings().one()
    assert dict(row) == {
        "provider": (GOOD * 100)[:100], "model": (GOOD * 100)[:255],
        "metadata": {"team": GOOD, "raw_prompt_ref": "r"},
        "request_messages": logged, "response_text": GOOD, "error_message": GOOD,
    }
    settled.assert_awaited_once_with(org, 0.5, 0.25)


# ─── What the approver sees ──────────────────────────────────────────────────

@pytest.mark.parametrize("way", ["hook", "proxy"])
async def test_the_approver_sees_marks_and_masks_in_one_text(http, way):
    await http.rule("block", "rm", kind="require_approval")
    # A mask rule stops the call on the hook unless the match is not scanned.
    await http.rule("mask", r"TCK-\d+")
    call = r'{"%s": "\u0000rm\ud83d TCK\u0000-4821\u0000 \\u0000 \ud83d\ude00"%s}'
    shown = r"<U+0000>rm<U+D83D> [REDACTED]<U+0000> \u0000 😀"
    if way == "hook":
        answer, _row = await http.http_hook(call % ("old_string", ', "new_string": "rm"'), '"Edit"')
        assert answer["decision"] == "approval_required"
        assert await http.requests() == [{"old_string": shown, "new_string": "rm"}]
    else:
        http.tool.update(requires_approval=True, id=None)  # the tool is not in the database
        arguments = json.loads(call % ("q", ""))
        assert (await http.proxied(arguments))["error"]["code"] == -32001  # half a pair in a value stops before the route
        assert await http.requests() == [{"q": shown}]


async def test_a_run_shows_its_agents_and_the_answer_of_the_one_that_was_called(db, call):
    org = call["organization_id"]
    row = dict(organization_id=org, agent_key_id=None, server_id=None, arguments={"prompt": "find it"},
               result_status="success", result_summary=None, is_error=False, latency_ms=1, session_id="run-a")
    await proxy_service.log_spend(**{**call, "agent_run_id": "run-a", "agent_run_path": "planner"})
    audit_id = await mcp_audit_service.log_tool_call(
        **row, tool_name="Agent", tool_use_id="u1", agent_run_path="planner", metadata={"called_agent": "Explore"},
    )
    await mcp_audit_service.log_tool_call(**row, tool_name="Grep", tool_use_id="u2", agent_run_path="planner/Explore:a1")
    await db.execute(text(
        "UPDATE ai_gateway_mcp_audit_logs SET result_response = '{\"content\": \"found\"}', result_truncated = true WHERE organization_id = :org"
    ), {"org": org})

    entries = {e["model"]: e for e in (await mcp_runs.get_run(org, "run-a"))["entries"]}
    shown = {name: (e["agent_path"], e["called_agent"], e["answer"], e["answer_cut"]) for name, e in entries.items()}
    assert shown == {
        "gpt-4o": ("planner", None, None, False),
        "Agent": ("planner", "Explore", {"content": "found"}, True),
        "Grep": ("planner/Explore:a1", None, None, False),
    }
    detail = await mcp_audit.get_audit_log_by_id(org, audit_id)
    assert (detail["agent_path"], detail["called_agent"]) == ("planner", "Explore")
