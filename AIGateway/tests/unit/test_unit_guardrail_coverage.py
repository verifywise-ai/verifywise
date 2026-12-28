"""What guardrails cover: every role but the assistant's, text of any length,
and the variables of a prompt template. No live services."""

import re
import threading
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from routers import tenant_chat
from services import guardrail_service as gs
from services import mcp_approval_match, mcp_guardrail_service, proxy_service, tenant_proxy

ORG = 1
BLOCK = {"id": 1, "guardrail_type": "content_filter", "name": "word",
         "config": {"type": "keyword", "pattern": "SECRETWORD"}, "action": "block"}
MASK = {**BLOCK, "id": 2, "action": "mask"}
CAP = gs.REDOS_SCAN_CAP


@pytest.fixture
def rules(monkeypatch):
    """Sets the organization's rules; returns the detections logged."""
    logged = []

    async def log(**kwargs):
        logged.append(kwargs)

    monkeypatch.setattr(proxy_service, "_log_guardrail_detection", log)

    def use(*active):
        async def config(_org_id):
            return list(active), {}

        monkeypatch.setattr(proxy_service, "get_guardrail_config", config)
        return logged

    return use


# ─── Roles ───────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("role", ["user", "tool", "function", "system", "developer", "anything", None])
async def test_a_blocked_word_is_refused_in_every_role_a_caller_writes(rules, role):
    rules(BLOCK)
    with pytest.raises(HTTPException) as refused:
        await proxy_service.run_guardrails(ORG, [{"role": role, "content": "SECRETWORD"}], 1)
    assert refused.value.status_code == 400


async def test_a_system_message_is_masked(rules):
    rules(MASK)
    messages = [{"role": "system", "content": [{"type": "text", "text": "about SECRETWORD"}]}]
    out = await proxy_service.run_guardrails(ORG, messages, 1)
    assert out[0]["content"][0]["text"] == "about [REDACTED]"


async def test_assistant_turns_still_pass_through(rules):
    rules(BLOCK)
    messages = [{"role": "assistant", "content": "SECRETWORD"}]
    assert await proxy_service.run_guardrails(ORG, messages, 1) == messages


# ─── Long text ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize("before", [
    CAP - 5,                            # across the end of the first window
    CAP - gs.REDOS_SCAN_OVERLAP - 5,    # across the start of the second
    CAP - gs.REDOS_SCAN_OVERLAP,        # exactly at the start of the second
    CAP,
    CAP * 3 + 17,
])
def test_a_match_is_found_once_wherever_it_is(before):
    text = " " * before + "SECRETWORD" + " " * 100
    result = gs.scan_text(text, [MASK], {})
    assert [(d.start, d.end) for d in result.detections] == [(before, before + 10)]
    assert result.masked_text == " " * before + "[REDACTED]" + " " * 100


def test_windows_find_what_one_scan_finds():
    text = "".join(f"id-{n} " for n in range(30_000))  # about 260,000 characters
    pattern = re.compile(r"\bid-\d+7\b")
    windowed = gs._run_regex_safe(pattern, text)
    assert len(text) > CAP * 3
    assert windowed == gs._run_regex_safe(pattern, text, strict=True)


def test_a_window_start_is_not_a_line_start_or_word_boundary():
    text = "x" * (CAP * 2)
    assert gs._run_regex_safe(re.compile(r"^x{3}"), text) == [gs.TextMatch(0, 3, "xxx")]
    assert gs._run_regex_safe(re.compile(r"\bx{3}"), text) == [gs.TextMatch(0, 3, "xxx")]


def test_a_match_longer_than_a_window_is_covered_whole():
    text = "a" * (CAP * 2 + 10)
    result = gs.scan_text(text, [{**MASK, "config": {"type": "regex", "pattern": "a+"}}], {})
    assert result.masked_text == "[REDACTED]"


def test_a_prompt_injection_after_the_first_window_is_found():
    text = " " * (CAP + 10) + "jailbreak"
    assert mcp_guardrail_service._check_prompt_injection(text) == ["jailbreak"]


