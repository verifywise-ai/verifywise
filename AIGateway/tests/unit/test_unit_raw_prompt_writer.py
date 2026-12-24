"""The writer of original prompts: what a row holds, how much may wait, what
happens while the database is down, and what a stop still writes and counts.

Self-contained: the database is a fake. tests/test_raw_prompts_db.py runs the
same statements against a real PostgreSQL.
"""

import asyncio
import base64
import copy
import hashlib
import json
import logging
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import UUID

import pytest

from config import settings
from services import raw_prompt_crypto as crypto
from services import raw_prompt_writer as writer
from utils.agent_run_id import storable_run_id

ON = {"store_raw_prompts": True}
SECRET = "the original words"


class ServerError(Exception):
    """What a database error looks like to the writer: it has an SQLSTATE, and
    a text that quotes what was being saved."""

    def __init__(self, sqlstate):
        super().__init__(f"failed while saving {SECRET}")
        self.sqlstate = sqlstate


class Database:
    """Keeps one row per (organization, reference), as the unique key does."""

    def __init__(self):
        self.rows = {}
        self.not_stored = {}
        self.not_stored_at = {}
        self.inserts = 0
        self.updates = 0
        self.down = None                 # an exception every connection raises
        self.refuse = lambda row: None   # an exception for one row, or None
        self.hang = lambda params: False
        self.after_commit = []           # exceptions raised by commits that did store
        self.counts_down = False

    @asynccontextmanager
    async def get_db(self):
        if self.down:
            raise self.down
        yield _Session(self)

    def opened(self, prompt):
        row = self.rows[(prompt.organization_id, prompt.ref)]
        return crypto.open_sealed(prompt.organization_id, prompt.ref, row["content"], row["key_fingerprint"])


class _Session:
    def __init__(self, database):
        self.database = database
        self.changes = []

    async def execute(self, statement, params=None):
        database = self.database
        if "INSERT INTO ai_gateway_raw_prompts" in str(statement):
            assert "ON CONFLICT (organization_id, ref) DO NOTHING" in str(statement)
            database.inserts += 1
            for row in params:
                if database.hang(row):
                    await asyncio.Event().wait()
                if error := database.refuse(row):
                    raise error
            self.changes.append(lambda: [
                database.rows.setdefault((r["organization_id"], r["ref"]), r) for r in params
            ])
        else:
            assert "UPDATE ai_gateway_guardrail_settings" in str(statement)
            database.updates += 1
            if database.counts_down:
                raise ConnectionError()
            if database.hang(params):
                await asyncio.Event().wait()

            def add():
                org = params["organization_id"]
                database.not_stored[org] = database.not_stored.get(org, 0) + params["number"]
                database.not_stored_at[org] = params["at"]

            self.changes.append(add)

    async def commit(self):
        for change in self.changes:
            change()
        if self.database.after_commit:
            raise self.database.after_commit.pop(0)


@pytest.fixture(autouse=True)
def _settings(monkeypatch):
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", base64.b64encode(bytes(range(32))).decode())
    monkeypatch.setattr(settings, "raw_prompt_previous_keys", "")
    monkeypatch.setattr(settings, "encryption_key", "another key")
    monkeypatch.setattr(writer, "FIRST_PAUSE", 0.01)
    monkeypatch.setattr(writer, "LONGEST_PAUSE", 0.05)
    monkeypatch.setattr(writer, "COUNT_SECONDS", 0.01, raising=False)


@pytest.fixture
async def db(monkeypatch):
    database = Database()
    monkeypatch.setattr(writer, "get_db", database.get_db)
    writer.start()
    yield database
    database.down, database.hang, database.counts_down = None, lambda params: False, False
    await writer.stop(timeout=2)


def _prompt(content=SECRET, org=1, **values) -> writer.RawPrompt:
    values.setdefault("messages", [{"role": "user", "content": content}])
    prompt = writer.capture(ON, organization_id=org, source="api", **values)
    assert prompt is not None
    return prompt


async def _until(condition, seconds=5):
    async with asyncio.timeout(seconds):
        while not condition():
            await asyncio.sleep(0.005)


def _idle():
    return not writer._writer.lanes and not writer._writer.sealing


# ─── capture ─────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("config", [{}, {"store_raw_prompts": False}, {"store_raw_prompts": None}])
def test_nothing_is_captured_while_the_store_is_off(config):
    assert writer.capture(config, organization_id=1, source="api", messages=[]) is None


