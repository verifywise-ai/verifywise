"""The routes that list and open original prompts, without a database."""

import asyncio
import base64
import json
import logging
import os
import zlib
from contextlib import AsyncExitStack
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
    """Answers the queries with the given rows, one result for each query. A row
    with content is asked for twice: first without it."""
    def use(*given):
        results = []
        for r in given:
            if isinstance(r, dict) and r.get("content"):
                results.append({name: value for name, value in r.items() if name != "content"})
            results.append(r)
        session = FakeSession([FakeResult(row=r) if not isinstance(r, list) else FakeResult(rows=r) for r in results])
        monkeypatch.setattr(raw_prompts, "get_db", make_get_db(session))
        return session

    return use


def _row(payload=None, sealed=None, **values):
    content, fingerprint = sealed or crypto.seal(ORG, REF, payload or {"messages": MESSAGES, "template_values": None})
    return {
        "id": 5, "ref": REF, "requested_at": AT, "endpoint_id": 4, "endpoint_name": "Support", "incomplete": False,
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
    assert "endpoints" not in response.json()  # on the first page only
    sql, params = session.queries[0]
    assert (params["org_id"], params["before_id"], params["limit"]) == (ORG, 10, 3)
    for column in ("content", "key_fingerprint"):
        assert column not in sql

    session = db(rows[:2], [{"id": 4, "name": "Support"}])
    first = client.get("/internal/raw-prompts", params={"limit": 2}).json()
    assert (first["next_before_id"], first["endpoints"]) == (None, [{"id": 4, "name": "Support"}])
    assert session.queries[1][1] == {"org_id": ORG}


def test_the_filters_reach_the_query_and_a_day_counts_to_its_end(client, db):
    session = db([], [])
    params = {"endpoint_id": 4, "outcome": "blocked", "from": "2026-12-01", "to": "2026-12-02"}
    assert client.get("/internal/raw-prompts", params=params).json() == {
        "rows": [], "next_before_id": None, "endpoints": []}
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
        "id": 5, "ref": str(REF), "requested_at": "2026-12-24T10:30:00+00:00", "endpoint_id": 4,
        "endpoint_name": "Support", "messages": messages, "template_values": {"who": "Ada"},
        "incomplete": True, "guardrail_outcome": "blocked",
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


def test_half_a_character_still_opens(client, db):
    db(_row({"messages": ["\ud83d", "🙂"], "template_values": None}))
    response = _open(client)
    assert response.status_code == 200
    assert response.json()["messages"] == ["\ud83d", "🙂"]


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


def _stored(payload):
    return _sealed(zlib.compress(json.dumps(payload, separators=(",", ":")).encode()))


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
    _stored({"messages": MESSAGES}),
    _stored({"messages": [SECRET + ',"template_values":']}),
    _stored({"template_values": None, "messages": MESSAGES}),
], ids=[
    "other key", "other organization", "cut", "half compressed", "no object", "too deep", "no messages",
    "no template values", "template values in a string", "other order",
])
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
    exact = json.dumps({"messages": ["x" * 963], "template_values": 0}, separators=(",", ":")).encode()
    assert len(exact) == 1_000
    db(_row(sealed=_sealed(zlib.compress(exact))))
    assert _open(client).status_code == 200
    db(_row(sealed=_sealed(zlib.compress(exact + b" "))))
    _refused(_open(client), 409, "unreadable")


async def test_other_requests_go_on_while_a_prompt_is_opened(db, monkeypatch):
    import threading

    from httpx import ASGITransport, AsyncClient

    working, go_on = threading.Event(), threading.Event()
    opened = crypto.open_text

    def slow(*args):
        working.set()
        assert go_on.wait(10)
        return opened(*args)

    monkeypatch.setattr(crypto, "open_text", slow)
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


# Waiting: only one prompt is opened at a time