async def test_long_tool_input_is_checked_off_the_event_loop(monkeypatch):
    threads = []

    def spy(module, name):
        real = getattr(module, name)

        def check(*args, **kwargs):
            threads.append(threading.current_thread())
            return real(*args, **kwargs)

        monkeypatch.setattr(module, name, check)

    spy(mcp_guardrail_service, "_check_prompt_injection")
    spy(mcp_approval_match, "_matches")
    arguments = {"command": " " * (CAP + 10) + "jailbreak"}

    injection = {"id": 4, "name": "injection", "rule_type": "prompt_injection", "config": {}, "action": "block"}
    result = await mcp_guardrail_service.scan_tool_input(
        ORG, "run", arguments, agent_key_id=1,
        input_rules=SimpleNamespace(rules=[injection], settings={}),
    )
    assert result.blocked

    approval = {"id": 5, "name": "ask", "config": {"type": "keyword", "pattern": "jailbreak"}}

    @asynccontextmanager
    async def db():
        async def execute(*_args):
            return SimpleNamespace(mappings=lambda: SimpleNamespace(fetchall=lambda: [approval]))

        yield SimpleNamespace(execute=execute)

    monkeypatch.setattr(mcp_approval_match, "get_db", db)
    assert await mcp_approval_match.check_require_approval(ORG, "run", arguments, agent_key_id=1) == approval

    assert len(threads) == 2
    assert threading.current_thread() not in threads


SLOW = {**BLOCK, "id": 6, "config": {"type": "keyword", "pattern": "nothing"}}


@pytest.mark.parametrize("on_error", ["allow", "block"])
def test_text_the_regexes_cannot_finish_in_time_is_refused(monkeypatch, on_error):
    monkeypatch.setattr(gs, "REGEX_SCAN_SECONDS", -1)
    settings = {"content_filter_on_error": on_error}
    assert gs.scan_text("x" * (CAP + 1), [SLOW], settings).blocked
    # Text of one window is as before
    assert not gs.scan_text("x" * CAP, [SLOW], settings).blocked


def test_a_command_too_slow_to_check_asks_for_approval(monkeypatch):
    monkeypatch.setattr(gs, "REGEX_SCAN_SECONDS", -1)
    assert mcp_approval_match._matches(SLOW["config"], "x" * (CAP + 1))
    assert not mcp_approval_match._matches(SLOW["config"], "x" * CAP)


# ─── Template variables ──────────────────────────────────────────────────────

ENDPOINT = {"id": 5, "prompt_id": 9, "system_prompt": "Endpoint prompt"}
CHAT = [{"role": "user", "content": "hello"}]


@pytest.fixture
def template(monkeypatch):
    async def by_label(*_args):
        return {"content": [{"role": "system", "content": "Customer: {{name}} {{plan}}"}]}

    monkeypatch.setattr(tenant_proxy, "_resolve_prompt_by_label", by_label)


async def test_a_blocked_variable_refuses_the_call(rules, template):
    rules(BLOCK)
    with pytest.raises(HTTPException) as refused:
        await tenant_proxy.build_final_messages(ORG, ENDPOINT, CHAT, {"name": "SECRETWORD"})
    assert refused.value.status_code == 400


async def test_a_masked_variable_reaches_the_model_masked(rules, template):
    logged = rules(MASK)
    messages, tags = await tenant_proxy.build_final_messages(
        ORG, ENDPOINT, CHAT, {"name": "SECRETWORD", "plan": 3, "team": "sales"},
    )
    assert messages == [{"role": "system", "content": "Customer: [REDACTED] 3"}, *CHAT]
    # Values that fill the template are prompt text, not tags.
    assert tags == {"team": "sales"}
    assert [entry["endpoint_id"] for entry in logged] == [5]


async def test_a_variable_cannot_pull_in_an_unscanned_one(rules, template):
    rules(BLOCK)
    messages, tags = await tenant_proxy.build_final_messages(
        ORG, ENDPOINT, CHAT, {"name": "{{hidden}}", "hidden": "SECRETWORD"},
    )
    assert "SECRETWORD" not in str(messages)
    assert tags == {"hidden": "SECRETWORD"}