def test_capture_takes_the_messages_as_they_are():
    messages = [{"role": "user", "content": "hello"}]
    values = {"name": "Ada"}
    before = datetime.now(timezone.utc)
    prompt = writer.capture(
        ON, organization_id=3, source="app", messages=messages, template_values=values,
        endpoint_id=4, model="gpt-x", virtual_key_id=5, user_id=6, agent_run_id="run",
    )
    assert prompt.messages is messages and prompt.template_values is values
    assert isinstance(prompt.ref, UUID)
    assert before <= prompt.requested_at <= datetime.now(timezone.utc)
    assert (prompt.endpoint_id, prompt.model, prompt.virtual_key_id, prompt.user_id, prompt.agent_run_id) == (
        4, "gpt-x", 5, 6, "run",
    )
    assert _prompt().ref != _prompt().ref


# ─── the row ─────────────────────────────────────────────────────────────────

async def test_a_prompt_is_stored_encrypted_with_what_it_belongs_to(db):
    prompt = _prompt(
        org=9, template_values={"name": "Ada"}, endpoint_id=4, model="gpt-x",
        virtual_key_id=5, user_id=6, agent_run_id="run",
    )
    await writer.store(prompt, "blocked")
    await _until(lambda: db.rows)

    (row,) = db.rows.values()
    assert {k: v for k, v in row.items() if k not in ("content", "key_fingerprint")} == {
        "organization_id": 9, "ref": prompt.ref, "source": "api", "endpoint_id": 4, "model": "gpt-x",
        "virtual_key_id": 5, "user_id": 6, "agent_run_id": "run", "guardrail_outcome": "blocked",
        "incomplete": False, "requested_at": prompt.requested_at,
    }
    assert row["key_fingerprint"] == crypto.fingerprint(bytes(range(32)))
    assert db.opened(prompt) == {"messages": prompt.messages, "template_values": {"name": "Ada"}}


async def test_a_reference_has_one_row_however_often_it_is_stored(db):
    prompt = _prompt()
    await asyncio.gather(writer.store(prompt, "allowed"), writer.store(prompt, "allowed"))
    await _until(_idle)
    assert len(db.rows) == 1 and db.not_stored == {}


async def test_a_commit_with_an_unknown_outcome_is_repeated_without_a_second_row(db):
    db.after_commit = [ConnectionError()]
    await writer.store(_prompt(), "allowed")
    await _until(_idle)
    assert db.inserts == 2
    assert len(db.rows) == 1 and db.not_stored == {}


async def test_values_postgres_cannot_hold_do_not_lose_the_row(db):
    prompt = _prompt("nul \x00 stays", model="m\x00" + "x" * 300, agent_run_id="run\x00\ud83d1")
    await writer.store(prompt, "allowed")
    await _until(lambda: db.rows)
    (row,) = db.rows.values()
    assert row["model"] == "m" + "x" * 254
    assert row["agent_run_id"] == storable_run_id("run\x00\ud83d1")
    assert db.opened(prompt)["messages"][0]["content"] == "nul \x00 stays"


async def test_a_long_run_id_is_the_one_of_the_spend_row(db):
    prompt = _prompt(agent_run_id="r" * 5000)
    await writer.store(prompt, "allowed")
    await _until(lambda: db.rows)
    (row,) = db.rows.values()
    assert row["agent_run_id"] == storable_run_id("r" * 5000) and len(row["agent_run_id"]) == 64


async def test_what_the_provider_call_changes_later_is_not_stored(db):
    """The provider library edits the message list it is given while the prompt
    may still wait for its thread."""
    prompt = _prompt(messages=[{"role": "system", "content": "s"}, {"role": "user", "content": [{"type": "text"}]}])
    sent = copy.deepcopy(prompt.messages)
    await writer.store(prompt, "allowed")
    prompt.messages[1]["content"][0]["cache"] = True
    prompt.messages[1].pop("role")
    prompt.messages.pop(0)
    await _until(lambda: db.rows)
    assert db.opened(prompt)["messages"] == sent


async def test_compressing_and_encrypting_leave_the_event_loop_free(db, monkeypatch):
    threads, seal = [], crypto.seal_encoded

    def slow(*args):
        threads.append(threading.current_thread())
        time.sleep(0.2)
        return seal(*args)

    monkeypatch.setattr(crypto, "seal_encoded", slow)
    started = time.monotonic()
    await writer.store(_prompt(), "allowed")
    assert time.monotonic() - started < 0.1
    await _until(lambda: threads)
    assert threads[0] is not threading.main_thread() and not db.rows
    await _until(lambda: db.rows)


