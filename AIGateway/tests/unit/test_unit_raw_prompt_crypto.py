"""The keys of the raw prompt store, and sealing and opening one prompt."""

import base64
import logging
import traceback
from unittest.mock import AsyncMock
from uuid import UUID

import pytest

from config import Settings, settings
from conftest import FakeResult, FakeSession, make_get_db
from services import raw_prompt_crypto as crypto

KEY_A = base64.b64encode(bytes(range(32))).decode()
KEY_B = base64.b64encode(bytes(range(100, 132))).decode()
REF = UUID("6f1d3b0a-9c52-4f0e-8a57-0d5f3c1b2a44")
OTHER_REF = UUID("6f1d3b0a-9c52-4f0e-8a57-0d5f3c1b2a45")
PAYLOAD = {"messages": [{"role": "user", "content": "Zażółć gęślą jaźń, 日本語, größer 🙂👩‍👩‍👧"}], "n": None}


@pytest.fixture(autouse=True)
def _keys(monkeypatch):
    crypto._previous_keys.cache_clear()
    _use(monkeypatch, KEY_A)


def _use(monkeypatch, current, previous="", encryption_key="another key"):
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", current)
    monkeypatch.setattr(settings, "raw_prompt_previous_keys", previous)
    monkeypatch.setattr(settings, "encryption_key", encryption_key)


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def test_a_payload_comes_back_as_it_was():
    content, key_fingerprint = crypto.seal(7, REF, PAYLOAD)
    assert key_fingerprint == crypto.fingerprint(bytes(range(32)))
    assert len(key_fingerprint) == 16
    base64.b64decode(content, validate=True)
    assert crypto.open_sealed(7, REF, content, key_fingerprint) == PAYLOAD


@pytest.mark.parametrize("number", [float("nan"), float("inf"), float("-inf")])
def test_a_number_json_does_not_know_is_refused(number):
    with pytest.raises(ValueError):
        crypto.encode({"messages": [number]})


def test_a_lone_surrogate_does_not_lose_the_prompt():
    payload = {"messages": ["\ud83d"]}
    assert crypto.open_sealed(7, REF, *crypto.seal(7, REF, payload)) == payload


def test_content_is_compressed_before_it_is_encrypted():
    content, _ = crypto.seal(7, REF, {"messages": ["same words " * 10_000]})
    assert len(content) < 2_000


def test_two_seals_of_one_payload_differ():
    assert crypto.seal(7, REF, PAYLOAD)[0] != crypto.seal(7, REF, PAYLOAD)[0]


@pytest.mark.parametrize(
    "key, problem",
    [
        (KEY_A, None),
        ("", "missing"),
        (_b64(bytes(31)), "invalid"),
        (_b64(bytes(33)), "invalid"),
        ("not base64 at all!", "invalid"),
        ("schlüssel", "invalid"),
        (KEY_A[:10] + "\n" + KEY_A[10:], "invalid"),
        # What the gateway makes of ENCRYPTION_KEY: padded with "0" to 32 bytes.
        (_b64(b"another key".ljust(32, b"0")), "same_as_encryption_key"),
        ("another key", "same_as_encryption_key"),
    ],
)
def test_key_problem(monkeypatch, key, problem):
    _use(monkeypatch, key)
    assert crypto.key_problem() == problem


def test_the_same_text_in_both_keys_is_a_problem(monkeypatch):
    # ENCRYPTION_KEY is used as text, so its bytes are not those of the base64.
    _use(monkeypatch, KEY_A, encryption_key=KEY_A + "\n")
    assert crypto.key_problem() == "same_as_encryption_key"


@pytest.mark.parametrize("encryption_key", ["", "schlüssel"])
def test_an_unusable_encryption_key_does_not_stop_the_check(monkeypatch, encryption_key):
    _use(monkeypatch, KEY_A, encryption_key=encryption_key)
    assert crypto.key_problem() is None


@pytest.mark.parametrize("key", ["", "nonsense", "another key"])
def test_nothing_is_sealed_while_the_key_has_a_problem(monkeypatch, key):
    _use(monkeypatch, key)
    with pytest.raises(crypto.RawPromptKeyMissing) as exc:
        crypto.seal(7, REF, PAYLOAD)
    assert exc.value.problem == crypto.key_problem()


def test_content_opens_only_in_its_own_organization_and_row():
    content, key_fingerprint = crypto.seal(7, REF, PAYLOAD)
    for org, ref in ((8, REF), (7, OTHER_REF)):
        with pytest.raises(crypto.RawPromptUnreadable):
            crypto.open_sealed(org, ref, content, key_fingerprint)


def test_changed_content_does_not_open():
    content, key_fingerprint = crypto.seal(7, REF, PAYLOAD)
    data = bytearray(base64.b64decode(content))
    data[20] ^= 1
    for bad in (_b64(bytes(data)), "", "AAAA", "not base64!"):
        with pytest.raises(crypto.RawPromptUnreadable):
            crypto.open_sealed(7, REF, bad, key_fingerprint)


@pytest.mark.parametrize("current", [KEY_B, ""])
def test_a_previous_key_still_opens_its_prompts(monkeypatch, current):
    sealed = crypto.seal(7, REF, PAYLOAD)
    _use(monkeypatch, current, previous=f"{_b64(bytes(32))}, {KEY_A} ,")
    assert crypto.open_sealed(7, REF, *sealed) == PAYLOAD


