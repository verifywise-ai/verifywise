"""Guardrail rules on the answers of /v1/chat/completions, streamed and not.

Self-contained: no live gateway, provider or database. The wait before a
collected stream says something is patched, so nothing sleeps for real."""

import asyncio
import json
import logging
import os
import sys
import time
import traceback
from contextlib import asynccontextmanager

import httpx
import litellm
import pytest
from fastapi import FastAPI, HTTPException
from starlette.requests import Request

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.proxy as proxy_router  # noqa: E402
from services import answer_scan, collected_stream, proxy_service  # noqa: E402
from services.llm_service import ProviderCallError  # noqa: E402

ORG = 1
VK = {"id": 3}
WORD = "SECRETWORD"
MASK = "[REDACTED]"
REFUSAL = "Response blocked by guardrail: content_filter: word detected"
ENDPOINT = {"id": 7, "slug": "chat", "model": "gpt-4o", "provider": "openai", "decrypted_key": "sk-test"}
MESSAGES = [{"role": "user", "content": "Write a long answer"}]
ESTIMATE = 0.05
COST = 0.25
USAGE = {"prompt_tokens": 11, "completion_tokens": 7, "total_tokens": 18}
COST_CHUNK = f"data: {json.dumps({'cost_usd': COST, 'usage': USAGE})}\n\n"
DONE = "data: [DONE]\n\n"
COMMENT = ": checking\n\n"
either_way = pytest.mark.parametrize("streamed", [False, True])
STREAM_FAILED = 'data: {"error": "LLM provider stream failed"}\n\n'


def _config(action="mask", scope="output", **settings):
    rule = {"id": 1, "guardrail_type": "content_filter", "name": "word", "scope": scope,
            "config": {"type": "keyword", "pattern": WORD}, "action": action}
    return [rule], settings


@pytest.fixture
def book(monkeypatch):
    """What the calls left behind: spend rows, budget releases and cached answers."""
    kept = {"spend": [], "budget": [], "cache": []}

    async def log_spend(**row):
        await asyncio.sleep(0)
        kept["spend"].append(row)

    async def reconcile_budget(org_id, estimated, actual):
        await asyncio.sleep(0)
        kept["budget"].append((org_id, estimated, actual))

    async def store_in_cache(**row):
        kept["cache"].append(row)

    class Session:
        async def execute(self, *_args):
            pass

        async def commit(self):
            pass

    @asynccontextmanager
    async def get_db():
        yield Session()

    monkeypatch.setattr(proxy_router, "log_spend", log_spend)
    monkeypatch.setattr(proxy_router, "reconcile_budget", reconcile_budget)
    monkeypatch.setattr(proxy_router, "store_in_cache", store_in_cache)
    monkeypatch.setattr(proxy_service, "get_db", get_db)
    return kept


@pytest.fixture
def no_wait(monkeypatch):
    monkeypatch.setattr(collected_stream, "CHECK_WAIT_SECONDS", 0)


def _settled_once(book):
    [row] = book["spend"]
    assert book["budget"] == [(ORG, ESTIMATE, row["cost_usd"])]
    return row


def _assert_blocked(row, cost=COST):
    assert row["status_code"] == 400
    assert row["metadata"]["response_blocked"] is True
    assert row.get("response_text") is None
    assert (row["cost_usd"], row["total_tokens"]) == (cost, USAGE["total_tokens"])


# ─── Not streamed ────────────────────────────────────────────────────────────


def _answer(content="fine", **message):
    return {"id": "c", "object": "chat.completion", "created": 1, "model": "gpt-4o-2024", "usage": USAGE, "cost_usd": COST,
            "choices": [{"index": 0, "finish_reason": "stop",
                         "message": {"role": "assistant", "content": content, **message}}]}


def _provider(monkeypatch, *answers):
    """chat_completion that gives these answers, or raises them, and the models it was called for."""
    called, left = [], list(answers)

    async def chat_completion(model, **_kwargs):
        called.append(model)
        answer = left.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(proxy_router, "chat_completion", chat_completion)
    return called