# ─── over 10 MB ──────────────────────────────────────────────────────────────

def _b64(data):
    return base64.b64encode(data).decode()


def _omitted(kind, data):
    return {"omitted": {"type": kind, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}}


async def test_a_request_over_the_limit_keeps_its_text_and_describes_its_files(db):
    image, audio, pdf = b"\x89PNG" + bytes(8_000_000), b"RIFF" + bytes(900), b"%PDF" + bytes(500)
    text = "Look at data:image/png;base64,QUJD " * 20
    link = {"type": "image_url", "image_url": {"url": "https://example.com/a.png", "detail": "low"}}
    tool_call = {"id": "c", "type": "function", "function": {"name": "f", "arguments": '{"data": "QUJD"}'}}
    document = {"type": "document", "source": {"type": "text", "media_type": "text/plain", "data": "plain words"}}
    messages = [
        {"role": "system", "content": "data:text/plain,typed by a person"},
        {"role": "user", "content": [
            {"type": "text", "text": text},
            {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{_b64(image)}", "detail": "high"}},
            {"type": "input_image", "image_url": f"data:image/png;base64,{_b64(image[:40])}"},
            link,
            {"type": "input_audio", "input_audio": {"data": _b64(audio), "format": "wav"}},
            {"type": "file", "file": {"filename": "a.pdf", "file_data": f"data:application/pdf;base64,{_b64(pdf)}"}},
            document,
        ]},
        {"role": "assistant", "content": None, "tool_calls": [tool_call]},
        {"role": "tool", "content": [{"type": "tool_result", "content": [
            {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _b64(image[:50])}},
        ]}]},
        {"role": "user", "parts": [{"inline_data": {"mime_type": "image/webp", "data": _b64(image[:60])}}]},
        {"role": "assistant", "content": None, "audio": {"id": "a", "data": _b64(audio), "transcript": "hi"}},
    ]
    before = copy.deepcopy(messages)
    prompt = _prompt(messages=messages)
    await writer.store(prompt, "allowed")
    await _until(lambda: db.rows)

    assert next(iter(db.rows.values()))["incomplete"] is True
    assert messages == before  # the provider call uses the same objects
    assert db.opened(prompt)["messages"] == [
        messages[0],
        {"role": "user", "content": [
            {"type": "text", "text": text},
            {"type": "image_url", "image_url": {"url": _omitted("image/png", image), "detail": "high"}},
            {"type": "input_image", "image_url": _omitted("image/png", image[:40])},
            link,
            {"type": "input_audio", "input_audio": {"data": _omitted("wav", audio), "format": "wav"}},
            {"type": "file", "file": {"filename": "a.pdf", "file_data": _omitted("application/pdf", pdf)}},
            document,
        ]},
        messages[2],
        {"role": "tool", "content": [{"type": "tool_result", "content": [
            {"type": "image", "source": {
                "type": "base64", "media_type": "image/jpeg", "data": _omitted("image/jpeg", image[:50]),
            }},
        ]}]},
        {"role": "user", "parts": [
            {"inline_data": {"mime_type": "image/webp", "data": _omitted("image/webp", image[:60])}},
        ]},
        {"role": "assistant", "content": None, "audio": {
            "id": "a", "data": _omitted("audio", audio), "transcript": "hi",
        }},
    ]


async def test_a_long_text_is_stored_whole(db):
    prompt = _prompt("0123456789ab" * 1_000_000)
    await writer.store(prompt, "allowed")
    await _until(lambda: db.rows)
    assert next(iter(db.rows.values()))["incomplete"] is False
    assert db.opened(prompt)["messages"] == prompt.messages


async def test_a_file_in_a_request_under_the_limit_is_stored(db):
    prompt = _prompt([{"type": "image_url", "image_url": {"url": "data:image/png;base64,QUJD"}}])
    await writer.store(prompt, "allowed")
    await _until(lambda: db.rows)
    assert next(iter(db.rows.values()))["incomplete"] is False
    assert db.opened(prompt)["messages"] == prompt.messages


# ─── the limit on what waits ─────────────────────────────────────────────────

