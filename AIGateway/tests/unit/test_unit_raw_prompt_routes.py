"""The routes that list and open original prompts, without a database."""

import asyncio
import base64
import json
import logging
import os
import zlib
from datetime import datetime, timezone
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app import app
from config import settings
from conftest import FakeResult, FakeSession, make_get_db
from crud import raw_prompts
from services import raw_prompt_crypto as crypto
from services import raw_prompt_writer
from utils.aes_gcm import encrypt_bytes

KEY = "raw-prompt-route-key"
PROMPT_KEY = bytes(range(32))
OTHER_KEY = bytes(range(50, 82))
ORG = 7
REF = UUID("6f1d3b0a-9c52-4f0e-8a57-0d5f3c1b2a44")
AT = datetime(2026, 12, 24, 10, 30, tzinfo=timezone.utc)
HEADERS = {"x-internal-key": KEY, "x-organization-id": str(ORG), "x-user-id": "2", "x-role": "Investigator"}
SECRET = "the words of Margaret Holloway"
MESSAGES = [{"role": "user", "content": SECRET}]


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


@pytest.fixture(autouse=True)
def _settings(monkeypatch):
    crypto._previous_keys.cache_clear()
    monkeypatch.setattr(settings, "ai_gateway_internal_key", KEY)
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", _b64(PROMPT_KEY))
    monkeypatch.setattr(settings, "raw_prompt_previous_keys", "")


@pytest.fixture
def client():
    return TestClient(app, headers=HEADERS)


@pytest.fixture
def db(monkeypatch):
    """Answers the queries with the given rows, one result for each query."""
    def use(*results):
        session = FakeSession([FakeResult(row=r) if not isinstance(r, list) else FakeResult(rows=r) for r in results])
        monkeypatch.setattr(raw_prompts, "get_db", make_get_db(session))
        return session

    return use


def _row(payload=None, sealed=None, **values):
    content, fingerprint = sealed or crypto.seal(ORG, REF, payload or {"messages": MESSAGES, "template_values": None})
    return {
        "id": 5, "ref": REF, "requested_at": AT, "endpoint_name": "Support", "incomplete": False,
        "guardrail_outcome": "blocked", "store_on": True, "key_fingerprint": fingerprint, "content": content, **values,
    }


def _open(client, ref=REF, **kwargs):
    return client.post(f"/internal/raw-prompts/{ref}/open", **kwargs)


def _refused(response, status, code):
    assert (response.status_code, response.json()["detail"]["code"]) == (status, code)
    assert set(response.json()["detail"]) == {"code", "message"}
    assert response.headers["cache-control"] == "no-store"


# Who may call

@pytest.mark.parametrize("method, path", [
    ("GET", "/internal/raw-prompts"),
    ("GET", "/internal/raw-prompts?limit=wrong"),
    ("POST", f"/internal/raw-prompts/{REF}/open"),
    ("POST", "/internal/raw-prompts/wrong/open"),
])
def test_what_came_through_the_proxy_is_refused_before_anything_else(client, db, method, path):
    session = db()
    for role in ("Admin", "Investigator"):
        response = client.request(method, path, headers={"x-verifywise-proxy": "1", "x-role": role}, json={"log_id": "x"})
        assert response.status_code == 403
        assert response.json() == {"detail": "Scheduled job route"}
    assert session.queries == []


@pytest.mark.parametrize("method, path", [
    ("GET", "/internal/raw-prompts/status"), ("GET", "/internal/raw-prompts"),
    ("POST", f"/internal/raw-prompts/{REF}/open"),
])
def test_every_route_needs_the_internal_key_and_an_organization(client, db, method, path):
    session = db()
    assert client.request(method, path, headers={"x-internal-key": "wrong"}).status_code == 401
    assert client.request(method, path, headers={"x-organization-id": "", "x-role": "Admin"}).status_code == 400
    assert session.queries == []


# Status

def test_an_admin_reads_the_status_also_through_the_proxy(client, db):
    row = {"store_raw_prompts": True, "raw_prompts_not_stored": 3, "raw_prompts_not_stored_at": AT}
    session = db(row)
    response = client.get("/internal/raw-prompts/status", headers={"x-role": "Admin", "x-verifywise-proxy": "1"})
    assert response.status_code == 200
    assert response.json() == {
        "enabled": True, "key_problem": None, "not_stored": 3, "not_stored_at": "2026-12-24T10:30:00+00:00",
    }
    assert session.queries[0][1] == {"org_id": ORG}


