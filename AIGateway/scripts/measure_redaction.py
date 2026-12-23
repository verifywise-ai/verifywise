#!/usr/bin/env python3
"""Measure what masking text in a separate process costs the gateway.

Usage: python scripts/measure_redaction.py [--without-redaction] [--seconds 60]

This process loads the gateway's app (no server is started) and its PII engine,
and runs guardrail scans of 2,000-character messages at a fixed 5 a second. One
worker process with a PII engine of its own masks texts of 2,000, 20,000 and
200,000 characters in turn, without a pause. --without-redaction starts no
worker, for comparison.

One JSON object is printed on stdout; everything else goes to stderr.

* memory_mb.peak: highest "anon" value of the container's memory.stat, read every
  0.2 s from before the app loads until the end. Null outside a container.
  memory.peak is not used: it counts cached files, which the kernel gives back.
  memory_mb.resident: each process at the end. It counts library files too, and
  files that processes share are counted in each. 1 MB is 1024 * 1024 bytes.
* redaction_seconds: per text size, from handing the text to the idle worker to
  having the masked text back.
* guardrail_scan_ms: from the time a scan was due, so waiting behind other scans
  counts. calls_per_second: scans finished per second of the measured window;
  below 5 means that the gateway did not keep up.
* machine_check_ms: a fixed piece of work, timed before and after the loads. When
  it differs between runs, something else was using the machine, and their times
  cannot be compared.
* failures: scans and maskings that failed or ran out of time. They are in no
  other figure, so a run with failures looks faster than it was. oom_kills above
  0 means that the kernel stopped a process, maybe only the worker.

Loading and the first 5 seconds of load are not timed. The window lasts --seconds,
or longer until each text size was masked 3 times. Both loads then go on until
every scan that was due in the window is done.

No database, Redis or network is used. All texts are made up, from a fixed seed.
The app refuses to load without these settings; use dummy values:

    DB_USER=test DB_PASSWORD=test DB_HOST=localhost DB_PORT=5432 DB_NAME=test
    AI_GATEWAY_INTERNAL_KEY=not-a-real-key ENCRYPTION_KEY=not-a-real-key

In a container, from the AIGateway directory (the image's health check would start
a second Python every 30 s and count as the gateway's memory and time):

    docker build -t gateway-measure .
    docker run --rm --no-healthcheck --network none \\
      --cpus 2 --memory 3g --memory-swap 3g \\
      -v "$PWD/scripts/measure_redaction.py:/measure/measure_redaction.py:ro" \\
      -e DB_USER=test -e DB_PASSWORD=test -e DB_HOST=localhost -e DB_PORT=5432 \\
      -e DB_NAME=test -e AI_GATEWAY_INTERNAL_KEY=not-a-real-key \\
      -e ENCRYPTION_KEY=not-a-real-key \\
      gateway-measure python /measure/measure_redaction.py
"""

# Standard library only up here: the spawned worker imports this file again, and
# must not load the gateway with it.
import argparse
import asyncio
import json
import math
import os
import random
import statistics
import subprocess
import sys
import threading
import time
from collections import Counter
from pathlib import Path

SEED = 20261223
SCANS_PER_SECOND = 5
SCAN_CHARACTERS = 2_000
SCAN_TEXTS = 200
REDACTION_CHARACTERS = (2_000, 20_000, 200_000)
REDACTION_TEXTS = 10  # different texts per size, used in turn
REDACTIONS_PER_SIZE = 3
REDACTION_LIMIT_SECONDS = 300.0
WORKER_START_SECONDS = 180.0
WARM_UP_SECONDS = 5.0
MEMORY_SAMPLE_SECONDS = 0.2
CGROUP = Path("/sys/fs/cgroup")
MB = 1024 * 1024

ENTITIES = (
    "PERSON",
    "EMAIL_ADDRESS",
    "PHONE_NUMBER",
    "CREDIT_CARD",
    "IBAN_CODE",
    "IP_ADDRESS",
    "US_SSN",
)
SETTINGS = {"pii_on_error": "block", "content_filter_on_error": "block"}