@pytest.fixture
def held_seal(monkeypatch):
    """Sealing waits until the test lets it go."""
    go, seal = threading.Event(), crypto.seal_encoded
    monkeypatch.setattr(crypto, "seal_encoded", lambda *args: (go.wait(5), seal(*args))[1])
    yield go
    go.set()


async def test_a_prompt_counts_from_the_call_until_it_is_written(db, held_seal):
    await writer.store(_prompt("x" * 100_000), "allowed")
    assert writer._writer.waiting_bytes >= 100_000  # not compressed yet
    db.down = ConnectionError()
    held_seal.set()
    await _until(lambda: writer._writer.lanes)
    assert 0 < writer._writer.waiting_bytes < 10_000  # compressed, waiting for a retry
    db.down = None
    await _until(_idle)
    assert writer._writer.waiting_bytes == 0


async def test_with_no_room_left_a_call_waits_until_its_own_prompt_is_written(db, held_seal, monkeypatch):
    monkeypatch.setattr(writer, "MAX_WAITING_BYTES", 150_000)
    await writer.store(_prompt("x" * 100_000), "allowed")
    second = _prompt("y" * 100_000)
    call = asyncio.create_task(writer.store(second, "allowed"))
    await asyncio.sleep(0.05)
    assert not call.done() and writer._writer.waiting_bytes < 150_000
    held_seal.set()
    await asyncio.wait_for(call, 5)
    assert (1, second.ref) in db.rows


async def test_a_call_waits_no_longer_than_the_limit_and_its_prompt_is_counted(db, held_seal, monkeypatch):
    monkeypatch.setattr(writer, "MAX_WAITING_BYTES", 150_000)
    monkeypatch.setattr(writer, "FULL_WAIT_SECONDS", 0.1)
    first, second = _prompt("x" * 100_000), _prompt("y" * 100_000, org=2)
    await writer.store(first, "allowed")
    started = time.monotonic()
    await writer.store(second, "allowed")
    assert 0.09 < time.monotonic() - started < 1
    await _until(lambda: db.not_stored == {2: 1})
    held_seal.set()
    await _until(_idle)
    assert list(db.rows) == [(1, first.ref)] and writer._writer.waiting_bytes == 0


def test_the_size_counts_the_names_of_the_fields():
    _, short = writer._own_copy({"a": 1})
    _, long = writer._own_copy({"a" * 5_001: 1})
    assert long - short == 5_000


@pytest.fixture
def small_limits(monkeypatch):
    monkeypatch.setattr(writer, "MAX_WAITING_BYTES", 150_000)
    monkeypatch.setattr(writer, "MAX_REQUEST_BYTES", 50_000)


async def _a_text_over_the_limit_is_counted(db, caplog, expected_rows):
    started = time.monotonic()
    await writer.store(_prompt("x" * 200_000, org=2), "allowed")
    assert time.monotonic() - started < 0.5  # it does not wait for room it cannot get
    await _until(lambda: db.not_stored == {2: 1})
    assert len(db.rows) == expected_rows
    assert "organization 2 were not stored: TooLarge" in caplog.text


async def test_a_text_over_the_limit_is_counted_and_never_compressed(db, small_limits, monkeypatch, caplog):
    monkeypatch.setattr(crypto, "seal_encoded", lambda *args: pytest.fail("compressed"))
    await _a_text_over_the_limit_is_counted(db, caplog, expected_rows=0)
    assert writer._writer.waiting_bytes == 0


async def test_a_text_over_the_limit_does_not_wait_for_the_others(db, small_limits, held_seal, caplog):
    await writer.store(_prompt("x" * 100_000), "allowed")
    await _a_text_over_the_limit_is_counted(db, caplog, expected_rows=0)


def _with_image(text, size):
    url = f"data:image/png;base64,{_b64(bytes(size))}"
    return _prompt([{"type": "text", "text": text}, {"type": "image_url", "image_url": {"url": url}}])


async def test_a_request_over_the_limit_is_stored_when_its_files_make_it_so(db, small_limits):
    prompt = _with_image("words", 300_000)
    await writer.store(prompt, "allowed")
    await _until(_idle)
    assert db.opened(prompt)["messages"][0]["content"] == [
        {"type": "text", "text": "words"}, {"type": "image_url", "image_url": {"url": _omitted("image/png", bytes(300_000))}},
    ]
    assert db.not_stored == {}