def test_the_status_of_an_organization_without_settings_names_the_key_problem(client, db, monkeypatch):
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")
    db(None)
    response = client.get("/internal/raw-prompts/status", headers={"x-role": "Admin"})
    assert response.json() == {"enabled": False, "key_problem": "missing", "not_stored": 0, "not_stored_at": None}


@pytest.mark.parametrize("role", ["Investigator", "Auditor", "Editor", ""])
def test_only_an_admin_reads_the_status(client, db, role):
    session = db()
    assert client.get("/internal/raw-prompts/status", headers={"x-role": role}).status_code == 403
    assert session.queries == []


# List

def test_the_list_is_limited_and_says_where_the_next_page_starts(client, db):
    rows = [{"id": i, "ref": REF, "requested_at": AT} for i in (9, 8, 7)]
    session = db(rows)
    response = client.get("/internal/raw-prompts", params={"limit": 2, "before_id": 10})
    assert [row["id"] for row in response.json()["rows"]] == [9, 8]
    assert response.json()["next_before_id"] == 8
    sql, params = session.queries[0]
    assert (params["org_id"], params["before_id"], params["limit"]) == (ORG, 10, 3)
    for column in ("content", "key_fingerprint"):
        assert column not in sql

    db(rows[:2])
    assert client.get("/internal/raw-prompts", params={"limit": 2}).json()["next_before_id"] is None


def test_the_filters_reach_the_query_and_a_day_counts_to_its_end(client, db):
    session = db([])
    params = {"endpoint_id": 4, "outcome": "blocked", "from": "2026-12-01", "to": "2026-12-02"}
    assert client.get("/internal/raw-prompts", params=params).json() == {"rows": [], "next_before_id": None}
    sent = session.queries[0][1]
    assert (sent["endpoint_id"], sent["outcome"], sent["limit"]) == (4, "blocked", 26)
    assert sent["from"] == datetime(2026, 12, 1, tzinfo=timezone.utc)
    assert sent["to"] == datetime(2026, 12, 2, 23, 59, 59, 999999, tzinfo=timezone.utc)


@pytest.mark.parametrize("params", [
    {"limit": 0}, {"limit": 101}, {"outcome": "masked"}, {"before_id": 0}, {"before_id": 2**63}, {"endpoint_id": 2**31},
    {"from": "yesterday"}, {"to": "2026-13-01"},
])
def test_wrong_filters_are_refused(client, db, params):
    session = db()
    assert client.get("/internal/raw-prompts", params=params).status_code == 422
    assert session.queries == []


# Open

def test_an_original_is_opened(client, db):
    omitted = {"omitted": {"type": "image/png", "size": 12, "sha256": "ab"}}
    messages = [*MESSAGES, {"role": "user", "content": [{"type": "image_url", "image_url": {"url": omitted}}]}]
    session = db(_row({"messages": messages, "template_values": {"who": "Ada"}}, incomplete=True))
    response = _open(client)
    assert response.status_code == 200
    assert response.json() == {
        "id": 5, "ref": str(REF), "requested_at": "2026-12-24T10:30:00+00:00", "endpoint_name": "Support",
        "messages": messages, "template_values": {"who": "Ada"}, "incomplete": True, "guardrail_outcome": "blocked",
    }
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-type"] == "application/json"
    assert session.queries[0][1] == {"org_id": ORG, "ref": REF}


def test_a_text_of_10_mb_comes_back_whole(client, db):
    text = base64.b64encode(os.urandom(7_500_000)).decode()
    db(_row({"messages": [{"role": "user", "content": text}], "template_values": None}))
    response = _open(client)
    assert len(text) == 10_000_000
    assert response.json()["messages"][0]["content"] == text


def test_half_a_character_and_a_number_json_does_not_know_still_open(client, db):
    db(_row({"messages": ["\ud83d", "🙂", float("nan"), float("-inf")], "template_values": None}))
    response = _open(client)
    assert response.status_code == 200
    assert json.loads(response.content, parse_constant=pytest.fail)["messages"] == ["\ud83d", "🙂", "NaN", "-Infinity"]


def test_a_missing_original_was_not_stored(client, db):
    db(None)
    _refused(_open(client), 404, "not_stored")


def test_a_missing_original_was_removed(client, db):
    session = db(None, {"removed": True})
    _refused(_open(client, json={"log_id": 12}), 404, "removed_by_retention")
    assert session.queries[1][1]["org_id"] == ORG
    assert (session.queries[1][1]["log_id"], session.queries[1][1]["ref"]) == (12, str(REF))


