"""What guardrails cover: every role but the assistant's, text of any length,
and the variables of a prompt template. No live services."""

import re
import threading
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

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