async def test_a_request_still_over_the_limit_without_its_files_is_counted(db, small_limits, monkeypatch):
    monkeypatch.setattr(crypto, "seal_encoded", lambda *args: pytest.fail("compressed"))
    await writer.store(_with_image("x" * 200_000, 300_000), "allowed")
    await _until(lambda: db.not_stored == {1: 1})


async def test_what_only_looks_like_a_file_can_be_over_the_limit_too(db, small_limits, monkeypatch):
    """Only the thread finds out that it is not one."""
    monkeypatch.setattr(crypto, "seal_encoded", lambda *args: pytest.fail("compressed"))
    await writer.store(_prompt([{"type": "file", "file": {"file_data": "not base64! " * 20_000}}]), "allowed")
    await _until(lambda: db.not_stored == {1: 1})
    assert writer._writer.waiting_bytes == 0


async def test_a_prompt_is_encoded_once(db, monkeypatch):
    encoded, encode = [], crypto.encode
    monkeypatch.setattr(crypto, "encode", lambda payload: (encoded.append(1), encode(payload))[1])
    await writer.store(_prompt("x" * 9_000_000), "allowed")
    await _until(lambda: db.rows)
    assert encoded == [1]


async def test_a_cancelled_call_passes_it_on_and_its_prompt_is_still_written(db, held_seal, monkeypatch):
    monkeypatch.setattr(writer, "MAX_WAITING_BYTES", 150_000)
    await writer.store(_prompt("x" * 100_000), "allowed")
    second = _prompt("y" * 100_000)
    call = asyncio.create_task(writer.store(second, "allowed"))
    await asyncio.sleep(0.02)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    held_seal.set()
    await _until(_idle)
    assert (1, second.ref) in db.rows and writer._writer.waiting_bytes == 0


# ─── failures ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("error", [
    ConnectionRefusedError(), TimeoutError(), ServerError("57P03"), ServerError("40001"), ServerError("53300"),
])
async def test_a_database_that_is_down_is_tried_again(db, error):
    db.down = error
    prompt = _prompt()
    await writer.store(prompt, "allowed")
    await asyncio.sleep(0.1)
    assert db.rows == {} and writer._writer.lanes
    db.down = None
    await _until(_idle)
    assert (1, prompt.ref) in db.rows and db.not_stored == {}


async def test_the_pauses_between_tries_grow(db, monkeypatch):
    pauses = []

    async def pause(self, seconds):
        pauses.append(seconds)
        if len(pauses) == 5:
            db.down = None

    monkeypatch.setattr(writer._Writer, "_pause", pause)
    monkeypatch.setattr(writer, "FIRST_PAUSE", 1.0)
    monkeypatch.setattr(writer, "LONGEST_PAUSE", 6.0)
    db.down = ConnectionError()
    await writer.store(_prompt(), "allowed")
    await _until(_idle)
    assert pauses == [1.0, 2.0, 4.0, 6.0, 6.0] and len(db.rows) == 1


async def test_what_is_given_up_is_counted_per_organization_once_the_database_answers(db, monkeypatch):
    monkeypatch.setattr(writer, "RETRY_SECONDS", 0.05)
    db.not_stored = {1: 40}
    db.down = ConnectionError()
    for org in (1, 1, 2):
        await writer.store(_prompt(org=org), "allowed")
    await _until(lambda: sum(lane.not_stored for lane in writer._writer.lanes.values()) == 3)
    assert writer._writer.waiting_bytes == 0 and db.not_stored == {1: 40}
    given_up = datetime.now(timezone.utc)
    await asyncio.sleep(0.05)
    db.down = None
    await _until(_idle)
    assert db.not_stored == {1: 42, 2: 1} and db.rows == {}
    assert db.not_stored_at[1] <= given_up  # when it was given up, not when it was saved


@pytest.mark.parametrize("sqlstate", ["23503", "22001", "54000"])
async def test_an_error_that_stays_is_counted_at_once(db, sqlstate):
    db.refuse = lambda row: ServerError(sqlstate)
    await writer.store(_prompt(), "allowed")
    await _until(lambda: db.not_stored == {1: 1})
    assert db.inserts == 1 and writer._writer.waiting_bytes == 0


async def test_a_prompt_that_cannot_be_turned_into_json_is_counted(db):
    await writer.store(_prompt(object()), "allowed")
    await _until(lambda: db.not_stored == {1: 1})
    assert writer._writer.waiting_bytes == 0