def pii_rule(action: str) -> dict:
    return {
        "id": 1,
        "name": "Personal data",
        "guardrail_type": "pii",
        "action": action,
        "is_active": True,
        "config": {"entities": {entity: action for entity in ENTITIES}},
    }


# --- Texts -------------------------------------------------------------------

FIRST_NAMES = (
    "Alice Marcus Elena David Priya Thomas Sofia Daniel Hannah Victor Laura Samuel "
    "Nina Robert Clara Andrew Julia Peter Maria Kevin"
).split()
LAST_NAMES = (
    "Whitfield Moreno Lindqvist Carter Bennett Novak Harrington Silva Fischer Okafor "
    "Sinclair Dubois Hayes Kowalski Thornton Ramsey Walsh Petrov Langley Brooks"
).split()
TEST_CARDS = (
    "4242424242424242",
    "4111 1111 1111 1111",
    "5555555555554444",
    "378282246310005",
    "6011111111111117",
)
WORDS = {
    "noun": (
        "report invoice contract meeting schedule budget warehouse customer supplier project "
        "shipment policy training survey proposal machine office network summary delivery "
        "audit forecast campaign garden library bridge engine recipe journey harvest"
    ).split(),
    "adjective": (
        "quarterly final urgent detailed incomplete revised internal annual unexpected simple "
        "expensive reliable early remote careful bright narrow useful quiet complex"
    ).split(),
    "verb": (
        "reviewed delayed approved rejected updated cancelled prepared discussed measured "
        "repaired described compared replaced finished planned tested moved explained"
    ).split(),
    "place": (
        "the main hall|the north office|the second floor|the storage room|the test site|"
        "the training centre|the old factory|the city archive"
    ).split("|"),
    "time": (
        "last week|on Monday|before the deadline|after lunch|in the spring|this morning|"
        "at the end of the month|two days ago"
    ).split("|"),
}
PLAIN_SENTENCES = (
    "The {adjective} {noun} was {verb} {time} because the {noun} in {place} was not ready.",
    "Please check whether the {noun} and the {noun} were {verb} before we send the {adjective} {noun}.",
    "We {verb} the {noun} {time}, but the {adjective} {noun} still needs another look.",
    "Can you write a short summary of the {adjective} {noun} and list what was {verb} {time}?",
    "About {number} items were {verb} in {place}, which is more than the {noun} allows.",
    "If the {noun} is {adjective}, the team should wait until the {noun} has been {verb}.",
    "Nobody expected the {adjective} {noun}, so the {noun} had to be {verb} {time}.",
    "The {noun} costs {number} dollars, and the {adjective} {noun} is not included.",
    "Everyone agreed that the {noun} should be {verb} in {place} and not {time}.",
)
PERSONAL_SENTENCES = (
    "{name} {verb} the {adjective} {noun} {time} and asked for a new {noun}.",
    "Please send the {noun} to {name} at {email} once it has been {verb}.",
    "The order was paid with card {card}, and {name} still waits for the {noun}.",
    "Questions about the {noun} go to {email}.",
)


def make_text(rng: random.Random, length: int) -> str:
    """English prose of exactly length characters; one sentence in four holds
    personal data."""
    parts: list[str] = []
    size = 0
    while size < length:
        first, last = rng.choice(FIRST_NAMES), rng.choice(LAST_NAMES)
        values = {
            "{name}": lambda: f"{first} {last}",
            "{email}": lambda: f"{first}.{last}{rng.randrange(1000)}@example.com".lower(),
            "{card}": lambda: rng.choice(TEST_CARDS),
            "{number}": lambda: str(rng.randrange(10, 9000)),
        }
        sentence = rng.choice(PERSONAL_SENTENCES if rng.random() < 0.25 else PLAIN_SENTENCES)
        for slot, words in WORDS.items():
            values[f"{{{slot}}}"] = lambda words=words: rng.choice(words)
        for slot, value in values.items():
            while slot in sentence:
                sentence = sentence.replace(slot, value(), 1)
        sentence += "\n\n" if rng.random() < 0.15 else " "
        parts.append(sentence)
        size += len(sentence)
    return "".join(parts)[:length]


