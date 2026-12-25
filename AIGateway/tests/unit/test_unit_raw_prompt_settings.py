"""Saving the raw prompt store's switch and retention period."""

import base64
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

import crud.guardrails as guardrails_crud
import routers.guardrails_crud as router
from config import settings
from conftest import FakeResult, FakeSession, make_get_db
from services import lookup_cache, proxy_service

GOOD_KEY = base64.b64encode(bytes(range(32))).decode()

STORED = {
    "log_retention_days": 90,
    "spend_log_retention_days": 90,
    "auto_purge_enabled": False,
    "mcp_audit_retention_days": None,
    "raw_prompt_retention_days": 365,
    "store_raw_prompts": False,
    "pii_on_error": "block",
    "content_filter_on_error": "allow",
    "pii_replacement_format": "<ENTITY_TYPE>",
    "content_filter_replacement": "[REDACTED]",
}


class _Result(FakeResult):
    def first(self):
        return self._row

    def scalar_one(self):
        return self._row


class _Db(FakeSession):
    """Answers each statement by what it is, whatever the order."""

    def __init__(self, stored=None, ledger_on=True):
        super().__init__()
        self.stored = {**STORED, **(stored or {})}
        self.ledger_on = ledger_on

    async def execute(self, statement, params=None):
        sql = str(statement)
        self.queries.append((sql, params))
        if "FOR UPDATE" in sql:
            return _Result(row=self.stored)
        if "FROM feature_settings" in sql:
            return _Result(row=self.ledger_on)
        if "UPDATE ai_gateway_guardrail_settings" in sql:
            changed = {k: params[k] for k in self.stored if params.get(f"set_{k}")}
            return _Result(row={**self.stored, **changed})
        return _Result()

    def position(self, words):
        return next((i for i, (sql, _) in enumerate(self.queries) if words in sql), None)


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    monkeypatch.setattr(lookup_cache, "invalidate", AsyncMock())
    monkeypatch.setattr(router, "notify_config_change", AsyncMock())
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", GOOD_KEY)
    monkeypatch.setattr(settings, "encryption_key", "another key")


def _database(monkeypatch, **kwargs):
    db = _Db(**kwargs)
    monkeypatch.setattr(guardrails_crud, "get_db", make_get_db(db))
    return db


async def _save(body, headers=None):
    return await router.write_guardrail_settings(
        SimpleNamespace(
            state=SimpleNamespace(organization_id=7, user_id=3, role="Admin"),
            headers=headers or {},
            json=AsyncMock(return_value=body),
        )
    )


async def _refused(body, headers=None):
    with pytest.raises(HTTPException) as exc:
        await _save(body, headers)
    return exc.value


async def test_switching_on_takes_the_ledger_lock_first_then_reads_the_ledger_and_saves(monkeypatch):
    db = _database(monkeypatch)

    out = await _save({"store_raw_prompts": True})

    assert out["settings"]["store_raw_prompts"] is True
    lock, params = db.queries[0]
    assert "pg_advisory_xact_lock(hashtext('feature_settings')" in lock
    assert params == {"org_id": 7}
    ledger, save = db.position("FROM feature_settings"), db.position("UPDATE ai_gateway_guardrail_settings")
    assert 0 < ledger < save
    assert db.queries[ledger][1] == {"org_id": 7}
    assert db.commits == 1


@pytest.mark.parametrize(
    "key, words",
    [("", "not set"), ("nonsense", "not 32 bytes in base64"), ("another key", "ENCRYPTION_KEY")],
)
async def test_switching_on_needs_the_key_and_says_what_is_wrong(monkeypatch, key, words):
    # The ledger is off as well: the key is checked first.
    db = _database(monkeypatch, ledger_on=False)
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", key)

    error = await _refused({"store_raw_prompts": True, "log_retention_days": 30})

    assert error.status_code == 409
    assert error.detail["code"] == "raw_prompt_key_missing"
    assert words in error.detail["message"]
    assert db.position("UPDATE ai_gateway_guardrail_settings") is None
    assert (db.commits, db.rollbacks) == (0, 1)


async def test_switching_on_needs_the_audit_ledger(monkeypatch):
    db = _database(monkeypatch, ledger_on=False)

    error = await _refused({"store_raw_prompts": True})

    assert (error.status_code, error.detail["code"]) == (409, "audit_ledger_off")
    assert db.position("UPDATE ai_gateway_guardrail_settings") is None
    assert (db.commits, db.rollbacks) == (0, 1)


async def test_switching_on_clears_the_cached_previews_of_the_organization_before_the_commit(monkeypatch):
    db = _database(monkeypatch)

    await _save({"store_raw_prompts": True})

    clear = db.position("UPDATE ai_gateway_cache")
    assert clear is not None
    sql, params = db.queries[clear]
    assert "WHERE organization_id = :org_id" in sql
    assert params == {"org_id": 7}
    assert db.commits == 1