async def test_a_refused_row_does_not_cost_the_rows_next_to_it_theirs(db):
    prompts = [_prompt(model=f"m{i}") for i in range(7)]
    db.refuse = lambda row: ServerError("22000") if row["model"] == "m3" else None
    db.down = ConnectionError()
    for prompt in prompts:
        await writer.store(prompt, "allowed")
    await _until(lambda: 1 in writer._writer.lanes and len(writer._writer.lanes[1].rows) == 7)
    db.down = None
    await _until(_idle)
    assert {row["model"] for row in db.rows.values()} == {"m0", "m1", "m2", "m4", "m5", "m6"}
    assert db.not_stored == {1: 1}


async def test_a_row_that_keeps_failing_holds_up_nobody(db):
    db.refuse = lambda row: ServerError("55P03") if row["model"] == "stuck" else None
    await writer.store(_prompt(org=1, model="stuck"), "allowed")
    await writer.store(_prompt(org=1), "allowed")
    await writer.store(_prompt(org=2), "allowed")
    await _until(lambda: len(db.rows) == 2)
    assert 1 in writer._writer.lanes


async def test_organizations_whose_writes_hang_leave_room_for_the_others(db):
    """Many prompts of one organization, all waiting for a lock, hold one connection."""
    db.hang = lambda params: params["organization_id"] == 1
    for _ in range(3 * writer.CONNECTIONS):
        await writer.store(_prompt(org=1), "allowed")
    await writer.store(_prompt(org=2), "allowed")
    await _until(lambda: [org for org, _ in db.rows] == [2], seconds=2)


async def test_a_write_that_hangs_is_given_up_and_tried_again(db, monkeypatch):
    monkeypatch.setattr(writer, "WRITE_SECONDS", 0.05)
    hung = []
    db.hang = lambda params: not hung and not hung.append(1)
    await writer.store(_prompt(), "allowed")
    await _until(lambda: db.rows)
    assert hung and db.inserts == 2


@pytest.mark.parametrize("key", ["", "not a key"])
async def test_without_a_usable_key_the_prompt_is_counted_and_not_kept(db, monkeypatch, key):
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", key)
    await writer.store(_prompt(), "allowed")
    assert not writer._writer.sealing and writer._writer.waiting_bytes == 0
    await _until(lambda: db.not_stored == {1: 1})
    assert db.inserts == 0


async def test_a_failure_logs_the_organization_and_the_type_of_the_error_only(db, caplog):
    caplog.set_level(logging.DEBUG)
    db.refuse = lambda row: ServerError("55P03" if db.inserts == 1 else "23503")
    await writer.store(_prompt(org=7), "allowed")
    await _until(lambda: db.not_stored == {7: 1})
    ours = [r for r in caplog.records if r.name == writer.logger.name]
    assert [r.getMessage() for r in ours] == [
        "Could not write original prompts of organization 7, trying again: ServerError",
        "Original prompts of organization 7 were not stored: ServerError",
    ]
    assert all(r.exc_info is None for r in ours)
    assert SECRET not in caplog.text


async def test_without_a_key_many_calls_make_one_log_line_and_few_saves(db, monkeypatch, caplog):
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")
    monkeypatch.setattr(writer, "COUNT_SECONDS", 0.2)
    for _ in range(30):
        await writer.store(_prompt(), "allowed")
        await asyncio.sleep(0.01)
    await writer.store(_prompt(org=2), "allowed")
    await _until(lambda: db.not_stored == {1: 30, 2: 1})
    assert db.updates <= 5
    lines = [r.getMessage() for r in caplog.records if r.name == writer.logger.name]
    assert sorted(lines) == [
        f"Original prompts of organization {org} were not stored: RawPromptKeyMissing" for org in (1, 2)
    ]


async def test_a_log_line_comes_back_after_its_time(db, monkeypatch, caplog):
    monkeypatch.setattr(settings, "raw_prompt_encryption_key", "")
    monkeypatch.setattr(writer, "LOG_SECONDS", 0.1)
    for _ in range(2):
        await writer.store(_prompt(), "allowed")
        await asyncio.sleep(0.15)
    assert caplog.text.count("RawPromptKeyMissing") == 2


async def test_rows_do_not_wait_for_a_count_to_be_saved(db, monkeypatch):
    monkeypatch.setattr(writer, "COUNT_SECONDS", 60.0)
    writer._writer.count(1, ValueError())
    await writer.store(_prompt(), "allowed")
    await _until(lambda: db.rows)
    assert db.not_stored == {}
    assert await writer.stop(timeout=5) is True
    assert db.not_stored == {1: 1}


