"""The prompt routes: a label and a test dataset stay with their own prompt, and
a test request is a gateway request like a Playground one. The provider, the
database and Redis are faked."""

import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from conftest import FakeRedis, FakeResult, FakeSession, make_get_db
from routers import prompts as router
from services import detached, proxy_service, tenant_proxy
from utils import rate_limit

EDITOR = 3
BLOCK = {"id": 1, "guardrail_type": "content_filter", "name": "word",
         "config": {"type": "keyword", "pattern": "SECRETWORD"}, "action": "block"}
COST = f"data: {json.dumps({'choices': [], 'cost_usd': 0.02, 'usage': {'prompt_tokens': 4, 'completion_tokens': 2, 'total_tokens': 6}})}\n\n"
DONE = "data: [DONE]\n\n"


def _content(text):
    return f"data: {json.dumps({'choices': [{'delta': {'content': text}}]})}\n\n"


def _request(role="Editor"):
    return SimpleNamespace(state=SimpleNamespace(organization_id=1, user_id=2, role=role))


def _endpoint(**over):
    return {"id": 7, "slug": "e", "display_name": "E", "provider": "openai", "model": "gpt-4o",
            "max_tokens": None, "temperature": None, "system_prompt": "ENDPOINT SYSTEM PROMPT",
            "rate_limit_rpm": None, "prompt_id": 5, "prompt_label": "production",
            "fallback_endpoint_id": None, "is_active": True, "allowed_role_ids": [1, 2, 3, 4],
            "encrypted_key": "x", "api_base": None, "key_is_active": True, "key_provider": "openai",
            "vertex_project": None, "vertex_location": None, **over}


# ─── Labels and test datasets ────────────────────────────────────────────────


async def test_a_label_for_a_version_that_is_not_the_prompts_is_a_404(monkeypatch):
    async def nothing(**_kwargs):
        return None

    monkeypatch.setattr(router.crud, "assign_label", nothing)
    with pytest.raises(HTTPException) as refused:
        await router.assign_label(_request(), 9, "production", router.AssignLabelRequest(version_id=4))
    assert (refused.value.status_code, refused.value.detail) == (404, "Version not found for this prompt")


async def test_a_label_is_written_only_for_the_organizations_own_prompt_and_version(monkeypatch):
    # tests/test_prompt_ownership_db.py runs the statement itself.
    session = FakeSession()
    monkeypatch.setattr(router.crud, "get_db", make_get_db(session))
    assert await router.crud.assign_label(1, 9, "production", 4) is None
    [(sql, params)] = session.queries
    for condition in ("v.id = :version_id", "v.prompt_id = :prompt_id", "p.organization_id = :org_id"):
        assert condition in sql
    assert (params["org_id"], params["prompt_id"], params["version_id"]) == (1, 9, 4)


async def test_a_test_dataset_for_another_organizations_prompt_is_a_404(monkeypatch):
    created = []

    async def nothing(*_args):
        return None

    async def create(**kwargs):
        created.append(kwargs)

    monkeypatch.setattr(router.crud, "get_prompt_by_id", nothing)
    monkeypatch.setattr(router.crud, "create_test_dataset", create)
    with pytest.raises(HTTPException) as refused:
        await router.create_test_dataset(_request(), 9, router.CreateTestDatasetRequest(name="set"))
    assert (refused.value.status_code, refused.value.detail) == (404, "Prompt not found")
    assert created == []


# ─── Test requests ───────────────────────────────────────────────────────────


@pytest.fixture
def gateway(monkeypatch):
    """What the test route reaches: endpoints by id, the rules, the budget, the
    provider. Records the provider calls and the spend rows."""
    state = SimpleNamespace(endpoints={7: _endpoint()}, rules=[], budget=True, calls=[], spend=[],
                            provider=[_content("hello"), COST, DONE], errors=[])

    class Db:
        async def execute(self, statement, params=None):
            sql = str(statement)
            if "INSERT INTO ai_gateway_spend_logs" in sql:
                state.spend.append(params)
            elif "FROM ai_gateway_endpoints" in sql:
                key, value = ("id", params["id"]) if "id" in params else ("slug", params["slug"])
                return FakeResult(next((e for e in state.endpoints.values() if e[key] == value), None))
            return FakeResult()

        async def commit(self):
            pass

    async def provider(**kwargs):
        state.calls.append(kwargs)
        if state.errors:
            raise state.errors.pop(0)
        for chunk in state.provider:
            yield chunk

    async def rules(_org_id):
        return state.rules, {}

    async def budget(*_args):
        return state.budget

    async def nothing(*_args, **_kwargs):
        return None

    redis = FakeRedis()

    async def get_redis():
        return redis

    monkeypatch.setattr(tenant_proxy, "get_db", make_get_db(Db()))
    monkeypatch.setattr(tenant_proxy, "stream_chat_completion", provider)
    monkeypatch.setattr(tenant_proxy, "check_org_budget", budget)
    monkeypatch.setattr(tenant_proxy, "reconcile_budget", nothing)
    monkeypatch.setattr(tenant_proxy.budget_alerts, "after_spend", lambda _org_id: None)
    monkeypatch.setattr(tenant_proxy, "get_guardrail_config", rules)
    monkeypatch.setattr(proxy_service, "get_guardrail_config", rules)
    monkeypatch.setattr(proxy_service, "_log_guardrail_detection", nothing)
    monkeypatch.setattr(proxy_service, "decrypt_endpoint_key", lambda _key: "sk-test")
    monkeypatch.setattr(rate_limit, "get_redis", get_redis)
    return state


