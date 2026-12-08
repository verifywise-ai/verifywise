"""Load-test the AI Gateway's /v1/chat/completions.

Sends requests at a fixed concurrency for a fixed time and prints requests
per second, latency percentiles and the error count for each scenario.

    python loadtest.py --key sk-vw-... --concurrency 1,16,64 --seconds 15
    python loadtest.py --key sk-vw-... --stream --concurrency 16

The virtual key comes from `seed.py create`, or pass --key / LOADTEST_KEY.
Run it from a machine with spare cores: the generator shares none of its
CPU with the gateway only if they are on different cores or hosts.

With --pids (the gateway's worker processes, on this machine) it also prints
the CPU time the gateway spent per request. Unlike requests per second, that
figure does not move with whatever else the machine is doing.

    python loadtest.py --key sk-vw-... --pids "$(pgrep -f 'uvicorn app:app' | paste -sd, -)"
"""

import argparse
import asyncio
import os
import statistics
import subprocess
import time

import httpx

BODY = {"messages": [{"role": "user", "content": "Summarize the benefits of unit testing in one sentence."}]}


def _cpu_seconds(pids: list[int]) -> float:
    """CPU time the processes have used so far. `ps` prints [[dd-]hh:]mm:ss[.cc]."""
    if not pids:
        return 0.0
    out = subprocess.run(
        ["ps", "-o", "time=", "-p", ",".join(map(str, pids))], capture_output=True, text=True, check=False,
    ).stdout
    total = 0.0
    for line in out.split():
        days, _, clock = line.rpartition("-")
        seconds = 0.0
        for part in clock.split(":"):
            seconds = seconds * 60 + float(part)
        total += seconds + (int(days) * 86400 if days else 0)
    return total


async def _one(client: httpx.AsyncClient, url: str, payload: dict, stream: bool) -> tuple[bool, float]:
    started = time.perf_counter()
    try:
        if stream:
            async with client.stream("POST", url, json=payload) as response:
                ok = response.status_code == 200
                async for _ in response.aiter_bytes():
                    pass
        else:
            response = await client.post(url, json=payload)
            ok = response.status_code == 200
    except httpx.HTTPError:
        ok = False
    return ok, time.perf_counter() - started


async def run(
    url: str, key: str, model: str, concurrency: int, seconds: float, stream: bool, pids: list[int],
) -> dict:
    payload = {**BODY, "model": model, "stream": stream}
    latencies: list[float] = []
    errors = 0
    deadline = time.perf_counter() + seconds
    limits = httpx.Limits(max_connections=concurrency, max_keepalive_connections=concurrency)
    headers = {"Authorization": f"Bearer {key}"}

    async with httpx.AsyncClient(headers=headers, limits=limits, timeout=60) as client:
        async def worker():
            nonlocal errors
            while time.perf_counter() < deadline:
                ok, elapsed = await _one(client, url, payload, stream)
                if ok:
                    latencies.append(elapsed)
                else:
                    errors += 1

        cpu_before = _cpu_seconds(pids)
        started = time.perf_counter()
        await asyncio.gather(*(worker() for _ in range(concurrency)))
        wall = time.perf_counter() - started
        cpu = _cpu_seconds(pids) - cpu_before

    latencies.sort()

    def pct(p: float) -> float:
        return latencies[min(len(latencies) - 1, int(len(latencies) * p))] * 1000 if latencies else float("nan")

    return {
        "concurrency": concurrency, "requests": len(latencies), "errors": errors,
        "rps": len(latencies) / wall if wall else 0.0,
        "p50": statistics.median(latencies) * 1000 if latencies else float("nan"),
        "p95": pct(0.95), "p99": pct(0.99),
        "cpu_ms": cpu / (len(latencies) + errors) * 1000 if pids and (latencies or errors) else float("nan"),
    }


async def main() -> None:
    parser = argparse.ArgumentParser(description="Load-test the gateway's chat completions endpoint.")
    parser.add_argument("--url", default="http://127.0.0.1:8100/v1/chat/completions")
    parser.add_argument("--key", default=os.environ.get("LOADTEST_KEY"))
    parser.add_argument("--model", default="loadtest-endpoint", help="the endpoint slug")
    parser.add_argument("--concurrency", default="1,16,64", help="comma-separated levels")
    parser.add_argument("--seconds", type=float, default=15)
    parser.add_argument("--stream", action="store_true")
    parser.add_argument("--pids", default="", help="gateway process ids, comma-separated, for CPU per request")
    args = parser.parse_args()
    if not args.key:
        parser.error("pass --key or set LOADTEST_KEY (seed.py create prints one)")

    pids = [int(pid) for pid in args.pids.split(",") if pid.strip()]
    print(
        f"{'conc':>5} {'req/s':>8} {'p50 ms':>8} {'p95 ms':>8} {'p99 ms':>8} {'ok':>7} {'errors':>7}"
        + (f" {'cpu ms/req':>11}" if pids else "")
    )
    for level in (int(x) for x in args.concurrency.split(",")):
        r = await run(args.url, args.key, args.model, level, args.seconds, args.stream, pids)
        print(
            f"{r['concurrency']:>5} {r['rps']:>8.1f} {r['p50']:>8.1f} {r['p95']:>8.1f} "
            f"{r['p99']:>8.1f} {r['requests']:>7} {r['errors']:>7}"
            + (f" {r['cpu_ms']:>11.2f}" if pids else "")
        )


if __name__ == "__main__":
    asyncio.run(main())
