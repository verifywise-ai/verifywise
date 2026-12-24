"""The other places a prompt reaches: the guardrail log, the preview of a cache
entry, the application log and database errors. With the restricted store on they
hold no prompt text; with it off they are what they were.

No database, Redis or provider: the calls to them are fakes. The search of a real
database is in tests/test_raw_prompts_db.py.
"""

import json
import logging
import traceback
from contextlib import asynccontextmanager
from types import SimpleNamespace

import httpx
import litellm
import pytest
from fastapi import FastAPI, HTTPException
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

import routers.completions as completions
import routers.prompts as prompts
import routers.proxy as proxy
import routers.tenant_chat as tenant_chat
import test_unit_raw_prompts_app as app_calls
import test_unit_raw_prompts_v1 as v1_calls
from database.db import engine
from middlewares.tenant import TenantMiddleware
from services import (
    cache_service, detached, guardrail_service, log_redaction, presidio_engine, proxy_service,
    spend_writer, tenant_proxy,
)
from services.llm_service import ProviderCallError
from utils.error_text import error_for_log, error_type

NAME = "Joanna Doe"
QUOTED = f"cannot answer: {NAME}"
ON = {"store_raw_prompts": True, "pii_on_error": "block", "content_filter_on_error": "block"}
OFF = {**ON, "store_raw_prompts": False}
either_store = pytest.mark.parametrize("kept", [True, False], ids=["store on", "store off"])


def _refusal(status=400):
    """What litellm raises for a provider's answer that quotes the prompt."""
    return litellm.BadRequestError(QUOTED, "gpt-4o", "openai") if status == 400 else RuntimeError(QUOTED)


async def _refuse(**_kwargs):
    raise ProviderCallError(_refusal())


async def _refuse_stream(**_kwargs):
    raise _refusal()
    yield


@asynccontextmanager
async def _broken_db():
    raise ValueError(f"DETAIL: Failing row contains ({NAME})")
    yield


def _config(monkeypatch, settings, rules=()):
    async def config(_org_id):
        return list(rules), settings

    for module in (proxy_service, proxy):
        monkeypatch.setattr(module, "get_guardrail_config", config)


@pytest.fixture(autouse=True)
def _log_everything(caplog):
    caplog.set_level(logging.DEBUG)


def _only_line(caplog, start):
    (record,) = [r for r in caplog.records if r.getMessage().startswith(start)]
    return record


# ─── What a log line says about an error ─────────────────────────────────────

class _Driver(Exception):
    sqlstate = "22P02"


@pytest.mark.parametrize("error, said", [
    (ValueError(QUOTED), "ValueError"),
    (_refusal(), "BadRequestError 400"),
    (ProviderCallError(_refusal()), "BadRequestError 400"),
    (HTTPException(502, detail=QUOTED), "HTTPException 502"),
    (DBAPIError("INSERT", {"a": NAME}, _Driver(QUOTED)), "DBAPIError 22P02"),
    (type("Odd", (Exception,), {"status_code": NAME})(), "Odd"),
])
def test_the_type_and_status_of_an_error_hold_none_of_its_text(error, said):
    assert error_type(error) == said
    assert error_for_log(error, True, organization_id=1, endpoint_id=None) == f"{said} (organization_id=1)"
    assert error_for_log(error, False, organization_id=1) == str(error)


def test_database_errors_do_not_hold_the_values():
    assert engine.sync_engine.hide_parameters


# ─── The guardrail log ───────────────────────────────────────────────────────

def _rule(kind, action):
    config = {"entities": {}} if kind == "pii" else {"type": "keyword", "pattern": "Joanna"}
    return {"id": 4, "guardrail_type": kind, "name": "names", "config": config, "action": action,
            "scope": "input", "is_active": True}


@pytest.fixture
def guardrail_log(monkeypatch):
    """The rows written to the guardrail log, with a scanner that knows one name."""
    rows = []

    async def execute(_statement, params):
        rows.append(params)

    async def commit():
        pass

    @asynccontextmanager
    async def get_db():
        yield SimpleNamespace(execute=execute, commit=commit)

    def analyze_text(text, **_kwargs):
        at = text.find(NAME)
        return [] if at < 0 else [
            {"entity_type": "PERSON", "start": at, "end": at + len(NAME), "score": 0.9, "text": NAME}]

    monkeypatch.setattr(proxy_service, "get_db", get_db)
    monkeypatch.setattr(presidio_engine, "is_available", lambda: True)
    monkeypatch.setattr(presidio_engine, "analyze_text", analyze_text)
    return rows


