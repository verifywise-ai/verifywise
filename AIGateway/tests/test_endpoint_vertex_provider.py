"""Endpoints on a Google Vertex AI key.

The key row decides routing, so exactly one side being Vertex is refused. A
Vertex endpoint takes only Gemini, Claude and Google text embedding models that
are offered in the key's region. The values checked are the ones the endpoint
would have after the save.
"""

import os
import sys

import litellm
import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.endpoints as endpoints_router  # noqa: E402

GEMINI = "vertex_ai/gemini-2.5-flash"
MISMATCH = "The endpoint's provider must match its API key's provider"
KEYS = {
    1: {"id": 1, "provider": "openai"},
    2: {"id": 2, "provider": "vertex_ai", "vertex_project": "proj-one", "vertex_location": "us-central1"},
    3: {"id": 3, "provider": "vertex_ai", "vertex_project": "proj-one", "vertex_location": "global"},
    4: {"id": 4, "provider": "custom_openai"},
}


@pytest.fixture
def api(monkeypatch):
    saved = []
    existing = {"id": 7, "provider": "vertex_ai", "model": GEMINI, "api_key_id": 2}

    async def create(org_id, data):
        saved.append(dict(data))
        return {"id": 1, "display_name": "x", **data}

    async def update(org_id, endpoint_id, data):
        saved.append(dict(data))
        return {"id": endpoint_id, "display_name": "x", **data}

    async def get(org_id, endpoint_id, role_id=None):
        return existing

    async def key(org_id, key_id):
        return KEYS.get(key_id) if org_id == 1 else None

    async def noop(*args, **kwargs):
        return None

    monkeypatch.setattr(endpoints_router.endpoints_crud, "create_endpoint", create)
    monkeypatch.setattr(endpoints_router.endpoints_crud, "update_endpoint", update)
    monkeypatch.setattr(endpoints_router.endpoints_crud, "get_endpoint_by_id", get)
    monkeypatch.setattr(endpoints_router.api_keys_crud, "get_api_key_by_id", key)
    monkeypatch.setattr(endpoints_router, "notify_config_change", noop)
    monkeypatch.setattr(endpoints_router, "record_endpoint_change", noop)
    monkeypatch.setitem(litellm.model_cost, "vertex_ai/gemini-global-only", {"supported_regions": ["global"]})

    app = FastAPI()

    @app.middleware("http")
    async def admin_context(request: Request, call_next):
        request.state.organization_id = 1
        request.state.user_id = 1
        request.state.role = "Admin"
        return await call_next(request)

    app.include_router(endpoints_router.router)
    client = TestClient(app)
    client.saved, client.existing = saved, existing
    return client


def _create(api, **over):
    return api.post("/endpoints", json={
        "slug": "v", "display_name": "V", "provider": "vertex_ai", "model": GEMINI, "api_key_id": 2, **over,
    })


def test_create_accepts_the_supported_models(api):
    for model in (GEMINI, "vertex_ai/claude-haiku-4-5@20251001", "vertex_ai/text-embedding-005"):
        assert _create(api, model=model).status_code == 200
    assert _create(api, model="vertex_ai/gemini-global-only", api_key_id=3).status_code == 200


def test_create_collapses_a_repeated_prefix(api):
    assert _create(api, model=f"vertex_ai/{GEMINI}").status_code == 200
    assert api.saved[-1]["model"] == GEMINI


@pytest.mark.parametrize("over", [
    {"provider": "openai", "model": "gpt-4o"},
    {"provider": "gemini", "model": "gemini/gemini-2.5-flash"},
    {"provider": "Vertex_AI"},
    {"api_key_id": 1},
    {"api_key_id": 4},
    {"provider": "custom_openai"},
])
def test_create_refuses_one_sided_vertex(api, over):
    res = _create(api, **over)
    assert res.status_code == 400
    assert res.json()["detail"] == MISMATCH
    assert api.saved == []


@pytest.mark.parametrize("model", [
    "gemini-2.5-flash", "gemini/gemini-2.5-flash", "vertex_ai/meta/llama-4", "vertex_ai/123456", "gpt-4o",
])
@pytest.mark.parametrize("api_key_id", [2, None])
def test_create_refuses_other_models(api, model, api_key_id):
    assert _create(api, model=model, api_key_id=api_key_id).status_code == 400
    assert api.saved == []


def test_create_refuses_a_model_not_offered_in_the_keys_region(api):
    res = _create(api, model="vertex_ai/gemini-global-only")
    assert res.status_code == 400
    assert "us-central1" in res.json()["detail"]


@pytest.mark.parametrize("body", [
    {"model": "gpt-4o"}, {"model": "gemini-2.5-flash"}, {"model": "vertex_ai/gemini-global-only"},
    {"api_key_id": 1}, {"provider": "openai"}, {"provider": "gemini", "model": "gemini/gemini-2.5-flash"},
    {"provider": "openai", "model": "gpt-4o"},
])
def test_patch_checks_the_values_after_the_save(api, body):
    assert api.patch("/endpoints/7", json=body).status_code == 400
    assert api.saved == []


def test_patch_checks_the_stored_model_against_a_new_key(api):
    api.existing["model"] = "vertex_ai/gemini-global-only"
    api.existing["api_key_id"] = 3
    assert api.patch("/endpoints/7", json={"api_key_id": 2}).status_code == 400
    assert api.patch("/endpoints/7", json={"display_name": "Renamed"}).status_code == 200


def test_patch_accepts_valid_changes(api):
    assert api.patch("/endpoints/7", json={"model": "vertex_ai/claude-sonnet-4-5"}).status_code == 200
    assert api.patch("/endpoints/7", json={"api_key_id": 3}).status_code == 200
    assert api.patch(
        "/endpoints/7", json={"provider": "openai", "model": "gpt-4o", "api_key_id": 1},
    ).status_code == 200
    api.existing.update(provider="openai", model="gpt-4o", api_key_id=1)
    # A model change on another provider is not checked against the key
    api.existing["api_key_id"] = 99
    assert api.patch("/endpoints/7", json={"model": "gpt-4o-mini"}).status_code == 200
    # Moving to Vertex needs a Vertex model too
    assert api.patch("/endpoints/7", json={"provider": "vertex_ai", "api_key_id": 2}).status_code == 400
