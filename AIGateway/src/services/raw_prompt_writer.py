"""
Writes original prompts, encrypted, to the restricted store in the background.

capture() notes a request before the guardrails see it; store() hands it over
once their outcome is known. A thread compresses and encrypts it, and one task
per organization writes what that organization has waiting. An organization
whose writes fail or hang therefore holds up only itself.

What waits is limited by its size, from the call of store() on. Without room a
call waits for its own prompt, for at most FULL_WAIT_SECONDS. A prompt that is
over the limit by itself, its files left out, is given up. A write that
fails is repeated for RETRY_SECONDS, unless waiting cannot help. A prompt that
is given up is counted, and the count is added to the organization's settings
once the database answers. No call is refused because of its prompt.

A killed process loses what was waiting without counting it. When the outcome
of a commit is unknown, a prompt is written again (its reference has one row),
and a count is added again: too high a warning is better than none.

Log lines hold the organization and the type of an error, never its text: a
database error quotes the values it was given.
"""

import asyncio
import base64
import hashlib
import logging
import re
import sys
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Iterator, Optional
from urllib.parse import unquote_to_bytes
from uuid import UUID, uuid4

from sqlalchemy import text

from database.db import get_db
from services import raw_prompt_crypto
from services.log_redaction import MEDIA_PARTS

logger = logging.getLogger(__name__)

MAX_WAITING_BYTES = 64_000_000
MAX_REQUEST_BYTES = 10_000_000
FULL_WAIT_SECONDS = 5.0
RETRY_SECONDS = 300.0

FIRST_PAUSE = 1.0
LONGEST_PAUSE = 30.0
# From a prompt that is given up to the saving of its count, together with those
# that follow it: a missing key fails every call.
COUNT_SECONDS = 5.0
# The same line about an organization is not logged again for this long.
LOG_SECONDS = 60.0
# Between tries while the gateway is stopping, when there is no time for more.
STOPPING_PAUSE = 0.25
# One transaction, or one saved count, may take this long.
WRITE_SECONDS = 15.0
# Rows of one organization in one transaction, by number and by size.
MAX_BATCH = 50
MAX_BATCH_BYTES = 8_000_000
# Database connections used at once, out of the pool the requests share.
CONNECTIONS = 4
# Prompts compressed at once: each needs several times its size meanwhile.
THREADS = 2
MODEL_CHARS = 255  # the width of the column

INSERT = text("""
    INSERT INTO ai_gateway_raw_prompts (
        organization_id, ref, source, endpoint_id, model, virtual_key_id, user_id,
        agent_run_id, guardrail_outcome, incomplete, key_fingerprint, content, requested_at
    ) VALUES (
        :organization_id, :ref, :source, :endpoint_id, :model, :virtual_key_id, :user_id,
        :agent_run_id, :guardrail_outcome, :incomplete, :key_fingerprint, :content, :requested_at
    )
    ON CONFLICT (organization_id, ref) DO NOTHING
""")

# An organization without a settings row has never had the store on, or is gone.
ADD_NOT_STORED = text("""
    UPDATE ai_gateway_guardrail_settings
    SET raw_prompts_not_stored =
            LEAST(CAST(raw_prompts_not_stored AS BIGINT) + CAST(:number AS BIGINT), 2147483647),
        raw_prompts_not_stored_at =
            GREATEST(raw_prompts_not_stored_at, CAST(:at AS TIMESTAMP WITH TIME ZONE))
    WHERE organization_id = :organization_id
""")

# Classes of SQLSTATE that waiting does not change: the data does not fit,
# a constraint (such as a deleted organization), a limit of PostgreSQL.
_LASTING_SQLSTATES = ("22", "23", "54")


@dataclass(frozen=True)
class RawPrompt:
    """One request as the caller sent it. `messages` and `template_values` are
    the caller's own objects."""

    organization_id: int
    ref: UUID
    source: str
    requested_at: datetime
    messages: list = field(repr=False)
    template_values: Optional[dict] = field(repr=False)
    endpoint_id: Optional[int]
    model: Optional[str]
    virtual_key_id: Optional[int]
    user_id: Optional[int]
    agent_run_id: Optional[str]