async def _chat():
    await proxy_service.run_guardrails(1, [{"role": "user", "content": f"for {NAME}"}], 7)


async def _template():
    await tenant_proxy._fill_template(
        1, 7, [{"role": "system", "content": "for {{who}}"}], {"who": NAME}, None)


async def _template_with_config():
    config = await proxy_service.get_guardrail_config(1)
    await tenant_proxy._fill_template(1, 7, [{"role": "system", "content": "for {{who}}"}], {"who": NAME}, config)


@either_store
@pytest.mark.parametrize("scan", [_chat, _template, _template_with_config])
@pytest.mark.parametrize("kind, action, found, placeholder", [
    ("pii", "mask", NAME, "<PERSON>"),  # an entity the rule does not list is masked
    ("content_filter", "block", "Joanna", "[REDACTED]"),
    ("content_filter", "mask", "Joanna", "[REDACTED]"),
    ("content_filter", "allow", "Joanna", "[REDACTED]"),  # only watches
])
async def test_the_guardrail_log_holds_the_placeholder(
    guardrail_log, monkeypatch, scan, kind, action, found, placeholder, kept,
):
    _config(monkeypatch, ON if kept else OFF, [_rule(kind, action)])
    try:
        await scan()
    except HTTPException as refused:
        assert action == "block" and refused.status_code == 400
    (row,) = guardrail_log
    assert row["matched_text"] == (placeholder if kept else found)
    assert row["entity_type"] == ("PERSON" if kind == "pii" else "names")


async def test_the_placeholder_is_in_the_organizations_format(guardrail_log, monkeypatch):
    settings = {**ON, "pii_replacement_format": "{ENTITY_TYPE}", "content_filter_replacement": "***"}
    _config(monkeypatch, settings, [_rule("pii", "mask"), _rule("content_filter", "mask")])
    await _chat()
    assert sorted(row["matched_text"] for row in guardrail_log) == ["***", "{PERSON}"]


@either_store
async def test_the_gateways_own_words_for_a_failed_scan_stay(guardrail_log, monkeypatch, kept):
    def broken(**_kwargs):
        raise RuntimeError(QUOTED)

    monkeypatch.setattr(presidio_engine, "analyze_text", broken)
    _config(monkeypatch, ON if kept else OFF, [_rule("pii", "mask")])
    with pytest.raises(HTTPException):
        await _chat()
    assert [row["matched_text"] for row in guardrail_log] == ["PII scan failed"]


@either_store
@pytest.mark.parametrize("call", ["/v1", "in-app"])
async def test_the_guardrail_log_of_embeddings(guardrail_log, monkeypatch, call, kept):
    async def result(value):
        return value

    _config(monkeypatch, ON if kept else OFF, [_rule("content_filter", "block")])
    monkeypatch.setattr(proxy, "_extract_virtual_key", lambda _request: result({"id": 3, "organization_id": 1}))
    monkeypatch.setattr(proxy, "resolve_endpoint_for_key", lambda *_args: result(dict(v1_calls.ENDPOINT)))
    monkeypatch.setattr(proxy, "enforce_rate_limits", lambda *_args: result(None))
    monkeypatch.setattr(tenant_proxy, "resolve_endpoint", lambda *_args: result(dict(app_calls.ENDPOINT)))
    with pytest.raises(HTTPException) as refused:
        if call == "/v1":
            body = proxy.ProxyEmbeddingRequest(model="prod", input=NAME)
            await proxy.proxy_embeddings(SimpleNamespace(headers={}), body)
        else:
            await tenant_proxy.tenant_embedding(1, "prod", [NAME], user_id=2)
    assert refused.value.status_code == 400
    assert [row["matched_text"] for row in guardrail_log] == ["[REDACTED]" if kept else "Joanna"]


# ─── Log lines of the scan ───────────────────────────────────────────────────