async def test_a_template_that_cannot_be_read_stores_no_metadata(rules, monkeypatch):
    rules()

    async def broken(*_args):
        raise RuntimeError("database down")

    monkeypatch.setattr(tenant_proxy, "_resolve_prompt_by_label", broken)
    messages, tags = await tenant_proxy.build_final_messages(ORG, ENDPOINT, CHAT, {"name": "Ada"})
    assert messages == [{"role": "system", "content": "Endpoint prompt"}, *CHAT]
    assert tags == {}


async def test_without_a_template_metadata_stays_tags(rules):
    rules()
    messages, tags = await tenant_proxy.build_final_messages(ORG, {"id": 5}, CHAT, {"team": "sales"})
    assert (messages, tags) == (CHAT, {"team": "sales"})


async def test_a_variable_is_scanned_with_the_words_around_it(rules, template):
    rules({**MASK, "config": {"type": "regex", "pattern": r"Customer: \d+"}})
    messages, _ = await tenant_proxy.build_final_messages(ORG, ENDPOINT, CHAT, {"name": 555, "plan": "x"})
    assert messages[0]["content"] == "Customer: [REDACTED] x"


async def test_the_templates_own_text_never_blocks(rules, monkeypatch):
    rules(BLOCK)

    async def by_label(*_args):
        return {"content": [{"role": "system", "content": "SECRETWORD for {{name}}"}]}

    monkeypatch.setattr(tenant_proxy, "_resolve_prompt_by_label", by_label)
    messages, _ = await tenant_proxy.build_final_messages(ORG, ENDPOINT, CHAT, {"name": "Ada"})
    assert messages[0]["content"] == "SECRETWORD for Ada"


async def test_a_variable_in_an_assistant_message_is_scanned(rules, monkeypatch):
    rules(BLOCK)

    async def by_label(*_args):
        return {"content": [{"role": "assistant", "content": "Hi {{name}}"}]}

    monkeypatch.setattr(tenant_proxy, "_resolve_prompt_by_label", by_label)
    with pytest.raises(HTTPException):
        await tenant_proxy.build_final_messages(ORG, ENDPOINT, CHAT, {"name": "SECRETWORD"})


async def test_an_unpublished_prompt_stores_no_metadata(rules, monkeypatch):
    rules()

    async def none(*_args):
        return None

    monkeypatch.setattr(tenant_proxy, "_resolve_prompt_by_label", none)
    messages, tags = await tenant_proxy.build_final_messages(ORG, ENDPOINT, CHAT, {"name": "Ada"})
    assert messages == [{"role": "system", "content": "Endpoint prompt"}, *CHAT]
    assert tags == {}


@pytest.mark.parametrize("streamed", [False, True])
async def test_a_fallback_does_not_store_the_first_templates_values(rules, template, monkeypatch, streamed):
    rules()
    rows, estimates = [], []
    first = {"id": 5, "slug": "a", "model": "m", "provider": "openai", "decrypted_key": "k",
             "prompt_id": 9, "fallback_endpoint_id": 6, "max_tokens": 100}
    second = {"id": 6, "slug": "b", "model": "m2", "provider": "openai", "decrypted_key": "k"}

    async def resolve(_org, slug, _role=None):
        return first if slug == "a" else second

    async def by_id(*_args):
        return second

    async def finalize(_org, endpoint_id, *_args, metadata=None, **_kwargs):
        rows.append((endpoint_id, metadata))

    async def chat(model, **_kwargs):
        if model == "m":
            raise RuntimeError("down")
        return {"choices": [{"message": {"content": "ok"}}]}

    async def stream(model, **_kwargs):
        if model == "m":
            raise RuntimeError("down")
        yield "data: [DONE]\n\n"

    async def allowed(*_args):
        return True

    def estimate(_endpoint, _messages, max_tokens=None):
        estimates.append(max_tokens)
        return 0.0

    for name, fake in {"resolve_endpoint": resolve, "resolve_endpoint_by_id": by_id, "_finalize_spend": finalize,
                       "get_guardrail_config": proxy_service.get_guardrail_config,  # the fixture's
                       "chat_completion": chat, "stream_chat_completion": stream, "check_org_budget": allowed,
                       "estimate_endpoint_prompt_cost": estimate}.items():
        monkeypatch.setattr(tenant_proxy, name, fake)

    call = dict(user_id=1, metadata={"name": "Ada", "team": "sales"})
    if streamed:
        assert [c async for c in tenant_proxy.tenant_stream_completion(ORG, "a", CHAT, **call)]
    else:
        await tenant_proxy.tenant_chat_completion(ORG, "a", CHAT, **call)

    assert rows == [(5, None), (6, {"team": "sales"})]
    # The estimate uses the endpoint's own output limit
    assert estimates == [100, 4096]