class NoRoom(Exception):
    """MAX_WAITING_BYTES was in use for all of FULL_WAIT_SECONDS."""


class TooLarge(Exception):
    """The prompt is over MAX_WAITING_BYTES, also without its files."""


class NotRunning(Exception):
    """The writer was never started, or has stopped."""


def capture(
    guardrail_settings: dict,
    *,
    organization_id: int,
    source: str,
    messages: list,
    template_values: Optional[dict] = None,
    endpoint_id: Optional[int] = None,
    model: Optional[str] = None,
    virtual_key_id: Optional[int] = None,
    user_id: Optional[int] = None,
    agent_run_id: Optional[str] = None,
) -> Optional[RawPrompt]:
    """Note a request ("api" or "app") under a new reference, before anything
    changes it. None when the organization does not keep original prompts;
    `guardrail_settings` are get_guardrail_config's. Copies nothing."""
    if not guardrail_settings.get("store_raw_prompts"):
        return None
    return RawPrompt(
        organization_id=organization_id, ref=uuid4(), source=source, requested_at=datetime.now(timezone.utc),
        messages=messages, template_values=template_values, endpoint_id=endpoint_id, model=model,
        virtual_key_id=virtual_key_id, user_id=user_id, agent_run_id=agent_run_id,
    )


# ─── From a prompt to a row ──────────────────────────────────────────────────

def _own_copy(value: Any) -> tuple[Any, int]:
    """(value in lists and dicts of its own, the memory it takes). The strings
    are shared. The provider library edits the messages it is given in place,
    which would otherwise change what a thread is still encoding."""
    root = [value]
    size = 0
    todo = [root]
    while todo:
        container = todo.pop()
        size += sys.getsizeof(container)
        is_object = isinstance(container, dict)
        for at, item in list(container.items()) if is_object else enumerate(container):
            if is_object:
                size += sys.getsizeof(at)
            if isinstance(item, (dict, list)):
                container[at] = item.copy()
                todo.append(container[at])
            else:
                size += sys.getsizeof(item)
    return root[0], size


_DATA_KEYS = frozenset({"data", "file_data"})
_MEDIA_TYPE_KEYS = ("media_type", "mime_type", "mimeType")
_DATA_URI = re.compile(r"data:([\w.+-]+/[\w.+-]+)?((?:;[^,;]{1,100})*),", re.IGNORECASE)


def _from_base64(value: str) -> Optional[bytes]:
    """The bytes in base64 text, with or without padding, or None."""
    value = "".join(value.split()).translate(str.maketrans("-_", "+/")).rstrip("=")
    try:
        return base64.b64decode(value + "=" * (-len(value) % 4), validate=True)
    except ValueError:
        return None


def _omitted(kind: str, data: bytes) -> dict:
    return {"omitted": {"type": kind, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}}


def _without_file(value: str, key: Any, kind: str) -> Optional[dict]:
    """What replaces a string inside an image, audio or file, or None when it
    is not the file itself: a link, a name or text. The hash and the size are
    those of the file, so that it can be compared with one at hand."""
    uri = _DATA_URI.match(value)
    if uri:
        encoded = value[uri.end():]
        data = _from_base64(encoded) if uri[2].lower().endswith(";base64") else unquote_to_bytes(encoded)
        if data is None:
            data = encoded.encode("utf-8", "surrogatepass")
        return _omitted(uri[1] or kind, data)
    data = _from_base64(value) if key in _DATA_KEYS else None
    return _omitted(kind, data) if data else None


