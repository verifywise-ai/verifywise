"""
Shared fixtures for AI Gateway E2E tests.

Uses synchronous httpx to avoid async event loop issues across tests.
"""

import logging
import os
import socket
import sys

import aiohttp
import httpx
import pytest

BACKEND_URL = os.getenv("BACKEND_URL", "http://localhost:3000")
GATEWAY_URL = os.getenv("GATEWAY_URL", "http://localhost:8100")
VW_EMAIL = os.getenv("VW_EMAIL", "gorkem.cetin@verifywise.ai")
VW_PASSWORD = os.getenv("VW_PASSWORD", "")

_SRC = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "src"))

# Shared state across tests
_state = {}


@pytest.fixture(autouse=True)
def _lookup_cache_off(monkeypatch):
    """The gateway's lookup cache is off unless a test turns it on.

    It keeps rows between calls and reads its version from Redis, so with it
    on a test would see a row an earlier test loaded, or depend on whether a
    Redis happens to be running. Tests of the cache enable it with a fake.
    """
    if _SRC not in sys.path:
        sys.path.insert(0, _SRC)
    from config import settings
    from services import lookup_cache

    monkeypatch.setattr(settings, "lookup_cache_ttl_seconds", 0)
    lookup_cache.clear()
    yield
    lookup_cache.clear()


@pytest.fixture(autouse=True)
def _no_real_name_lookups(monkeypatch):
    """Addresses an organization supplies are resolved by utils.outbound_client, a
    hosted provider's by aiohttp.
    Only localhost resolves in a test, unless it brings its own names."""
    if _SRC not in sys.path:
        sys.path.insert(0, _SRC)
    from utils import outbound_client

    async def resolve(host, port):
        if host == "localhost":
            return ["127.0.0.1"]
        raise OSError(f"No such name in a test: {host}")

    async def resolve_for_aiohttp(_resolver, host, port=0, family=0):
        return [{"hostname": host, "host": address, "port": port, "family": socket.AF_INET, "proto": 0, "flags": 0}
                for address in await resolve(host, port)]

    outbound_client._unresolved.clear()
    monkeypatch.setattr(outbound_client, "_resolve", resolve)
    monkeypatch.setattr(aiohttp.resolver.ThreadedResolver, "resolve", resolve_for_aiohttp)


@pytest.fixture(autouse=True)
def _library_logs_are_left_alone(monkeypatch):
    """The first rule for answers changes what LiteLLM and openai log, for the rest
    of the process. Only a test with the `library` fixture lets that happen."""
    if _SRC not in sys.path:
        sys.path.insert(0, _SRC)
    from services import library_logs

    monkeypatch.setattr(library_logs, "_held", True)


@pytest.fixture
def library(monkeypatch, caplog):
    """LiteLLM and openai with everything printed, put back at the end."""
    import litellm
    import openai  # noqa: F401 (its loggers)
    from services import library_logs

    monkeypatch.setattr(library_logs, "_held", False)
    caplog.set_level(logging.DEBUG)
    logging.getLogger("openai.resources.made_up")
    before = [(each, each.level, list(each.filters), "setLevel" in vars(each))
              for name, each in logging.root.manager.loggerDict.items()
              if isinstance(each, logging.Logger) and name.lower().startswith(("litellm", "openai"))]
    modules = [(module, module.__class__, module.set_verbose) for module in (litellm, litellm._logging)]
    for each, *_rest in before:
        each.setLevel(logging.NOTSET)
    monkeypatch.setenv("LITELLM_PRINT_STANDARD_LOGGING_PAYLOAD", "true")
    yield
    for each, level, filters, own in before:
        if not own:
            vars(each).pop("setLevel", None)
        each.filters[:] = filters
        each.setLevel(level)
    for module, kind, verbose in modules:
        module.__class__ = kind
        module.set_verbose = verbose


@pytest.fixture(autouse=True)
def _budget_alerts_off(monkeypatch):
    """A /v1 call's spend starts budget alert checks in the background, which
    read the database and Redis. They are off unless a test turns them on, so
    a spend test neither depends on those services nor leaves tasks running.
    Tests of the alerts call the functions directly."""
    if _SRC not in sys.path:
        sys.path.insert(0, _SRC)
    from services import budget_alerts

    monkeypatch.setattr(budget_alerts, "after_spend", lambda *args, **kwargs: None)


@pytest.fixture(autouse=True)
def _no_spend_limits(monkeypatch):
    """A /v1 call loads the organization's spend limits from the database.
    No organization has any unless a test sets them, so a proxy test does not
    need a database. Tests of the limits patch active_limits themselves."""
    if _SRC not in sys.path:
        sys.path.insert(0, _SRC)
    from services import spend_limits

    async def _none(organization_id):
        return ()

    monkeypatch.setattr(spend_limits, "active_limits", _none)


def get_state(key, default=None):
    return _state.get(key, default)


def set_state(key, value):
    _state[key] = value


# Singleton HTTP client + cached token
_client = httpx.Client(timeout=30.0)
_token = None


def _get_token():
    global _token
    if _token is not None:
        return _token
    if not VW_PASSWORD:
        return None
    res = _client.post(
        f"{BACKEND_URL}/api/users/login",
        json={"email": VW_EMAIL, "password": VW_PASSWORD},
    )
    assert res.status_code in (200, 202), f"Login failed: {res.status_code} {res.text}"
    _token = res.json()["data"]["token"]
    return _token


class API:
    """Authenticated requests to the Express backend."""

    def __init__(self):
        token = _get_token()
        assert token, "VW_PASSWORD not set"
        self._headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }

    def get(self, path, **kw):
        return _client.get(f"{BACKEND_URL}/api/ai-gateway{path}", headers=self._headers, **kw)

    def post(self, path, **kw):
        return _client.post(f"{BACKEND_URL}/api/ai-gateway{path}", headers=self._headers, **kw)

    def put(self, path, **kw):
        return _client.put(f"{BACKEND_URL}/api/ai-gateway{path}", headers=self._headers, **kw)

    def patch(self, path, **kw):
        return _client.patch(f"{BACKEND_URL}/api/ai-gateway{path}", headers=self._headers, **kw)

    def delete(self, path, **kw):
        return _client.delete(f"{BACKEND_URL}/api/ai-gateway{path}", headers=self._headers, **kw)


class Gateway:
    """Direct requests to the AI Gateway (virtual key auth)."""

    def post(self, path, virtual_key=None, **kw):
        headers = {"Content-Type": "application/json"}
        if virtual_key:
            headers["Authorization"] = f"Bearer {virtual_key}"
        return _client.post(f"{GATEWAY_URL}{path}", headers=headers, **kw)

    def get(self, path, virtual_key=None, **kw):
        headers = {}
        if virtual_key:
            headers["Authorization"] = f"Bearer {virtual_key}"
        return _client.get(f"{GATEWAY_URL}{path}", headers=headers, **kw)


@pytest.fixture
def api():
    return API()


@pytest.fixture
def gateway():
    return Gateway()


@pytest.fixture
def http():
    return _client