async def _complete(config, endpoint=ENDPOINT, **options):
    return await proxy_router._handle_completion(
        ORG, dict(VK), endpoint, MESSAGES, {}, ESTIMATE, time.time(), guardrail_config=config, **options,
    )


async def test_a_masked_answer_is_what_is_sent_logged_and_cached(monkeypatch, book):
    _provider(monkeypatch, _answer(f"a {WORD} b"))
    response = await _complete(_config(), _prompt_hash="hash", capture_response=True)
    assert json.loads(response.body)["choices"][0]["message"]["content"] == f"a {MASK} b"
    row = _settled_once(book)
    assert row["response_text"] == f"a {MASK} b"
    assert row["cost_usd"] == COST and "response_blocked" not in row["metadata"]
    [cached] = book["cache"]
    assert json.loads(cached["response_body"]) == json.loads(response.body)


async def test_a_blocked_answer_is_charged_and_kept_nowhere(monkeypatch, book, caplog):
    caplog.set_level(logging.DEBUG)
    called = _provider(monkeypatch, _answer(WORD), _answer("from the fallback"))

    async def fallback(_org_id, _endpoint_id):
        return {**ENDPOINT, "id": 8, "slug": "other"}

    monkeypatch.setattr(proxy_router, "resolve_endpoint_by_id", fallback)
    with pytest.raises(HTTPException) as refused:
        await _complete(
            _config("block"), {**ENDPOINT, "fallback_endpoint_id": 8}, _prompt_hash="hash", capture_response=True,
        )
    assert (refused.value.status_code, refused.value.detail) == (400, REFUSAL)
    assert refused.value.__context__ is None and refused.value.__cause__ is None
    _assert_blocked(_settled_once(book))
    assert len(called) == 1 and book["cache"] == []
    assert WORD not in caplog.text and WORD not in str(book)


async def test_no_fallback_after_a_block_whose_settlement_fails(monkeypatch, book):
    called = _provider(monkeypatch, _answer(WORD), _answer("from the fallback"))

    async def fallback(_org_id, _endpoint_id):
        return ENDPOINT

    real, settling = proxy_router.log_spend, []

    async def log_spend(**row):
        settling.append(row)
        if len(settling) == 1:  # a wrong fallback could settle its own call
            raise RuntimeError("database down")
        await real(**row)

    monkeypatch.setattr(proxy_router, "resolve_endpoint_by_id", fallback)
    monkeypatch.setattr(proxy_router, "log_spend", log_spend)
    with pytest.raises((HTTPException, RuntimeError)):
        await _complete(_config("block"), {**ENDPOINT, "fallback_endpoint_id": 8})
    assert len(called) == 1 and len(settling) == 1


async def test_the_answer_of_a_fallback_is_checked_with_its_own_endpoint(monkeypatch, book):
    _provider(monkeypatch, RuntimeError("down"), _answer(WORD))
    checked_for, real = [], proxy_router.scanner_for

    async def fallback(_org_id, _endpoint_id):
        return {**ENDPOINT, "id": 8, "slug": "other"}

    def scanner_for(org_id, endpoint_id, config):
        checked_for.append(endpoint_id)
        return real(org_id, endpoint_id, config)

    monkeypatch.setattr(proxy_router, "resolve_endpoint_by_id", fallback)
    monkeypatch.setattr(proxy_router, "scanner_for", scanner_for)
    response = await _complete(_config(), {**ENDPOINT, "fallback_endpoint_id": 8})
    assert json.loads(response.body)["choices"][0]["message"]["content"] == MASK
    assert checked_for == [7, 8]
    assert [row["endpoint_id"] for row in book["spend"]] == [7, 8]


async def test_a_caller_who_leaves_during_the_check_is_charged_once(monkeypatch, book):
    _provider(monkeypatch, _answer("fine"))
    checking = asyncio.Event()

    async def scan_with(*_args, **_options):
        checking.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(answer_scan, "scan_with", scan_with)
    call = asyncio.create_task(_complete(_config(), capture_response=True))
    await checking.wait()
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    await proxy_router.wait_for_stream_accounting()
    row = _settled_once(book)
    assert row["cost_usd"] == COST and row["metadata"]["client_aborted"] is True
    assert row.get("response_text") is None