def _possible_files(payload: dict) -> Iterator[tuple[Any, Any, str, str]]:
    """(container, key, string, kind) of every string that can be the data of
    an image, audio or file. Text is not among them, also not text that looks
    like a file. The string may be replaced in its container meanwhile."""
    todo: list[tuple[Any, Optional[str]]] = [(payload, None)]
    while todo:
        container, kind = todo.pop()
        if isinstance(container, dict):
            part_type = container.get("type")
            if part_type == "text":
                kind = None
            elif isinstance(part_type, str) and part_type in MEDIA_PARTS:
                kind = part_type
            named = next((container[k] for k in _MEDIA_TYPE_KEYS if isinstance(container.get(k), str)), None)
            is_file = kind is not None or (named is not None and part_type != "text")
            if named is None and isinstance(container.get("format"), str):  # of an input_audio
                named = container["format"]
            # The answer of an audio model comes back in a message, not a part.
            in_message = isinstance(container.get("role"), str)
            items = list(container.items())
        else:
            named, in_message, is_file = None, False, kind is not None
            items = list(enumerate(container))
        for at, item in items:
            if isinstance(item, (dict, list)):
                todo.append((item, "audio" if in_message and at == "audio" else kind))
            elif is_file and isinstance(item, str) and at != "text":
                if at in _DATA_KEYS or _DATA_URI.match(item):
                    yield container, at, item, named or kind or "file"


def _omit_files(payload: dict) -> tuple[bool, int]:
    """Replace embedded files by their type, size and SHA-256. Returns whether
    there were any, and the memory of what was replaced."""
    found, freed = False, 0
    for container, at, item, kind in _possible_files(payload):
        replacement = _without_file(item, at, kind)
        if replacement:
            container[at] = replacement
            found = True
            freed += sys.getsizeof(item) - _own_copy(replacement)[1]
    return found, freed


def _seal(prompt: RawPrompt, payload: dict, size: int) -> tuple[str, str, bool]:
    """(content, key fingerprint, incomplete). Runs in a thread; `payload` is
    the writer's own copy, and `size` the memory it takes. Files are left out of
    a request over MAX_REQUEST_BYTES, and of one that is over MAX_WAITING_BYTES
    with them. The text is encoded a second time only if it has changed."""
    encoded = raw_prompt_crypto.encode(payload) if size <= MAX_WAITING_BYTES else None
    incomplete = False
    if encoded is None or len(encoded) > MAX_REQUEST_BYTES:
        incomplete, freed = _omit_files(payload)
        if size - freed > MAX_WAITING_BYTES:
            raise TooLarge()
        if incomplete or encoded is None:
            encoded = None  # not two of them at once
            encoded = raw_prompt_crypto.encode(payload)
    content, key_fingerprint = raw_prompt_crypto.seal_encoded(prompt.organization_id, prompt.ref, encoded)
    return content, key_fingerprint, incomplete


def _column_text(value: Any) -> Optional[str]:
    """Text PostgreSQL accepts: no NUL, no half of a character."""
    if value is None:
        return None
    return str(value).replace("\x00", "").encode("utf-8", "replace").decode("utf-8")


def _columns(prompt: RawPrompt, outcome: str) -> dict:
    """The row without its content."""
    model = _column_text(prompt.model)
    return {
        "organization_id": prompt.organization_id,
        "ref": prompt.ref,
        "source": prompt.source,
        "endpoint_id": prompt.endpoint_id,
        "model": model[:MODEL_CHARS] if model else model,
        "virtual_key_id": prompt.virtual_key_id,
        "user_id": prompt.user_id,
        "agent_run_id": _column_text(prompt.agent_run_id),
        "guardrail_outcome": outcome,
        "requested_at": prompt.requested_at,
    }


def _may_pass(error: Exception) -> bool:
    """Whether the same write can succeed later."""
    cause = getattr(error, "orig", None) or error  # SQLAlchemy wraps the driver's error
    sqlstate = getattr(cause, "sqlstate", None) or getattr(cause.__cause__, "sqlstate", None)
    if sqlstate:
        return not sqlstate.startswith(_LASTING_SQLSTATES)
    if isinstance(cause, OSError):
        return True
    # The driver's refusal of a value before it is sent is a ValueError.
    return not any(isinstance(e, (TypeError, ValueError)) for e in (cause, cause.__cause__))


# ─── The writer ──────────────────────────────────────────────────────────────

@dataclass(eq=False)
class _Entry:
    """One prompt on its way to the database."""

    organization_id: int
    held: int = 0  # its part of waiting_bytes
    row: Optional[dict] = field(default=None, repr=False)
    give_up_at: float = 0.0
    done: asyncio.Event = field(default_factory=asyncio.Event)  # written or given up


