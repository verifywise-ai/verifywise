"""Self-contained tests for gateway log retention: partial settings update,
opt-in automatic purge and the internal retention endpoints.

No live services: database access is replaced with fakes.
"""

import os
import re
import sys
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy.dialects import postgresql

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import crud.guardrails as guardrails_crud
import crud.spend as spend_crud
import routers.retention as retention_router
from crud.purge import MAX_RETENTION_DAYS, PartialPurgeError, retention_cutoff


def _fake_db(rows=None):
    """A get_db replacement that records every executed statement."""
    executed = []

    result = MagicMock()
    result.mappings.return_value.first.return_value = rows[0] if rows else None
    result.mappings.return_value.all.return_value = rows or []

    db = MagicMock()

    async def execute(stmt, params=None):
        executed.append((stmt, params))
        return result

    db.execute = execute
    db.commit = AsyncMock()

    @asynccontextmanager
    async def get_db():
        yield db

    return get_db, executed


def _sql(stmt) -> str:
    return str(stmt.compile(dialect=postgresql.dialect()))


def _upserts(executed):
    """The settings UPDATEs among the executed statements (each save first
    creates a missing row and reads the previous values with a locked SELECT)."""
    return [
        entry
        for entry in executed
        if "UPDATE ai_gateway_guardrail_settings SET" in str(entry[0])
    ]


# ---------------------------------------------------------------------------
# Partial settings update
# ---------------------------------------------------------------------------


async def test_partial_update_only_sets_present_keys(monkeypatch):
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    await guardrails_crud.upsert_guardrail_settings_with_previous(
        7, {"spend_log_retention_days": 30}
    )

    stmt, params = _upserts(executed)[0]
    # Only keys present in the body are flagged for update; the rest keep the
    # stored value.
    assert params["set_spend_log_retention_days"] is True
    assert params["set_pii_on_error"] is False
    assert params["set_log_retention_days"] is False
    assert params["set_auto_purge_enabled"] is False
    assert params["spend_log_retention_days"] == 30
    # Keys not sent carry no value; a new row takes the column defaults.
    assert params["pii_on_error"] is None
    assert params["log_retention_days"] is None


async def test_full_update_sets_every_whitelisted_key(monkeypatch):
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    await guardrails_crud.upsert_guardrail_settings_with_previous(
        7,
        {
            "pii_on_error": "allow",
            "log_retention_days": 14,
            "auto_purge_enabled": True,
            "unknown_column": "x; DROP TABLE y",
        },
    )

    stmt, params = _upserts(executed)[0]
    sql = _sql(stmt)
    assert params["set_pii_on_error"] is True
    assert params["set_log_retention_days"] is True
    assert params["set_auto_purge_enabled"] is True
    assert params["set_spend_log_retention_days"] is False
    assert "unknown_column" not in sql
    assert "unknown_column" not in params
    assert "set_unknown_column" not in params


async def test_upsert_statement_is_static(monkeypatch):
    """The SQL text must not depend on which keys the caller sent."""
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    await guardrails_crud.upsert_guardrail_settings_with_previous(7, {"log_retention_days": 30})
    await guardrails_crud.upsert_guardrail_settings_with_previous(
        7, {"pii_on_error": "allow", "auto_purge_enabled": True}
    )

    assert _sql(_upserts(executed)[0][0]) == _sql(_upserts(executed)[1][0])
    assert "ELSE pii_on_error END" in _sql(_upserts(executed)[0][0])


def test_update_statement_lists_exactly_the_settings_columns():
    """The UPDATE is the one place the columns are listed in SQL; it must name
    exactly the keys of _SETTINGS_DEFAULTS, each with its set_ flag."""
    sql = str(guardrails_crud._UPDATE_SETTINGS_SQL)
    flagged = set(re.findall(r":set_(\w+)", sql))
    assigned = set(re.findall(r"^\s*(\w+) = CASE", sql, flags=re.MULTILINE))
    expected = set(guardrails_crud._SETTINGS_DEFAULTS)
    assert flagged == expected
    assert assigned == expected