@pytest.mark.parametrize("ref", ["wrong", "1", "%00", str(REF)[:-1], "'; --"])
def test_a_malformed_reference_is_answered_like_a_missing_original(client, db, ref):
    db(None, None)
    missing = _open(client, json={"log_id": 12})
    db(None, None)
    malformed = _open(client, ref, json={"log_id": 12})
    assert (malformed.status_code, malformed.content) == (missing.status_code, missing.content)
    _refused(malformed, 404, "not_stored")


def test_the_store_and_the_key_are_checked_after_the_row(client, db, monkeypatch):
    row = _row()
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")
    db(_row(sealed=("", ""), store_on=False, content=None))
    _refused(_open(client), 409, "store_off")
    db(None)
    _refused(_open(client), 404, "not_stored")
    db(row)
    _refused(_open(client), 409, "unreadable")


def test_a_previous_key_opens_while_the_current_one_is_missing(client, db, monkeypatch):
    row = _row()
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")
    monkeypatch.setattr(settings, "raw_prompt_previous_keys", _b64(PROMPT_KEY))
    db(row)
    assert _open(client).json()["messages"] == MESSAGES


def _sealed(data: bytes, org=ORG, key=PROMPT_KEY):
    return _b64(encrypt_bytes(key, data, crypto._context(org, REF))), crypto.fingerprint(key)


def _cut(sealed):
    return sealed[0][:-8], sealed[1]


@pytest.mark.parametrize("sealed", [
    _sealed(b"", key=OTHER_KEY),
    _sealed(zlib.compress(json.dumps({"messages": MESSAGES}).encode()), org=ORG + 1),
    _cut(_sealed(zlib.compress(json.dumps({"messages": MESSAGES}).encode()))),
    _sealed(zlib.compress(json.dumps({"messages": MESSAGES}).encode())[:-6]),
    _sealed(zlib.compress(json.dumps([SECRET]).encode())),
    _sealed(zlib.compress(("[" * 200_000 + SECRET).encode())),
    _sealed(zlib.compress(json.dumps({"text": SECRET}).encode())),
], ids=["other key", "other organization", "cut", "half compressed", "no object", "too deep", "no messages"])
def test_what_does_not_open_gives_nothing_away(client, db, caplog, sealed):
    caplog.set_level(logging.DEBUG)
    db(_row(sealed=sealed))
    response = _open(client)
    _refused(response, 409, "unreadable")
    for text in (response.text, caplog.text):
        assert "Margaret" not in text
        assert sealed[1] not in text
        assert _b64(PROMPT_KEY) not in text


def test_what_unpacks_to_too_much_is_not_unpacked(client, db, monkeypatch):
    # Every prompt the writer takes fits: JSON makes at most 6 bytes of one.
    assert crypto.MAX_ENCODED_BYTES >= 6 * raw_prompt_writer.MAX_WAITING_BYTES
    monkeypatch.setattr(crypto, "MAX_ENCODED_BYTES", 1_000)
    exact = json.dumps({"messages": ["x" * 983]}, separators=(",", ":")).encode()
    assert len(exact) == 1_000
    db(_row(sealed=_sealed(zlib.compress(exact))))
    assert _open(client).status_code == 200
    db(_row(sealed=_sealed(zlib.compress(exact + b" "))))
    _refused(_open(client), 409, "unreadable")


async def test_other_requests_go_on_while_a_prompt_is_opened(db, monkeypatch):
    import threading

    from httpx import ASGITransport, AsyncClient

    working, go_on = threading.Event(), threading.Event()
    opened = crypto.open_sealed

    def slow(*args):
        working.set()
        assert go_on.wait(10)
        return opened(*args)

    monkeypatch.setattr(crypto, "open_sealed", slow)
    db(_row())
    async with AsyncClient(transport=ASGITransport(app), base_url="http://gateway", headers=HEADERS) as client:
        opening = asyncio.create_task(client.post(f"/internal/raw-prompts/{REF}/open"))
        try:
            assert await asyncio.to_thread(working.wait, 10)
            assert (await client.get("/health")).status_code == 200
            assert not opening.done()
        finally:
            go_on.set()
        assert (await opening).status_code == 200


@pytest.mark.parametrize("log_id", [0, 2**63, "x"])
def test_a_wrong_log_id_is_refused(client, db, log_id):
    session = db()
    assert _open(client, json={"log_id": log_id}).status_code == 422
    assert session.queries == []
