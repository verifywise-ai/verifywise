"""Self-contained tests for GET /mcp/audit/export (Agent Control activity
download) and the keyset-paged query behind it. No live services."""

import asyncio
import csv
import io
import json
import os
import sys
from datetime import datetime, timedelta, timezone

import pytest

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import crud.mcp_audit as crud_audit  # noqa: E402
import routers.mcp_audit as audit_router  # noqa: E402
from utils.csv_export import csv_field  # noqa: E402


def _row(i, **extra):
    row = {
        "id": i,
        "created_at": datetime(2026, 12, 1, 10, 0, i % 60, tzinfo=timezone.utc),
        "agent_key_id": 3,
        "agent_key_name": "build-bot",
        "server_id": None,
        "tool_name": "Bash",
        "tool_use_id": f"tu-{i}",
        "result_status": "allowed",
        "result_summary": "ok",
        "matched_rule_name": None,
        "is_error": False,
        "latency_ms": 12,
        "session_id": "s-1",
        "arguments": {"command": "ls", "token": "[REDACTED]"},
        "result_response": {"stdout": "secret output"},
        "seal_seq": 4,
        "seal_hash": "a" * 64,
    }
    row.update(extra)
    return row


def _client(monkeypatch, batches, role="Admin", fail=None):
    seen = {}

    async def fake_export(org_id, filters=None):
        seen.update(org_id=org_id, filters=filters)
        if fail:
            raise fail
        for batch in batches:
            yield batch

    monkeypatch.setattr(audit_router, "iter_audit_log_export", fake_export)
    app = FastAPI()

    @app.middleware("http")
    async def tenant(request: Request, call_next):
        request.state.organization_id = 7
        request.state.role = role
        return await call_next(request)

    app.include_router(audit_router.router)
    c = TestClient(app, raise_server_exceptions=False)
    c.seen = seen
    return c


def _csv_rows(body: bytes):
    text = body.decode("utf-8")
    assert text.startswith("﻿")
    return list(csv.reader(io.StringIO(text[1:], newline="")))


# --- role gate ------------------------------------------------------------


def test_admin_and_auditor_can_export(monkeypatch):
    for role in ("Admin", "Auditor"):
        client = _client(monkeypatch, [[_row(1)]], role=role)
        assert client.get("/mcp/audit/export").status_code == 200


def test_other_roles_get_403_and_nothing_is_read(monkeypatch):
    for role in ("Editor", "Reviewer", ""):
        client = _client(monkeypatch, [[_row(1)]], role=role)
        r = client.get("/mcp/audit/export")
        assert r.status_code == 403
        assert r.json()["detail"] == "Admin or Auditor access required"
        assert client.seen == {}


def test_unknown_format_is_rejected(monkeypatch):
    client = _client(monkeypatch, [[_row(1)]])
    r = client.get("/mcp/audit/export?format=xlsx")
    assert r.status_code == 422
    assert client.seen == {}


def test_filters_are_passed_through(monkeypatch):
    client = _client(monkeypatch, [])
    client.get(
        "/mcp/audit/export?tool_name=Write&result_status=blocked&agent_key_id=3"
        "&start_date=2026-12-01&end_date=2026-12-02"
    )
    assert client.seen == {
        "org_id": 7,
        "filters": {
            "tool_name": "Write",
            "result_status": "blocked",
            "agent_key_id": 3,
            "start_date": datetime(2026, 12, 1, tzinfo=timezone.utc),
            "end_date": datetime(2026, 12, 2, 23, 59, 59, 999999, tzinfo=timezone.utc),
        },
    }


# --- date filters ---------------------------------------------------------


@pytest.mark.parametrize(
    "value, end_of_day, expected",
    [
        ("2026-12-01", False, datetime(2026, 12, 1, tzinfo=timezone.utc)),
        ("2026-12-01", True, datetime(2026, 12, 1, 23, 59, 59, 999999, tzinfo=timezone.utc)),
        ("2026-12-01T10:30:00", False, datetime(2026, 12, 1, 10, 30, tzinfo=timezone.utc)),
        ("2026-12-01T10:30:00Z", True, datetime(2026, 12, 1, 10, 30, tzinfo=timezone.utc)),
        (
            "2026-12-01T10:30:00-05:00",
            False,
            datetime(2026, 12, 1, 10, 30, tzinfo=timezone(timedelta(hours=-5))),
        ),
    ],
)
def test_date_filters_become_aware_datetimes(value, end_of_day, expected):
    got = audit_router._parse_when(value, "start_date", end_of_day=end_of_day)
    assert got == expected
    assert got.tzinfo is not None