def _sequenced_db(*firsts):
    """A get_db replacement whose statements return the given rows in turn."""
    executed = []
    db = MagicMock()

    async def execute(stmt, params=None):
        executed.append((stmt, params))
        result = MagicMock()
        result.mappings.return_value.first.return_value = firsts[len(executed) - 1]
        return result

    db.execute = execute
    db.commit = AsyncMock()
    db.rollback = AsyncMock()

    @asynccontextmanager
    async def get_db():
        yield db

    return get_db, executed, db


async def test_save_returns_the_retention_values_it_replaced(monkeypatch):
    stored = {
        "log_retention_days": 60,
        "spend_log_retention_days": 90,
        "auto_purge_enabled": False,
        "mcp_audit_retention_days": None,
        "raw_prompt_retention_days": None,
    }
    saved = {"organization_id": 7, "log_retention_days": 30, "auto_purge_enabled": True}
    # Statements in turn: create-if-missing, locked read, upsert.
    get_db, executed, db = _sequenced_db(None, stored, saved)
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    settings, previous = await guardrails_crud.upsert_guardrail_settings_with_previous(
        7, {"log_retention_days": 30, "auto_purge_enabled": True}
    )

    assert previous == stored
    assert settings == saved
    create_sql, create_params = executed[0]
    lock_sql, lock_params = executed[1]
    assert "ON CONFLICT (organization_id) DO NOTHING" in str(create_sql)
    assert "FOR UPDATE" in str(lock_sql)
    assert lock_params == {"org_id": 7}
    assert "UPDATE ai_gateway_guardrail_settings SET" in str(executed[2][0])
    db.commit.assert_awaited_once()


async def test_first_save_creates_the_row_with_defaults_before_locking(monkeypatch):
    """Sequential simulation of a first save: the row is created first
    (ON CONFLICT DO NOTHING, column defaults only), so the locked read finds a
    row and a concurrent first save waits on its lock instead of also seeing
    nothing. The real concurrent behaviour needs Postgres; see the PR notes."""
    defaults = {
        "log_retention_days": 90,
        "spend_log_retention_days": 90,
        "auto_purge_enabled": False,
        "mcp_audit_retention_days": None,
        "raw_prompt_retention_days": None,
    }
    saved = {"organization_id": 7, "log_retention_days": 30}
    get_db, executed, _ = _sequenced_db(None, defaults, saved)
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    settings, previous = await guardrails_crud.upsert_guardrail_settings_with_previous(
        7, {"log_retention_days": 30}
    )

    create_sql, create_params = executed[0]
    assert "INSERT INTO ai_gateway_guardrail_settings (organization_id)" in str(create_sql)
    assert "DO NOTHING" in str(create_sql)
    # Only the organization: every other column takes its column default.
    assert create_params == {"org_id": 7}
    # The previous values are the defaults the organization was running with.
    assert previous == defaults
    assert settings == saved


@pytest.mark.parametrize(
    "body",
    [
        {"log_retention_days": 0},
        {"spend_log_retention_days": -5},
        {"spend_log_retention_days": "30"},
        {"log_retention_days": True},
        {"log_retention_days": 1.5},
        {"log_retention_days": MAX_RETENTION_DAYS + 1},
        {"spend_log_retention_days": 10**9},
        {"auto_purge_enabled": "yes"},
        {"auto_purge_enabled": 1},
    ],
)
async def test_invalid_values_are_rejected(monkeypatch, body):
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    with pytest.raises(HTTPException) as exc:
        await guardrails_crud.upsert_guardrail_settings_with_previous(7, body)
    assert exc.value.status_code == 400
    assert executed == []


