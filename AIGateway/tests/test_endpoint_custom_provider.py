"""Endpoints on a custom OpenAI-compatible server.

The key row decides routing, so an endpoint whose provider disagrees with its
key's provider would be sent to the wrong place: a custom key under an
"openai" endpoint would get an api_base the endpoint never mentions, and an
"openai" key under a custom endpoint would go to the hosted API. Both are
refused on create and on every update that touches either side.
"""

import os
import sys

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.endpoints as endpoints_router  # noqa: E402

MISMATCH = "The endpoint's provider must match its API key's provider"

KEYS = {
    1: {"id": 1, "provider": "openai", "api_base": None},
    2: {"id": 2, "provider": "custom_openai", "api_base": "http://vllm:8000/v1"},
    3: {"id": 3, "provider": "anthropic", "api_base": None},
}


def _client(monkeypatch, existing=None):
    saved = {}

    async def fake_create(org_id, data):
        saved["create"] = dict(data)
        return {"id": 1, "display_name": data.get("display_name"), **data}

    async def fake_update(org_id, endpoint_id, data):
        saved["update"] = dict(data)
        return {"id": endpoint_id, "display_name": "x", **data}

    async def fake_get(org_id, endpoint_id, role_id=None):
        return existing

    async def fake_key(org_id, key_id):
        # The crud reads by (organization, id): another org's key is not found
        return KEYS.get(key_id) if org_id == 1 else None

    async def noop(*args, **kwargs):
        return None

    monkeypatch.setattr(endpoints_router.endpoints_crud, "create_endpoint", fake_create)
    monkeypatch.setattr(endpoints_router.endpoints_crud, "update_endpoint", fake_update)
    monkeypatch.setattr(endpoints_router.endpoints_crud, "get_endpoint_by_id", fake_get)
    monkeypatch.setattr(endpoints_router.api_keys_crud, "get_api_key_by_id", fake_key)
    monkeypatch.setattr(endpoints_router, "notify_config_change", noop)
    monkeypatch.setattr(endpoints_router, "record_endpoint_change", noop)

    app = FastAPI()

    @app.middleware("http")
    async def admin_context(request: Request, call_next):
        request.state.organization_id = 1
        request.state.user_id = 1
        request.state.role = "Admin"
        return await call_next(request)

    app.include_router(endpoints_router.router)
    return TestClient(app), saved


def _create(client, **over):
    body = {"slug": "local", "display_name": "Local", "provider": "custom_openai",
            "model": "meta-llama/Llama-3.1-8B-Instruct", "api_key_id": 2}
    body.update(over)
    return client.post("/endpoints", json=body)


def test_endpoint_create_rejects_provider_key_mismatch(monkeypatch):
    client, saved = _client(monkeypatch)
    # Hosted provider on a custom key
    res = _create(client, provider="openai", model="gpt-4o", api_key_id=2)
    assert res.status_code == 400
    assert res.json()["detail"] == MISMATCH
    # Custom provider on a hosted key
    res = _create(client, provider="custom_openai", api_key_id=1)
    assert res.status_code == 400
    assert res.json()["detail"] == MISMATCH
    assert "create" not in saved


def test_endpoint_create_accepts_matching_pairs(monkeypatch):
    client, saved = _client(monkeypatch)
    assert _create(client).status_code == 200
    # Hosted pairs are not checked against each other (unchanged behaviour)
    assert _create(client, provider="openai", model="gpt-4o", api_key_id=3).status_code == 200


def test_endpoint_patch_rejects_mismatch_when_only_key_changes(monkeypatch):
    existing = {"id": 7, "provider": "custom_openai", "model": "m", "api_key_id": 2}
    client, saved = _client(monkeypatch, existing=existing)
    res = client.patch("/endpoints/7", json={"api_key_id": 1})
    assert res.status_code == 400
    assert res.json()["detail"] == MISMATCH
    assert "update" not in saved


def test_endpoint_patch_rejects_mismatch_when_only_provider_changes(monkeypatch):
    existing = {"id": 7, "provider": "custom_openai", "model": "m", "api_key_id": 2}
    client, saved = _client(monkeypatch, existing=existing)
    res = client.patch("/endpoints/7", json={"provider": "openai"})
    assert res.status_code == 400
    assert res.json()["detail"] == MISMATCH
    assert "update" not in saved


def test_endpoint_patch_accepts_matching_change(monkeypatch):
    existing = {"id": 7, "provider": "openai", "model": "gpt-4o", "api_key_id": 1}
    client, saved = _client(monkeypatch, existing=existing)
    res = client.patch("/endpoints/7", json={"provider": "custom_openai", "api_key_id": 2, "model": "m"})
    assert res.status_code == 200, res.text
    # A patch touching neither side is not checked
    res = client.patch("/endpoints/7", json={"display_name": "Renamed"})
    assert res.status_code == 200, res.text


def test_endpoint_create_custom_trims_model(monkeypatch):
    client, saved = _client(monkeypatch)
    res = _create(client, model="  openai/gpt-oss-20b \n")
    assert res.status_code == 200, res.text
    # Stored exactly as typed, trimmed; "openai/" is added only at call time
    assert saved["create"]["model"] == "openai/gpt-oss-20b"


def test_endpoint_custom_model_is_not_collapsed(monkeypatch):
    client, saved = _client(monkeypatch)
    res = _create(client, model="custom_openai/custom_openai/x")
    assert res.status_code == 200, res.text
    assert saved["create"]["model"] == "custom_openai/custom_openai/x"


def test_endpoint_blank_model_is_rejected(monkeypatch):
    client, saved = _client(monkeypatch)
    assert _create(client, model="   ").status_code == 400
    assert "create" not in saved
    existing = {"id": 7, "provider": "custom_openai", "model": "m", "api_key_id": 2}
    client, saved = _client(monkeypatch, existing=existing)
    assert client.patch("/endpoints/7", json={"model": "  "}).status_code == 400
    assert "update" not in saved


# ─── The key must exist in the caller's organization ────────────────────────

def test_endpoint_create_rejects_other_org_key(monkeypatch):
    client, saved = _client(monkeypatch)
    # 99 is not a key of organization 1 (missing, or another org's)
    res = _create(client, provider="openai", model="gpt-4o", api_key_id=99)
    assert res.status_code == 400
    assert res.json()["detail"] == "API key not found"
    assert "create" not in saved


def test_endpoint_patch_rejects_other_org_key(monkeypatch):
    existing = {"id": 7, "provider": "openai", "model": "gpt-4o", "api_key_id": 1}
    client, saved = _client(monkeypatch, existing=existing)
    res = client.patch("/endpoints/7", json={"api_key_id": 99})
    assert res.status_code == 400
    assert res.json()["detail"] == "API key not found"
    # A provider-only change re-checks the stored key too
    existing["api_key_id"] = 99
    res = client.patch("/endpoints/7", json={"provider": "anthropic"})
    assert res.status_code == 400
    assert "update" not in saved


def test_endpoint_create_rejects_non_int_key_id(monkeypatch):
    client, saved = _client(monkeypatch)
    for bad in ("2", True, 2.0, [2]):
        res = _create(client, api_key_id=bad)
        assert res.status_code == 400, bad
        assert res.json()["detail"] == "api_key_id must be an integer"
    assert "create" not in saved
