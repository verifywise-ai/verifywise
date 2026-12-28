"""Scheduled-job routes refuse requests forwarded by the backend proxy.

Every /internal route takes the internal key, and the backend proxy adds it to
any /api/ai-gateway/* request of a signed-in user, marking it with
x-verifywise-proxy. Routes that act across organizations must refuse those, or
any user could reset every budget or purge other organizations' logs.
"""

import os
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from app import app  # noqa: E402
from config import settings  # noqa: E402

KEY = "job-route-test-key"

JOB_ROUTES = [
    ("post", "/internal/budget/reset", None),
    ("post", "/internal/virtual-keys/reset-budgets", None),
    ("post", "/internal/cache/purge-expired", None),
    ("get", "/internal/risk/detection-orgs", None),
    ("post", "/internal/mcp/audit/cleanup", None),
    ("post", "/internal/mcp/audit/cleanup-approvals", None),
    ("post", "/internal/mcp/tool-check", None),
    ("post", "/internal/retention/purge", {"organization_id": 1}),
    ("post", "/internal/log-integrity/seal", None),
]


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(settings, "ai_gateway_internal_key", KEY)
    return TestClient(app)


@pytest.mark.parametrize("method, path, body", JOB_ROUTES)
def test_job_route_refuses_a_proxied_request(client, method, path, body):
    headers = {
        "x-internal-key": KEY,
        "x-verifywise-proxy": "1",
        "x-organization-id": "1",
        "x-user-id": "2",
        "x-role": "Admin",
    }
    kwargs = {"headers": headers}
    if body is not None:
        kwargs["json"] = body
    res = getattr(client, method)(path, **kwargs)
    assert res.status_code == 403, res.text
    assert res.json()["detail"] == "Scheduled job route"
