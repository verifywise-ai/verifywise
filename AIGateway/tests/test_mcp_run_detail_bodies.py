"""Self-contained tests for GET /mcp/runs/{run_id}: the stored prompt and
response of a run's model calls are for Admins only, as on the Logs page.
Tool-call entries are returned to every role. No live services."""

import os
import sys

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import routers.mcp_runs as runs_router  # noqa: E402


def _entries():
    return [
        {"kind": "model", "request_messages": [{"role": "user", "content": "secret plan"}], "response_text": "ok"},
        {"kind": "tool", "request_messages": {"query": "select 1"}, "response_text": "1 row"},
    ]


def _client(monkeypatch, role, entries=None):
    seen = {}

    async def fake_get_run(org_id, run_id):
        seen.update(org_id=org_id, run_id=run_id)
        return {"agent_run_id": run_id, "entries": _entries() if entries is None else entries}

    monkeypatch.setattr(runs_router, "get_run", fake_get_run)
    app = FastAPI()

    @app.middleware("http")
    async def org(request: Request, call_next):
        request.state.organization_id = 7
        request.state.role = role
        return await call_next(request)

    app.include_router(runs_router.router)
    c = TestClient(app)
    c.seen = seen
    return c


def test_an_admin_gets_the_stored_prompt_and_response(monkeypatch):
    body = _client(monkeypatch, "Admin").get("/mcp/runs/run-1").json()["data"]

    assert body["bodies_hidden"] is False
    assert body["entries"] == _entries()


def test_other_roles_get_the_timeline_without_model_bodies(monkeypatch):
    for role in ("Reviewer", "Editor", "Auditor", ""):
        client = _client(monkeypatch, role)

        body = client.get("/mcp/runs/run-1").json()["data"]

        model, tool = body["entries"]
        assert body["bodies_hidden"] is True, role
        assert (model["request_messages"], model["response_text"]) == (None, None), role
        assert tool == _entries()[1], role
        assert client.seen == {"org_id": 7, "run_id": "run-1"}


def test_an_unknown_run_is_not_found(monkeypatch):
    assert _client(monkeypatch, "Admin", entries=[]).get("/mcp/runs/nope").status_code == 404
