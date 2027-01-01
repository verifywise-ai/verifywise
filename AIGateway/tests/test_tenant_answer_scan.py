"""Guardrail rules on the answers of the in-app chat and the prompt test.

Self-contained: no live gateway, provider or database. The wait before a
collected stream says something is patched, so nothing sleeps for real."""

import asyncio
import json
import logging
import os
import sys
from contextlib import asynccontextmanager
from random import Random
from types import SimpleNamespace

import httpx
import litellm
import pytest
from fastapi import FastAPI, HTTPException
from starlette.requests import Request
from stream_test_support import UNKNOWN, random_pieces

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from middlewares.tenant import TenantMiddleware  # noqa: E402
from routers import prompts, tenant_chat  # noqa: E402
from services import answer_scan, collected_stream, detached, proxy_service, raw_prompt_writer, tenant_proxy  # noqa: E402
from services.llm_service import ProviderCallError  # noqa: E402
from utils.vertex import VertexRequestError  # noqa: E402

ORG = 1
WORD = "SECRETWORD"
MASK = "[REDACTED]"
REFUSAL = "Response blocked by guardrail: content_filter: word detected"
MESSAGES = [{"role": "user", "content": "Write a long answer"}]
ENDPOINT = {"id": 7, "slug": "chat", "model": "gpt-4o", "provider": "openai", "decrypted_key": "sk-test"}
ESTIMATE = 0.05
COST = 0.25
USAGE = {"prompt_tokens": 11, "completion_tokens": 7, "total_tokens": 18}
COST_CHUNK = f"data: {json.dumps({'cost_usd': COST, 'usage': USAGE})}\n\n"
DONE = "data: [DONE]\n\n"
COMMENT = ": checking\n\n"
FAILED = f"data: {json.dumps({'error': 'Stream failed. Please try again.'})}\n\n"
REFUSED = f"data: {json.dumps({'error': REFUSAL})}\n\n"
HEADERS = {"x-organization-id": "1", "x-user-id": "2", "x-role": "Admin"}
CHAT, STREAM, TEST = "/chat", "/chat/stream", "/prompts/test"
BODIES = {
    CHAT: {"endpoint_slug": "chat", "messages": MESSAGES},
    STREAM: {"endpoint_slug": "chat", "messages": MESSAGES},
    TEST: {"endpoint_slug": "chat", "content": MESSAGES},
}
streams = pytest.mark.parametrize("path", [STREAM, TEST])
every_path = pytest.mark.parametrize("path", [CHAT, STREAM, TEST])


def _config(action="mask", scope="output", **settings):
    rule = {"id": 1, "guardrail_type": "content_filter", "name": "word", "scope": scope,
            "config": {"type": "keyword", "pattern": WORD}, "action": action}
    return [rule], {"log_request_body": True, "log_response_body": True, **settings}


def _chunk(content=None, finish=None, **delta):
    if content is not None:
        delta["content"] = content
    choice = {"index": 0, "delta": delta, "finish_reason": finish}
    return f"data: {json.dumps({'id': 'c', 'created': 1, 'model': 'gpt-4o-2024', 'choices': [choice]})}\n\n"


CLEAN = [_chunk("Hel", role="assistant"), _chunk("lo"), _chunk(finish="stop"), COST_CHUNK, DONE]
SPLIT = [_chunk("a SECRET", role="assistant"), _chunk("WORD b"), _chunk(finish="stop"), COST_CHUNK, DONE]


async def _never():
    await asyncio.Event().wait()


def _fails(error):
    async def fail():
        raise error

    return fail