def _filled(before, value, after=""):
    return before + value + after, [(len(before), len(before) + len(value))]


def _regex(pattern, action="block"):
    return {**BLOCK, "id": 8, "action": action, "config": {"type": "regex", "pattern": pattern}}


@pytest.mark.parametrize("pattern, filled, blocked", [
    # Found in the value alone, although the template hides its edge
    (r"\b[1-9]\d{10}\b", _filled("Look up customer_", "12345678901"), True),
    (r"^\d{6}$", _filled("Code: ", "123456", "."), True),
    # An anchored lookahead matches at the start of the text, not at the value
    (r"^(?=.*\bprod\b)(?=.*\bdelete\b)", _filled("Task: ", "delete the prod database"), True),
    (r"^(?=.*\bprod\b)(?=.*\bdelete\b)", _filled("On prod: ", "delete it"), True),
    # Only the value and the words before it together
    (r"phone \d+", _filled("phone ", "555"), True),
    # The template matches by itself
    (r"confidential.*", _filled("Keep this confidential. Customer: ", "Ada"), False),
    (r"^(?=.*confidential)", _filled("", "Ada", " is confidential"), False),
    (r"confidential", _filled("", "Ada", " is confidential"), False),
    (r"phone \d+", _filled("phone 1 ", "Ada"), False),
])
def test_only_what_a_value_causes_counts(pattern, filled, blocked):
    text, spans = filled
    assert gs.scan_text(text, [_regex(pattern)], {}, within=spans).blocked is blocked


def test_masking_a_value_leaves_the_template_and_reports_it_once():
    text, spans = _filled("Secret: ", "SECRETWORD", " end")
    result = gs.scan_text(text, [_regex(r"(Secret: )?SECRETWORD( end)?", "mask")], {}, within=spans)
    assert result.masked_text == "Secret: [REDACTED] end"
    assert [d.matched_text for d in result.detections] == ["SECRETWORD"]


def test_a_value_split_over_two_variables_is_found():
    assert gs.scan_text("SECRETWORD", [BLOCK], {}, within=[(0, 6), (6, 10)]).blocked


def test_a_long_template_does_not_count_against_the_value(monkeypatch):
    monkeypatch.setattr(gs, "REGEX_SCAN_SECONDS", -1)
    text, spans = _filled("x " * CAP, "a short question")
    assert not gs.scan_text(text, [BLOCK], {}, within=spans).blocked


@pytest.mark.parametrize("value", ["1000", -5, 0, True, 1.5, 128001])
async def test_an_output_limit_that_is_no_number_in_range_is_refused(monkeypatch, value):
    async def body():
        return {"endpoint_slug": "a", "messages": CHAT, "max_tokens": value}

    for name in ("get_org_id", "get_user_id", "get_role_id"):
        monkeypatch.setattr(tenant_chat, name, lambda _request: 1)
    for route in (tenant_chat.chat_completion, tenant_chat.chat_completion_stream):
        with pytest.raises(HTTPException) as refused:
            await route(SimpleNamespace(json=body))
        assert refused.value.status_code == 400