async def test_an_answer_whose_scan_breaks_is_refused(monkeypatch, book):
    _provider(monkeypatch, _answer("fine"))

    async def scan_with(*_args, **_options):
        raise RuntimeError(WORD)

    monkeypatch.setattr(answer_scan, "scan_with", scan_with)
    with pytest.raises(HTTPException) as refused:
        await _complete(_config())
    assert answer_scan.NOT_CHECKED in refused.value.detail and WORD not in refused.value.detail
    _assert_blocked(_settled_once(book))


@pytest.mark.parametrize("config", [None, _config("block", "input")])
async def test_without_a_rule_for_answers_the_answer_is_untouched(monkeypatch, book, config):
    answer = _answer(WORD)
    _provider(monkeypatch, answer)
    response = await _complete(config)
    assert json.loads(response.body) == answer
    _settled_once(book)


# ─── Streamed ────────────────────────────────────────────────────────────────


def _chunk(content=None, index=0, finish=None, **delta):
    if content is not None:
        delta["content"] = content
    return f"data: {json.dumps({'id': 'c', 'created': 1, 'model': 'gpt-4o-2024', 'choices': [{'index': index, 'delta': delta, 'finish_reason': finish}]})}\n\n"


def _stream(monkeypatch, chunks, then=None):
    """stream_chat_completion that gives these chunks, then runs then(). Returns whether it was closed."""
    state = {"closed": False}

    async def stream(**_kwargs):
        try:
            for chunk in chunks:
                yield chunk
            if then is not None:
                await then()
        finally:
            state["closed"] = True

    monkeypatch.setattr(proxy_router, "stream_chat_completion", stream)
    return state


async def _open(config, endpoint=ENDPOINT, **options):
    return await proxy_router._handle_stream(
        ORG, dict(VK), endpoint, MESSAGES, {}, ESTIMATE, time.time(), guardrail_config=config, **options,
    )


async def _events(response):
    return [event async for event in response.body_iterator]


async def _read(response):
    return "".join(await _events(response)).replace(COMMENT, "")


def _parsed(events):
    return [json.loads(event[6:]) for event in events if event.startswith("data: {")]


CLEAN = [_chunk("Hel", role="assistant"), _chunk("lo"), _chunk(finish="stop"), COST_CHUNK, DONE]
SPLIT = [_chunk("a SECRET", role="assistant"), _chunk("WORD b"), _chunk(finish="stop"), COST_CHUNK, DONE]


@pytest.mark.parametrize("config", [None, _config("block", "input")])
async def test_without_a_rule_for_answers_a_stream_stays_live(monkeypatch, book, config):
    more = asyncio.Event()
    _stream(monkeypatch, SPLIT[:2], then=more.wait)
    response = await _open(config)
    events = response.body_iterator
    # Sent while the provider is still answering, and the very objects it gave.
    assert await anext(events) is SPLIT[0]
    assert await anext(events) is SPLIT[1]
    more.set()
    with pytest.raises(StopAsyncIteration):
        await anext(events)
    _settled_once(book)


async def test_a_clean_stream_is_replayed_as_it_came(monkeypatch, book):
    provider = _stream(monkeypatch, CLEAN)
    events = await _events(await _open(_config(), capture_response=True))
    assert len(events) == len(CLEAN) and all(sent is given for sent, given in zip(events, CLEAN))
    row = _settled_once(book)
    assert (row["cost_usd"], row["total_tokens"], row["response_text"]) == (COST, 18, "Hello")
    assert row["model"] == "gpt-4o-2024" and "client_aborted" not in row["metadata"]
    assert provider["closed"]


async def test_a_value_split_over_two_chunks_is_masked(monkeypatch, book):
    _stream(monkeypatch, SPLIT)
    events = await _events(await _open(_config(), capture_response=True))
    sent = "".join(events)
    assert "SECRET" not in sent and "WORD" not in sent
    assert "".join(p["choices"][0]["delta"].get("content") or "" for p in _parsed(events) if "choices" in p) == f"a {MASK} b"
    assert events[-2:] == [COST_CHUNK, DONE]
    assert _settled_once(book)["response_text"] == f"a {MASK} b"