async def _test(text="Say {{word}}", role="Editor", slug="e"):
    body = router.TestPromptRequest(
        content=[{"role": "user", "content": text}], endpoint_slug=slug, variables={"word": "hi"},
    )
    return await router.test_prompt(_request(role), body)


async def _events(response):
    return [chunk async for chunk in response.body_iterator]


def _refusal(message):
    return [f"data: {json.dumps({'error': message})}\n\n", DONE]


async def test_a_role_the_endpoint_does_not_allow_is_refused(gateway):
    gateway.endpoints[7]["allowed_role_ids"] = [1]
    assert await _events(await _test()) == _refusal("Your role does not have access to endpoint: e")
    assert gateway.calls == []


async def test_a_blocked_word_is_refused(gateway):
    gateway.rules = [BLOCK]
    [error, done] = await _events(await _test("say SECRETWORD"))
    assert json.loads(error[6:])["error"].startswith("Request blocked by guardrail:")
    assert done == DONE and gateway.calls == []


async def test_an_exhausted_budget_is_refused(gateway):
    gateway.budget = False
    assert await _events(await _test()) == _refusal("Monthly budget limit exceeded")
    assert gateway.calls == []


async def test_the_endpoint_rate_limit_counts_test_requests(gateway):
    gateway.endpoints[7]["rate_limit_rpm"] = 1
    await _events(await _test())
    assert await _events(await _test()) == _refusal("Rate limit exceeded for endpoint e")
    assert len(gateway.calls) == 1


async def test_an_unknown_endpoint_is_reported_in_the_stream(gateway):
    assert await _events(await _test(slug="gone")) == _refusal("Endpoint not found: gone")


async def test_a_test_sends_only_the_prompt_and_records_its_spend(gateway):
    assert await _events(await _test()) == gateway.provider
    [call] = gateway.calls
    assert call["messages"] == [{"role": "user", "content": "Say hi"}]
    [row] = gateway.spend
    assert (row["user_id"], row["endpoint_id"], row["cost_usd"], row["status_code"]) == (2, 7, 0.02, 200)
    assert json.loads(row["metadata"]) == {}


async def test_a_fallback_does_not_add_its_own_prompt_either(gateway):
    gateway.endpoints[7]["fallback_endpoint_id"] = 8
    gateway.endpoints[8] = _endpoint(id=8, slug="f", system_prompt="FALLBACK SYSTEM PROMPT")
    gateway.errors = [RuntimeError("provider down")]
    assert await _events(await _test()) == gateway.provider
    assert [c["messages"] for c in gateway.calls] == [[{"role": "user", "content": "Say hi"}]] * 2
    assert [(r["endpoint_id"], r["status_code"]) for r in gateway.spend] == [(7, 500), (8, 200)]


async def test_the_providers_error_text_is_not_shown(gateway):
    gateway.errors = [RuntimeError("internal host 10.0.0.5")]
    assert await _events(await _test()) == _refusal("Stream failed. Please try again.")


async def test_a_caller_who_leaves_still_settles_the_spend(gateway):
    stream = (await _test()).body_iterator
    await stream.__anext__()
    await stream.aclose()
    # Settled before the close returns, not whenever the generator is collected.
    assert [json.loads(r["metadata"])["client_aborted"] for r in gateway.spend] == [True]
    await detached.wait_for_stream_accounting()


# ─── Who may write ───────────────────────────────────────────────────────────

WRITES = [
    lambda r: router.update_prompt(r, 9, router.UpdatePromptRequest(name="n")),
    lambda r: router.create_version(r, 9, router.CreateVersionRequest(content=[{"role": "user", "content": "x"}])),
    lambda r: router.assign_label(r, 9, "production", router.AssignLabelRequest(version_id=4)),
    lambda r: router.remove_label(r, 9, "production"),
    lambda r: router.create_test_dataset(r, 9, router.CreateTestDatasetRequest(name="set")),
    lambda r: router.update_test_dataset(r, 9, 1, router.UpdateTestDatasetRequest(name="set")),
    lambda r: router.delete_test_dataset(r, 9, 1),
]


@pytest.fixture
def writes(monkeypatch):
    made = []

    async def write(*args, **kwargs):
        made.append((args, kwargs))
        return {"id": 1}

    for name in ("update_prompt", "create_version", "assign_label", "remove_label", "get_prompt_by_id",
                 "create_test_dataset", "update_test_dataset", "delete_test_dataset"):
        monkeypatch.setattr(router.crud, name, write)
    return made


@pytest.mark.parametrize("write", WRITES)
@pytest.mark.parametrize("role", ["Reviewer", "Auditor", ""])
async def test_only_admins_and_editors_write_prompts(writes, write, role):
    with pytest.raises(HTTPException) as refused:
        await write(_request(role))
    assert refused.value.status_code == 403
    assert writes == []


@pytest.mark.parametrize("write", WRITES)
@pytest.mark.parametrize("role", ["Admin", "Editor"])
async def test_admins_and_editors_write_prompts(writes, write, role):
    await write(_request(role))
    assert writes