# --- The worker process ------------------------------------------------------


def _load_worker_engine() -> None:
    # A worker of the running gateway imports the uvicorn command again, since
    # that is the program it was spawned from. Same here, for its memory.
    import uvicorn.main  # noqa: F401

    from services import guardrail_service, presidio_engine  # noqa: F401

    if not presidio_engine.warm_up():
        raise RuntimeError("the PII engine is not installed")


def _mask(payload: tuple[str, list[dict]]) -> str:
    from services.guardrail_service import mask_text

    text, rules = payload
    return mask_text(text, rules, SETTINGS)


def _worker_main(conn) -> None:
    from services.worker_pool import serve

    serve(conn, _mask, _load_worker_engine)


# --- Memory ------------------------------------------------------------------


def read_counter(name: str, key: str) -> int | None:
    """The value of key in one of the container's cgroup files, None without it."""
    try:
        for line in (CGROUP / name).read_text().splitlines():
            field, _, value = line.partition(" ")
            if field == key:
                return int(value)
    except OSError:
        pass
    return None


class MemorySampler(threading.Thread):
    def __init__(self):
        super().__init__(daemon=True)
        self.peak: int | None = None
        self.samples = 0
        self.longest_gap = 0.0
        self._finished = threading.Event()

    def run(self) -> None:
        last = time.monotonic()
        while True:
            anon = read_counter("memory.stat", "anon")
            if anon is None:
                return
            now = time.monotonic()
            self.longest_gap = max(self.longest_gap, now - last)
            last = now
            self.peak = max(self.peak or 0, anon)
            self.samples += 1
            if self._finished.wait(MEMORY_SAMPLE_SECONDS):
                return

    def stop(self) -> None:
        self._finished.set()
        self.join()