async def test_a_tool_call_parses_after_a_mask(monkeypatch, book):
    def call(arguments, **function):
        return _chunk(tool_calls=[{"index": 0, **({"id": "t", "type": "function"} if function else {}),
                                   "function": {"arguments": arguments, **function}}])

    _stream(monkeypatch, [call('{"to": "SEC', name="send"), call('RETWORD", "n": 1}'), _chunk(finish="tool_calls"), DONE])
    choices = [p["choices"][0] for p in _parsed(await _events(await _open(_config())))]
    [[sent]] = [c["delta"]["tool_calls"] for c in choices if c["delta"].get("tool_calls")]
    assert (sent["index"], sent["id"], sent["type"], sent["function"]["name"]) == (0, "t", "function", "send")
    assert json.loads(sent["function"]["arguments"]) == {"to": MASK, "n": 1}
    assert [c["finish_reason"] for c in choices if c["finish_reason"]] == ["tool_calls"]


async def test_every_choice_of_a_stream_is_checked_and_sent(monkeypatch, book):
    _stream(monkeypatch, [_chunk("one"), _chunk("SECRET", 1), _chunk("two"), _chunk("WORD", 1), DONE])
    texts = {}
    for part in _parsed(await _events(await _open(_config()))):
        for choice in part["choices"]:
            texts[choice["index"]] = texts.get(choice["index"], "") + (choice["delta"].get("content") or "")
    assert texts == {0: "onetwo", 1: MASK}


@pytest.mark.parametrize("chunk", [
    _chunk("fine", provider_specific_fields={"note": WORD}),
    f"data: {json.dumps({'choices': [], 'grounding': [WORD]})}\n\n",
    f"data: {json.dumps({'choices': [{'index': 0, 'delta': {}, 'provider_specific_fields': {'note': WORD}}]})}\n\n",
])
async def test_no_field_of_a_chunk_slips_through(monkeypatch, book, chunk):
    _stream(monkeypatch, [chunk, _chunk("fine", 1), DONE])
    assert WORD not in await _read(await _open(_config()))
    with pytest.raises(HTTPException):
        await _open(_config("block"))


async def test_a_chunk_nobody_can_read_refuses_the_answer(monkeypatch, book, caplog):
    _stream(monkeypatch, [_chunk("fine"), f"data: {{{WORD}\n\n", COST_CHUNK, DONE])
    with pytest.raises(HTTPException) as refused:
        await _open(_config())
    assert refused.value.status_code == 400 and answer_scan.NOT_CHECKED in refused.value.detail
    _assert_blocked(_settled_once(book))
    assert WORD not in caplog.text


async def test_an_empty_stream_passes(monkeypatch, book):
    chunks = [_chunk(finish="stop"), COST_CHUNK, DONE]
    _stream(monkeypatch, chunks)
    assert await _events(await _open(_config("block"))) == chunks


async def test_a_block_before_the_wait_is_a_400(monkeypatch, book):
    _stream(monkeypatch, SPLIT)
    with pytest.raises(HTTPException) as refused:
        await _open(_config("block"), capture_response=True)
    assert (refused.value.status_code, refused.value.detail) == (400, REFUSAL)
    assert refused.value.__context__ is None
    _assert_blocked(_settled_once(book))


async def test_a_block_after_the_wait_is_an_error_event_and_nothing_else(monkeypatch, book, no_wait):
    more = asyncio.Event()
    _stream(monkeypatch, SPLIT, then=more.wait)
    response = await _open(_config("block"))
    events = response.body_iterator
    assert await anext(events) == COMMENT
    more.set()
    assert "".join([event async for event in events]).replace(COMMENT, "") == f"data: {json.dumps({'error': REFUSAL})}\n\n"
    _assert_blocked(_settled_once(book))


# ─── The provider fails halfway ──────────────────────────────────────────────


def _failure(timed_out):
    async def fail():
        if timed_out:
            raise litellm.Timeout(message=f"timeout {WORD}", model="m", llm_provider="openai")
        raise RuntimeError(f"broken pipe after {WORD}")

    return fail