@pytest.mark.parametrize("value", ["yesterday", "2026-13-01", "12/01/2026", "2026-12-01T25:00"])
def test_a_bad_date_is_422_on_export_and_list(monkeypatch, value):
    client = _client(monkeypatch, [])
    r = client.get("/mcp/audit/export", params={"start_date": value})
    assert r.status_code == 422
    assert r.json()["detail"] == "start_date must be an ISO 8601 date or date-time"
    assert client.seen == {}

    async def fake_logs(*a, **k):  # pragma: no cover - must not be reached
        raise AssertionError("list queried with a bad date")

    monkeypatch.setattr(audit_router, "get_audit_logs", fake_logs)
    r = client.get("/mcp/audit/logs", params={"end_date": value})
    assert r.status_code == 422
    assert r.json()["detail"] == "end_date must be an ISO 8601 date or date-time"


def test_the_list_gets_datetimes_too(monkeypatch):
    seen = {}

    async def fake_logs(org_id, limit=50, offset=0, filters=None):
        seen.update(filters)
        return {"data": [], "total": 0, "limit": limit, "offset": offset}

    client = _client(monkeypatch, [])
    monkeypatch.setattr(audit_router, "get_audit_logs", fake_logs)
    r = client.get("/mcp/audit/logs?start_date=2026-12-01T08:00:00&end_date=2026-12-03")
    assert r.status_code == 200
    assert seen == {
        "start_date": datetime(2026, 12, 1, 8, tzinfo=timezone.utc),
        "end_date": datetime(2026, 12, 3, 23, 59, 59, 999999, tzinfo=timezone.utc),
    }


# --- a failure after the first batch ---------------------------------------


@pytest.mark.parametrize("fmt", ["csv", "json"])
def test_a_later_batch_failure_propagates_out_of_the_stream(fmt):
    async def rest():
        yield [_row(2)]
        raise RuntimeError("db gone")

    async def run():
        chunks = []
        with pytest.raises(RuntimeError, match="db gone"):
            async for chunk in audit_router.export_stream(fmt, [_row(1)], rest(), 7):
                chunks.append(chunk)
        return chunks

    chunks = asyncio.run(run())
    body = "".join(chunks)
    # The rows before the failure went out, but never the closing "]".
    assert "tu-2" in body
    assert not body.endswith("]")


def test_a_later_batch_failure_breaks_the_response(monkeypatch):
    client = _client(monkeypatch, [])

    async def failing(org_id, filters=None):
        yield [_row(1)]
        raise RuntimeError("db gone")

    monkeypatch.setattr(audit_router, "iter_audit_log_export", failing)
    with pytest.raises(RuntimeError, match="db gone"):
        TestClient(client.app).get("/mcp/audit/export?format=json")


def test_failure_before_the_first_row_is_an_error_response(monkeypatch):
    client = _client(monkeypatch, [], fail=RuntimeError("db down"))
    r = client.get("/mcp/audit/export")
    assert r.status_code == 500
    assert "attachment" not in r.headers.get("content-disposition", "")


# --- CSV ------------------------------------------------------------------


def test_csv_has_bom_header_crlf_and_a_dated_filename(monkeypatch):
    client = _client(monkeypatch, [[_row(1), _row(2)]])
    r = client.get("/mcp/audit/export?format=csv")

    assert r.headers["content-type"].startswith("text/csv")
    disposition = r.headers["content-disposition"]
    assert disposition.startswith('attachment; filename="agent-control-audit-')
    assert disposition.endswith('.csv"')
    assert b"\r\n" in r.content

    rows = _csv_rows(r.content)
    assert rows[0] == list(audit_router.EXPORT_COLUMNS)
    assert len(rows) == 3
    first = dict(zip(rows[0], rows[1]))
    assert first["created_at"] == "2026-12-01T10:00:01+00:00"
    assert first["is_error"] == "false"
    assert json.loads(first["arguments"]) == {"command": "ls", "token": "[REDACTED]"}
    assert first["seal_seq"] == "4"
    assert first["seal_hash"] == "a" * 64


def test_csv_never_contains_tool_results(monkeypatch):
    client = _client(monkeypatch, [[_row(1)]])
    for fmt in ("csv", "json"):
        body = client.get(f"/mcp/audit/export?format={fmt}").text
        assert "result_response" not in body
        assert "secret output" not in body


def test_csv_quotes_and_guards_formulas(monkeypatch):
    row = _row(
        1,
        tool_name='=HYPERLINK("http://x")',
        result_summary='said "hi", then\nleft',
        session_id="-5",
        agent_key_name="@bot",
    )
    client = _client(monkeypatch, [[row]])
    rows = _csv_rows(client.get("/mcp/audit/export").content)
    got = dict(zip(rows[0], rows[1]))
    assert got["tool_name"] == "'=HYPERLINK(\"http://x\")"
    assert got["result_summary"] == 'said "hi", then\nleft'
    assert got["session_id"] == "-5"
    assert got["agent_key_name"] == "'@bot"