def resident_mb(pid: int | None) -> float | None:
    if pid is None:
        return None
    try:
        status = Path(f"/proc/{pid}/status")
        if status.exists():
            kilobytes = next(
                line.split()[1] for line in status.read_text().splitlines() if line.startswith("VmRSS")
            )
        else:
            kilobytes = subprocess.run(
                ["ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True, check=True
            ).stdout
        return round(int(kilobytes) / 1024, 1)
    except (OSError, StopIteration, ValueError, subprocess.SubprocessError):
        return None


# --- The two loads -----------------------------------------------------------


class Run:
    """One measurement. Times are time.monotonic() seconds."""

    def __init__(self, seconds: float):
        self.seconds = seconds
        self.window_start = 0.0
        self.window_end = math.inf
        self.scans_done = False
        self.scans: list[tuple[float, float]] = []  # (due, finished)
        self.failed_scans = 0
        self.redactions: list[tuple[int, float]] = []  # (characters, seconds)
        self.redaction_attempts: Counter = Counter()  # characters -> finished, well or not
        self.failed_redactions: Counter = Counter()  # outcome -> count

    async def _scan(self, text: str, due: float) -> None:
        from services.guardrail_service import scan_text_async

        try:
            result = await scan_text_async(text, [pii_rule("mask")], SETTINGS)
            failed = any(d.error for d in result.detections) or result.masked_text is None
        except Exception as e:
            print(f"A guardrail scan raised {type(e).__name__}", file=sys.stderr)
            failed = True
        if failed:
            self.failed_scans += 1  # also in the warm-up: no failure goes unseen
        else:
            self.scans.append((due, time.monotonic()))

    async def scan_load(self, texts: list[str], begin: float) -> None:
        """Start a scan at every due time, however many still wait, then finish them."""
        tasks = []
        number = 0
        while True:
            due = begin + number / SCANS_PER_SECOND
            await asyncio.sleep(max(0.0, due - time.monotonic()))
            if due >= self.window_end:
                break
            tasks.append(asyncio.create_task(self._scan(texts[number % len(texts)], due)))
            number += 1
        await asyncio.gather(*tasks)
        self.scans_done = True

    async def redaction_load(self, pool, texts: dict[int, list[str]], rules: list[dict]) -> None:
        """Mask one text after the other until the last scan is done, so that no
        measured scan runs without this load."""
        number = 0
        while not self.scans_done:
            size = REDACTION_CHARACTERS[number % len(REDACTION_CHARACTERS)]
            text = texts[size][number // len(REDACTION_CHARACTERS) % REDACTION_TEXTS]
            number += 1
            started = time.monotonic()
            problem, seconds = await redact(pool, text, rules)
            print(f"Masking {size} characters: {problem or 'done'}, {seconds:.2f} s", file=sys.stderr)
            if problem is not None:
                self.failed_redactions[problem] += 1
            # Without the scans beside it the last one would look too fast.
            if started >= self.window_start and not self.scans_done:
                self.redaction_attempts[size] += 1
                if problem is None:
                    self.redactions.append((size, seconds))

    async def window(self, with_redaction: bool) -> None:
        await asyncio.sleep(self.window_start + self.seconds - time.monotonic())
        while with_redaction and any(
            self.redaction_attempts[size] < REDACTIONS_PER_SIZE for size in REDACTION_CHARACTERS
        ):
            await asyncio.sleep(0.1)
        self.window_end = time.monotonic()


async def redact(pool, text: str, rules: list[dict]) -> tuple[str | None, float]:
    """(what went wrong or None, seconds)."""
    from services.worker_pool import Outcome

    started = time.monotonic()
    result = await pool.run(1, (text, rules), REDACTION_LIMIT_SECONDS)
    seconds = time.monotonic() - started
    if result.outcome is not Outcome.DONE:
        return result.outcome.name, seconds
    if "@example.com" in result.value or result.value == text:
        return "NOT_MASKED", seconds
    return None, seconds


def machine_check_ms() -> float:
    """Median time of a fixed piece of work, with neither load running."""
    times = []
    for _ in range(50):
        started = time.perf_counter()
        sum(n * n for n in range(100_000))
        times.append((time.perf_counter() - started) * 1000)
    return round(statistics.median(times), 2)


def percentile(values: list[float], share: float) -> float | None:
    """Nearest rank: the smallest value that at least share of the values do not exceed."""
    if not values:
        return None
    return sorted(values)[max(0, math.ceil(share * len(values)) - 1)]


def rounded(value: float | None, digits: int) -> float | None:
    return None if value is None else round(value, digits)


async def measure(with_redaction: bool, seconds: float, sampler: MemorySampler) -> dict:
    from services import presidio_engine
    from services.guardrail_service import as_masking_rules, preload_pii_engine
    from services.worker_pool import WorkerPool, start_worker

    rng = random.Random(SEED)
    scan_texts = [make_text(rng, SCAN_CHARACTERS) for _ in range(SCAN_TEXTS)]
    texts = {
        size: [make_text(rng, size) for _ in range(REDACTION_TEXTS)] for size in REDACTION_CHARACTERS
    }
    masking_rules = as_masking_rules([pii_rule("block")])

    # Both engines load at the same time, as when a gateway starts.
    pool = None
    loading = preload_pii_engine()
    if with_redaction:
        pool = WorkerPool(
            1,
            "Text masking",
            start=lambda: start_worker(_worker_main, WORKER_START_SECONDS),
            idle_wait=lambda: WORKER_START_SECONDS,
            respawn_delay=lambda: 1.0,
        )
    try:
        await asyncio.wrap_future(loading)
        if not presidio_engine._initialized:
            sys.exit("The PII engine did not load")
        if pool is not None:
            problem, _ = await redact(pool, texts[SCAN_CHARACTERS][0], masking_rules)
            if problem is not None:
                kills = read_counter("memory.events", "oom_kill")
                sys.exit(f"The masking worker did not start: {problem}, oom_kills {kills}")
        print("Engines loaded, measuring", file=sys.stderr)

        check_before = machine_check_ms()
        run = Run(seconds)
        begin = time.monotonic()
        run.window_start = begin + WARM_UP_SECONDS
        loads = [run.scan_load(scan_texts, begin), run.window(with_redaction)]
        if pool is not None:
            loads.append(run.redaction_load(pool, texts, masking_rules))
        await asyncio.gather(*loads)

        workers = [w.process.pid for w in pool.workers] if pool is not None else []
        check_after = machine_check_ms()
        resident = {
            "gateway": resident_mb(os.getpid()),
            "redaction_worker": resident_mb(workers[0]) if workers else None,
        }
    finally:
        if pool is not None:
            await pool.shutdown()
    sampler.stop()

    latencies = [(finished - due) * 1000 for due, finished in run.scans if due >= run.window_start]
    window_seconds = run.window_end - run.window_start
    in_window = sum(run.window_start <= finished <= run.window_end for _, finished in run.scans)
    redaction_seconds = None
    if with_redaction:
        redaction_seconds = {}
        for size in REDACTION_CHARACTERS:
            values = [s for characters, s in run.redactions if characters == size]
            redaction_seconds[str(size)] = {
                "median": rounded(statistics.median(values), 3) if values else None,
                "maximum": rounded(max(values), 3) if values else None,
                "samples": len(values),
            }
    return {
        "options": {
            "without_redaction": not with_redaction,
            "seconds": seconds,
            "warm_up_seconds": WARM_UP_SECONDS,
            "scans_per_second": SCANS_PER_SECOND,
            "scan_characters": SCAN_CHARACTERS,
            "redaction_limit_seconds": REDACTION_LIMIT_SECONDS,
            "seed": SEED,
        },
        "measured_seconds": round(window_seconds, 1),
        "machine_check_ms": {"before": check_before, "after": check_after},
        "memory_mb": {
            "peak": rounded(sampler.peak / MB if sampler.peak is not None else None, 1),
            "samples": sampler.samples,
            "longest_gap_seconds": round(sampler.longest_gap, 2),
            "resident": resident,
        },
        "redaction_seconds": redaction_seconds,
        "guardrail_scan_ms": {
            "p50": rounded(percentile(latencies, 0.50), 1),
            "p95": rounded(percentile(latencies, 0.95), 1),
            "maximum": rounded(max(latencies, default=None), 1),
            "samples": len(latencies),
        },
        "calls_per_second": round(in_window / window_seconds, 2),
        "failures": {
            "guardrail_scans": run.failed_scans,
            "redactions": dict(run.failed_redactions),
            "oom_kills": read_counter("memory.events", "oom_kill"),
        },
    }


def positive_seconds(value: str) -> float:
    seconds = float(value)
    if not (0 < seconds < math.inf):
        raise argparse.ArgumentTypeError("must be above 0")
    return seconds


def main() -> None:
    parser = argparse.ArgumentParser(description="Measure what masking text in a separate process costs.")
    parser.add_argument("--without-redaction", action="store_true", help="start no masking worker")
    parser.add_argument("--seconds", type=positive_seconds, default=60.0, help="measured time (default 60)")
    args = parser.parse_args()

    # Libraries and workers print where they like: keep the real stdout for the
    # result and send everything else, child processes included, to stderr.
    result_out = os.fdopen(os.dup(1), "w")
    os.dup2(2, 1)

    # No downloads at import or on the first scan, and no .env file read by LiteLLM.
    os.environ["LITELLM_OFFLINE_MODE"] = "true"
    os.environ["LITELLM_MODE"] = "PRODUCTION"
    os.environ["TLDEXTRACT_PUBLIC_SUFFIX_LIST_URLS"] = ""

    # In the repository the source is in src/; in the image it is the working directory.
    source = Path(__file__).resolve().parent.parent / "src"
    sys.path.insert(0, str(source if source.is_dir() else Path.cwd()))

    sampler = MemorySampler()
    sampler.start()

    # Loads the app and the protocol classes as the server does, without serving.
    import uvicorn

    uvicorn.Config("app:app").load()

    result = asyncio.run(measure(not args.without_redaction, args.seconds, sampler))
    print(json.dumps(result, indent=2), file=result_out, flush=True)


if __name__ == "__main__":
    main()