async def test_store_does_not_raise_when_the_writer_is_not_running(caplog):
    assert writer._writer is None
    await writer.store(_prompt(org=7), "allowed")
    assert "organization 7" in caplog.text and SECRET not in caplog.text


async def test_store_does_not_raise_when_something_breaks(db, monkeypatch):
    def broken(value):
        raise RuntimeError(SECRET)

    monkeypatch.setattr(writer, "_own_copy", broken)
    await writer.store(_prompt(), "allowed")
    await _until(lambda: db.not_stored == {1: 1})


# ─── stop ────────────────────────────────────────────────────────────────────

async def test_stop_writes_what_waits(db):
    prompts = [_prompt(org=org) for org in (1, 1, 2, 3)]
    for prompt in prompts:
        await writer.store(prompt, "allowed")
    assert db.rows == {}
    assert await writer.stop(timeout=5) is True
    assert set(db.rows) == {(p.organization_id, p.ref) for p in prompts}


async def test_stop_does_not_sit_out_a_pause(db, monkeypatch):
    monkeypatch.setattr(writer, "FIRST_PAUSE", 60.0)
    monkeypatch.setattr(writer, "LONGEST_PAUSE", 60.0)
    db.down = ConnectionError()
    await writer.store(_prompt(), "allowed")
    await _until(lambda: writer._writer.lanes and writer._writer.lanes[1].rows)
    await asyncio.sleep(0.02)
    db.down = None
    assert await writer.stop(timeout=5) is True
    assert len(db.rows) == 1


async def test_what_stop_had_no_time_for_is_counted_and_logged(db, caplog):
    db.hang = lambda params: "number" not in params
    for org in (1, 1, 2):
        await writer.store(_prompt(org=org), "allowed")
    started = time.monotonic()
    assert await writer.stop(timeout=0.5) is False
    assert time.monotonic() - started < 1
    assert db.not_stored == {1: 2, 2: 1}
    assert "2 original prompts of organization 1 " in caplog.text
    assert "1 original prompts of organization 2 " in caplog.text
    assert SECRET not in caplog.text


async def test_a_prompt_still_being_compressed_at_the_end_is_counted_too(db, held_seal):
    await writer.store(_prompt(), "allowed")
    assert await writer.stop(timeout=0.3) is False
    assert db.not_stored == {1: 1} and db.rows == {}


async def test_a_prompt_handed_over_as_the_time_runs_out_is_counted(db, caplog):
    await writer.store(_prompt(org=5), "allowed")
    assert await writer.stop(timeout=0) is False  # its task never got to run
    assert "1 original prompts of organization 5 " in caplog.text


async def test_the_numbers_are_logged_when_the_database_never_answers(db, caplog):
    db.down = ConnectionError()
    await writer.store(_prompt(org=5), "allowed")
    started = time.monotonic()
    assert await writer.stop(timeout=0.3) is False
    assert time.monotonic() - started < 1
    assert "1 original prompts of organization 5 " in caplog.text


async def test_the_last_count_is_tried_until_the_time_is_over(db, monkeypatch):
    monkeypatch.setattr(writer, "STOPPING_PAUSE", 0.02)
    db.down = ConnectionError()
    await writer.store(_prompt(org=5), "allowed")
    stopping = asyncio.create_task(writer.stop(timeout=1.5))
    await asyncio.sleep(1.2)  # the last third, after its first tries
    assert not stopping.done() and db.not_stored == {}
    db.down = None
    assert await stopping is False
    assert db.not_stored == {5: 1}


async def test_a_stop_logs_one_line_per_organization(db, monkeypatch, caplog):
    monkeypatch.setattr(writer, "STOPPING_PAUSE", 0.02)
    for org in (1, 1, 2):
        await writer.store(_prompt(org=org), "allowed")
    db.down = ConnectionError()
    assert await writer.stop(timeout=0.6) is False
    lines = [r.getMessage() for r in caplog.records if r.name == writer.logger.name]
    assert sorted(lines) == [
        "The gateway stopped before 1 original prompts of organization 2 were stored",
        "The gateway stopped before 2 original prompts of organization 1 were stored",
    ]


async def test_the_writer_can_be_started_again(db):
    assert await writer.stop(timeout=1) is True
    assert await writer.stop(timeout=1) is True
    writer.start()
    first = writer._writer
    writer.start()
    assert writer._writer is first
    await writer.store(_prompt(), "allowed")
    await _until(lambda: db.rows)