@pytest.mark.parametrize(
    "key",
    [
        "pii_on_error",
        "content_filter_on_error",
        "pii_replacement_format",
        "content_filter_replacement",
        "log_retention_days",
        "spend_log_retention_days",
        "auto_purge_enabled",
    ],
)
async def test_explicit_null_is_rejected_for_not_null_columns(monkeypatch, key):
    """Leaving a key out keeps it; null is not a value these columns hold."""
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    with pytest.raises(HTTPException) as exc:
        await guardrails_crud.upsert_guardrail_settings_with_previous(7, {key: None})
    assert exc.value.status_code == 400
    assert exc.value.detail == f"{key} cannot be null; leave it out to keep the current value"
    assert executed == []


@pytest.mark.parametrize("key", ["log_request_body", "log_response_body"])
async def test_null_is_stored_for_the_nullable_body_logging_columns(monkeypatch, key):
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    await guardrails_crud.upsert_guardrail_settings_with_previous(7, {key: None})

    _, params = _upserts(executed)[0]
    assert params[f"set_{key}"] is True
    assert params[key] is None


@pytest.mark.parametrize(
    "body, detail",
    [
        ({"pii_on_error": 5}, "pii_on_error must be text"),
        ({"content_filter_replacement": ["x"]}, "content_filter_replacement must be text"),
        ({"log_request_body": "yes"}, "log_request_body must be a boolean"),
        ({"auto_purge_enabled": "yes"}, "auto_purge_enabled must be a boolean"),
    ],
)
async def test_wrong_types_are_rejected_before_any_query(monkeypatch, body, detail):
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    with pytest.raises(HTTPException) as exc:
        await guardrails_crud.upsert_guardrail_settings_with_previous(7, body)
    assert exc.value.status_code == 400
    assert exc.value.detail == detail
    assert executed == []


_STORED = {
    "log_retention_days": 90,
    "spend_log_retention_days": 90,
    "auto_purge_enabled": False,
    "mcp_audit_retention_days": None,
    "raw_prompt_retention_days": None,
    "pii_on_error": "block",
    "content_filter_on_error": "allow",
    "pii_replacement_format": "<ENTITY_TYPE>",
    "content_filter_replacement": "[REDACTED]",
}


@pytest.mark.parametrize(
    "body, detail",
    [
        ({"pii_on_error": "drop"}, "pii_on_error must be one of: block, allow"),
        ({"content_filter_on_error": "BLOCK"}, "content_filter_on_error must be one of: block, allow"),
        (
            {"pii_replacement_format": "x" * 51},
            "pii_replacement_format must be text of at most 50 characters",
        ),
    ],
)
async def test_invalid_changed_text_settings_are_rejected_without_saving(
    monkeypatch, body, detail
):
    get_db, executed, db = _sequenced_db(None, dict(_STORED), {})
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    with pytest.raises(HTTPException) as exc:
        await guardrails_crud.upsert_guardrail_settings_with_previous(7, body)
    assert exc.value.status_code == 400
    assert exc.value.detail == detail
    assert _upserts(executed) == []
    db.commit.assert_not_awaited()
    db.rollback.assert_awaited_once()


async def test_an_unchanged_legacy_value_does_not_block_a_save(monkeypatch):
    """A row saved before the checks holds 'fail_closed'; the settings page
    sends it back with a retention change, and the save goes through."""
    stored = {**_STORED, "pii_on_error": "fail_closed", "content_filter_replacement": "y" * 60}
    saved = {"organization_id": 7, "log_retention_days": 30}
    get_db, executed, db = _sequenced_db(None, stored, saved)
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    settings, _ = await guardrails_crud.upsert_guardrail_settings_with_previous(
        7,
        {
            "pii_on_error": "fail_closed",
            "content_filter_replacement": "y" * 60,
            "log_retention_days": 30,
        },
    )

    assert settings == saved
    assert len(_upserts(executed)) == 1
    db.commit.assert_awaited_once()