@pytest.fixture
async def waiting_client(monkeypatch):
    """A client of a gateway that is opening another prompt, and what it waits for."""
    from httpx import ASGITransport, AsyncClient

    from routers import raw_prompts as routes

    opening = asyncio.Semaphore(1)
    monkeypatch.setattr(routes, "_opening", opening)
    await opening.acquire()
    async with AsyncClient(transport=ASGITransport(app), base_url="http://gateway", headers=HEADERS) as client:
        yield client, opening


async def _asked(session):
    """Waits until a query was sent."""
    async with asyncio.timeout(5):
        while not session.queries:
            await asyncio.sleep(0.001)


async def test_a_refusal_does_not_wait_and_reads_no_content(waiting_client, db):
    client, _ = waiting_client
    for ref, rows, code in (
        ("wrong", (), "not_stored"),
        (REF, (None, None), "not_stored"),
        (REF, (None, {"removed": True}), "removed_by_retention"),
        (REF, (_row(store_on=False, content=None),), "store_off"),
    ):
        session = db(*rows)
        response = await asyncio.wait_for(client.post(f"/internal/raw-prompts/{ref}/open", json={"log_id": 1}), 5)
        assert response.json()["detail"]["code"] == code
        assert len(session.queries) == len(rows)
        assert not any("content" in sql for sql, _ in session.queries)


async def test_a_prompt_that_goes_away_while_it_waits_is_refused(waiting_client, db):
    client, opening = waiting_client
    session = db(_row(content=None), None)
    waiting = asyncio.create_task(client.post(f"/internal/raw-prompts/{REF}/open"))
    await _asked(session)
    opening.release()
    _refused(await asyncio.wait_for(waiting, 5), 404, "not_stored")
    assert not opening.locked()


class Call:
    """A call of the open route as a server makes it. `gone` tells that the
    caller left; `on_send` can hold up a message of the answer or fail on it."""

    def __init__(self, on_send=None, spec_version="2.3"):  # what uvicorn says
        self.gone = asyncio.Event()
        self.sent = []
        self.sending = asyncio.Event()  # a piece of the text was handed over
        self._on_send = on_send
        self._body_read = False
        path = f"/internal/raw-prompts/{REF}/open"
        self.task = asyncio.create_task(app({
            "type": "http", "asgi": {"version": "3.0", "spec_version": spec_version}, "http_version": "1.1",
            "method": "POST", "scheme": "http", "path": path, "raw_path": path.encode(), "query_string": b"",
            "root_path": "", "client": None, "server": None,
            "headers": [(name.encode(), value.encode()) for name, value in HEADERS.items()],
        }, self._receive, self._send))

    async def _receive(self):
        if not self._body_read:
            self._body_read = True
            return {"type": "http.request", "body": b"", "more_body": False}
        await self.gone.wait()
        return {"type": "http.disconnect"}

    async def _send(self, message):
        if message.get("body"):
            self.sending.set()
        if self._on_send:
            await self._on_send(message)
        self.sent.append(message)

    @property
    def status(self):
        return self.sent[0]["status"] if self.sent else None

    @property
    def whole(self):
        return bool(self.sent) and self.sent[-1].get("more_body") is False


async def test_nothing_is_read_for_a_caller_who_has_gone(waiting_client, db):
    _, opening = waiting_client
    session = db(_row(content=None), _row())
    call = Call()
    await _asked(session)
    call.gone.set()
    await asyncio.sleep(0.05)  # it is noticed while the request still waits
    opening.release()
    await asyncio.wait_for(call.task, 5)
    assert len(session.queries) == 1
    assert not opening.locked()
    assert not any(message.get("body") for message in call.sent)


# The next prompt is opened only when the one before has been sent

@pytest.fixture
def opening(monkeypatch):
    from routers import raw_prompts as routes

    slot = asyncio.Semaphore(1)
    monkeypatch.setattr(routes, "_opening", slot)
    return slot


@pytest.fixture
def texts(monkeypatch):
    """The decrypted texts, as the routes hold them."""
    opened, found = crypto.open_text, []
    monkeypatch.setattr(crypto, "open_text", lambda *args: found.append(opened(*args)) or found[-1])
    return found