@pytest.fixture
def app_steps(monkeypatch):
    """(app, the steps of its start and stop, in order), with every step a fake."""
    import app

    order = []

    def record(name, result=True):
        async def call(*args, **kwargs):
            order.append(name)
            return result
        return call

    monkeypatch.setattr(app.settings, "guardrails_preload_pii", False)
    monkeypatch.setattr(app, "_warn_if_pii_rules_without_engine", record("pii"))
    monkeypatch.setattr(app, "_report_raw_prompt_key", record("key"))
    monkeypatch.setattr(app, "_hold_library_logs", record("library logs"))
    monkeypatch.setattr(app, "_start_log_redaction", record("redaction"))
    monkeypatch.setattr(app, "wait_for_stream_accounting", record("streams"))
    monkeypatch.setattr(app, "shutdown_scan_executor", lambda: None)
    monkeypatch.setattr(app, "shutdown_argument_workers", record("arguments"))
    monkeypatch.setattr(app.log_redaction, "shutdown", record("log redaction"))
    monkeypatch.setattr(app.spend_writer, "start", lambda: None)
    monkeypatch.setattr(app.spend_writer, "stop", record("spend"))
    monkeypatch.setattr(app.raw_prompt_writer, "start", lambda: order.append("started"))
    monkeypatch.setattr(app.raw_prompt_writer, "stop", record("stopped"))

    return app, order


async def test_the_app_starts_the_writer_and_stops_it_after_the_streams(app_steps):
    app, order = app_steps
    async with app.lifespan(app.app):
        assert "started" in order and "stopped" not in order
    assert order.index("streams") < order.index("stopped")


@pytest.mark.parametrize("failing, name", [
    ("spend_writer", "spend writer"), ("raw_prompt_writer", "raw prompt writer"),
])
async def test_a_writer_that_fails_to_stop_does_not_skip_the_rest(app_steps, monkeypatch, caplog, failing, name):
    app, order = app_steps

    async def fail(timeout):
        raise RuntimeError(SECRET)

    monkeypatch.setattr(getattr(app, failing), "stop", fail)
    async with app.lifespan(app.app):
        pass
    assert order[-2:] == ["arguments", "log redaction"]
    assert f"Stopping the {name} failed: RuntimeError" in caplog.text and SECRET not in caplog.text


# What a prompt is stored as

def _text(db, prompt):
    row = db.rows[(prompt.organization_id, prompt.ref)]
    return crypto.open_text(prompt.organization_id, prompt.ref, row["content"], row["key_fingerprint"])


async def test_the_text_has_the_messages_and_then_the_template_values(db):
    # The route that opens originals adds to this text without parsing it.
    for template_values in (None, {"who": "Ada"}):
        prompt = _prompt(template_values=template_values)
        await writer.store(prompt, outcome="allowed")
        await _until(lambda: (1, prompt.ref) in db.rows)
        text = _text(db, prompt)
        assert text.startswith(b'{"messages":[')
        assert list(json.loads(text)) == ["messages", "template_values"]


async def test_numbers_json_does_not_know_are_stored_as_text(db):
    nan, infinity = float("nan"), float("inf")
    given = [{"role": "user", "content": "[NaN]", "n": [nan, infinity, -infinity, 0.5, {"NaN": nan}]}]
    prompt = _prompt(messages=given, template_values={"most": infinity})
    await writer.store(prompt, outcome="allowed")
    await _until(lambda: (1, prompt.ref) in db.rows)
    assert json.loads(_text(db, prompt), parse_constant=pytest.fail) == {
        "messages": [{"role": "user", "content": "[NaN]", "n": ["NaN", "Infinity", "-Infinity", 0.5, {"NaN": "NaN"}]}],
        "template_values": {"most": "Infinity"},
    }
    # Only the store's own copy: the provider is sent these.
    assert given[0]["n"][0] is nan
    assert given[0]["n"][1:4] == [infinity, -infinity, 0.5]
    assert given[0]["n"][4]["NaN"] is nan


async def test_a_prompt_with_such_a_number_left_in_it_is_counted(db, caplog):
    prompt = _prompt(messages=[{"role": "user", "content": SECRET, "n": {float("nan"): 1}}])
    await writer.store(prompt, outcome="allowed")
    await _until(lambda: db.not_stored == {1: 1})
    assert db.rows == {} and SECRET not in caplog.text