@either_store
@pytest.mark.parametrize("broken, line", [
    ("analyze_text", "Presidio analysis failed: "),
    ("too_long", "PII scan refused: "),
    ("regex", "Regex execution failed: "),
    ("pattern", "Content filter rule 'names' failed: "),
    ("log", "Failed to log guardrail detection: "),
])
async def test_the_scan_logs_no_text(guardrail_log, monkeypatch, caplog, broken, line, kept):
    def fail(*_args, **_kwargs):
        raise (presidio_engine.PiiTextTooLong if broken == "too_long" else ValueError)(QUOTED)

    if broken in ("analyze_text", "too_long"):
        monkeypatch.setattr(presidio_engine, "analyze_text", fail)
    elif broken == "regex":
        monkeypatch.setattr(guardrail_service, "_iter_windowed", fail)
    elif broken == "pattern":
        monkeypatch.setattr(guardrail_service, "_get_compiled_pattern", fail)
    else:
        monkeypatch.setattr(proxy_service, "get_db", _broken_db)
    kind = "pii" if broken in ("analyze_text", "too_long") else "content_filter"
    _config(monkeypatch, ON if kept else OFF, [_rule(kind, "mask")])
    try:
        await _chat()
    except HTTPException:
        pass
    logged = _only_line(caplog, line).getMessage()
    assert ("Joanna" in logged) is not kept
    assert ("PiiTextTooLong" if broken == "too_long" else "ValueError") in logged or not kept
    assert not kept or "Joanna" not in caplog.text


def test_the_redaction_worker_logs_no_text(monkeypatch, caplog):
    """It only has text of organizations whose store is on, and is not told so."""
    def broken(**_kwargs):
        raise RuntimeError(QUOTED)

    monkeypatch.setattr(presidio_engine, "is_available", lambda: True)
    monkeypatch.setattr(presidio_engine, "analyze_text", broken)
    monkeypatch.setattr(log_redaction, "_engine_entities", frozenset({"PERSON"}))
    formats = {"pii_replacement_format": "<ENTITY_TYPE>", "content_filter_replacement": "[REDACTED]"}
    try:
        log_redaction._redact((f"for {NAME}", (), [], formats))
    except Exception:
        pass  # the worker loop logs its type
    assert "Joanna" not in caplog.text


# ─── The cache ───────────────────────────────────────────────────────────────

async def _store(monkeypatch, error=None, **more):
    stored = []

    async def result(value):
        return value

    async def store(**entry):
        if error:
            raise error
        stored.append(entry)

    monkeypatch.setattr(cache_service, "global_cache_settings", lambda _org_id: result({}))
    monkeypatch.setattr(cache_service, "get_cache_entry_count", lambda _org_id: result(0))
    monkeypatch.setattr(cache_service, "store_cached_response", store)
    await cache_service.store_in_cache(
        organization_id=1, endpoint_id=7, prompt_hash="h" * 64, model="m",
        messages=[{"role": "user", "content": f"for {NAME}"}], response_body="{}", prompt_tokens=1,
        completion_tokens=1, total_tokens=2, cost_usd=0.1, ttl_seconds=60, **more,
    )
    return stored


@pytest.mark.parametrize("more, preview", [
    ({}, f"for {NAME}"), ({"prompt_kept": False}, f"for {NAME}"), ({"prompt_kept": True}, ""),
])
async def test_the_preview_of_a_cache_entry(monkeypatch, more, preview):
    (entry,) = await _store(monkeypatch, **more)
    assert entry["prompt_preview"] == preview


@either_store
async def test_a_cache_entry_that_cannot_be_stored(monkeypatch, caplog, kept):
    await _store(monkeypatch, ValueError(QUOTED), prompt_kept=kept)
    said = "ValueError (organization_id=1, endpoint_id=7)" if kept else QUOTED
    assert _only_line(caplog, "Cache store failed").getMessage() == f"Cache store failed (non-fatal): {said}"


async def _nothing(*_args):
    return None


@either_store
async def test_v1_says_whether_the_prompt_is_kept(v1, kept):
    entries = []

    async def store_in_cache(**entry):
        entries.append(entry)

    v1.settings["store_raw_prompts"] = kept
    v1.cached()
    v1.patch.setattr(proxy, "check_cache", _nothing)
    v1.patch.setattr(proxy, "store_in_cache", store_in_cache)
    await v1.call()
    assert [entry["prompt_kept"] for entry in entries] == [kept]