class App:
    """The in-app routes, with fakes for the database, the budget and the provider."""

    def __init__(self, monkeypatch):
        self.patch = monkeypatch
        self.config = _config()
        self.endpoints = {7: dict(ENDPOINT)}
        self.rows, self.budget, self.detections = [], [], []
        self.called = []  # the endpoint models the provider was called for
        self.closed = 0   # provider streams that ended
        self.attempts = []  # per call: (chunks or an answer, what happens then)

        async def execute(statement, params=None):
            await asyncio.sleep(0)  # like a database: a cancelled await would miss it
            if "INSERT INTO ai_gateway_spend_logs" in str(statement):
                row = dict(params)
                self.rows.append({**row, "metadata": json.loads(row["metadata"])})
            return SimpleNamespace(mappings=lambda: SimpleNamespace(fetchone=lambda: self.config[1]))

        async def commit():
            pass

        @asynccontextmanager
        async def get_db():
            yield SimpleNamespace(execute=execute, commit=commit)

        async def log_detections(*args, **_kwargs):
            self.detections.append(args)

        async def config(_org_id):
            return self.config

        async def endpoint(_org_id, slug, _role_id=None):
            return next(e for e in self.endpoints.values() if e["slug"] == slug)

        async def endpoint_by_id(_org_id, endpoint_id):
            return self.endpoints.get(endpoint_id)

        async def reserve(_org_id, estimate):
            await asyncio.sleep(0)
            self.budget.append(estimate)
            return True

        async def reconcile(_org_id, estimate, cost):
            await asyncio.sleep(0)
            self.budget.append((estimate, cost))

        async def chat(model, **_kwargs):
            self.called.append(model)
            answer, then = self.attempts.pop(0)
            if then:
                await then()
            return answer

        async def stream(model, **_kwargs):
            self.called.append(model)
            chunks, then = self.attempts.pop(0)
            try:
                for chunk in chunks:
                    yield chunk
                if then:
                    await then()
            finally:
                self.closed += 1

        for module, name, fake in (
            (tenant_proxy, "get_db", get_db), (proxy_service, "get_db", get_db),
            (answer_scan, "log_detections", log_detections),
            (tenant_proxy, "get_guardrail_config", config),
            (tenant_proxy, "resolve_endpoint", endpoint), (tenant_proxy, "resolve_endpoint_by_id", endpoint_by_id),
            (tenant_proxy, "check_org_budget", reserve), (tenant_proxy, "reconcile_budget", reconcile),
            (tenant_proxy, "chat_completion", chat), (tenant_proxy, "stream_chat_completion", stream),
        ):
            monkeypatch.setattr(module, name, fake)
        monkeypatch.setattr(tenant_proxy, "estimate_endpoint_prompt_cost", lambda *_args, **_kwargs: ESTIMATE)
        self.app = FastAPI()
        self.app.add_middleware(TenantMiddleware)
        self.app.include_router(tenant_chat.router)
        self.app.include_router(prompts.router)

    def answers(self, *chunks, then=None):
        self.attempts.append((list(chunks), then))

    def completes(self, content="fine", then=None, **message):
        answer = {"id": "c", "model": "gpt-4o-2024", "usage": USAGE, "cost_usd": COST, "choices": [
            {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content, **message}}]}
        self.attempts.append((answer, then))
        return answer

    def gives(self, path, text, then=None):
        """The provider answers with this text, in the way the route asks."""
        if path == CHAT:
            self.completes(text, then)
        else:
            self.answers(_chunk(text), COST_CHUNK, DONE, then=then)

    def add_fallback(self, **fields):
        self.endpoints[7]["fallback_endpoint_id"] = 8
        self.endpoints[8] = {**ENDPOINT, "id": 8, "slug": "other", "model": "other-model", **fields}

    async def post(self, path):
        transport = httpx.ASGITransport(app=self.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://gateway") as client:
            response = await client.post(path, json=BODIES[path], headers=HEADERS)
        await detached.wait_for_stream_accounting()
        return response

    async def open(self, path, caller=None):
        """The response object of a streaming route."""
        request = _Request(BODIES[path], caller)
        if path == STREAM:
            return await tenant_chat.chat_completion_stream(request)
        return await prompts.test_prompt(request, prompts.TestPromptRequest(**BODIES[path]))

    def settled(self):
        """The only spend row. Its attempt was reserved and settled once."""
        [row] = self.rows
        assert self.budget == [ESTIMATE, (ESTIMATE, row["cost_usd"])]
        return row


class _Caller:
    """The caller's end of a connection, who leaves when told to."""

    def __init__(self):
        self.gone = asyncio.Event()

    async def receive(self):
        await self.gone.wait()
        return {"type": "http.disconnect"}


class _Request(Request):
    def __init__(self, body, caller=None):
        scope = {"type": "http", "state": {"organization_id": ORG, "user_id": 2, "role": "Admin"}}
        super().__init__(scope, (caller or _Caller()).receive)
        self._json = body


@pytest.fixture
async def app(monkeypatch):
    yield App(monkeypatch)
    await detached.wait_for_stream_accounting()


@pytest.fixture
def no_wait(monkeypatch):
    monkeypatch.setattr(collected_stream, "CHECK_WAIT_SECONDS", 0)


def _text(body):
    events = [json.loads(line[6:]) for line in body.split("\n") if line.startswith("data: {")]
    return "".join(c["delta"].get("content") or "" for e in events for c in e.get("choices", []))


def _assert_blocked(row, cost=COST):
    assert row["status_code"] == 400 and row["metadata"]["response_blocked"] is True
    assert row["response_text"] is None and row["error_message"] is None
    assert (row["cost_usd"], row["total_tokens"]) == (cost, USAGE["total_tokens"])


# ─── Masked, blocked, clean ──────────────────────────────────────────────────


async def test_a_masked_answer_is_what_is_sent_and_logged(app):
    app.completes(f"a {WORD} b")
    response = await app.post(CHAT)
    assert response.json()["data"]["choices"][0]["message"]["content"] == f"a {MASK} b"
    row = app.settled()
    assert (row["response_text"], row["cost_usd"], row["model"]) == (f"a {MASK} b", COST, "gpt-4o-2024")
    assert row["metadata"] == {} and row["status_code"] == 200


@streams
async def test_a_value_split_over_two_chunks_is_masked(app, path):
    app.answers(*SPLIT)
    response = await app.post(path)
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "SECRET" not in response.text and "WORD" not in response.text
    assert _text(response.text) == f"a {MASK} b" and response.text.endswith(COST_CHUNK + DONE)
    row = app.settled()
    assert (row["cost_usd"], row["total_tokens"], row["status_code"]) == (COST, 18, 200)


@streams
async def test_random_pieces_in_unknown_fields(app, path):
    random = Random(20261231)
    for _ in range(60):
        place = random.choice(list(UNKNOWN))
        parts = random_pieces(random, WORD)
        for action in ("block", "mask"):
            app.config = _config(action)
            app.config[0][0]["config"]["type"] = "regex"
            app.answers(*map(UNKNOWN[place], parts), _chunk(finish="stop"), COST_CHUNK, DONE)
            response = await app.post(path)
            assert WORD not in response.text, place
            assert response.status_code == (400 if action == "block" else 200), place


@streams
async def test_a_clean_stream_is_replayed_as_it_came(app, path):
    app.answers(*CLEAN)
    assert (await app.post(path)).text == "".join(CLEAN)
    assert app.settled()["metadata"] == {}
    assert app.closed == 1


@every_path
async def test_a_blocked_answer_is_a_400_charged_once_without_a_fallback(app, caplog, path):
    caplog.set_level(logging.DEBUG)
    app.config = _config("block")
    app.add_fallback()
    app.gives(path, WORD)
    app.gives(path, "from the fallback")
    response = await app.post(path)
    assert response.status_code == 400 and response.json() == {"detail": REFUSAL}
    _assert_blocked(app.settled())
    assert app.called == ["gpt-4o"]
    assert WORD not in caplog.text and WORD not in str(app.rows)


@every_path
async def test_no_fallback_after_a_block_whose_settlement_fails(app, path):
    real, settling = tenant_proxy._finalize_spend, []

    async def finalize(*args, **kwargs):
        settling.append(args)
        if len(settling) == 1:  # a wrong fallback could settle its own call
            raise RuntimeError("database down")
        await real(*args, **kwargs)

    app.patch.setattr(tenant_proxy, "_finalize_spend", finalize)
    app.config = _config("block")
    app.add_fallback()
    app.gives(path, WORD)
    app.gives(path, "from the fallback")
    try:
        response = await app.post(path)
    except Exception as error:
        assert WORD not in str(error)
    else:
        assert WORD not in response.text and "from the fallback" not in response.text
    assert app.called == ["gpt-4o"] and len(settling) == 1


@every_path
async def test_an_answer_whose_scan_breaks_is_refused(app, caplog, path):
    async def scan_with(*_args, **_options):
        raise RuntimeError(WORD)

    app.patch.setattr(answer_scan, "scan_with", scan_with)
    app.gives(path, "fine")
    response = await app.post(path)
    assert response.status_code == 400 and answer_scan.NOT_CHECKED in response.json()["detail"]
    _assert_blocked(app.settled())
    assert WORD not in response.text + caplog.text


@streams
async def test_a_chunk_nobody_can_read_refuses_the_answer(app, path):
    app.answers(_chunk("fine"), f"data: {{{WORD}\n\n", COST_CHUNK, DONE)
    response = await app.post(path)
    assert response.status_code == 400 and WORD not in response.text
    _assert_blocked(app.settled())


@every_path
async def test_prompt_and_answer_are_checked_by_the_same_rules(app, path):
    """Also when they change while the model answers."""
    given = []

    async def run_guardrails(_org_id, messages, _endpoint_id, config=None, **_kwargs):
        given.append(config)
        return messages

    async def change():
        app.config = _config(scope="input")

    app.patch.setattr(tenant_proxy, "run_guardrails", run_guardrails)
    before = app.config
    app.gives(path, "fine", then=change)
    real, scanned_with = answer_scan.scanner_for, []
    app.patch.setattr(tenant_proxy, "scanner_for", lambda *args: scanned_with.append(args[2]) or real(*args))
    assert (await app.post(path)).status_code == 200
    assert len(given) == 1 and given[0] is before
    assert len(scanned_with) == 1 and scanned_with[0] is before


@every_path
async def test_the_restricted_store_changes_nothing_about_a_block(app, path):
    async def store(*_args):
        pass

    app.patch.setattr(raw_prompt_writer, "store", store)
    app.config = _config("block", store_raw_prompts=True, log_request_body=False)
    app.gives(path, WORD)
    assert (await app.post(path)).status_code == 400
    row = app.settled()
    _assert_blocked(row)
    assert set(row["metadata"]) == {"response_blocked", "raw_prompt_ref"}


@pytest.mark.parametrize("path", [CHAT, STREAM])
@pytest.mark.parametrize("scope", ["output", "input"])
async def test_a_caller_cannot_write_the_gateways_own_fields(app, path, scope):
    app.config = _config(scope=scope)
    forged = {name: True for name in proxy_service.GATEWAY_FIELDS}
    app.patch.setitem(BODIES, path, {**BODIES[path], "metadata": {
        **forged, "response_blocked\x00": True, "team": "sales",
    }})
    app.gives(path, "fine")
    assert (await app.post(path)).status_code == 200
    assert app.settled()["metadata"] == {"team": "sales"}


@pytest.mark.parametrize("scope", ["output", "input"])
@pytest.mark.parametrize("choices", [[], None, [{"message": None}]])
async def test_an_empty_answer_passes_and_is_charged_once(app, scope, choices):
    app.config = _config(scope=scope)
    app.add_fallback()
    answer = app.completes()
    answer["choices"] = choices
    app.completes("from the fallback")
    response = await app.post(CHAT)
    assert response.status_code == 200 and response.json()["data"]["choices"] == choices
    row = app.settled()
    assert (row["status_code"], row["cost_usd"], row["response_text"]) == (200, COST, None)
    assert app.called == ["gpt-4o"]


# ─── No rule for answers ─────────────────────────────────────────────────────


async def test_without_a_rule_for_answers_the_answer_is_untouched(app):
    app.config = _config("block", "input")
    answer = app.completes(WORD)
    assert (await app.post(CHAT)).json() == {"data": answer}
    assert app.settled()["response_text"] == WORD


@streams
async def test_without_a_rule_for_answers_a_stream_stays_live(app, path):
    more = asyncio.Event()
    app.config = _config("block", "input")
    app.answers(*SPLIT[:2], then=more.wait)
    events = (await app.open(path)).body_iterator
    # Sent while the provider is still answering, and the very objects it gave.
    assert await anext(events) is SPLIT[0]
    assert await anext(events) is SPLIT[1]
    more.set()
    assert [event async for event in events] == []
    await detached.wait_for_stream_accounting()
    assert app.settled()["status_code"] == 200


@streams
async def test_rules_that_cannot_be_read_end_a_stream_as_before(app, path):
    """The answer is a 200 whose stream fails, not a status code."""
    async def config(_org_id):
        raise ValueError("database down")

    app.patch.setattr(tenant_proxy, "get_guardrail_config", config)
    app.patch.setattr(proxy_service, "get_guardrail_config", config)
    response = await app.open(path)
    assert response.status_code == 200
    if path == TEST:
        assert [event async for event in response.body_iterator] == [FAILED, DONE]
    else:
        with pytest.raises(Exception, match="ValueError|database down"):
            await anext(response.body_iterator)
    assert app.called == [] and app.budget == []


@streams
async def test_a_rule_read_only_by_the_stream_itself_still_holds(app, path):
    """The route could not read the rules, the stream could: nothing goes out unchecked."""
    reads = []

    async def config(_org_id):
        reads.append(1)
        if len(reads) == 1:
            raise ValueError("database down")
        return _config()

    app.patch.setattr(tenant_proxy, "get_guardrail_config", config)
    app.answers(*SPLIT)
    response = await app.open(path)
    sent = "".join([event async for event in response.body_iterator])
    assert _text(sent) == f"a {MASK} b" and "SECRET" not in sent


# ─── The provider fails ──────────────────────────────────────────────────────


async def test_a_failed_call_goes_to_the_fallback_whose_answer_is_checked(app):
    app.add_fallback()
    app.completes(then=_fails(RuntimeError("down")))
    app.completes(WORD)
    checked_for, real = [], answer_scan.scanner_for
    app.patch.setattr(tenant_proxy, "scanner_for", lambda *args: checked_for.append(args[1]) or real(*args))
    response = await app.post(CHAT)
    assert response.json()["data"]["choices"][0]["message"]["content"] == MASK
    assert checked_for == [7, 8]
    assert [(row["endpoint_id"], row["status_code"], row["cost_usd"]) for row in app.rows] == [(7, 500, 0), (8, 200, COST)]
    assert app.budget == [ESTIMATE, (ESTIMATE, 0), ESTIMATE, (ESTIMATE, COST)]


@streams
async def test_nothing_of_a_failed_attempt_is_sent_before_the_fallback_answers(app, path):
    app.add_fallback()
    app.answers(_chunk("PARTIAL"), then=_fails(RuntimeError("down")))
    app.answers(*CLEAN)
    response = await app.post(path)
    assert response.text == "".join(CLEAN)
    first, second = app.rows
    assert first["cost_usd"] > 0 and first["prompt_tokens"] > 0 and first["completion_tokens"] > 0
    assert first["status_code"] == 500 and first["metadata"] == {"cost_estimated": True}
    assert (second["endpoint_id"], second["cost_usd"], second["status_code"]) == (8, COST, 200)
    assert app.budget == [ESTIMATE, (ESTIMATE, first["cost_usd"]), ESTIMATE, (ESTIMATE, COST)]


@streams
async def test_a_fallback_whose_answer_is_blocked_ends_there(app, path):
    app.config = _config("block")
    app.add_fallback(fallback_endpoint_id=7)
    app.answers(then=_fails(RuntimeError("down")))
    app.answers(*SPLIT)
    response = await app.post(path)
    assert response.status_code == 400 and response.json() == {"detail": REFUSAL}
    assert [row["status_code"] for row in app.rows] == [500, 400]
    assert app.budget == [ESTIMATE, (ESTIMATE, 0), ESTIMATE, (ESTIMATE, COST)]
    assert app.called == ["gpt-4o", "other-model"]


@streams
@pytest.mark.parametrize("error, status", [
    (RuntimeError(f"broken after {WORD}"), 500),
    (litellm.Timeout(message=f"timeout {WORD}", model="m", llm_provider="openai"), 504),
])
async def test_a_stream_that_fails_halfway_is_charged_and_quoted_nowhere(app, caplog, path, error, status):
    caplog.set_level(logging.DEBUG)
    app.answers(*SPLIT[:1], then=_fails(error))
    response = await app.post(path)
    if path == STREAM:
        assert response.status_code == 502
    else:
        assert response.text == FAILED + DONE
    assert "SECRET" not in response.text + caplog.text + str(app.rows)
    row = app.settled()
    assert row["status_code"] == status and row["cost_usd"] > 0 and row["completion_tokens"] > 0
    assert row["metadata"]["cost_estimated"] is True and "client_aborted" not in row["metadata"]
    if status == 504:
        assert row["metadata"]["timed_out"] is True and row["cost_usd"] >= ESTIMATE


@pytest.mark.parametrize("error, cost", [
    (RuntimeError("down"), 0), (litellm.Timeout(message="slow", model="m", llm_provider="openai"), ESTIMATE),
])
async def test_a_stream_that_never_began(app, error, cost):
    app.answers(then=_fails(error))
    assert (await app.post(STREAM)).status_code == 502
    assert app.settled()["cost_usd"] == cost


async def test_a_failure_after_the_providers_own_cost_is_charged_exactly(app):
    app.answers(_chunk("a"), COST_CHUNK, then=_fails(RuntimeError("down")))
    assert (await app.post(STREAM)).status_code == 502
    row = app.settled()
    assert row["cost_usd"] == COST and row["metadata"] == {}


@pytest.mark.parametrize("path", [CHAT, STREAM])
async def test_a_refused_request_keeps_the_providers_words(app, path):
    """It has no answer that could be in them."""
    error = litellm.AuthenticationError(message="wrong key", model="m", llm_provider="openai")
    app.gives(path, "", then=_fails(error))
    app.attempts[0] = ([], app.attempts[0][1])
    response = await app.post(path)
    assert response.status_code == 502 and "wrong key" in response.json()["detail"]
    assert "wrong key" in app.settled()["error_message"]


def _quoting(error_class=litellm.BadRequestError, words=WORD):
    """A provider that refuses what its model wrote, and quotes it."""
    body = json.dumps({"error": {"code": "tool_use_failed", "failed_generation": words}})
    return error_class(message=body, model="m", llm_provider="groq")


def _reported_as_429():
    """LiteLLM takes any error that speaks of a rate limit for one."""
    error = _quoting(litellm.RateLimitError, f"{WORD} rate limit")
    error.__context__ = _quoting()
    return error


@every_path
@pytest.mark.parametrize("error", [_quoting(), _reported_as_429()], ids=["400", "400 reported as 429"])
async def test_a_400_that_quotes_the_answer_is_shown_nowhere(app, caplog, path, error):
    caplog.set_level(logging.DEBUG)
    app.gives(path, "", then=_fails(error))
    app.attempts[0] = ([], app.attempts[0][1])
    response = await app.post(path)
    if path == TEST:
        assert response.text == FAILED + DONE
    else:
        assert response.status_code == 502
    assert WORD not in response.text + caplog.text + str(app.rows)
    row = app.settled()
    assert f"{type(error).__name__} {error.status_code}" in row["error_message"] and row["cost_usd"] == 0


@every_path
async def test_a_429_keeps_its_text(app, path):
    error = litellm.RateLimitError(message="slow down", model="m", llm_provider="openai")
    app.gives(path, "", then=_fails(error))
    app.attempts[0] = ([], app.attempts[0][1])
    response = await app.post(path)
    assert "slow down" in app.settled()["error_message"]
    assert path == TEST or "slow down" in response.json()["detail"]


async def test_without_a_rule_for_answers_an_error_keeps_its_text(app):
    app.config = _config(scope="input")
    app.completes(then=_fails(_quoting()))
    assert WORD in (await app.post(CHAT)).json()["detail"]
    assert WORD in app.settled()["error_message"]


async def test_a_wrapped_timeout_is_still_a_timeout(app):
    """As llm_service raises it."""
    timeout = litellm.Timeout(message=WORD, model="m", llm_provider="openai")
    app.answers(then=_fails(ProviderCallError(timeout)))
    response = await app.post(STREAM)
    assert response.status_code == 502 and "Timeout 408" in response.json()["detail"]
    row = app.settled()
    assert (row["status_code"], row["cost_usd"]) == (504, ESTIMATE)
    assert "Timeout 408" in row["error_message"] and "ProviderCallError" not in row["error_message"]


async def test_an_error_that_quotes_an_unstreamed_answer_is_not_shown(app, caplog):
    app.completes(then=_fails(RuntimeError(f"Original Response: {WORD}")))
    response = await app.post(CHAT)
    assert response.status_code == 502
    assert WORD not in response.text + caplog.text + str(app.rows)
    assert "RuntimeError" in app.settled()["error_message"]


async def test_an_error_after_a_failed_attempt_does_not_come_from_it(app):
    """The server prints an error nothing catches, with those it came from."""
    async def broken(*_args):
        raise ValueError("database down")

    app.patch.setattr(tenant_proxy, "resolve_endpoint_by_id", broken)
    app.add_fallback()
    app.answers(_chunk("x"), then=_fails(RuntimeError(WORD)))
    with pytest.raises(ValueError) as raised:
        await app.open(STREAM)
    came_from, texts = raised.value, []
    while came_from:
        texts.append(str(came_from))
        came_from = came_from.__cause__ or came_from.__context__
    assert len(texts) == 2 and WORD not in "".join(texts)


@pytest.mark.parametrize("path", [CHAT, STREAM])
async def test_a_request_refused_before_it_was_sent_is_free(app, path):
    app.gives(path, "", then=_fails(VertexRequestError("not like this")))
    app.attempts[0] = ([], app.attempts[0][1])
    response = await app.post(path)
    assert response.status_code == 400 and response.json() == {"detail": "not like this"}
    assert app.rows == [] and app.budget == [ESTIMATE, (ESTIMATE, 0)]


# ─── After the wait ──────────────────────────────────────────────────────────


async def _after_the_wait(app, path):
    """What is sent, without comments, when the provider goes on after the first one."""
    more, (chunks, then) = asyncio.Event(), app.attempts[0]

    async def go_on():
        await more.wait()
        if then:
            await then()

    app.attempts[0] = (chunks, go_on)
    response = await app.open(path)
    events = response.body_iterator
    assert response.status_code == 200 and await anext(events) == COMMENT
    more.set()
    return "".join([event async for event in events]).replace(COMMENT, "")


@pytest.mark.parametrize("path, end", [(STREAM, ""), (TEST, DONE)])
async def test_a_block_after_the_wait_is_an_error_event_and_nothing_else(app, no_wait, path, end):
    app.config = _config("block")
    app.answers(*SPLIT)
    assert await _after_the_wait(app, path) == REFUSED + end
    _assert_blocked(app.settled())


@pytest.mark.parametrize("path, end", [(STREAM, ""), (TEST, DONE)])
async def test_a_failure_after_the_wait_is_an_error_event(app, no_wait, path, end):
    app.answers(*SPLIT[:1], then=_fails(RuntimeError(WORD)))
    assert await _after_the_wait(app, path) == FAILED + end
    assert app.settled()["status_code"] == 500


@streams
async def test_a_masked_answer_after_the_wait(app, no_wait, path):
    app.answers(*SPLIT)
    assert _text(await _after_the_wait(app, path)) == f"a {MASK} b"
    app.settled()


async def test_an_error_nobody_expected_after_the_wait_is_logged_without_its_text(app, no_wait, caplog):
    async def broken(*_args):
        raise ValueError(WORD)

    app.patch.setattr(tenant_proxy, "resolve_endpoint_by_id", broken)
    app.add_fallback()
    app.answers(_chunk("x"), then=_fails(RuntimeError("down")))
    assert await _after_the_wait(app, STREAM) == FAILED
    assert "ValueError" in caplog.text and WORD not in caplog.text


# ─── The caller leaves ───────────────────────────────────────────────────────


def _assert_cut_off(row):
    assert row["metadata"] == {"client_aborted": True} and row["status_code"] == 200
    assert row["cost_usd"] > 0 and row["prompt_tokens"] > 0 and row["completion_tokens"] > 0
    assert row["response_text"] is None


async def _turns(number=60):
    for _ in range(number):
        await asyncio.sleep(0)


@streams
async def test_a_caller_who_leaves_before_the_wait_is_settled_as_cut_off(app, path):
    caller, streaming = _Caller(), asyncio.Event()

    async def then():
        streaming.set()
        await _never()

    app.answers(*SPLIT[:2], then=then)
    opening = asyncio.create_task(app.open(path, caller))
    await streaming.wait()
    caller.gone.set()
    assert (await opening).status_code == 499
    await detached.wait_for_stream_accounting()
    _assert_cut_off(app.settled())
    assert app.closed == 1


@streams
async def test_a_caller_who_leaves_a_waiting_stream_is_settled_as_cut_off(app, no_wait, path):
    streaming = asyncio.Event()

    async def then():
        streaming.set()
        await _never()

    app.answers(*SPLIT[:2], then=then)
    caller, sent = _Caller(), []
    response = await app.open(path, caller)

    async def send(message):
        sent.append(message.get("body", b""))
        if streaming.is_set():
            caller.gone.set()
        await asyncio.sleep(0)

    await response({"type": "http", "asgi": {"spec_version": "2.3"}}, caller.receive, send)
    await detached.wait_for_stream_accounting()
    assert b"".join(sent).replace(COMMENT.encode(), b"") == b""
    _assert_cut_off(app.settled())
    assert app.closed == 1


@streams
async def test_a_caller_who_leaves_while_a_fallback_answers(app, path):
    caller, streaming = _Caller(), asyncio.Event()

    async def then():
        streaming.set()
        await _never()

    app.add_fallback(model="gpt-4o")
    app.answers(_chunk("x"), then=_fails(RuntimeError("down")))
    app.answers(*SPLIT[:2], then=then)
    opening = asyncio.create_task(app.open(path, caller))
    await streaming.wait()
    caller.gone.set()
    await opening
    await detached.wait_for_stream_accounting()
    first, second = app.rows
    _assert_cut_off(second)
    assert app.budget == [ESTIMATE, (ESTIMATE, first["cost_usd"]), ESTIMATE, (ESTIMATE, second["cost_usd"])]
    assert app.closed == 2


@every_path
async def test_a_caller_who_leaves_during_the_check_pays_the_providers_cost(app, path):
    checking = asyncio.Event()

    async def scan_with(*_args, **_options):
        checking.set()
        await _never()

    app.patch.setattr(answer_scan, "scan_with", scan_with)
    app.gives(path, "fine")
    opening = asyncio.create_task(app.post(path))
    await checking.wait()
    opening.cancel()
    with pytest.raises(asyncio.CancelledError):
        await opening
    await detached.wait_for_stream_accounting()
    row = app.settled()
    assert row["cost_usd"] == COST and row["metadata"] == {"client_aborted": True}
    assert row["response_text"] is None


@every_path
@pytest.mark.parametrize("scope", ["output", "input"])
@pytest.mark.parametrize("allowed", [True, False])
async def test_a_caller_who_leaves_while_the_budget_is_reserved_holds_nothing(app, path, scope, allowed):
    reserving, go_on = asyncio.Event(), asyncio.Event()

    async def reserve(_org_id, estimate):
        if allowed:
            app.budget.append(estimate)
        reserving.set()
        await go_on.wait()
        return allowed

    app.config = _config(scope=scope)
    app.patch.setattr(tenant_proxy, "check_org_budget", reserve)
    call = asyncio.create_task(app.post(path))
    await reserving.wait()
    call.cancel()
    await _turns()
    go_on.set()
    with pytest.raises(asyncio.CancelledError):
        await call
    await detached.wait_for_stream_accounting()
    assert app.called == [] and app.rows == []
    assert app.budget == ([ESTIMATE, (ESTIMATE, 0)] if allowed else [])


@every_path
async def test_a_call_cancelled_at_any_await_is_settled_once(app, path):
    """Left after 0, 1, 2 ... turns of the event loop: whatever was reserved is
    given back, and at most one spend row is written per attempt."""
    finished = False
    turn = 0
    while not finished:
        app.rows.clear(), app.budget.clear(), app.attempts.clear()
        app.endpoints = {7: dict(ENDPOINT)}
        app.add_fallback(model="gpt-4o")
        app.gives(path, "", then=_fails(RuntimeError("down")))
        app.gives(path, WORD)
        call = asyncio.create_task(app.post(path))
        await _turns(turn)
        finished = call.done()
        call.cancel()
        await asyncio.wait({call})
        await detached.wait_for_stream_accounting()
        reserved = [entry for entry in app.budget if entry == ESTIMATE]
        released = [entry for entry in app.budget if entry != ESTIMATE]
        assert len(reserved) == len(released) <= 2, turn
        assert len(app.rows) <= len(reserved), turn
        assert WORD not in str(app.rows), turn
        turn += 1
    assert turn > 10 and len(app.rows) == 2


async def test_a_refused_budget_is_a_429(app):
    async def refuse(*_args):
        return False

    app.patch.setattr(tenant_proxy, "check_org_budget", refuse)
    for path in (CHAT, STREAM):
        assert (await app.post(path)).status_code == 429
    assert (await app.post(TEST)).text == f"data: {json.dumps({'error': 'Monthly budget limit exceeded'})}\n\n{DONE}"
    assert app.called == [] and app.rows == []


async def test_an_unknown_endpoint_is_a_404(app):
    async def missing(*_args):
        raise HTTPException(status_code=404, detail="Endpoint not found: chat")

    app.patch.setattr(tenant_proxy, "resolve_endpoint", missing)
    assert (await app.post(STREAM)).status_code == 404