@pytest.mark.parametrize("timed_out, status, detail", [
    (False, 502, "LLM provider request failed"), (True, 504, "LLM provider timed out"),
])
async def test_a_failure_before_the_wait_is_the_routes_own_error(monkeypatch, book, timed_out, status, detail):
    _stream(monkeypatch, SPLIT[:1], then=_failure(timed_out))
    with pytest.raises(HTTPException) as failed:
        await _open(_config(), capture_response=True)
    assert (failed.value.status_code, failed.value.detail) == (status, detail)
    assert failed.value.__context__ is None
    row = _settled_once(book)
    assert row["status_code"] == (504 if timed_out else 500)
    assert row["cost_usd"] > 0 and row["prompt_tokens"] > 0 and row["completion_tokens"] > 0
    assert row["metadata"]["cost_estimated"] is True
    assert "client_aborted" not in row["metadata"] and row.get("response_text") is None


async def test_a_failure_after_the_wait_is_the_error_event(monkeypatch, book, no_wait):
    more = asyncio.Event()

    async def fail():
        await more.wait()
        raise RuntimeError(WORD)

    _stream(monkeypatch, SPLIT[:1], then=fail)
    events = (await _open(_config())).body_iterator
    assert await anext(events) == COMMENT
    more.set()
    assert "".join([event async for event in events]).replace(COMMENT, "") == STREAM_FAILED
    _settled_once(book)


@pytest.mark.parametrize("timed_out, cost", [(False, 0), (True, ESTIMATE)])
async def test_a_provider_that_never_answered_costs_what_an_unstreamed_call_does(monkeypatch, book, timed_out, cost):
    _stream(monkeypatch, [], then=_failure(timed_out))
    with pytest.raises(HTTPException):
        await _open(_config())
    assert _settled_once(book)["cost_usd"] == cost


async def test_a_failure_after_the_providers_own_cost_is_charged_exactly(monkeypatch, book):
    _stream(monkeypatch, [_chunk("a"), COST_CHUNK], then=_failure(False))
    with pytest.raises(HTTPException):
        await _open(_config())
    assert _settled_once(book)["cost_usd"] == COST


async def test_a_request_refused_before_it_was_sent_is_free(monkeypatch, book):
    async def refuse():
        raise proxy_router.VertexRequestError("not like this")

    _stream(monkeypatch, [], then=refuse)
    with pytest.raises(HTTPException) as refused:
        await _open(_config())
    assert (refused.value.status_code, refused.value.detail) == (400, "not like this")
    assert book["spend"] == [] and book["budget"] == [(ORG, ESTIMATE, 0)]


# ─── The caller leaves ───────────────────────────────────────────────────────


async def _never():
    await asyncio.Event().wait()


class _Caller:
    """A request whose caller leaves when told to."""

    def __init__(self):
        self.gone = asyncio.Event()
        self.request = Request({"type": "http"}, self.receive)

    async def receive(self):
        await self.gone.wait()
        return {"type": "http.disconnect"}


def _assert_cut_off(row):
    assert row["metadata"]["client_aborted"] is True
    assert "cost_estimated" not in row["metadata"]  # that keeps the whole estimate
    assert row["cost_usd"] > 0 and row["prompt_tokens"] > 0 and row["completion_tokens"] > 0
    assert row.get("response_text") is None
    assert "status_code" not in row


async def test_a_caller_who_leaves_before_the_wait_is_settled_as_cut_off(monkeypatch, book):
    provider, caller = _stream(monkeypatch, SPLIT[:2], then=_never), _Caller()
    opening = asyncio.create_task(_open(_config(), request=caller.request, capture_response=True))
    for _ in range(20):
        await asyncio.sleep(0)
    caller.gone.set()
    assert (await opening).status_code == 499
    await proxy_router.wait_for_stream_accounting()
    _assert_cut_off(_settled_once(book))
    assert provider["closed"]