# ─── Log lines of a call ─────────────────────────────────────────────────────

@pytest.fixture
async def v1(monkeypatch):
    yield v1_calls.Gateway(monkeypatch)
    await detached.wait_for_stream_accounting()
    await spend_writer.stop(timeout=5)


@pytest.fixture
async def in_app(monkeypatch):
    yield app_calls.Gateway(monkeypatch)
    await detached.wait_for_stream_accounting()


@either_store
async def test_a_provider_error_on_v1_chat(v1, caplog, kept):
    v1.settings["store_raw_prompts"] = kept
    v1.patch.setattr(proxy, "chat_completion", _refuse)
    with pytest.raises(HTTPException) as refused:
        await v1.call()
    assert (refused.value.status_code, refused.value.detail) == (502, "LLM provider request failed")
    said = "BadRequestError 400 (organization_id=1, endpoint_id=7)" if kept else str(_refusal())
    record = _only_line(caplog, "LLM provider error")
    assert record.getMessage() == f"LLM provider error: {said}"
    assert not record.exc_info


@either_store
async def test_a_provider_error_in_a_v1_stream(v1, caplog, kept):
    v1.settings["store_raw_prompts"] = kept
    v1.patch.setattr(proxy, "stream_chat_completion", _refuse_stream)
    assert await v1.read_stream() == [f"data: {json.dumps({'error': 'LLM provider stream failed'})}\n\n"]
    said = "BadRequestError 400 (organization_id=1, endpoint_id=7)" if kept else str(_refusal())
    assert _only_line(caplog, "Stream error").getMessage() == f"Stream error: {said}"


def _unreadable(*_args, **_kwargs):
    raise ValueError(QUOTED)


async def _read_and_leave(stream):
    """Read the first chunk and go."""
    assert await stream.__anext__()
    await stream.aclose()


@either_store
async def test_the_other_lines_of_a_v1_stream(v1, caplog, kept):
    v1.settings["store_raw_prompts"] = kept
    v1.patch.setattr(proxy, "calculate_stream_cost", _unreadable)
    v1.patch.setattr(proxy, "_merge_tool_call_deltas", _unreadable)
    v1.stream(*v1_calls.STREAM[:1], then=v1_calls._hang)
    response = await v1.call(stream=True)
    await _read_and_leave(response.body_iterator)
    v1.stream(*v1_calls.STREAM[:1])
    await v1.read_stream()
    await v1.settled()
    said = "ValueError (organization_id=1, endpoint_id=7)" if kept else QUOTED
    assert _only_line(caplog, "Could not estimate").getMessage().endswith(f": {said}")
    assert _only_line(caplog, "Could not parse").getMessage().endswith(f": {said}")


@pytest.mark.parametrize("settings", [ON, OFF, {}, None], ids=["on", "off", "no settings", "unknown"])
async def test_a_provider_error_of_v1_embeddings(v1, caplog, settings):
    async def config(_org_id):
        if settings is None:
            raise RuntimeError("database down")
        return [], settings

    v1.patch.setattr(proxy_service, "get_guardrail_config", config)
    v1.patch.setattr(proxy, "embedding", _refuse)
    with pytest.raises(HTTPException) as refused:
        await proxy.proxy_embeddings(
            SimpleNamespace(headers={}), proxy.ProxyEmbeddingRequest(model="prod", input=NAME))
    assert (refused.value.status_code, refused.value.detail) == (502, "Embedding request failed")
    hidden = settings in (ON, None)  # not known: without the text
    said = "BadRequestError 400 (organization_id=1, endpoint_id=7)" if hidden else str(_refusal())
    assert _only_line(caplog, "Embedding error").getMessage() == f"Embedding error: {said}"