@dataclass(eq=False)
class _Lane:
    """What one organization has waiting, and the tasks that write its rows and
    save its count."""

    organization_id: int
    rows: deque = field(default_factory=deque)
    batch: int = MAX_BATCH
    not_stored: int = 0
    not_stored_at: Optional[datetime] = None
    writing: Optional[asyncio.Task] = None
    counting: Optional[asyncio.Task] = None


class _Writer:
    def __init__(self) -> None:
        self.waiting_bytes = 0
        self.lanes: dict[int, _Lane] = {}
        self.sealing: set[asyncio.Task] = set()
        self.room = asyncio.Event()
        self.stopping = asyncio.Event()
        self.closed = False
        self.logged: dict[tuple, float] = {}  # (message, organization, error type) -> when
        self.connections = asyncio.Semaphore(CONNECTIONS)
        self.threads = ThreadPoolExecutor(THREADS, thread_name_prefix="raw-prompts")

    # What waits

    def has_room(self, size: int) -> bool:
        # One that is over the limit with its files goes when it is the only one.
        return not self.waiting_bytes or self.waiting_bytes + size <= MAX_WAITING_BYTES

    def hold(self, entry: _Entry, size: int) -> None:
        freed = size < entry.held
        self.waiting_bytes += size - entry.held
        entry.held = size
        if freed:
            self.room.set()

    def finish(self, entry: _Entry) -> None:
        entry.row = None
        self.hold(entry, 0)
        entry.done.set()

    def accept(self, prompt: RawPrompt, outcome: str) -> Optional[_Entry]:
        """Start storing a prompt. Returns it when the call has to wait for it."""
        problem = raw_prompt_crypto.key_problem()
        if problem:
            self.count(prompt.organization_id, raw_prompt_crypto.RawPromptKeyMissing(problem))
            return None
        entry = _Entry(prompt.organization_id)
        columns = _columns(prompt, outcome)
        payload, size = _own_copy({"messages": prompt.messages, "template_values": prompt.template_values})
        if size > MAX_WAITING_BYTES:
            files = sum(sys.getsizeof(item) for _, _, item, _ in _possible_files(payload))
            if size - files > MAX_WAITING_BYTES:
                raise TooLarge()  # store() counts it
        waits = not self.has_room(size)
        if not waits:
            self.hold(entry, size)
        task = asyncio.create_task(self._seal(entry, prompt, payload, columns, size))
        self.sealing.add(task)
        task.add_done_callback(lambda task: self._sealed(task, entry))
        return entry if waits else None

    def _sealed(self, task: asyncio.Task, entry: _Entry) -> None:
        self.sealing.discard(task)
        # Here and not in the task: one cancelled before it began runs nothing.
        if task.cancelled():
            self.finish(entry)
            self.count(entry.organization_id, asyncio.CancelledError())

    async def _seal(self, entry: _Entry, prompt: RawPrompt, payload: dict, columns: dict, size: int) -> None:
        try:
            if not entry.held:
                await self._wait_for_room(size)
                self.hold(entry, size)
            content, key_fingerprint, incomplete = await asyncio.get_running_loop().run_in_executor(
                self.threads, _seal, prompt, payload, size
            )
        except Exception as e:
            self.finish(entry)
            self.count(entry.organization_id, e)
            return
        entry.row = {
            **columns, "content": content, "key_fingerprint": key_fingerprint, "incomplete": incomplete,
        }
        entry.give_up_at = asyncio.get_running_loop().time() + RETRY_SECONDS
        self.hold(entry, sum(sys.getsizeof(value) for value in entry.row.values()))
        lane = self.lane(entry.organization_id)
        lane.rows.append(entry)
        self.work(lane)

    async def _wait_for_room(self, size: int) -> None:
        try:
            async with asyncio.timeout(FULL_WAIT_SECONDS):
                while not self.has_room(size):
                    self.room.clear()
                    await self.room.wait()
        except TimeoutError:
            raise NoRoom() from None

    # What is written

    def lane(self, organization_id: int) -> _Lane:
        return self.lanes.setdefault(organization_id, _Lane(organization_id))

    def work(self, lane: _Lane) -> None:
        """Start the tasks the lane needs and does not have."""
        if self.closed:
            return
        if lane.rows and (lane.writing is None or lane.writing.done()):
            lane.writing = asyncio.create_task(self._write(lane))
        if lane.not_stored and (lane.counting is None or lane.counting.done()):
            lane.counting = asyncio.create_task(self._count(lane))

    def leave(self, lane: _Lane) -> None:
        if not lane.rows and not lane.not_stored:
            self.lanes.pop(lane.organization_id, None)

    def log(self, level: int, message: str, organization_id: int, error: BaseException) -> None:
        """One line for an organization and type of error every LOG_SECONDS."""
        now = asyncio.get_running_loop().time()
        self.logged = {key: at for key, at in self.logged.items() if now - at < LOG_SECONDS}
        key = (message, organization_id, type(error).__name__)
        if key not in self.logged:
            self.logged[key] = now
            logger.log(level, message, organization_id, type(error).__name__)

    def count(self, organization_id: int, error: BaseException) -> None:
        """One prompt of the organization is given up."""
        lane = self.lane(organization_id)
        lane.not_stored += 1
        lane.not_stored_at = datetime.now(timezone.utc)
        if not self.closed:  # what is left at the end is logged as a number
            self.log(
                logging.ERROR, "Original prompts of organization %s were not stored: %s", organization_id, error,
            )
        self.work(lane)

    async def _write(self, lane: _Lane) -> None:
        pause = FIRST_PAUSE
        while lane.rows:
            if await self._write_rows(lane):
                pause = FIRST_PAUSE
            else:
                await self._pause(pause)
                pause = min(pause * 2, LONGEST_PAUSE)
        # No await since the check, so nothing was added in between.
        self.leave(lane)

    async def _count(self, lane: _Lane) -> None:
        pause, after_failure = COUNT_SECONDS, FIRST_PAUSE
        while lane.not_stored:
            await self._pause(pause)
            if await self._save_count(lane):
                pause, after_failure = COUNT_SECONDS, FIRST_PAUSE
            else:
                pause, after_failure = after_failure, min(after_failure * 2, LONGEST_PAUSE)
        self.leave(lane)

    async def _pause(self, seconds: float) -> None:
        if self.stopping.is_set():
            await asyncio.sleep(min(seconds, STOPPING_PAUSE))
            return
        try:
            async with asyncio.timeout(seconds):
                await self.stopping.wait()
        except TimeoutError:
            pass

    async def _write_rows(self, lane: _Lane) -> bool:
        """Write the first rows of the lane. False when it should pause first.
        They stay in the lane until they are stored or given up."""
        batch: list[_Entry] = []
        size = 0
        for entry in lane.rows:
            size += entry.held
            if batch and (len(batch) >= lane.batch or size > MAX_BATCH_BYTES):
                break
            batch.append(entry)
        if not batch:
            return True
        try:
            await self._commit(INSERT, [entry.row for entry in batch])
        except Exception as e:
            return self._failed(lane, batch, e)
        for entry in batch:
            lane.rows.popleft()
            self.finish(entry)
        lane.batch = min(lane.batch * 2, MAX_BATCH)
        return True

    def _failed(self, lane: _Lane, batch: list[_Entry], error: Exception) -> bool:
        lane.batch = 1  # one row must not cost the others theirs
        if not _may_pass(error):
            if len(batch) == 1:
                lane.rows.popleft()
                self.finish(batch[0])
                self.count(lane.organization_id, error)
            return True
        self._log_try("Could not write original prompts of organization %s, trying again: %s", lane, error)
        # The next try takes another row, in case only this one fails.
        lane.rows.rotate(-len(batch))
        now = asyncio.get_running_loop().time()
        for entry in [entry for entry in lane.rows if entry.give_up_at <= now]:
            lane.rows.remove(entry)
            self.finish(entry)
            self.count(lane.organization_id, error)
        return False

    def _log_try(self, message: str, lane: _Lane, error: Exception) -> None:
        # While stopping the tries are close together, and the end has its own line.
        if not self.stopping.is_set():
            self.log(logging.WARNING, message, lane.organization_id, error)

    async def _save_count(self, lane: _Lane) -> bool:
        number = lane.not_stored
        if not number:
            return True
        try:
            await self._commit(ADD_NOT_STORED, {
                "organization_id": lane.organization_id, "number": number, "at": lane.not_stored_at,
            })
        except Exception as e:
            self._log_try(
                "Could not save how many original prompts of organization %s were not stored: %s", lane, e,
            )
            return False
        lane.not_stored -= number
        return True

    async def _commit(self, statement, params) -> None:
        async with self.connections, asyncio.timeout(WRITE_SECONDS), get_db() as db:
            await db.execute(statement, params)
            await db.commit()

    # The end

    async def stop(self, timeout: float) -> bool:
        loop = asyncio.get_running_loop()
        end = loop.time() + timeout
        self.stopping.set()
        # The last part of the time is for counting what is left.
        while tasks := self._tasks():
            left = end - timeout / 3 - loop.time()
            if left <= 0:
                break
            await asyncio.wait(tasks, timeout=left)
        self.closed = True
        if tasks:
            for task in tasks:
                task.cancel()
            await asyncio.wait(tasks, timeout=max(0.1, end - loop.time()) / 2)
        self.threads.shutdown(wait=False, cancel_futures=True)
        if not self.lanes:
            return True
        await self._count_the_rest(end)
        return False

    def _tasks(self) -> set[asyncio.Task]:
        ours = {task for lane in self.lanes.values() for task in (lane.writing, lane.counting)}
        return self.sealing | {task for task in ours if task and not task.done()}

    async def _count_the_rest(self, end: float) -> None:
        lanes = list(self.lanes.values())
        for lane in lanes:
            if lane.rows:
                lane.not_stored += len(lane.rows)
                lane.not_stored_at = datetime.now(timezone.utc)
            while lane.rows:
                self.finish(lane.rows.popleft())
        for lane in lanes:
            logger.error(
                "The gateway stopped before %d original prompts of organization %s were stored",
                lane.not_stored, lane.organization_id,
            )
        # A task that did not end in time may still hold a connection.
        self.connections = asyncio.Semaphore(CONNECTIONS)
        saving = [asyncio.create_task(self._save_last_count(lane)) for lane in lanes]
        await asyncio.wait(saving, timeout=max(0, end - asyncio.get_running_loop().time()))
        for task in saving:
            task.cancel()

    async def _save_last_count(self, lane: _Lane) -> None:
        while not await self._save_count(lane):
            await asyncio.sleep(STOPPING_PAUSE)