async def test_a_caller_who_leaves_a_waiting_stream_is_settled_as_cut_off(monkeypatch, book, no_wait):
    provider, caller = _stream(monkeypatch, SPLIT[:2], then=_never), _Caller()
    response = await _open(_config(), capture_response=True)

    async def send(message):
        if message.get("body"):
            assert message["body"] == COMMENT.encode()
            caller.gone.set()
        await asyncio.sleep(0)

    await response({"type": "http", "asgi": {"spec_version": "2.3"}}, caller.receive, send)
    await proxy_router.wait_for_stream_accounting()
    _assert_cut_off(_settled_once(book))
    assert provider["closed"]


async def test_a_call_cancelled_while_collecting_is_settled_as_cut_off(monkeypatch, book):
    provider = _stream(monkeypatch, SPLIT[:2], then=_never)
    opening = asyncio.create_task(_open(_config()))
    for _ in range(20):
        await asyncio.sleep(0)
    opening.cancel()
    with pytest.raises(asyncio.CancelledError):
        await opening
    await proxy_router.wait_for_stream_accounting()
    _assert_cut_off(_settled_once(book))
    assert provider["closed"]


async def test_a_caller_who_leaves_during_the_check_pays_the_providers_cost(monkeypatch, book):
    _stream(monkeypatch, CLEAN)
    checking, caller = asyncio.Event(), _Caller()

    async def scan_with(*_args, **_options):
        checking.set()
        await _never()

    monkeypatch.setattr(answer_scan, "scan_with", scan_with)
    opening = asyncio.create_task(_open(_config(), request=caller.request, capture_response=True))
    await checking.wait()
    caller.gone.set()
    await opening
    await proxy_router.wait_for_stream_accounting()
    row = _settled_once(book)
    assert row["cost_usd"] == COST and row["metadata"]["client_aborted"] is True
    assert row.get("response_text") is None


# ─── The whole route ─────────────────────────────────────────────────────────


@pytest.fixture
def gateway(monkeypatch, book):
    """Calls the route as a client does. state: the rules and the cached answer."""
    state = {"config": _config(), "hit": None}

    async def key(_token):
        return {"id": 3, "organization_id": ORG}

    async def endpoint(*_args):
        return {**ENDPOINT, "cache_enabled": True}

    async def config(_org_id):
        return state["config"]

    async def hit(*_args):
        return state["hit"]

    async def yes(*_args, **_kwargs):
        return True

    monkeypatch.setattr(proxy_router, "authenticate_virtual_key", key)
    monkeypatch.setattr(proxy_router, "resolve_endpoint_for_key", endpoint)
    monkeypatch.setattr(proxy_router, "get_guardrail_config", config)
    monkeypatch.setattr(proxy_router, "check_cache", hit)
    monkeypatch.setattr(proxy_router, "is_cache_globally_enabled", yes)
    monkeypatch.setattr(proxy_router, "check_org_budget", yes)
    monkeypatch.setattr(proxy_router, "enforce_rate_limits", yes)
    monkeypatch.setattr(proxy_router, "estimate_endpoint_prompt_cost", lambda *_args, **_kwargs: ESTIMATE)
    app = FastAPI()
    app.include_router(proxy_router.router)

    async def call(**body):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://gateway") as client:
            return await client.post(
                "/v1/chat/completions", headers={"Authorization": "Bearer sk-vw-test"},
                json={"model": "chat", "messages": MESSAGES, **body},
            )

    state["call"] = call
    return state


def _hit(content):
    return {"response_body": json.dumps(_answer(content)), "model": "gpt-4o-2024", "cost_usd": COST, **USAGE}


async def test_a_cached_answer_is_checked_with_the_rules_of_today(gateway, book):
    gateway["config"] = _config(log_response_body=True)
    gateway["hit"] = _hit(WORD)
    response = await gateway["call"]()
    assert response.headers["x-vw-cache"] == "HIT"
    assert response.json()["choices"][0]["message"]["content"] == MASK
    row = _settled_once(book)
    assert row["cost_usd"] == 0 and row["response_text"] == MASK


