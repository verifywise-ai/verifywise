"""The lookup cache: when a cached row is served, and when it is not.

Self-contained: Redis is an in-memory fake, the database a FakeSession.
"""

import ast
import asyncio
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "src"))

from config import settings  # noqa: E402
from services import lookup_cache, proxy_service  # noqa: E402
from conftest import FakeResult, FakeSession, make_get_db  # noqa: E402

SRC = Path(__file__).resolve().parents[2] / "src"


class FakeRedis:
    """get/incr on one counter; counts reads and can be made to fail or wait."""

    def __init__(self):
        self.value = None
        self.reads = 0
        self.fail = False
        self.gate: asyncio.Event | None = None  # a read waits here when set
        self.incr_attempts = 0
        self.failing_incrs = 0                  # this many incr calls fail first

    async def get(self, key):
        assert key == lookup_cache.VERSION_KEY
        self.reads += 1
        value = self.value  # what a real GET sent now would return
        if self.gate is not None:
            await self.gate.wait()
        if self.fail:
            raise ConnectionError("redis down")
        return value

    async def incr(self, key):
        self.incr_attempts += 1
        if self.fail or self.incr_attempts <= self.failing_incrs:
            raise ConnectionError("redis down")
        self.value = str(int(self.value or 0) + 1)
        return int(self.value)


@pytest.fixture
def redis(monkeypatch):
    """The cache switched on, against a fake Redis."""
    fake = FakeRedis()

    async def get_redis():
        return fake

    monkeypatch.setattr(lookup_cache, "get_redis", get_redis)
    monkeypatch.setattr(settings, "lookup_cache_ttl_seconds", 30.0)
    return fake


def _loader(value="row"):
    calls = []

    async def load():
        calls.append(1)
        return value

    return load, calls


# ─── fetch ───────────────────────────────────────────────────────────────────

async def test_a_row_is_loaded_once_and_then_served_from_the_cache(redis):
    load, calls = _loader()
    assert await lookup_cache.fetch("ns", "k", load) == "row"
    assert await lookup_cache.fetch("ns", "k", load) == "row"
    assert len(calls) == 1


async def test_keys_and_namespaces_do_not_share_entries(redis):
    load_a, calls_a = _loader("a")
    load_b, calls_b = _loader("b")
    assert await lookup_cache.fetch("ns", 1, load_a) == "a"
    assert await lookup_cache.fetch("ns", 2, load_b) == "b"
    assert await lookup_cache.fetch("other", 1, load_b) == "b"
    assert (len(calls_a), len(calls_b)) == (1, 2)


async def test_invalidate_makes_the_next_request_reload(redis):
    load, calls = _loader()
    await lookup_cache.fetch("ns", "k", load)
    await lookup_cache.invalidate()
    await lookup_cache.fetch("ns", "k", load)
    assert len(calls) == 2
    assert redis.value == "1"


async def test_a_version_raised_by_another_process_makes_this_one_reload(redis):
    """Another worker's invalidate() only moves the counter in Redis."""
    load, calls = _loader()
    await lookup_cache.fetch("ns", "k", load)
    redis.value = "7"
    await lookup_cache.fetch("ns", "k", load)
    assert len(calls) == 2
    await lookup_cache.fetch("ns", "k", load)
    assert len(calls) == 2