def test_unsealed_rows_have_empty_seal_columns(monkeypatch):
    client = _client(monkeypatch, [[_row(1, seal_seq=None, seal_hash=None)]])
    rows = _csv_rows(client.get("/mcp/audit/export").content)
    got = dict(zip(rows[0], rows[1]))
    assert (got["seal_seq"], got["seal_hash"]) == ("", "")


def test_csv_with_no_rows_is_just_the_header(monkeypatch):
    client = _client(monkeypatch, [])
    rows = _csv_rows(client.get("/mcp/audit/export").content)
    assert rows == [list(audit_router.EXPORT_COLUMNS)]


def test_csv_field_matches_the_backend_helper():
    assert csv_field(None) == '""'
    assert csv_field("+1.5") == '"+1.5"'
    assert csv_field("-") == '"-"'
    assert csv_field("-5\n") == "\"'-5\n\""
    assert csv_field("\tcmd") == "\"'\tcmd\""
    assert csv_field("a\"b") == '"a""b"'
    assert csv_field(-5) == '"-5"'
    assert csv_field(True) == '"true"'


# --- JSON -----------------------------------------------------------------


def test_json_is_one_array_across_batches(monkeypatch):
    batches = [[_row(1), _row(2)], [_row(3)], [_row(4)]]
    client = _client(monkeypatch, batches)
    r = client.get("/mcp/audit/export?format=json")

    assert r.headers["content-type"].startswith("application/json")
    assert r.headers["content-disposition"].endswith('.json"')
    data = json.loads(r.text)
    assert [d["id"] for d in data] == [1, 2, 3, 4]
    assert list(data[0]) == list(audit_router.EXPORT_COLUMNS)
    assert data[0]["arguments"] == {"command": "ls", "token": "[REDACTED]"}
    assert data[0]["created_at"] == "2026-12-01T10:00:01+00:00"
    assert data[0]["seal_seq"] == 4


def test_json_with_no_rows_is_an_empty_array(monkeypatch):
    client = _client(monkeypatch, [])
    assert json.loads(client.get("/mcp/audit/export?format=json").text) == []


def test_json_decodes_arguments_stored_as_text(monkeypatch):
    client = _client(monkeypatch, [[_row(1, arguments='{"a": 1}')]])
    data = json.loads(client.get("/mcp/audit/export?format=json").text)
    assert data[0]["arguments"] == {"a": 1}


# --- the query ------------------------------------------------------------


class _FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def mappings(self):
        return self

    def all(self):
        return self._rows


class _FakeDb:
    def __init__(self, calls, rows_by_after):
        self.calls = calls
        self.rows_by_after = rows_by_after

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def execute(self, sql, params):
        self.calls.append((str(sql), dict(params)))
        return _FakeResult(self.rows_by_after.get(params["after_id"], []))


def _collect(gen):
    async def run():
        return [batch async for batch in gen]

    return asyncio.run(run())


def test_query_pages_by_id_oldest_first(monkeypatch):
    calls = []
    rows_by_after = {
        0: [{"id": 5}, {"id": 9}],
        9: [{"id": 12}, {"id": 20}],
        20: [{"id": 21}],
    }
    monkeypatch.setattr(crud_audit, "get_db", lambda: _FakeDb(calls, rows_by_after))

    batches = _collect(
        crud_audit.iter_audit_log_export(7, {"tool_name": "Bash"}, batch_size=2)
    )

    assert [[r["id"] for r in b] for b in batches] == [[5, 9], [12, 20], [21]]
    assert [p["after_id"] for _, p in calls] == [0, 9, 20]
    sql, params = calls[0]
    assert "al.id > :after_id" in sql
    assert "ORDER BY al.id" in sql
    assert "OFFSET" not in sql
    assert "al.organization_id = :org_id" in sql
    assert "al.tool_name = ANY(:tool_names)" in sql
    assert "s.log_type = 'agent_control'" in sql
    assert "result_response" not in sql
    assert params["org_id"] == 7 and params["tool_names"] == ["Bash", "Bash"]
    assert params["batch_size"] == 2


def test_query_stops_after_an_empty_page(monkeypatch):
    calls = []
    rows_by_after = {0: [{"id": 1}, {"id": 2}]}
    monkeypatch.setattr(crud_audit, "get_db", lambda: _FakeDb(calls, rows_by_after))

    batches = _collect(crud_audit.iter_audit_log_export(7, None, batch_size=2))

    assert [[r["id"] for r in b] for b in batches] == [[1, 2]]
    assert [p["after_id"] for _, p in calls] == [0, 2]


def test_list_and_export_share_the_same_filters():
    where, params = crud_audit._audit_logs_where(
        7, {"result_status": "blocked", "agent_key_id": "3"}
    )
    assert where == (
        "al.organization_id = :org_id AND al.agent_key_id = :agent_key_id"
        " AND al.result_status = :result_status"
    )
    assert params == {"org_id": 7, "agent_key_id": 3, "result_status": "blocked"}
