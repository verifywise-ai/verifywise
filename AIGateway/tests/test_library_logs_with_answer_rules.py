"""With a rule for answers, LiteLLM and openai log nothing a provider said, on every
route that checks answers; without one they log as before.

The real LiteLLM and a provider on this machine; the database, Redis and the
budget are fakes."""

import json
import logging
import os
import sys

import litellm
import pytest
from messages_test_support import ANSWER, BEGIN, END, event, failure, gateway, provider  # noqa: F401 (the fixtures)
from test_tenant_answer_scan import CHAT, STREAM, TEST, App

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services import library_logs, llm_service, proxy_service, tenant_proxy  # noqa: E402

WORD = "SECRETWORD"
USAGE = {"prompt_tokens": 11, "completion_tokens": 7, "total_tokens": 18}
HELD = "LiteLLM and openai log at INFO or above"


def _rules(scope="output"):
    return [{"id": 1, "guardrail_type": "content_filter", "name": "word", "scope": scope, "action": "block",
             "config": {"type": "keyword", "pattern": WORD}}]


def _chat_answer(text):
    return {"id": "c", "object": "chat.completion", "created": 1, "model": "gpt-4o", "usage": USAGE,
            "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": text}}]}


def _chat_stream(*texts, end=True):
    def chunk(delta, finish=None):
        choice = {"index": 0, "delta": delta, "finish_reason": finish}
        return b"data: " + json.dumps({"id": "c", "object": "chat.completion.chunk", "created": 1, "model": "gpt-4o",
                                       "choices": [choice]}).encode() + b"\n\n"

    return [*(chunk({"role": "assistant", "content": text}) for text in texts),
            *([chunk({}, "stop"), b"data: [DONE]\n\n"] if end else [])]


def _messages_stream(*texts, end=True):
    return [BEGIN, event("content_block_start", index=0, content_block={"type": "text", "text": ""}),
            *(event("content_block_delta", index=0, delta={"type": "text_delta", "text": text}) for text in texts),
            *([event("content_block_stop", index=0), *END] if end else [])]


class Routes:
    """Every route that checks answers, in front of the same provider."""

    def __init__(self, gateway, app, provider):
        self._gateway, self._app, self._provider = gateway, app, provider
        openai = {"model": "openai/gpt-4o", "provider": "openai", "decrypted_key": "sk-test",
                  "api_base": f"http://127.0.0.1:{provider.server_port}/v1"}
        gateway.endpoints[8] = {**gateway.endpoints[7], **openai, "id": 8, "slug": "chat"}
        app.endpoints[7].update(openai)

    async def ask(self, route, rules, answer):
        self._provider.answers = [answer]
        self._gateway.rules, self._app.config = rules, (rules, self._gateway.settings)
        if route in (CHAT, STREAM, TEST):
            return await self._app.post(route)
        path, stream = route
        return await self._gateway.post(path=path, stream=stream, **({} if path == "/v1/messages" else {"model": "chat"}))


@pytest.fixture
def routes(library, gateway, provider, monkeypatch):  # noqa: F811
    litellm.set_verbose = litellm._logging.set_verbose = True
    app = App(monkeypatch)
    for name in ("chat_completion", "stream_chat_completion"):
        monkeypatch.setattr(tenant_proxy, name, getattr(llm_service, name))
    monkeypatch.setattr(proxy_service, "log_detections", _nothing)
    return Routes(gateway, app, provider)


async def _nothing(*_args, **_kwargs):
    pass


ROUTES = {
    "chat completions": ("/v1/chat/completions", False),
    "chat completions, streamed": ("/v1/chat/completions", True),
    "messages": ("/v1/messages", False),
    "messages, streamed": ("/v1/messages", True),
    "in-app chat": CHAT,
    "in-app chat, streamed": STREAM,
    "prompt test": TEST,
}
every_route = pytest.mark.parametrize("name", ROUTES)


def _said(name, how):
    """What the provider answers, with the word in it."""
    of_messages, streamed = "messages" in name, "streamed" in name or name == "prompt test"
    if how == "an error":
        return 400, failure("invalid_request_error", f"bad tool call {WORD}"), {}
    if how == "no JSON":
        return 200, f"<html>{WORD}</html>", {}
    stream = _messages_stream if of_messages else _chat_stream
    if how == "an error halfway":
        late = failure("api_error", WORD)
        return [*stream(f"a {WORD}", end=False), event("error", error=late["error"]) if of_messages else
                b"data: " + json.dumps({"error": {"message": WORD, "type": "server_error", "code": 500}}).encode() + b"\n\n"]
    if streamed:
        return stream(f"a {WORD}", " b")
    return {**ANSWER, "content": [{"type": "text", "text": f"a {WORD}"}]} if of_messages else _chat_answer(f"a {WORD}")


def _printed(caplog, capfd):
    printed = capfd.readouterr()
    return "".join(str(vars(record)) for record in caplog.records) + caplog.text + printed.out + printed.err


@every_route
@pytest.mark.parametrize("how", ["an answer", "an error", "an error halfway", "no JSON"])
async def test_nothing_a_provider_said_is_logged(routes, caplog, capfd, name, how):
    """Also of the first call, so they are held before the provider is asked."""
    response = await routes.ask(ROUTES[name], _rules(), _said(name, how))
    assert WORD not in response.text
    assert WORD not in _printed(caplog, capfd)
    assert HELD in caplog.text


@every_route
async def test_without_a_rule_for_answers_they_log_as_before(routes, caplog, capfd, name):
    for rules in ([], _rules("input")):
        caplog.clear()
        await routes.ask(ROUTES[name], rules, _said(name, "an answer"))
        assert WORD in _printed(caplog, capfd)
        assert HELD not in caplog.text and library_logs._held is False
        assert logging.getLogger("LiteLLM").isEnabledFor(logging.DEBUG)


async def test_they_are_held_once_and_for_all_endpoints(routes, caplog, capfd):
    """Another organization without a rule can share the process, and lines of one
    call can come late."""
    for rules in (_rules(), _rules(), [], _rules()):
        for name in ROUTES:
            await routes.ask(ROUTES[name], rules, _said(name, "an answer"))
    assert sum(HELD in record.getMessage() for record in caplog.records) == 1
    assert not [r for r in caplog.records if r.name.lower().startswith(("litellm", "openai")) and WORD in r.getMessage()]


async def test_a_line_says_why_its_text_is_missing(routes, caplog):
    await routes.ask(ROUTES["messages"], _rules(), _said("messages", "an answer"))
    logging.getLogger("LiteLLM").error("failed: %s", WORD)
    assert "original prompts can be kept or answers are checked" in caplog.records[-1].getMessage()