async def test_changing_a_legacy_value_to_an_invalid_one_is_rejected(monkeypatch):
    stored = {**_STORED, "pii_on_error": "fail_closed"}
    get_db, executed, _ = _sequenced_db(None, stored, {})
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    with pytest.raises(HTTPException) as exc:
        await guardrails_crud.upsert_guardrail_settings_with_previous(7, {"pii_on_error": "foo"})
    assert exc.value.status_code == 400
    assert exc.value.detail == "pii_on_error must be one of: block, allow"
    assert _upserts(executed) == []


async def test_valid_text_settings_are_accepted(monkeypatch):
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    await guardrails_crud.upsert_guardrail_settings_with_previous(
        7,
        {
            "pii_on_error": "allow",
            "content_filter_on_error": "block",
            "pii_replacement_format": "x" * 50,
            "content_filter_replacement": "",
        },
    )

    assert len(_upserts(executed)) == 1


async def test_ten_years_is_the_longest_accepted_period(monkeypatch):
    get_db, executed = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    await guardrails_crud.upsert_guardrail_settings_with_previous(
        7, {"log_retention_days": 3650, "spend_log_retention_days": 3650}
    )

    assert _upserts(executed)[0][1]["log_retention_days"] == 3650
    assert _upserts(executed)[0][1]["spend_log_retention_days"] == 3650


async def test_out_of_range_error_names_the_range(monkeypatch):
    get_db, _ = _fake_db()
    monkeypatch.setattr(guardrails_crud, "get_db", get_db)

    with pytest.raises(HTTPException) as exc:
        await guardrails_crud.upsert_guardrail_settings_with_previous(7, {"log_retention_days": 3651})
    assert exc.value.detail == "log_retention_days must be an integer from 1 to 3650"


# ---------------------------------------------------------------------------
# Internal retention endpoints
# ---------------------------------------------------------------------------


def _request():
    return SimpleNamespace(headers={}, state=SimpleNamespace())


# ---------------------------------------------------------------------------
# Internal key: the retention routes fail closed
# ---------------------------------------------------------------------------