async def test_an_entry_older_than_the_ttl_is_reloaded(redis, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(lookup_cache.time, "monotonic", lambda: now[0])
    load, calls = _loader()
    await lookup_cache.fetch("ns", "k", load)
    now[0] += 29.9
    await lookup_cache.fetch("ns", "k", load)
    assert len(calls) == 1
    now[0] += 0.2
    await lookup_cache.fetch("ns", "k", load)
    assert len(calls) == 2


async def test_without_redis_every_request_reads_the_database(redis):
    load, calls = _loader()
    await lookup_cache.fetch("ns", "k", load)
    redis.fail = True
    await lookup_cache.fetch("ns", "k", load)
    await lookup_cache.fetch("ns", "k", load)
    assert len(calls) == 3


async def test_a_request_waits_for_an_unreachable_redis_once(redis, monkeypatch):
    """A failed read can cost the full timeout, so a request's other lookups
    must not repeat it, whatever the wait before Redis is tried again."""
    monkeypatch.setattr(lookup_cache, "VERSION_READ_RETRY_SECONDS", 0)
    redis.fail = True
    load, calls = _loader()
    lookup_cache.begin_request()
    for key in ("virtual key", "guardrails", "endpoint"):
        await lookup_cache.fetch("ns", key, load)
    assert redis.reads == 1
    assert len(calls) == 3

    lookup_cache.begin_request()  # the next request tries Redis again
    await lookup_cache.fetch("ns", "virtual key", load)
    assert redis.reads == 2


async def test_a_redis_that_does_not_answer_delays_one_request_not_every_one(redis, monkeypatch):
    monkeypatch.setattr(lookup_cache, "VERSION_READ_TIMEOUT_SECONDS", 0.01)
    redis.gate = asyncio.Event()  # never set: the read hangs
    load, calls = _loader()
    await asyncio.wait_for(lookup_cache.fetch("ns", "k", load), timeout=1)
    await asyncio.wait_for(lookup_cache.fetch("ns", "k", load), timeout=1)
    assert redis.reads == 1      # the second request did not try Redis
    assert len(calls) == 2       # both read the database

    redis.gate = None
    monkeypatch.setattr(lookup_cache, "_read_again_at", 0.0)  # the wait is over
    await lookup_cache.fetch("ns", "k", load)
    await lookup_cache.fetch("ns", "k", load)
    assert len(calls) == 3       # cached again


async def test_a_ttl_of_zero_turns_the_cache_off_and_leaves_redis_alone(redis, monkeypatch):
    monkeypatch.setattr(settings, "lookup_cache_ttl_seconds", 0)
    load, calls = _loader()
    await lookup_cache.fetch("ns", "k", load)
    await lookup_cache.fetch("ns", "k", load)
    await lookup_cache.invalidate()
    assert len(calls) == 2
    assert redis.reads == 0 and redis.value is None


async def test_a_failed_load_caches_nothing(redis):
    attempts = []

    async def load():
        attempts.append(1)
        if len(attempts) == 1:
            raise ValueError("not found")
        return "row"

    with pytest.raises(ValueError):
        await lookup_cache.fetch("ns", "k", load)
    assert await lookup_cache.fetch("ns", "k", load) == "row"
    assert len(attempts) == 2


async def test_a_value_that_is_not_cacheable_is_loaded_every_time(redis):
    load, calls = _loader()
    for _ in range(2):
        await lookup_cache.fetch("ns", "k", load, cacheable=lambda _value: False)
    assert len(calls) == 2


async def test_a_change_during_a_load_is_not_hidden_by_that_load(redis):
    """The row is read, then changed and invalidated before it is stored:
    the stale row must not be served afterwards."""
    async def load_then_change():
        await lookup_cache.invalidate()  # the change lands while this load runs
        return "old row"

    await lookup_cache.fetch("ns", "k", load_then_change)
    load, calls = _loader("new row")
    assert await lookup_cache.fetch("ns", "k", load) == "new row"
    assert len(calls) == 1


async def test_the_oldest_entries_go_when_the_cache_is_full(redis, monkeypatch):
    monkeypatch.setattr(lookup_cache, "MAX_ENTRIES", 2)
    for key in ("a", "b", "c"):
        await lookup_cache.fetch("ns", key, _loader(key)[0])
    load, calls = _loader("a")
    await lookup_cache.fetch("ns", "c", load)
    assert len(calls) == 0
    await lookup_cache.fetch("ns", "a", load)
    assert len(calls) == 1


# ─── one version read per request, shared by concurrent requests ─────────────

async def test_a_request_reads_the_version_once_for_all_its_lookups(redis):
    lookup_cache.begin_request()
    for key in ("a", "b", "c"):
        await lookup_cache.fetch("ns", key, _loader()[0])
    assert redis.reads == 1


async def test_requests_arriving_together_share_one_read(redis):
    await asyncio.gather(*(lookup_cache.fetch("ns", i, _loader()[0]) for i in range(50)))
    assert redis.reads == 1


async def test_a_request_never_gets_a_version_read_before_it_asked(redis):
    """A request that arrives while a read is in progress waits for the next
    read: the one in progress may have been answered before a change."""
    redis.gate = asyncio.Event()
    first = asyncio.ensure_future(lookup_cache._version())
    await asyncio.sleep(0.01)          # the first read is now waiting in Redis
    assert redis.reads == 1

    redis.value = "5"                  # a change lands
    second = asyncio.ensure_future(lookup_cache._version())
    await asyncio.sleep(0.01)
    assert redis.reads == 1            # the second caller did not start a parallel read

    redis.gate.set()
    assert await first == 0
    assert await second == 5
    assert redis.reads == 2


async def test_a_cancelled_request_does_not_cancel_the_read_others_share(redis):
    redis.gate = asyncio.Event()
    doomed = asyncio.ensure_future(lookup_cache._version())
    other = asyncio.ensure_future(lookup_cache._version())
    await asyncio.sleep(0.01)
    doomed.cancel()
    redis.gate.set()
    assert await other == 0
    with pytest.raises(asyncio.CancelledError):
        await doomed


# ─── invalidate ──────────────────────────────────────────────────────────────

async def test_invalidate_without_redis_still_clears_this_process(redis):
    load, calls = _loader()
    await lookup_cache.fetch("ns", "k", load)
    redis.fail = True
    await lookup_cache.invalidate()   # logs, does not raise
    redis.fail = False
    await lookup_cache.fetch("ns", "k", load)
    assert len(calls) == 2


async def test_invalidate_tries_again_when_redis_fails_once(redis, monkeypatch):
    monkeypatch.setattr(lookup_cache, "INVALIDATE_RETRY_SECONDS", 0)
    redis.failing_incrs = 2
    await lookup_cache.invalidate()
    assert redis.value == "1" and redis.incr_attempts == 3


async def test_invalidate_gives_up_after_three_tries_and_logs_an_error(redis, monkeypatch, caplog):
    monkeypatch.setattr(lookup_cache, "INVALIDATE_RETRY_SECONDS", 0)
    redis.fail = True
    with caplog.at_level("ERROR", logger="uvicorn"):
        await lookup_cache.invalidate()
    assert redis.incr_attempts == lookup_cache.INVALIDATE_ATTEMPTS
    assert "Could not raise the lookup cache version" in caplog.text


async def test_a_cancelled_request_still_raises_the_version(redis, monkeypatch):
    """The write is committed by then; other processes must hear of it."""
    in_incr, release = asyncio.Event(), asyncio.Event()
    incr = redis.incr

    async def slow_incr(key):
        in_incr.set()
        await release.wait()
        return await incr(key)

    monkeypatch.setattr(redis, "incr", slow_incr)

    @lookup_cache.invalidates
    async def write():
        return "saved"

    request = asyncio.create_task(write())
    await in_incr.wait()
    request.cancel()
    with pytest.raises(asyncio.CancelledError):
        await request
    release.set()
    await asyncio.gather(*lookup_cache._invalidations)
    assert redis.value == "1"


async def test_a_decorated_write_invalidates_when_it_returns_and_when_it_raises(redis):
    @lookup_cache.invalidates
    async def write(fail):
        if fail:
            raise RuntimeError("after the commit")
        return "saved"

    assert await write(False) == "saved"
    assert redis.value == "1"
    with pytest.raises(RuntimeError):
        await write(True)
    assert redis.value == "2"
    assert write.__name__ == "write"


# ─── the request-path lookups ────────────────────────────────────────────────

def _key_row(**overrides):
    row = {
        "id": 3, "organization_id": 1, "name": "k", "allowed_endpoint_ids": [],
        "allowed_models": [], "blocked_models": [], "allowed_providers": [], "blocked_providers": [],
        "max_budget_usd": None, "current_spend_usd": 0, "rate_limit_rpm": None,
        "is_active": True, "revoked_at": None, "expires_at": None,
    }
    return {**row, **overrides}


def _db(monkeypatch, *rows):
    session = FakeSession([FakeResult(row=row) for row in rows])
    monkeypatch.setattr(proxy_service, "get_db", make_get_db(session))
    return session


async def test_a_virtual_key_is_read_once(redis, monkeypatch):
    session = _db(monkeypatch, _key_row())
    first = await proxy_service.authenticate_virtual_key("sk-vw-abc")
    second = await proxy_service.authenticate_virtual_key("sk-vw-abc")
    assert first == second and len(session.queries) == 1
    first["name"] = "changed by a caller"      # callers get their own dict
    assert (await proxy_service.authenticate_virtual_key("sk-vw-abc"))["name"] == "k"


async def test_a_revoked_key_is_refused_on_the_next_request(redis, monkeypatch):
    session = _db(monkeypatch, _key_row(), _key_row(revoked_at=datetime.now(timezone.utc)))
    await proxy_service.authenticate_virtual_key("sk-vw-abc")
    await lookup_cache.invalidate()            # what revoke_virtual_key does after its commit
    with pytest.raises(ValueError, match="revoked"):
        await proxy_service.authenticate_virtual_key("sk-vw-abc")
    assert len(session.queries) == 2


async def test_a_key_with_a_budget_is_read_every_time(redis, monkeypatch):
    """Its spend decides whether it may be used, and changes with each call."""
    session = _db(
        monkeypatch,
        _key_row(max_budget_usd=10, current_spend_usd=9),
        _key_row(max_budget_usd=10, current_spend_usd=10),
    )
    await proxy_service.authenticate_virtual_key("sk-vw-abc")
    with pytest.raises(ValueError, match="budget exhausted"):
        await proxy_service.authenticate_virtual_key("sk-vw-abc")
    assert len(session.queries) == 2


async def test_a_cached_key_still_expires_on_time(redis, monkeypatch):
    expires_at = datetime.now(timezone.utc) + timedelta(hours=1)
    _db(monkeypatch, _key_row(expires_at=expires_at))
    await proxy_service.authenticate_virtual_key("sk-vw-abc")

    class TwoHoursLater(datetime):
        @classmethod
        def now(cls, tz=None):
            return expires_at + timedelta(hours=1)

    monkeypatch.setattr(proxy_service, "datetime", TwoHoursLater)
    with pytest.raises(ValueError, match="expired"):
        await proxy_service.authenticate_virtual_key("sk-vw-abc")


async def test_an_unknown_key_is_looked_up_every_time(redis, monkeypatch):
    session = _db(monkeypatch, None, None)
    for _ in range(2):
        with pytest.raises(ValueError, match="not found"):
            await proxy_service.authenticate_virtual_key("sk-vw-nope")
    assert len(session.queries) == 2


def _endpoint_row(**overrides):
    row = {
        "id": 8, "slug": "chat", "display_name": "Chat", "provider": "openai", "model": "gpt-4o",
        "max_tokens": None, "temperature": None, "system_prompt": None, "rate_limit_rpm": None,
        "prompt_id": None, "prompt_label": None, "fallback_endpoint_id": None, "is_active": True,
        "cache_enabled": False, "cache_ttl_seconds": 3600,
        "encrypted_key": "enc", "api_base": None, "key_is_active": True,
    }
    return {**row, **overrides}


async def test_an_endpoint_is_read_once_and_its_key_is_never_cached_decrypted(redis, monkeypatch):
    session = _db(monkeypatch, _endpoint_row())
    monkeypatch.setattr(proxy_service, "decrypt_api_key", lambda value: f"plain:{value}")
    first = await proxy_service.resolve_endpoint_for_key(1, "chat", [])
    second = await proxy_service.resolve_endpoint_for_key(1, "chat", [])
    assert first["decrypted_key"] == second["decrypted_key"] == "plain:enc"
    assert len(session.queries) == 1
    cached = [value for value, _version, _at in lookup_cache._entries.values()]
    assert cached and all("decrypted_key" not in row for row in cached)


async def test_a_cached_endpoint_is_still_checked_against_each_keys_allow_list(redis, monkeypatch):
    _db(monkeypatch, _endpoint_row())
    monkeypatch.setattr(proxy_service, "decrypt_api_key", lambda value: value)
    await proxy_service.resolve_endpoint_for_key(1, "chat", [8])
    with pytest.raises(ValueError, match="does not have access"):
        await proxy_service.resolve_endpoint_for_key(1, "chat", [9])


async def test_the_same_slug_in_two_organizations_is_two_entries(redis, monkeypatch):
    session = _db(monkeypatch, _endpoint_row(id=8), _endpoint_row(id=80))
    monkeypatch.setattr(proxy_service, "decrypt_api_key", lambda value: value)
    assert (await proxy_service.resolve_endpoint_for_key(1, "chat", []))["id"] == 8
    assert (await proxy_service.resolve_endpoint_for_key(2, "chat", []))["id"] == 80
    assert [params["org_id"] for _sql, params in session.queries] == [1, 2]


async def test_guardrail_config_is_read_once_per_organization(redis, monkeypatch):
    session = FakeSession([
        FakeResult(rows=[{"id": 1, "guardrail_type": "pii", "name": "r", "config": {}, "scope": "input",
                          "action": "mask", "is_active": True}]),
        FakeResult(row={"log_request_body": True}),
    ])
    monkeypatch.setattr(proxy_service, "get_db", make_get_db(session))
    rules, org_settings = await proxy_service.get_guardrail_config(1)
    again = await proxy_service.get_guardrail_config(1)
    assert again == (rules, org_settings) and rules[0]["id"] == 1 and org_settings["log_request_body"]
    assert len(session.queries) == 2      # the two statements of one load


# ─── every write to a cached table invalidates ───────────────────────────────

CACHED_TABLE_WRITE = re.compile(
    r"(UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+(?:\"?verifywise\"?\.)?\"?"
    r"ai_gateway_(virtual_keys|endpoints|api_keys|guardrails|guardrail_settings|spend_limits)\b",
    re.IGNORECASE,
)

# Writes that change nothing the cache holds: spend counters. A key with a
# budget is never cached, and the cached copy of a key without one is not
# used for its spend. And the number of original prompts that were not stored,
# which get_guardrail_config does not read.
NOT_CACHED = {
    ("routers/virtual_keys.py", "reset_all_virtual_key_budgets"),
    ("services/proxy_service.py", "log_spend"),
    ("services/raw_prompt_writer.py", "_save_count"),
    ("services/spend_writer.py", "_write_together"),
}


def _modules():
    for path in sorted(SRC.rglob("*.py")):
        if "migrations" not in path.parts:
            source = path.read_text()
            yield str(path.relative_to(SRC)), source, ast.parse(source)


def _writers_of_cached_tables():
    """(file, function, decorated) for every function that writes a cached
    table: with the SQL in its body, or through a module-level statement it
    names (in its own module or imported)."""
    modules = list(_modules())
    statements = set()      # names of module-level SQL that writes a cached table
    for _path, source, tree in modules:
        for node in tree.body:
            if isinstance(node, (ast.Assign, ast.AnnAssign)):
                if CACHED_TABLE_WRITE.search(ast.get_source_segment(source, node) or ""):
                    targets = node.targets if isinstance(node, ast.Assign) else [node.target]
                    statements.update(t.id for t in targets if isinstance(t, ast.Name))

    found = []
    for path, source, tree in modules:
        if not CACHED_TABLE_WRITE.search(source) and not any(name in source for name in statements):
            continue
        for node in ast.walk(tree):
            if not isinstance(node, (ast.AsyncFunctionDef, ast.FunctionDef)):
                continue
            names = {n.id for n in ast.walk(node) if isinstance(n, ast.Name)}
            names |= {n.attr for n in ast.walk(node) if isinstance(n, ast.Attribute)}
            writes = CACHED_TABLE_WRITE.search(ast.get_source_segment(source, node) or "") or names & statements
            if writes:
                decorated = any(
                    ast.unparse(d) in ("lookup_cache.invalidates", "invalidates") for d in node.decorator_list
                )
                found.append((path, node.name, decorated))
    return found


def test_every_function_that_writes_a_cached_table_invalidates_the_cache():
    """A new write to one of these tables must invalidate, or a revoked key,
    a deactivated endpoint or a changed guardrail stays in force until the
    TTL. Decorate the function with @lookup_cache.invalidates.

    The scan reads literal SQL: a statement whose table name is built at run
    time is not seen, so keep these table names written out."""
    writers = _writers_of_cached_tables()
    names = {(path, name) for path, name, _decorated in writers}
    # The scan still sees what it must: literal SQL, and statements kept in
    # module-level constants (the guardrail settings save, the spend updates).
    assert ("crud/virtual_keys.py", "revoke_virtual_key") in names
    assert ("crud/guardrails.py", "upsert_guardrail_settings_with_previous") in names
    assert ("services/spend_writer.py", "_write_together") in names
    assert ("routers/spend_limits.py", "_create") in names
    assert len(writers) >= 17, writers

    missing = [
        (path, name) for path, name, decorated in writers
        if not decorated and (path, name) not in NOT_CACHED
    ]
    assert missing == []


async def test_the_cached_guardrail_settings_leave_out_the_prompts_not_stored(monkeypatch):
    """Why raw_prompt_writer._save_count is in NOT_CACHED."""
    session = FakeSession()
    monkeypatch.setattr(proxy_service, "get_db", make_get_db(session))
    await proxy_service.get_guardrail_config(1)
    (query,) = [sql for sql, _params in session.queries if "ai_gateway_guardrail_settings" in sql]
    assert "store_raw_prompts" in query  # the columns are named one by one
    assert "*" not in query
    assert "raw_prompts_not_stored" not in query  # nor raw_prompts_not_stored_at


def test_the_scan_sees_lowercase_and_schema_qualified_statements():
    for sql in (
        "update ai_gateway_endpoints set is_active = false",
        'DELETE FROM verifywise.ai_gateway_virtual_keys WHERE id = 1',
        'INSERT INTO "verifywise"."ai_gateway_guardrails" (name) VALUES (1)',
    ):
        assert CACHED_TABLE_WRITE.search(sql), sql
    assert not CACHED_TABLE_WRITE.search("SELECT * FROM ai_gateway_endpoints")
    assert not CACHED_TABLE_WRITE.search("UPDATE ai_gateway_endpoints_archive SET x = 1")
    # Usage counters are not cached: only the limits are.
    assert not CACHED_TABLE_WRITE.search("UPDATE ai_gateway_spend_limit_usage SET tokens = 1")