@pytest.mark.parametrize(
    "stored, body",
    [
        (True, {"store_raw_prompts": True}),
        (True, {"store_raw_prompts": False}),
        (False, {"store_raw_prompts": False}),
        (False, {"log_retention_days": 14}),
    ],
)
async def test_no_other_save_touches_the_cache(monkeypatch, stored, body):
    db = _database(monkeypatch, stored={"store_raw_prompts": stored})
    await _save(body)
    assert db.position("ai_gateway_cache") is None


async def test_switching_off_needs_neither(monkeypatch):
    db = _database(monkeypatch, stored={"store_raw_prompts": True}, ledger_on=False)
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")

    out = await _save({"store_raw_prompts": False})

    assert out["settings"]["store_raw_prompts"] is False
    assert db.position("feature_settings") is None


async def test_a_store_that_is_already_on_does_not_block_other_saves(monkeypatch):
    # The settings page may send every value back. If the key is lost while the
    # switch is on, the organization's other settings can still be saved.
    db = _database(monkeypatch, stored={"store_raw_prompts": True})
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")

    out = await _save({"store_raw_prompts": True, "log_retention_days": 30})

    assert out["settings"]["log_retention_days"] == 30
    assert db.commits == 1


async def test_a_save_without_the_new_fields_keeps_them_and_checks_nothing(monkeypatch):
    db = _database(monkeypatch, stored={"store_raw_prompts": True}, ledger_on=False)
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")

    out = await _save({"log_retention_days": 30}, headers={"x-verifywise-proxy": "1"})

    params = db.queries[-1][1]
    assert params["set_store_raw_prompts"] is False
    assert params["set_raw_prompt_retention_days"] is False
    assert (out["settings"]["store_raw_prompts"], out["settings"]["raw_prompt_retention_days"]) == (True, 365)
    assert db.position("feature_settings") is None


@pytest.mark.parametrize("field", [{"store_raw_prompts": False}, {"raw_prompt_retention_days": None}])
async def test_the_general_proxy_may_not_send_either_field(monkeypatch, field):
    db = _database(monkeypatch)
    error = await _refused({"log_retention_days": 30, **field}, headers={"x-verifywise-proxy": "1"})
    assert error.status_code == 403
    assert db.queries == []


@pytest.mark.parametrize("value", [None, 1, 3650])
async def test_accepted_retention_periods(monkeypatch, value):
    _database(monkeypatch)
    out = await _save({"raw_prompt_retention_days": value})
    assert out["settings"]["raw_prompt_retention_days"] == value
    assert out["previous_retention"]["raw_prompt_retention_days"] == 365


@pytest.mark.parametrize(
    "body",
    [
        *({"raw_prompt_retention_days": value} for value in (0, 3651, "30", True, 1.5)),
        *({"store_raw_prompts": value} for value in (None, "true", 1)),
    ],
)
async def test_refused_values(monkeypatch, body):
    db = _database(monkeypatch)
    assert (await _refused(body)).status_code == 400
    assert db.queries == []


async def test_the_locked_read_has_the_columns_the_save_needs():
    sql = str(guardrails_crud._LOCK_PREVIOUS_RETENTION_SQL)
    assert "raw_prompt_retention_days" in sql and "store_raw_prompts" in sql


@pytest.mark.parametrize("row, on", [(None, False), ({"store_raw_prompts": True}, True)])
async def test_the_guardrail_config_carries_the_switch(monkeypatch, row, on):
    session = FakeSession([FakeResult(rows=[]), FakeResult(row=row)])
    monkeypatch.setattr(proxy_service, "get_db", make_get_db(session))

    _, org_settings = await proxy_service._load_guardrail_config(7)

    assert "store_raw_prompts" in session.queries[1][0]
    assert org_settings.get("store_raw_prompts", False) is on


async def test_neither_settings_answer_tells_how_many_prompts_were_not_stored(monkeypatch):
    # Reading the settings needs no role; the admin status endpoint has these.
    counts = {"raw_prompts_not_stored": 4, "raw_prompts_not_stored_at": "2026-12-24T00:00:00Z"}
    db = _database(monkeypatch, stored=counts)
    saved = (await _save({"log_retention_days": 30}))["settings"]

    monkeypatch.setattr(guardrails_crud, "get_db", make_get_db(FakeSession([_Result(row=db.stored)])))
    request = SimpleNamespace(state=SimpleNamespace(organization_id=7, user_id=3, role="Auditor"))
    read = (await router.read_guardrail_settings(request))["settings"]

    for answer in (saved, read):
        assert not set(counts) & set(answer)
        assert (answer["store_raw_prompts"], answer["raw_prompt_retention_days"]) == (False, 365)


async def test_an_organization_without_settings_still_reads_none(monkeypatch):
    monkeypatch.setattr(guardrails_crud, "get_db", make_get_db(FakeSession([_Result(row=None)])))
    request = SimpleNamespace(state=SimpleNamespace(organization_id=7, user_id=3, role="Auditor"))
    assert await router.read_guardrail_settings(request) == {"settings": None}