def _retention_client(monkeypatch):
    """The retention router mounted as app.py mounts it: under /internal with
    the internal key check as a router dependency."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from middlewares.auth import include_internal_router

    app = FastAPI()
    include_internal_router(app, retention_router.router)
    return TestClient(app)


def _no_db(monkeypatch):
    """Fail the test if a refused request reaches the database."""

    @asynccontextmanager
    async def get_db():
        raise AssertionError("refused request must not touch the database")
        yield  # pragma: no cover

    monkeypatch.setattr(retention_router, "get_db", get_db)


def test_retention_routes_refuse_when_no_internal_key_is_configured(monkeypatch):
    monkeypatch.setattr(retention_router.settings, "ai_gateway_internal_key", "")
    _no_db(monkeypatch)
    client = _retention_client(monkeypatch)

    config = client.get("/internal/retention/config", headers={"x-internal-key": "anything"})
    purge = client.post("/internal/retention/purge", json={"organization_id": 1})

    for response in (config, purge):
        assert response.status_code == 503
        # A machine code lets the backend tell this from a proxy's 503.
        assert response.json()["detail"]["code"] == "internal_key_not_configured"


@pytest.mark.parametrize("headers", [{}, {"x-internal-key": ""}, {"x-internal-key": "wrong-key"}])
def test_retention_routes_reject_a_wrong_internal_key(monkeypatch, headers):
    monkeypatch.setattr(retention_router.settings, "ai_gateway_internal_key", "right-key")
    _no_db(monkeypatch)
    client = _retention_client(monkeypatch)

    purge = client.post("/internal/retention/purge", json={"organization_id": 1}, headers=headers)
    config = client.get("/internal/retention/config", headers=headers)

    for response in (purge, config):
        assert response.status_code == 401
        assert response.json()["detail"]["code"] == "internal_key_rejected"


def test_retention_routes_reject_a_non_ascii_key_with_401(monkeypatch):
    """compare_digest on a non-ASCII str raises TypeError; the key must be
    compared as bytes so this is a plain 401, not a 500."""
    monkeypatch.setattr(retention_router.settings, "ai_gateway_internal_key", "right-key")
    _no_db(monkeypatch)
    client = _retention_client(monkeypatch)

    response = client.get(
        "/internal/retention/config", headers={"x-internal-key": "clé".encode("latin-1")}
    )

    assert response.status_code == 401
    assert response.json()["detail"]["code"] == "internal_key_rejected"


@pytest.mark.parametrize(
    "raw, expected",
    [("  right-key\n", "right-key"), ("right-key", "right-key"), (" \n\t", ""), ("", "")],
)
def test_settings_trim_the_internal_key(monkeypatch, raw, expected):
    """The gateway trims its key like the Express backend; whitespace-only is unset."""
    import config

    monkeypatch.setenv("AI_GATEWAY_INTERNAL_KEY", raw)
    assert config.Settings().ai_gateway_internal_key == expected


def test_whitespace_only_key_is_refused_as_not_configured(monkeypatch):
    import config

    monkeypatch.setenv("AI_GATEWAY_INTERNAL_KEY", "   ")
    trimmed = config.Settings().ai_gateway_internal_key
    monkeypatch.setattr(retention_router.settings, "ai_gateway_internal_key", trimmed)
    _no_db(monkeypatch)
    client = _retention_client(monkeypatch)

    response = client.get("/internal/retention/config", headers={"x-internal-key": "   "})

    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "internal_key_not_configured"


def test_retention_routes_serve_the_right_internal_key(monkeypatch):
    monkeypatch.setattr(retention_router.settings, "ai_gateway_internal_key", "right-key")
    monkeypatch.setattr(retention_router.settings, "mcp_audit_retention_days", 30)
    get_db, executed = _fake_db()
    monkeypatch.setattr(retention_router, "get_db", get_db)
    client = _retention_client(monkeypatch)
    headers = {"x-internal-key": "right-key"}

    config = client.get("/internal/retention/config", headers=headers)
    purge = client.post("/internal/retention/purge", json={"organization_id": 1}, headers=headers)

    assert config.status_code == 200
    assert config.json() == {
        "mcp_audit_retention_days": 30,
        "mcp_audit_retention_min_days": 7,
    }
    # The purge gets past the key check and looks up the organization.
    assert purge.status_code == 200
    assert "auto_purge_enabled" in str(executed[0][0])


async def test_config_returns_audit_retention_days_at_top_level(monkeypatch):
    monkeypatch.setattr(retention_router.settings, "mcp_audit_retention_days", 45)

    assert await retention_router.get_retention_config(_request()) == {
        "mcp_audit_retention_days": 45,
        "mcp_audit_retention_min_days": 7,
    }


async def test_purge_only_selects_opted_in_orgs(monkeypatch):
    get_db, executed = _fake_db(rows=[])
    monkeypatch.setattr(retention_router, "get_db", get_db)

    out = await retention_router.purge_retention(
        _request(), retention_router.PurgeRequest(organization_id=1)
    )

    assert out == {"results": []}
    assert "auto_purge_enabled" in str(executed[0][0])


async def test_guardrail_failure_does_not_stop_the_spend_purge(monkeypatch):
    rows = [{"organization_id": 1, "log_retention_days": 14, "spend_log_retention_days": 60}]
    get_db, _ = _fake_db(rows=rows)
    monkeypatch.setattr(retention_router, "get_db", get_db)
    monkeypatch.setattr(
        retention_router, "purge_guardrail_logs", AsyncMock(side_effect=RuntimeError("boom"))
    )
    spend_purge = AsyncMock(return_value={"deleted": 2, "capped": False})
    monkeypatch.setattr(retention_router.spend_crud, "purge_spend_logs", spend_purge)

    (entry,) = (
        await retention_router.purge_retention(
            _request(), retention_router.PurgeRequest(organization_id=1)
        )
    )["results"]

    assert entry["guardrail_error"] == "boom"
    assert entry["guardrail_deleted"] == 0
    assert "spend_error" not in entry
    assert entry["spend_deleted"] == 2
    assert spend_purge.await_args_list[0].args[1:] == (1, 60)


async def test_spend_failure_does_not_mark_guardrail_failed(monkeypatch):
    rows = [{"organization_id": 1, "log_retention_days": 14, "spend_log_retention_days": 60}]
    get_db, _ = _fake_db(rows=rows)
    monkeypatch.setattr(retention_router, "get_db", get_db)
    monkeypatch.setattr(
        retention_router,
        "purge_guardrail_logs",
        AsyncMock(return_value={"deleted": 7, "capped": False}),
    )
    monkeypatch.setattr(
        retention_router.spend_crud,
        "purge_spend_logs",
        AsyncMock(side_effect=RuntimeError("spend down")),
    )

    (entry,) = (
        await retention_router.purge_retention(
            _request(), retention_router.PurgeRequest(organization_id=1)
        )
    )["results"]

    assert entry["guardrail_deleted"] == 7
    assert "guardrail_error" not in entry
    assert entry["spend_error"] == "spend down"


# ---------------------------------------------------------------------------
# Purges delegate to the sealed-batch prune (tested in test_log_seals.py)
# ---------------------------------------------------------------------------


@pytest.fixture
def prune(monkeypatch):
    calls = []

    async def fake(org_id, log_type, cutoff, max_batches, batch_size=1000):
        calls.append({"org_id": org_id, "log_type": log_type, "cutoff": cutoff, "max_batches": max_batches})
        return {"deleted": 12, "batches": 1, "capped": True}

    monkeypatch.setattr(guardrails_crud, "prune_sealed_logs", fake)
    monkeypatch.setattr(spend_crud, "prune_sealed_logs", fake)
    return calls


async def test_guardrail_purge_prunes_sealed_guardrail_logs(prune):
    before = datetime.now(tz=timezone.utc)
    out = await guardrails_crud.purge_guardrail_logs(7, 30, max_batches=3)
    assert out == {"deleted": 12, "capped": True}
    (call,) = prune
    assert call["org_id"] == 7 and call["log_type"] == "guardrail" and call["max_batches"] == 3
    assert abs(call["cutoff"] - (before - timedelta(days=30))) < timedelta(minutes=1)


async def test_guardrail_purge_default_keeps_manual_cap_of_50(prune):
    await guardrails_crud.purge_guardrail_logs(7, 30)
    assert prune[0]["max_batches"] == 50


async def test_spend_purge_prunes_sealed_spend_logs(prune):
    out = await spend_crud.purge_spend_logs(None, 7, 15, max_batches=2)
    assert out == {"deleted": 12, "batches": 1, "capped": True}
    assert prune[0]["log_type"] == "spend" and prune[0]["max_batches"] == 2


async def test_purge_failure_carries_the_rows_already_deleted(monkeypatch):
    fail = AsyncMock(side_effect=PartialPurgeError(2000, RuntimeError("connection lost")))
    monkeypatch.setattr(spend_crud, "prune_sealed_logs", fail)
    monkeypatch.setattr(guardrails_crud, "prune_sealed_logs", fail)
    with pytest.raises(PartialPurgeError) as exc:
        await spend_crud.purge_spend_logs(None, 7, 30)
    assert exc.value.deleted == 2000
    with pytest.raises(PartialPurgeError):
        await guardrails_crud.purge_guardrail_logs(7, 30)

# ---------------------------------------------------------------------------
# Per-organization purge
# ---------------------------------------------------------------------------


async def test_purge_for_one_org_scopes_the_query_and_caps_at_100(monkeypatch):
    rows = [{"organization_id": 4, "log_retention_days": 30, "spend_log_retention_days": 15}]
    get_db, executed = _fake_db(rows=rows)
    guardrail_purge = AsyncMock(return_value={"deleted": 100000, "capped": True})
    spend_purge = AsyncMock(return_value={"deleted": 9, "capped": False})
    monkeypatch.setattr(retention_router, "get_db", get_db)
    monkeypatch.setattr(retention_router, "purge_guardrail_logs", guardrail_purge)
    monkeypatch.setattr(retention_router.spend_crud, "purge_spend_logs", spend_purge)

    out = await retention_router.purge_retention(
        _request(), retention_router.PurgeRequest(organization_id=4)
    )

    select_sql, select_params = executed[0]
    assert "auto_purge_enabled" in str(select_sql)
    assert "organization_id = :org_id" in str(select_sql)
    assert select_params == {"org_id": 4}
    assert out["results"] == [
        {
            "organization_id": 4,
            "guardrail_deleted": 100000,
            "guardrail_capped": True,
            "spend_deleted": 9,
            "spend_capped": False,
        }
    ]
    guardrail_purge.assert_awaited_once_with(4, 30, max_batches=100)
    assert spend_purge.await_args_list[0].kwargs == {"max_batches": 100}


async def test_purge_for_an_org_that_did_not_opt_in_returns_nothing(monkeypatch):
    get_db, executed = _fake_db(rows=[])
    guardrail_purge = AsyncMock()
    monkeypatch.setattr(retention_router, "get_db", get_db)
    monkeypatch.setattr(retention_router, "purge_guardrail_logs", guardrail_purge)

    out = await retention_router.purge_retention(
        _request(), retention_router.PurgeRequest(organization_id=9)
    )

    assert out == {"results": []}
    guardrail_purge.assert_not_awaited()


def test_purge_request_requires_an_integer_org_id():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        retention_router.PurgeRequest(organization_id="4")
    with pytest.raises(ValidationError):
        retention_router.PurgeRequest()


def test_purge_route_requires_a_body():
    import inspect

    payload = inspect.signature(retention_router.purge_retention).parameters["payload"]
    assert payload.default is inspect.Parameter.empty
    assert not hasattr(retention_router, "AUTO_PURGE_MAX_BATCHES")


# ---------------------------------------------------------------------------
# Partial purges and long periods
# ---------------------------------------------------------------------------


async def test_purge_reports_partial_counts_and_marks_the_type_failed(monkeypatch):
    rows = [{"organization_id": 3, "log_retention_days": 14, "spend_log_retention_days": 60}]
    get_db, _ = _fake_db(rows=rows)
    monkeypatch.setattr(retention_router, "get_db", get_db)
    monkeypatch.setattr(
        retention_router,
        "purge_guardrail_logs",
        AsyncMock(side_effect=PartialPurgeError(4000, RuntimeError("timeout"))),
    )
    monkeypatch.setattr(
        retention_router.spend_crud,
        "purge_spend_logs",
        AsyncMock(side_effect=PartialPurgeError(1500, RuntimeError("disk full"))),
    )

    (entry,) = (
        await retention_router.purge_retention(
            _request(), retention_router.PurgeRequest(organization_id=3)
        )
    )["results"]

    assert entry["guardrail_deleted"] == 4000
    assert entry["guardrail_error"] == "timeout"
    assert entry["spend_deleted"] == 1500
    assert entry["spend_error"] == "disk full"


async def test_purges_with_the_longest_period_do_not_overflow(prune):
    await spend_crud.purge_spend_logs(None, 7, MAX_RETENTION_DAYS)
    await guardrails_crud.purge_guardrail_logs(7, MAX_RETENTION_DAYS)
    expected = datetime.now(tz=timezone.utc) - timedelta(days=MAX_RETENTION_DAYS)
    assert all(abs(c["cutoff"] - expected) < timedelta(minutes=1) for c in prune)


async def test_a_period_saved_before_the_cap_deletes_nothing_instead_of_failing(prune):
    assert retention_cutoff(10**9) is None
    out = await spend_crud.purge_spend_logs(None, 7, 10**9)
    assert out == {"deleted": 0, "batches": 0, "capped": False}
    out = await guardrails_crud.purge_guardrail_logs(7, 10**9)
    assert out == {"deleted": 0, "capped": False}
    assert prune == []