def _stall(until):
    """Holds up the text, not the headers, until the event is set."""
    async def on_send(message):
        if message.get("body"):
            await until.wait()

    return on_send


async def test_a_prompt_is_opened_only_when_the_one_before_was_sent(db, opening):
    session = db(_row(), _row())
    reads_on = asyncio.Event()
    first = Call(_stall(reads_on))
    await asyncio.wait_for(first.sending.wait(), 5)
    second = Call()
    await asyncio.sleep(0.1)
    assert len(session.queries) == 3  # the second was looked up, not read
    assert second.sent == []
    reads_on.set()
    await asyncio.wait_for(asyncio.gather(first.task, second.task), 5)
    assert (first.status, first.whole, second.status, second.whole) == (200, True, 200, True)
    assert not opening.locked()


@pytest.mark.parametrize("spec_version", ["2.3", "2.4"])
async def test_a_reader_that_stalls_is_cut_off(db, opening, texts, monkeypatch, caplog, spec_version):
    from routers import raw_prompts as routes

    monkeypatch.setattr(routes, "SEND_SECONDS", 0.3)
    db(_row(), _row())
    first = Call(_stall(asyncio.Event()), spec_version)
    await asyncio.wait_for(first.sending.wait(), 5)
    second = Call()
    await asyncio.wait_for(asyncio.gather(first.task, second.task), 5)
    # A server closes the connection of an answer that ends without its last message.
    assert (first.status, first.whole) == (200, False)
    assert (second.status, second.whole) == (200, True)
    assert not opening.locked()
    assert texts == [b"", b""]  # let go, whatever else still refers to them
    assert "Margaret" not in caplog.text


async def test_the_limit_is_for_sending_only(db, opening, monkeypatch):
    from routers import raw_prompts as routes

    monkeypatch.setattr(routes, "SEND_SECONDS", 0.2)
    await opening.acquire()
    session = db(_row())
    call = Call()
    await _asked(session)
    await asyncio.sleep(0.4)
    opening.release()
    await asyncio.wait_for(call.task, 5)
    assert (call.status, call.whole) == (200, True)


@pytest.mark.parametrize("spec_version", ["2.3", "2.4"])
async def test_a_caller_who_leaves_in_the_middle_frees_the_slot(db, opening, texts, spec_version):
    db(_row())
    left = asyncio.Event()
    call = Call(_stall(left), spec_version)
    await asyncio.wait_for(call.sending.wait(), 5)
    assert opening.locked()
    call.gone.set()
    left.set()  # a server lets go of what it could not send
    await asyncio.wait_for(call.task, 5)
    assert not opening.locked()
    assert texts == [b""]


@pytest.mark.parametrize("fails_on", ["http.response.start", "http.response.body"])
@pytest.mark.parametrize("spec_version", ["2.3", "2.4"])
async def test_an_error_while_sending_frees_the_slot(db, opening, fails_on, spec_version):
    async def on_send(message):
        if message["type"] == fails_on:
            raise OSError("The connection is gone")

    db(_row())
    call = Call(on_send, spec_version)
    with pytest.raises(OSError):
        await asyncio.wait_for(call.task, 5)
    assert not opening.locked()


async def test_a_request_that_is_ended_frees_the_slot(db, opening):
    db(_row())
    call = Call(_stall(asyncio.Event()))
    await asyncio.wait_for(call.sending.wait(), 5)
    assert opening.locked()
    call.task.cancel()
    await asyncio.wait([call.task], timeout=5)
    assert call.task.cancelled()
    assert not opening.locked()


async def test_an_answer_that_never_starts_frees_the_slot(db, opening, monkeypatch):
    from routers import raw_prompts as routes

    async def fail(*args):
        raise RuntimeError("never started")

    monkeypatch.setattr(routes.StreamingResponse, "__call__", fail)
    db(_row())
    with pytest.raises(RuntimeError, match="never started"):
        await asyncio.wait_for(Call().task, 5)
    assert not opening.locked()


