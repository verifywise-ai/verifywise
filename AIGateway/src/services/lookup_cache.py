"""
In-process cache for the configuration every /v1 request reads: the virtual
key, the endpoint and the organization's guardrail rules.

An entry is served only while two things hold:

1. The configuration version in Redis is the one the entry was loaded under.
   Every write to the cached tables through the gateway calls invalidate(),
   which raises the version, so a change (a revoked key, a deactivated
   endpoint, an edited guardrail) reaches every worker and replica on its
   next request.
2. The entry is younger than LOOKUP_CACHE_TTL_SECONDS. That bounds the life
   of a row changed without invalidate(): directly in the database, or when
   the version could not be raised because the process that saved the
   change could not reach Redis (it tries three times, then logs an error).

The version is read before the row is loaded, so a change that lands while a
row loads leaves that entry on the old version and it is discarded. When the
version cannot be read the cache is skipped and the database is queried, as
it was before the cache existed.

One version covers all organizations: configuration changes are rare, and a
single counter means a request needs one Redis read whatever it looks up.
Requests that arrive together share that read (see _shared_read), so a burst
costs one Redis connection, not one for each request.
"""

import asyncio
import functools
import logging
import time
from collections import OrderedDict
from contextvars import ContextVar
from typing import Any, Awaitable, Callable, Hashable, Optional

from config import settings
from utils.redis import get_redis, log_fail_open

logger = logging.getLogger("uvicorn")

VERSION_KEY = "gw:config:version"
MAX_ENTRIES = 10_000
INVALIDATE_ATTEMPTS = 3
INVALIDATE_RETRY_SECONDS = 0.1
# A request waits this long for the version, then reads the database. After a
# failed read Redis is left alone for a while, so a Redis that accepts
# connections but does not answer delays one request, not every one.
VERSION_READ_TIMEOUT_SECONDS = 0.5
VERSION_READ_RETRY_SECONDS = 10.0

# (namespace, key) -> (value, version, loaded_at); oldest first.
_entries: "OrderedDict[tuple[str, Hashable], tuple[Any, int, float]]" = OrderedDict()

# The version read for the request in progress, so its lookups share one read.
# A read that failed is kept too (None): the request's other lookups go to the
# database without each waiting for Redis to time out again.
_request_version: ContextVar[Optional[list]] = ContextVar("lookup_cache_request_version", default=None)


def begin_request() -> None:
    """Start a request: its lookups read the version once and share it."""
    _request_version.set([])


async def _version() -> Optional[int]:
    """The configuration version, or None when it cannot be read."""
    memo = _request_version.get()
    if memo:
        return memo[0]
    version = await _shared_read()
    if memo is not None:
        memo.append(version)
    return version


_read_again_at = 0.0


async def _read_from_redis() -> Optional[int]:
    global _read_again_at
    if time.monotonic() < _read_again_at:
        return None
    try:
        redis = await get_redis()
        raw = await asyncio.wait_for(redis.get(VERSION_KEY), VERSION_READ_TIMEOUT_SECONDS)
        return int(raw) if raw is not None else 0
    except Exception as e:
        _read_again_at = time.monotonic() + VERSION_READ_RETRY_SECONDS
        log_fail_open(logger, "Lookup cache version read", e if str(e) else TimeoutError("timed out"))
        return None


class _Reads:
    """The version reads of one event loop: at most one in progress, and one
    future for everyone waiting for the next."""

    def __init__(self, loop: asyncio.AbstractEventLoop):
        self.loop = loop
        self.lock = asyncio.Lock()
        self.waiting: Optional[asyncio.Future] = None
        self.tasks: set[asyncio.Task] = set()


_reads: Optional[_Reads] = None


async def _shared_read() -> Optional[int]:
    """Read the version once for every caller waiting at this moment.

    A caller never gets a value read before it asked: it joins the read that
    has not started yet, which begins when the one in progress ends. So the
    answer is as fresh as a read of its own, and concurrent requests cost one
    Redis round trip between them.
    """
    global _reads
    loop = asyncio.get_running_loop()
    if _reads is None or _reads.loop is not loop:
        _reads = _Reads(loop)
    reads = _reads
    if reads.waiting is None:
        reads.waiting = loop.create_future()
        task = loop.create_task(_read_for_waiters(reads))
        reads.tasks.add(task)
        task.add_done_callback(reads.tasks.discard)
    # Shielded: a cancelled request must not cancel the read the others share.
    return await asyncio.shield(reads.waiting)


async def _read_for_waiters(reads: _Reads) -> None:
    async with reads.lock:
        # Taken once the previous read is over: whoever asked up to now is
        # answered by the read that starts here.
        waiting, reads.waiting = reads.waiting, None
        version = await _read_from_redis()
        if waiting is not None and not waiting.done():
            waiting.set_result(version)


async def fetch(
    namespace: str,
    key: Hashable,
    load: Callable[[], Awaitable[Any]],
    cacheable: Callable[[Any], bool] = lambda _value: True,
) -> Any:
    """The cached value for (namespace, key), loading it when there is none.

    `load` raising (row not found, inactive) caches nothing. `cacheable`
    keeps a loaded value out of the cache. The value is shared between
    requests: callers must not change it.
    """
    ttl = settings.lookup_cache_ttl_seconds
    if ttl <= 0:
        return await load()
    version = await _version()
    if version is None:
        return await load()

    cache_key = (namespace, key)
    entry = _entries.get(cache_key)
    if entry is not None:
        value, entry_version, loaded_at = entry
        if entry_version == version and time.monotonic() - loaded_at < ttl:
            _entries.move_to_end(cache_key)
            return value
        del _entries[cache_key]

    value = await load()
    if cacheable(value):
        _entries[cache_key] = (value, version, time.monotonic())
        while len(_entries) > MAX_ENTRIES:
            _entries.popitem(last=False)
    return value


async def invalidate() -> None:
    """Drop every cached row here and, through the version, in every other
    worker and replica. Call it after a committed write to a cached table."""
    _entries.clear()
    memo = _request_version.get()
    if memo:
        memo.clear()
    if settings.lookup_cache_ttl_seconds <= 0:
        return
    error: Optional[Exception] = None
    for attempt in range(INVALIDATE_ATTEMPTS):
        if attempt:
            await asyncio.sleep(INVALIDATE_RETRY_SECONDS)
        try:
            redis = await get_redis()
            await redis.incr(VERSION_KEY)
            return
        except Exception as e:
            error = e
    # A process that cannot reach Redis either reads the database on every
    # request, so this matters only for one that can while this one cannot.
    logger.error(
        "Could not raise the lookup cache version: other gateway processes may serve "
        f"the previous configuration for up to {settings.lookup_cache_ttl_seconds:g}s ({error})"
    )


_invalidations: set[asyncio.Task] = set()


def invalidates(write: Callable[..., Awaitable[Any]]) -> Callable[..., Awaitable[Any]]:
    """Decorator for a function that writes a cached table: invalidate() runs
    when it returns or raises, since it may have committed before raising.
    It runs to the end even if the request is cancelled meanwhile (the client
    went away): the change is committed, the other processes must hear of it."""

    @functools.wraps(write)
    async def wrapper(*args: Any, **kwargs: Any) -> Any:
        try:
            return await write(*args, **kwargs)
        finally:
            task = asyncio.ensure_future(invalidate())
            _invalidations.add(task)
            task.add_done_callback(_invalidations.discard)
            await asyncio.shield(task)

    return wrapper


def clear() -> None:
    """Drop this process's entries and shared reads (tests)."""
    global _reads, _read_again_at
    _entries.clear()
    _reads = None
    _read_again_at = 0.0