def test_a_key_that_is_nowhere_leaves_the_prompt_unreadable(monkeypatch):
    sealed = crypto.seal(7, REF, PAYLOAD)
    _use(monkeypatch, KEY_B, previous=_b64(bytes(32)))
    with pytest.raises(crypto.RawPromptUnreadable):
        crypto.open_sealed(7, REF, *sealed)


def test_an_invalid_previous_key_is_skipped_and_logged_once_without_its_value(monkeypatch, caplog):
    sealed = crypto.seal(7, REF, PAYLOAD)
    _use(monkeypatch, KEY_B, previous=f"brokenvalue,{KEY_A}")
    with caplog.at_level(logging.DEBUG):
        for _ in range(2):
            assert crypto.open_sealed(7, REF, *sealed) == PAYLOAD
    assert [r.levelname for r in caplog.records] == ["ERROR"]
    assert "entry 1 of RAW_PROMPT_PREVIOUS_KEYS" in caplog.text
    assert "brokenvalue" not in caplog.text and KEY_A not in caplog.text


def test_errors_hold_neither_key_nor_text(monkeypatch):
    payload = {"messages": ["my secret text"]}
    content, key_fingerprint = crypto.seal(7, REF, payload)
    errors = []

    def record(call, *args):
        try:
            call(*args)
        except (crypto.RawPromptKeyMissing, crypto.RawPromptUnreadable) as error:
            errors.append(str(error) + repr(error) + "".join(traceback.format_exception(error)))

    record(crypto.open_sealed, 8, REF, content, key_fingerprint)
    record(crypto.open_sealed, 7, REF, "not base64!", key_fingerprint)
    record(crypto.open_sealed, 7, REF, content, "0" * 16)
    for key in ("brokenvalue", "another key"):
        _use(monkeypatch, key)
        record(crypto.seal, 7, REF, payload)

    assert len(errors) == 5
    for text in errors:
        for secret in ("my secret text", KEY_A, repr(bytes(range(32))), content, "brokenvalue", "another key"):
            assert secret not in text


def test_the_settings_are_trimmed_and_never_stop_the_start(monkeypatch):
    monkeypatch.setenv("RAW_PROMPT_ENCRYPTION_KEY", f" {KEY_A}\n")
    monkeypatch.setenv("RAW_PROMPT_PREVIOUS_KEYS", "nonsense")
    loaded = Settings()
    assert loaded.raw_prompt_encryption_key == KEY_A
    assert loaded.raw_prompt_previous_keys == "nonsense"
    assert KEY_A not in repr(loaded) and "nonsense" not in repr(loaded)


# ─── the check at startup ────────────────────────────────────────────────────


async def _startup(monkeypatch, caplog, session):
    import app

    monkeypatch.setattr(app, "get_db", make_get_db(session))
    with caplog.at_level(logging.DEBUG):
        await app._report_raw_prompt_key()
    return [r.getMessage() for r in caplog.records if r.levelno >= logging.ERROR]


class _Found(FakeResult):
    def first(self):
        return self._row


@pytest.mark.parametrize("key, words", [("nonsense", "not 32 bytes in base64"), ("another key", "ENCRYPTION_KEY")])
async def test_an_unusable_key_is_logged_at_startup_without_asking_the_database(monkeypatch, caplog, key, words):
    _use(monkeypatch, key)
    session = FakeSession()
    errors = await _startup(monkeypatch, caplog, session)
    assert len(errors) == 1 and words in errors[0]
    assert key not in caplog.text
    assert session.queries == []


async def test_a_good_key_logs_nothing(monkeypatch, caplog):
    session = FakeSession()
    assert await _startup(monkeypatch, caplog, session) == []
    assert session.queries == []


@pytest.mark.parametrize("row, count", [(None, 0), ((1,), 1)])
async def test_a_missing_key_is_logged_only_when_an_organization_uses_the_store(monkeypatch, caplog, row, count):
    _use(monkeypatch, "")
    session = FakeSession([_Found(row=row)])
    assert len(await _startup(monkeypatch, caplog, session)) == count
    assert "store_raw_prompts" in session.queries[0][0]


async def test_a_database_that_is_not_ready_does_not_stop_the_start(monkeypatch, caplog):
    _use(monkeypatch, "")
    session = FakeSession()
    session.execute = AsyncMock(side_effect=OSError("connection refused"))
    assert await _startup(monkeypatch, caplog, session) == []


async def test_startup_does_not_wait_for_the_check(monkeypatch):
    import asyncio

    import app

    cancelled = []

    async def never_answers():
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            cancelled.append(True)
            raise

    monkeypatch.setattr(app, "_report_raw_prompt_key", never_answers)
    monkeypatch.setattr(app, "_warn_if_pii_rules_without_engine", AsyncMock())
    monkeypatch.setattr(app, "_hold_library_logs", AsyncMock())
    monkeypatch.setattr(settings, "guardrails_preload_pii", False)
    monkeypatch.setattr(app, "shutdown_scan_executor", lambda: None)
    monkeypatch.setattr(app, "shutdown_argument_workers", AsyncMock())
    async with asyncio.timeout(5):
        async with app.lifespan(app.app):
            await asyncio.sleep(0)
    await asyncio.sleep(0)
    assert cancelled == [True]