_writer: Optional[_Writer] = None


def start() -> None:
    """Start the writer in the running loop (app startup). No-op when it is
    already running."""
    global _writer
    if _writer is None:
        _writer = _Writer()


async def store(prompt: RawPrompt, outcome: str) -> None:
    """Store a prompt in the background; `outcome` is "allowed" or "blocked".
    Returns at once while there is room for it, else when it is written or
    given up, at the latest after FULL_WAIT_SECONDS. Never raises, except that
    a cancellation of the caller is passed on; the prompt is stored anyway."""
    try:
        if _writer is None:
            raise NotRunning()
        entry = _writer.accept(prompt, outcome)
        if entry is not None:
            try:
                async with asyncio.timeout(FULL_WAIT_SECONDS):
                    await entry.done.wait()
            except TimeoutError:
                pass
    except Exception as e:
        if _writer is not None:
            _writer.count(prompt.organization_id, e)
        else:
            logger.error(
                "Original prompts of organization %s were not stored: %s",
                prompt.organization_id, type(e).__name__,
            )


async def stop(timeout: float) -> bool:
    """Write what waits, then end the writer (app shutdown). What is left when
    the time is nearly over is counted and logged as a number per organization.
    False if there was any."""
    global _writer
    writer, _writer = _writer, None  # store() refuses from here on
    return writer is None or await writer.stop(timeout)