@either_store
async def test_the_other_lines_of_an_in_app_call(in_app, caplog, kept):
    in_app.settings["store_raw_prompts"] = kept
    in_app.endpoint["prompt_id"] = 9
    in_app.patch.setattr(tenant_proxy, "_resolve_prompt_by_label", _unreadable)
    in_app.patch.setattr(tenant_proxy, "calculate_stream_cost", _unreadable)
    in_app.patch.setattr(tenant_proxy, "reconcile_budget", _unreadable)
    in_app.provider("data: {broken\n\n", then=app_calls._hang)
    await _read_and_leave(in_app.stream())
    await in_app.settled()
    lines = {
        "Failed to resolve prompt template: ": "ValueError (organization_id=1, endpoint_id=7)",
        "Failed to reconcile budget: ": "ValueError (organization_id=1)",
        "Could not estimate the cost of a cut-off stream: ": "ValueError (organization_id=1, endpoint_id=7)",
        "Could not parse stream chunk for logging: ": "JSONDecodeError (organization_id=1, endpoint_id=7)",
    }
    for line, said in lines.items():
        message = _only_line(caplog, line).getMessage()
        assert message == line + said if kept else ("Joanna" in message or "Expecting" in message)
    assert ("Joanna" in caplog.text) is not kept


@either_store
async def test_a_failed_attempt_whose_budget_cannot_be_settled(in_app, caplog, kept):
    in_app.settings["store_raw_prompts"] = kept
    in_app.patch.setattr(tenant_proxy, "reconcile_budget", _unreadable)
    in_app.provider(failures=1)
    with pytest.raises(HTTPException):
        await in_app.call()
    await in_app.settled()
    said = "ValueError (organization_id=1)" if kept else QUOTED
    assert _only_line(caplog, "Failed to reconcile").getMessage() == f"Failed to reconcile budget: {said}"


@either_store
async def test_the_spend_writer_settles_without_text(monkeypatch, caplog, kept):
    async def log_spend(**_spend):
        pass

    monkeypatch.setattr(spend_writer, "log_spend", log_spend)
    monkeypatch.setattr(spend_writer, "reconcile_budget", _unreadable)
    metadata = {"raw_prompt_ref": "r"} if kept else {}
    await spend_writer.write([SimpleNamespace(
        spend={"organization_id": 1, "cost_usd": 0.1, "metadata": metadata}, estimated_cost=0.1)])
    said = "ValueError (organization_id=1)" if kept else QUOTED
    assert _only_line(caplog, "Failed to settle").getMessage() == f"Failed to settle the budget of a call: {said}"


@either_store
async def test_a_failed_prompt_test(v1, caplog, kept):
    async def endpoint(**_kwargs):
        return dict(v1_calls.ENDPOINT)

    _config(v1.patch, ON if kept else OFF)
    v1.patch.setattr(prompts, "resolve_endpoint_for_key", endpoint)
    v1.patch.setattr(prompts, "stream_chat_completion", _refuse_stream)
    body = prompts.TestPromptRequest(
        content=[{"role": "user", "content": "for {{who}}"}], variables={"who": NAME}, endpoint_slug="prod")
    response = await prompts.test_prompt(SimpleNamespace(state=SimpleNamespace(organization_id=1)), body)
    answer = [chunk async for chunk in response.body_iterator]
    assert answer == [f"data: {json.dumps({'error': 'Stream failed. Please try again.'})}\n\n", "data: [DONE]\n\n"]
    record = _only_line(caplog, "prompt test stream failed")
    assert bool(record.exc_info) is not kept
    said = "BadRequestError 400 (organization_id=1, endpoint_id=7)" if kept else str(_refusal())
    assert record.getMessage() == f"prompt test stream failed: {said}"
    assert ("Joanna" in caplog.text) is not kept


# ─── The backend's own calls: no organization is known ───────────────────────

INTERNAL = SimpleNamespace(headers={"x-provider-key": "sk-test"})


async def test_a_refused_internal_call_logs_the_type_and_status_only(monkeypatch, caplog):
    monkeypatch.setattr(completions, "chat_completion", _refuse)
    body = completions.CompletionRequest(model="gpt-4o", messages=[{"role": "user", "content": NAME}])
    response = await completions.chat_completions(INTERNAL, body)
    # The answer is what it was
    assert response.status_code == 502
    assert json.loads(response.body)["error"] == {
        "type": "BadRequestError", "status_code": 400, "message": str(_refusal())}
    assert _only_line(caplog, "Provider call failed").getMessage() == "Provider call failed: BadRequestError 400"
    assert "Joanna" not in caplog.text