@pytest.mark.parametrize("rows, status", [
    ((_row(sealed=("", "")), None), 404),
    ((_row(sealed=("", "")), _row(sealed=("", ""), store_on=False)), 409),
    ((_row(sealed=("AAAA", "0" * 16)),), 409),
], ids=["gone", "store off", "unreadable"])
async def test_a_refusal_frees_the_slot(db, opening, rows, status):
    session = db(*rows)
    call = Call()
    await asyncio.wait_for(call.task, 5)
    assert (call.status, len(session.queries)) == (status, 2)
    assert not opening.locked()


# The text goes out as it was stored, without being read as JSON in between

@pytest.mark.parametrize("step", [1, 2, 3, 7, 1 << 20])
def test_the_text_is_the_same_wherever_it_is_cut(client, db, monkeypatch, step):
    from services import raw_prompt_text

    monkeypatch.setattr(crypto, "STEP", step)
    monkeypatch.setattr(raw_prompt_text, "STEP", step)
    payload = {
        "messages": [
            "", "\\", '"', '\\"NaN', "[NaN, -Infinity]", "é日🙂\ud83d", "\ude00\x00\x01\n", "\ud7ff\ue000",
            {"NaN": "NaN", "a\\": ["-Infinity"]}, -1.5e-7, None, True, {},
        ],
        "template_values": {"Infinity": "Infinity"},
    }
    db(_row(payload))
    response = _open(client)
    assert int(response.headers["content-length"]) == len(response.content)
    answer = json.loads(response.content.decode("utf-8"), parse_constant=pytest.fail)
    assert {name: answer[name] for name in payload} == payload


@pytest.mark.parametrize("cut", range(1, 40))
def test_a_text_cut_anywhere_does_not_open(client, db, monkeypatch, cut):
    monkeypatch.setattr(crypto, "STEP", 5)
    db(_row(sealed=_sealed(zlib.compress(json.dumps({"messages": MESSAGES}).encode())[:-cut])))
    _refused(_open(client), 409, "unreadable")


def test_opening_a_large_prompt_takes_little_more_memory_than_its_text(db):
    import tracemalloc

    from routers import raw_prompts as routes

    row = _row({"messages": ["\x01" * 5_000_000 + "🙂 [NaN]"], "template_values": None})
    tracemalloc.start()
    try:
        response = routes._open(ORG, row, AsyncExitStack())
        size, peak = int(response.headers["content-length"]), tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert size > 30_000_000
    assert peak < 1.5 * size


def test_an_old_call_is_told_only_what_is_known(client, db):
    db(None, {"removed": True})
    assert _open(client, json={"log_id": 12}).json()["detail"] == {
        "code": "removed_by_retention", "message": "This call is older than the originals that are still kept",
    }


@pytest.mark.parametrize("method, path", [
    ("GET", "/internal/raw-prompts"), ("POST", f"/internal/raw-prompts/{REF}/open"),
])
@pytest.mark.parametrize("values", [[""], ["", "1"], ["1", ""], ["0"]])
def test_any_proxy_header_refuses(client, db, method, path, values):
    session = db()
    response = client.request(method, path, headers=[("x-verifywise-proxy", value) for value in values])
    assert (response.status_code, response.json()) == (403, {"detail": "Scheduled job route"})
    assert session.queries == []


# Dates the database driver cannot send
@pytest.mark.parametrize("path", ["/internal/raw-prompts?from=", "/internal/raw-prompts?to=", "/internal/mcp/audit/logs?start_date="])
@pytest.mark.parametrize("value", ["0001-01-01T00:00:00%2B05:00", "9999-12-31T23:00:00-05:00"])
def test_a_date_outside_the_calendar_is_refused(client, db, path, value):
    session = db()
    assert client.get(path + value, headers={"x-role": "Admin"}).status_code == 422
    assert session.queries == []
