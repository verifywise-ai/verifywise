"""/v1/embeddings through the virtual-key proxy returns the OpenAI body and
logs the provider's real token counts.

Self-contained: no live gateway, backend or database.
"""

import json
import os
import sys
from unittest.mock import AsyncMock

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.proxy as proxy_router  # noqa: E402
from routers.proxy import ProxyEmbeddingRequest  # noqa: E402

OPENAI_BODY = {
    "object": "list",
    "data": [{"object": "embedding", "index": 0, "embedding": [0.1, 0.2]}],
    "model": "text-embedding-3-small",
    "usage": {"prompt_tokens": 5, "total_tokens": 5},
}

ENDPOINT = {
    "id": 7,
    "provider": "custom_openai",
    "model": "bge-small",
    "decrypted_key": "none",
    "api_base": "http://vllm.internal:8000/v1",
}


@pytest.fixture
def fakes(monkeypatch):
    log_spend = AsyncMock()
    monkeypatch.setattr(
        proxy_router, "_extract_virtual_key",
        AsyncMock(return_value={"id": 1, "organization_id": 3, "allowed_endpoint_ids": []}),
    )
    monkeypatch.setattr(proxy_router, "extract_run_id", lambda request: None)
    monkeypatch.setattr(proxy_router, "extract_agent_path", lambda request: None)
    monkeypatch.setattr(proxy_router, "resolve_endpoint_for_key", AsyncMock(return_value=ENDPOINT))
    monkeypatch.setattr(proxy_router, "enforce_model_provider_acls", lambda vk, ep: None)
    monkeypatch.setattr(proxy_router, "enforce_rate_limits", AsyncMock())
    monkeypatch.setattr(
        proxy_router, "run_guardrails",
        AsyncMock(side_effect=lambda org, msgs, eid: msgs),
    )
    monkeypatch.setattr(proxy_router, "estimate_endpoint_prompt_cost", lambda *a, **k: 0)
    monkeypatch.setattr(proxy_router, "check_org_budget", AsyncMock(return_value=True))
    monkeypatch.setattr(proxy_router, "reconcile_budget", AsyncMock())
    monkeypatch.setattr(proxy_router, "log_spend", log_spend)
    monkeypatch.setattr(
        proxy_router, "embedding",
        AsyncMock(return_value={"response": dict(OPENAI_BODY), "cost_usd": 0.0, "model": "bge-small"}),
    )
    return log_spend


async def _call():
    return await proxy_router.proxy_embeddings(
        request=None, body=ProxyEmbeddingRequest(model="embed", input="hello"),
    )


@pytest.mark.asyncio
async def test_embeddings_returns_openai_body(fakes):
    response = await _call()
    payload = json.loads(response.body)
    assert payload["object"] == "list"
    assert "data" in payload
    assert "response" not in payload
    assert "cost_usd" not in payload
    assert payload == OPENAI_BODY


@pytest.mark.asyncio
async def test_embeddings_logs_usage_tokens(fakes):
    await _call()
    kwargs = fakes.await_args.kwargs
    assert kwargs["prompt_tokens"] == 5
    assert kwargs["total_tokens"] == 5
    assert kwargs["completion_tokens"] == 0