@pytest.mark.parametrize("path, body", [
    ("/v1/chat/completions", {"model": "gpt-4o", "messages": [{"role": "user", "content": NAME}], "stream": True}),
    ("/v1/embeddings", {"model": "text-embedding-3-small", "input": [NAME]}),
])
async def test_an_internal_call_nothing_catches(monkeypatch, path, body):
    async def refuse(**_kwargs):
        raise _refusal()

    monkeypatch.setattr(completions, "stream_chat_completion", _refuse_stream)
    monkeypatch.setattr(completions, "embedding", refuse)
    _status, printed = await _served(completions.router, path, body, {"x-provider-key": "sk-test"})
    assert "BadRequestError 400" in printed and "Joanna" not in printed


# ─── Errors nothing catches: the server prints their traceback ───────────────

async def _served(router, path, body, headers=None):
    """The status and the traceback uvicorn prints, "" without one. The app has
    the gateway's own tenant middleware, which raises an error again."""
    app = FastAPI()
    app.add_middleware(TenantMiddleware)
    app.include_router(router)
    status, printed = None, ""

    async def watched(scope, receive, send):
        nonlocal status, printed

        async def sent(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await app(scope, receive, sent)
        except Exception as error:
            printed = "".join(traceback.format_exception(error))

    transport = httpx.ASGITransport(app=watched, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://gateway") as client:
        try:
            await client.post(path, json=body, headers=headers or {})
        except Exception:
            pass  # the answer was cut off
    return status, printed


IN_APP = {"x-organization-id": "1", "x-user-id": "2", "x-role": "Admin"}
IN_APP_BODY = {"endpoint_slug": "prod", "messages": app_calls.SENT}


@either_store
async def test_a_provider_error_of_an_in_app_stream(in_app, kept):
    """The answer has begun, so nothing can say 502: the server prints the error."""
    _config(in_app.patch, ON if kept else OFF)
    in_app.settings["store_raw_prompts"] = kept
    in_app.provider(app_calls.CHUNK, then=app_calls._fail)
    status, printed = await _served(tenant_chat.router, "/chat/stream", IN_APP_BODY, IN_APP)
    assert status == 200
    assert "in tenant_stream_completion" in printed  # where it was raised
    assert not kept or "HTTPException 502 from RuntimeError (organization_id=1)" in printed
    assert (NAME in printed) is not kept


@either_store
@pytest.mark.parametrize("path", ["/chat", "/chat/stream"])
async def test_an_in_app_error_that_came_from_a_provider_error(in_app, path, kept):
    async def broken(*_args):
        raise ValueError("database down")

    _config(in_app.patch, ON if kept else OFF)
    in_app.settings["store_raw_prompts"] = kept
    in_app.add_fallbacks()
    in_app.provider(failures=1)
    in_app.patch.setattr(tenant_proxy, "resolve_endpoint_by_id", broken)
    status, printed = await _served(tenant_chat.router, path, IN_APP_BODY, IN_APP)
    assert status == (500 if path == "/chat" else 200)
    assert "ValueError" in printed
    assert "in tenant_" in printed  # where it was raised
    assert ("(organization_id=1)" in printed) is kept
    assert (NAME in printed) is not kept


@either_store
async def test_a_v1_error_that_came_from_a_provider_error(v1, kept):
    async def broken(*_args):
        raise ValueError("database down")

    async def authenticated(_token):
        return v1.vk

    _config(v1.patch, ON if kept else OFF)
    v1.patch.setattr(proxy, "_extract_virtual_key", EXTRACT_VIRTUAL_KEY)
    v1.patch.setattr(proxy, "authenticate_virtual_key", authenticated)
    v1.endpoint["fallback_endpoint_id"] = 8
    v1.patch.setattr(proxy, "chat_completion", _refuse)
    v1.patch.setattr(proxy, "resolve_endpoint_by_id", broken)
    status, printed = await _served(
        proxy.router, "/v1/chat/completions", {"model": "prod", "messages": v1_calls.SENT},
        {"authorization": "Bearer sk-vw-test"})
    assert status == 500
    assert "ValueError" in printed and "in _handle_completion" in printed
    assert (NAME in printed) is not kept


EXTRACT_VIRTUAL_KEY = proxy._extract_virtual_key