async def test_a_cached_answer_that_is_masked_now_keeps_no_quote_of_it(gateway, book):
    gateway["hit"] = {**_hit(""), "response_body": json.dumps({**_answer(f"a {WORD}"), "citations": ["a quote"]})}
    answer = (await gateway["call"]()).json()
    assert answer["choices"][0]["message"]["content"] == f"a {MASK}" and "citations" not in answer
    gateway["hit"]["response_body"] = json.dumps({**_answer("fine"), "citations": ["a quote"]})
    assert (await gateway["call"]()).json()["citations"] == ["a quote"]


async def test_a_cached_answer_that_is_blocked_now_is_refused(gateway, book):
    gateway["config"] = _config("block", log_response_body=True)
    gateway["hit"] = _hit(WORD)
    response = await gateway["call"]()
    assert response.status_code == 400 and response.json() == {"detail": REFUSAL}
    row = _settled_once(book)
    _assert_blocked(row, cost=0)
    assert row["metadata"]["cache_hit"] is True and row["metadata"]["original_cost_usd"] == COST


async def test_a_blocked_answer_through_the_route(monkeypatch, gateway, book):
    gateway["config"] = _config("block")
    _provider(monkeypatch, _answer(WORD))
    response = await gateway["call"]()
    assert response.status_code == 400 and response.json() == {"detail": REFUSAL}
    assert book["cache"] == []
    _assert_blocked(_settled_once(book))


async def test_a_masked_stream_through_the_route(monkeypatch, gateway, book):
    _stream(monkeypatch, SPLIT)
    response = await gateway["call"](stream=True)
    assert response.headers["content-type"].startswith("text/event-stream")
    assert MASK in response.text and "SECRET" not in response.text
    _settled_once(book)


def _quoting():
    """A provider that refuses what its model wrote, and quotes it."""
    body = json.dumps({"error": {"code": "tool_use_failed", "failed_generation": WORD}})
    return ProviderCallError(litellm.BadRequestError(message=body, model="m", llm_provider="groq"))


def _fails(monkeypatch, error):
    async def fail():
        raise error

    _provider(monkeypatch, error)
    _stream(monkeypatch, [], then=fail)


@either_way
async def test_an_error_that_quotes_the_answer_is_logged_without_it(monkeypatch, gateway, book, caplog, streamed):
    caplog.set_level(logging.DEBUG)
    _fails(monkeypatch, _quoting())
    response = await gateway["call"](stream=streamed)
    assert response.status_code == 502
    assert WORD not in response.text + caplog.text + str(book)
    assert "BadRequestError 400" in caplog.text


@either_way
async def test_a_429_keeps_its_text_in_the_log(monkeypatch, gateway, book, caplog, streamed):
    _fails(monkeypatch, litellm.RateLimitError(message="slow down", model="m", llm_provider="openai"))
    assert (await gateway["call"](stream=streamed)).status_code == 502
    assert "slow down" in caplog.text


@either_way
async def test_without_a_rule_for_answers_the_log_keeps_the_error(monkeypatch, gateway, book, caplog, streamed):
    gateway["config"] = _config(scope="input")
    _fails(monkeypatch, _quoting())
    await gateway["call"](stream=streamed)
    assert WORD in caplog.text


async def test_an_error_after_a_failed_call_does_not_come_from_it(monkeypatch, book):
    """The server prints an error nothing catches, with those it came from."""
    async def broken(*_args):
        raise ValueError("database down")

    _provider(monkeypatch, _quoting())
    monkeypatch.setattr(proxy_router, "resolve_endpoint_by_id", broken)
    with pytest.raises(ValueError) as raised:
        await _complete(_config(), {**ENDPOINT, "fallback_endpoint_id": 8})
    assert WORD not in "".join(traceback.format_exception(raised.value))


async def test_a_blocked_stream_through_the_route(monkeypatch, gateway, book):
    gateway["config"] = _config("block")
    _stream(monkeypatch, SPLIT)
    response = await gateway["call"](stream=True)
    assert response.status_code == 400 and response.json() == {"detail": REFUSAL}
    _assert_blocked(_settled_once(book))


def test_an_app_cannot_mark_its_call_as_blocked():
    assert "response_blocked" in proxy_router.GATEWAY_FIELDS
