"""A fake OpenAI-compatible server for load-testing the AI Gateway.

It answers /v1/chat/completions at once (or after FAKE_UPSTREAM_DELAY_MS), so
a load test measures what the gateway adds, not a provider's latency.

    python fake_upstream.py                 # port 9100
    FAKE_UPSTREAM_DELAY_MS=300 python fake_upstream.py --port 9100
"""

import argparse
import asyncio
import json
import os
import time

import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse

DELAY_SECONDS = float(os.environ.get("FAKE_UPSTREAM_DELAY_MS", "0")) / 1000
WORDS = ["The", " quick", " brown", " fox", " jumps", " over", " the", " lazy", " dog", "."]
USAGE = {"prompt_tokens": 12, "completion_tokens": len(WORDS), "total_tokens": 12 + len(WORDS)}

app = FastAPI()


def _chunk(model: str, delta: dict, finish: str | None = None, usage: dict | None = None) -> str:
    body = {
        "id": "chatcmpl-loadtest", "object": "chat.completion.chunk", "created": int(time.time()),
        "model": model, "choices": [{"index": 0, "delta": delta, "finish_reason": finish}],
    }
    if usage is not None:
        body["usage"] = usage
    return f"data: {json.dumps(body)}\n\n"


@app.post("/v1/chat/completions")
async def chat(request: Request):
    body = await request.json()
    model = body.get("model", "loadtest-model")
    if DELAY_SECONDS:
        await asyncio.sleep(DELAY_SECONDS)

    if body.get("stream"):
        async def stream():
            yield _chunk(model, {"role": "assistant", "content": ""})
            for word in WORDS:
                yield _chunk(model, {"content": word})
            yield _chunk(model, {}, finish="stop", usage=USAGE)
            yield "data: [DONE]\n\n"

        return StreamingResponse(stream(), media_type="text/event-stream")

    return JSONResponse({
        "id": "chatcmpl-loadtest", "object": "chat.completion", "created": int(time.time()), "model": model,
        "choices": [{
            "index": 0, "finish_reason": "stop",
            "message": {"role": "assistant", "content": "".join(WORDS)},
        }],
        "usage": USAGE,
    })


@app.get("/v1/models")
async def models():
    return {"object": "list", "data": [{"id": "loadtest-model", "object": "model"}]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--port", type=int, default=9100)
    args = parser.parse_args()
    uvicorn.run(app, host="127.0.0.1", port=args.port, log_level="warning")
