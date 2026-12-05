"""Load-test the AI Gateway's /v1/chat/completions.

Sends requests at a fixed concurrency for a fixed time and prints requests
per second, latency percentiles and the error count for each scenario.

    python loadtest.py --key sk-vw-... --concurrency 1,16,64 --seconds 15
    python loadtest.py --key sk-vw-... --stream --concurrency 16

The virtual key comes from `seed.py create`, or pass --key / LOADTEST_KEY.
Run it from a machine with spare cores: the generator shares none of its
CPU with the gateway only if they are on different cores or hosts.
"""

import argparse
import asyncio
import os
import statistics
import time

import httpx

BODY = {"messages": [{"role": "user", "content": "Summarize the benefits of unit testing in one sentence."}]}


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


async def run(url: str, key: str, model: str, concurrency: int, seconds: float, stream: bool) -> dict:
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

        started = time.perf_counter()
        await asyncio.gather(*(worker() for _ in range(concurrency)))
        wall = time.perf_counter() - started

    latencies.sort()

    def pct(p: float) -> float:
        return latencies[min(len(latencies) - 1, int(len(latencies) * p))] * 1000 if latencies else float("nan")

    return {
        "concurrency": concurrency, "requests": len(latencies), "errors": errors,
        "rps": len(latencies) / wall if wall else 0.0,
        "p50": statistics.median(latencies) * 1000 if latencies else float("nan"),
        "p95": pct(0.95), "p99": pct(0.99),
    }


async def main() -> None:
    parser = argparse.ArgumentParser(description="Load-test the gateway's chat completions endpoint.")
    parser.add_argument("--url", default="http://127.0.0.1:8100/v1/chat/completions")
    parser.add_argument("--key", default=os.environ.get("LOADTEST_KEY"))
    parser.add_argument("--model", default="loadtest-endpoint", help="the endpoint slug")
    parser.add_argument("--concurrency", default="1,16,64", help="comma-separated levels")
    parser.add_argument("--seconds", type=float, default=15)
    parser.add_argument("--stream", action="store_true")
    args = parser.parse_args()
    if not args.key:
        parser.error("pass --key or set LOADTEST_KEY (seed.py create prints one)")

    print(f"{'conc':>5} {'req/s':>8} {'p50 ms':>8} {'p95 ms':>8} {'p99 ms':>8} {'ok':>7} {'errors':>7}")
    for level in (int(x) for x in args.concurrency.split(",")):
        r = await run(args.url, args.key, args.model, level, args.seconds, args.stream)
        print(
            f"{r['concurrency']:>5} {r['rps']:>8.1f} {r['p50']:>8.1f} {r['p95']:>8.1f} "
            f"{r['p99']:>8.1f} {r['requests']:>7} {r['errors']:>7}"
        )


if __name__ == "__main__":
    asyncio.run(main())
