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

import pytest
from sqlalchemy import text
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

pytest.importorskip("asyncpg")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from crud import mcp_approvals, mcp_audit, mcp_runs  # noqa: E402
from routers import mcp_hook, mcp_proxy, proxy  # noqa: E402
from services import mcp_approval_match, mcp_audit_service, mcp_guardrail_service, proxy_service, spend_writer  # noqa: E402
from utils.agent_run_id import approval_tool_name, storable_run_id  # noqa: E402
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
    for asked in (run, storable_run_id(run)):
        assert sorted(await _opened(org, asked)) == [
            ("model", "new-model"), ("model", "old-model"), ("tool", "new-tool"), ("tool", "old-tool"),
        ]


async def test_a_short_run_stored_with_a_character_that_cannot_be_printed_opens(db, call):
    org, run = call["organization_id"], "caf\u00a0\u00e9"
    await _store_whole(db, org, run, model="old-model")
    await proxy_service.log_spend(**{**call, "agent_run_id": run, "model": "new-model"})
    for asked in (run, storable_run_id(run)):
        assert sorted(await _opened(org, asked)) == [("model", "new-model"), ("model", "old-model")]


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


async def _tool_call(org, **fields):
    return await mcp_audit_service.log_tool_call(**{
        **dict(
            organization_id=org, agent_key_id=None, server_id=None, tool_name="t", arguments={},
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

    async def rule(action, pattern, kind="content_filter"):
        await db.execute(text(
            "INSERT INTO ai_gateway_mcp_guardrail_rules (organization_id, name, rule_type, action, config, scope, is_active) "
            "VALUES (:org, 'r', :kind, :action, CAST(:config AS jsonb), 'tool_input', true)"
        ), {"org": org, "kind": kind, "action": action, "config": json.dumps({"type": "regex", "pattern": pattern})})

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
    assert request["arguments"] == {"command": value.replace("\x00", r"\u0000").replace(HALF, r"\ud83d")}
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
