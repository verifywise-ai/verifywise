"""Google Vertex AI provider keys: create, update, list and verify.

No live services: the crud layer or its database, and Google, are fakes. The
verify tests run the real google-auth exchange over a fake HTTP session.
"""

import json
import logging
import os
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-32-chars-long!!")
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

import pytest
import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
from google.auth import compute_engine
from google.auth.exceptions import DefaultCredentialsError, RefreshError, TransportError

import crud.api_keys as crud_module
import routers.api_keys as router
import services.vertex_auth as vertex_auth
from utils.encryption import decrypt, encrypt
from utils.vertex import SERVICE_ACCOUNT_TYPE, clean_service_account

pytestmark = pytest.mark.asyncio

PEM = rsa.generate_private_key(65537, 3072).private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
).decode()
EMAIL = "gw@proj-one.iam.gserviceaccount.com"
RAW_KEY = json.dumps({
    "type": SERVICE_ACCOUNT_TYPE, "project_id": "proj-one", "private_key_id": "kid", "private_key": PEM,
    "client_email": EMAIL, "client_id": "1", "token_uri": "https://evil.example/token",
    "universe_domain": "evil.example",
})
STORED = clean_service_account(RAW_KEY)

NO_IDENTITY_ALLOWED = (
    "Enter a service account key. This deployment does not allow the gateway's own Google Cloud identity."
)
ACCEPTED = "Google accepted the key. Access to the project and models is checked on the first request."
UNREACHABLE = "Could not reach Google. The key was not checked."
NO_IDENTITY = "The gateway has no Google Cloud identity."
IDENTITY_REFUSED = "Google refused the gateway's own Google Cloud identity."


def _request(body=None, role="Admin"):
    async def _json():
        return body

    return SimpleNamespace(
        state=SimpleNamespace(organization_id=1, user_id=7, role=role), json=_json
    )


def _body(**over):
    body = {"provider": "vertex_ai", "key_name": "Vertex", "api_key": RAW_KEY,
            "vertex_project": "proj-one", "vertex_location": "us-central1"}
    body.update(over)
    return body


def _row(**over):
    row = {"id": 5, "provider": "vertex_ai", "encrypted_key": encrypt(STORED), "api_base": None,
           "vertex_project": "proj-one", "vertex_location": "us-central1"}
    row.update(over)
    return row


@pytest.fixture
def identity(monkeypatch):
    """Turn the gateway's own identity on or off."""
    return lambda on: monkeypatch.setattr(router.settings, "vertex_server_identity_enabled", on)


@pytest.fixture
def crud(monkeypatch):
    create = AsyncMock(return_value={"id": 1, "provider": "vertex_ai", "encrypted_key": "x"})
    update = AsyncMock(return_value={"id": 5, "provider": "vertex_ai", "encrypted_key": "x"})
    lookup = AsyncMock(return_value=_row())
    monkeypatch.setattr(router, "create_api_key", create)
    monkeypatch.setattr(router, "update_api_key", update)
    monkeypatch.setattr(router, "get_api_key_by_id", lookup)
    monkeypatch.setattr(router, "notify_config_change", AsyncMock())
    return SimpleNamespace(create=create, update=update, lookup=lookup)


async def _refused(call, status=400, detail=None):
    with pytest.raises(HTTPException) as exc:
        await call
    assert exc.value.status_code == status, exc.value.detail
    if detail is not None:
        assert exc.value.detail == detail
    return exc.value


# ─── Create ──────────────────────────────────────────────────────────────────

async def test_create_stores_the_cleaned_key(crud):
    res = await router.create_key(_request(_body(), role="Editor"))
    call = crud.create.await_args
    assert call.args[:3] == (1, "vertex_ai", "Vertex")
    assert call.args[3] == STORED
    assert "evil.example" not in call.args[3]
    assert call.kwargs == {"vertex_project": "proj-one", "vertex_location": "us-central1"}
    assert "encrypted_key" not in res["data"]


@pytest.mark.parametrize("over", [
    {"vertex_project": None}, {"vertex_project": ""}, {"vertex_project": "Bad"}, {"vertex_project": 5},
    {"vertex_location": None}, {"vertex_location": "evil.com/"}, {"vertex_location": "us\n"},
    {"vertex_project": "proj-one\n"},
    {"api_key": "/etc/passwd"}, {"api_key": '{"type": "external_account"}'}, {"api_key": 5},
    {"api_base": "https://evil.example"},
    {"key_name": ""},
])
async def test_create_refuses(crud, identity, over):
    identity(True)
    await _refused(router.create_key(_request(_body(**over))))
    crud.create.assert_not_awaited()


@pytest.mark.parametrize("empty", [None, "", "  \n"])
async def test_create_with_the_gateways_identity(crud, identity, empty):
    identity(False)
    await _refused(router.create_key(_request(_body(api_key=empty))), 400, NO_IDENTITY_ALLOWED)
    identity(True)
    await _refused(router.create_key(_request(_body(api_key=empty), role="Editor")), 403)
    crud.create.assert_not_awaited()
    await router.create_key(_request(_body(api_key=empty)))
    assert crud.create.await_args.args[3] is None


async def test_create_needs_a_writer(crud):
    await _refused(router.create_key(_request(_body(), role="Auditor")), 403)


@pytest.mark.parametrize("field", ["vertex_project", "vertex_location"])
async def test_other_providers_refuse_vertex_fields(crud, field):
    crud.lookup.return_value = {"id": 5, "provider": "openai", "encrypted_key": "x"}
    for provider, extra in (("openai", {"api_key": "sk"}), ("custom_openai", {"api_base": "http://10.0.0.5/v1"})):
        await _refused(router.create_key(_request(
            {"provider": provider, "key_name": "k", field: "us", **extra}
        )))
        await _refused(router.verify_api_key(_request({"provider": provider, field: "us", **extra})))
    await _refused(router.update_key(5, _request({field: "us"})))
    crud.create.assert_not_awaited()
    crud.update.assert_not_awaited()


async def test_other_providers_take_empty_vertex_fields_without_storing_them(crud):
    empty = {"vertex_project": None, "vertex_location": ""}
    await router.create_key(_request({"provider": "openai", "key_name": "k", "api_key": "sk", **empty}))
    crud.create.assert_awaited_once_with(1, "openai", "k", "sk", None)
    crud.lookup.return_value = {"id": 5, "provider": "openai", "encrypted_key": "x"}
    await router.update_key(5, _request({"key_name": "n", **empty}))
    crud.update.assert_awaited_once_with(1, 5, {"key_name": "n"})


# ─── Update ──────────────────────────────────────────────────────────────────

async def test_update_project_and_region_without_the_key(crud):
    await router.update_key(5, _request({"vertex_project": "proj-two", "vertex_location": "global"}))
    crud.update.assert_awaited_once_with(1, 5, {"vertex_project": "proj-two", "vertex_location": "global"})


async def test_update_cleans_a_new_key(crud):
    await router.update_key(5, _request({"api_key": RAW_KEY}))
    assert crud.update.await_args.args[2] == {"api_key": STORED}


@pytest.mark.parametrize("body", [
    {"vertex_project": None}, {"vertex_project": ""}, {"vertex_location": "us\n"}, {"vertex_location": None},
    {"api_key": "sk-plain"}, {"api_key": 5}, {"api_base": "https://evil.example"},
    {"provider": "openai"}, {"provider": "gemini", "api_key": "AIza"}, {"provider": "custom_openai"},
])
async def test_update_refuses(crud, identity, body):
    identity(True)
    await _refused(router.update_key(5, _request(body)))
    crud.update.assert_not_awaited()


@pytest.mark.parametrize("provider", ["openai", "custom_openai"])
async def test_update_cannot_switch_to_vertex(crud, provider):
    crud.lookup.return_value = {"id": 5, "provider": provider, "encrypted_key": "x"}
    await _refused(router.update_key(5, _request(
        {"provider": "vertex_ai", "vertex_project": "proj-one", "vertex_location": "us", "api_key": RAW_KEY}
    )))
    crud.update.assert_not_awaited()


@pytest.mark.parametrize("empty", [None, "", " "])
async def test_update_clearing_the_key_means_the_gateways_identity(crud, identity, empty):
    identity(False)
    await _refused(router.update_key(5, _request({"api_key": empty})), 400, NO_IDENTITY_ALLOWED)
    crud.update.assert_not_awaited()
    identity(True)
    await router.update_key(5, _request({"api_key": empty}))
    assert not crud.update.await_args.args[2]["api_key"]


async def test_update_needs_an_admin(crud):
    await _refused(router.update_key(5, _request({"vertex_location": "us"}, role="Editor")), 403)


# ─── Storage ─────────────────────────────────────────────────────────────────

class _FakeDb:
    def __init__(self, rows):
        self.rows, self.calls = rows, []

    async def execute(self, sql, params):
        self.calls.append((" ".join(str(sql).split()), params))
        result = MagicMock()
        result.mappings.return_value.fetchall.return_value = self.rows
        result.mappings.return_value.fetchone.return_value = self.rows[0]
        return result

    async def commit(self):
        pass


@pytest.fixture
def db(monkeypatch):
    base = {"key_name": "k", "is_active": True, "created_at": "t", "updated_at": "t"}
    fake = _FakeDb([
        {**base, **_row()},
        {**base, **_row(id=6, encrypted_key=None)},
        {**base, **_row(id=7, encrypted_key=encrypt("not a service account"))},
        {**base, "id": 8, "provider": "openai", "encrypted_key": encrypt("sk-abcdefghijklmnop"),
         "api_base": None, "vertex_project": None, "vertex_location": None},
    ])

    @asynccontextmanager
    async def get_db():
        yield fake

    monkeypatch.setattr(crud_module, "get_db", get_db)
    return fake


async def test_list_shows_the_email_project_and_region(db):
    vertex, own_identity, unreadable, openai = await crud_module.get_all_api_keys(1)
    assert vertex["masked_key"] == EMAIL
    assert (vertex["vertex_project"], vertex["vertex_location"]) == ("proj-one", "us-central1")
    assert own_identity["masked_key"] == ""
    assert unreadable["masked_key"] == "***"
    assert openai["masked_key"] != "sk-abcdefghijklmnop" and openai["vertex_project"] is None
    assert PEM.splitlines()[3] not in json.dumps([vertex, own_identity, unreadable, openai])
    assert db.calls[0][1] == {"org_id": 1}


async def test_crud_reads_and_writes_the_columns_in_the_organization(db):
    await crud_module.create_api_key(
        1, "vertex_ai", "k", STORED, vertex_project="proj-one", vertex_location="us",
    )
    await crud_module.update_api_key(1, 5, {"vertex_project": "proj-two", "vertex_location": "eu"})
    await crud_module.get_api_key_by_id(1, 5)
    (insert, inserted), (update, updated), (select, _) = db.calls
    assert decrypt(inserted["encrypted_key"]) == STORED
    assert (inserted["vertex_project"], inserted["vertex_location"]) == ("proj-one", "us")
    assert (updated["vertex_project"], updated["vertex_location"]) == ("proj-two", "eu")
    assert "vertex_project = :vertex_project" in update and "encrypted_key = " not in update
    for sql in (insert, update):
        assert "vertex_project, vertex_location" in sql.split("RETURNING")[1]
    assert "vertex_project, vertex_location" in select
    for sql, params in db.calls:
        assert params["org_id"] == 1
        assert "organization_id" in sql


# ─── Verify ──────────────────────────────────────────────────────────────────

@pytest.fixture
def google(monkeypatch):
    """Answer google-auth's HTTP requests; `reply` is (status, body) or an exception."""
    state = SimpleNamespace(reply=(200, {"access_token": "tok", "expires_in": 3600}), seen=[])

    def request(self, method, url, data=None, headers=None, timeout=None, **kwargs):
        state.seen.append(SimpleNamespace(method=method, url=url, data=data, timeout=timeout))
        if isinstance(state.reply, Exception):
            raise state.reply
        status, body = state.reply
        response = requests.Response()
        response.status_code = status
        response._content = (body if isinstance(body, str) else json.dumps(body)).encode()
        return response

    monkeypatch.setattr(requests.Session, "request", request)
    return state


async def test_verify_accepted(crud, google):
    expected = {"data": {"valid": True, "message": ACCEPTED}}
    assert await router.verify_api_key(_request(_body())) == expected
    assert await router.verify_saved_api_key(5, _request(role="Editor")) == expected
    assert [(r.method, r.url) for r in google.seen] == [("POST", "https://oauth2.googleapis.com/token")] * 2
    assert all(r.timeout and r.timeout <= vertex_auth.REQUEST_TIMEOUT_SECONDS for r in google.seen)


@pytest.mark.parametrize("reply, valid, message", [
    ((400, {"error": "invalid_grant", "error_description": "Invalid JWT Signature."}), False, None),
    ((401, {"error": "invalid_client"}), False, None),
    (requests.ConnectionError("refused"), True, UNREACHABLE),
    (requests.Timeout("slow"), True, UNREACHABLE),
    # A proxy's error page is not Google refusing the key
    ((403, "<html>blocked</html>"), True, UNREACHABLE),
])
async def test_verify_refused_or_unreachable(crud, google, reply, valid, message):
    google.reply = reply
    for call in (router.verify_api_key(_request(_body())), router.verify_saved_api_key(5, _request())):
        data = (await call)["data"]
        assert data["valid"] is valid
        assert data["message"] == (message or "Invalid API key — authentication failed")


async def test_verify_google_failing_is_not_a_bad_key(monkeypatch, google):
    monkeypatch.setattr("time.sleep", lambda seconds: None)
    google.reply = (503, {"error": "internal_failure"})
    assert await vertex_auth.check_credentials(STORED) == {"valid": True, "message": UNREACHABLE}


async def test_verify_is_bounded(monkeypatch, google):
    monkeypatch.setattr(vertex_auth, "CHECK_TIMEOUT_SECONDS", 0.05)
    monkeypatch.setattr(requests.Session, "request", lambda self, *a, **kw: time.sleep(0.5))
    start = time.monotonic()
    assert await vertex_auth.check_credentials(STORED) == {"valid": True, "message": UNREACHABLE}
    assert time.monotonic() - start < 0.4
    # Still looking for an identity when the time is up: there is none
    monkeypatch.setattr(vertex_auth.google.auth, "default", lambda **kw: time.sleep(0.5))
    assert await vertex_auth.check_credentials(None) == {"valid": False, "message": NO_IDENTITY}


@pytest.mark.parametrize("over", [
    {"api_key": "/etc/passwd"}, {"vertex_project": "Bad"}, {"vertex_location": "evil.com/"},
    {"api_base": "https://evil.example"}, {"api_key": 5},
])
async def test_unsaved_verify_validates_first(crud, google, over):
    await _refused(router.verify_api_key(_request(_body(**over))))
    assert google.seen == []


async def test_verify_unreadable_saved_key(crud, google):
    for encrypted, message in (
        ("garbage", "Stored key cannot be read"),
        (encrypt('{"type": "external_account"}'), "Stored key cannot be read"),
        ("", "No key is stored"),
    ):
        crud.lookup.return_value = _row(encrypted_key=encrypted)
        res = await router.verify_saved_api_key(5, _request())
        assert res["data"] == {"valid": False, "message": message}
    assert google.seen == []


async def test_verify_the_gateways_identity(crud, identity, monkeypatch):
    crud.lookup.return_value = _row(encrypted_key=None)
    credentials = MagicMock()
    find = MagicMock(return_value=(credentials, "p"))
    monkeypatch.setattr(vertex_auth.google.auth, "default", find)

    def calls(role):
        return (
            router.verify_api_key(_request(_body(api_key=""), role=role)),
            router.verify_saved_api_key(5, _request(role=role)),
        )

    identity(False)
    for call in calls("Admin"):
        await _refused(call, 400, NO_IDENTITY_ALLOWED)
    identity(True)
    for call in calls("Editor"):
        await _refused(call, 403)
    find.assert_not_called()
    for call in calls("Admin"):
        assert (await call)["data"] == {"valid": True, "message": ACCEPTED}
    find.side_effect = DefaultCredentialsError("none")
    for call in calls("Admin"):
        assert (await call)["data"] == {"valid": False, "message": NO_IDENTITY}


async def test_verify_a_host_without_a_service_account(identity, monkeypatch):
    # The metadata server answers, but has no identity for this workload
    credentials = MagicMock()
    credentials.refresh.side_effect = RefreshError(TransportError("404"))
    monkeypatch.setattr(vertex_auth.google.auth, "default", lambda **kw: (credentials, None))
    assert await vertex_auth.check_credentials(None) == {"valid": False, "message": NO_IDENTITY}
    credentials.refresh.side_effect = TransportError("unreachable")
    assert await vertex_auth.check_credentials(None) == {"valid": True, "message": UNREACHABLE}


def _metadata_answers(monkeypatch, info, token):
    """Real google-auth credentials of a Google Cloud host; each reply is (status, body) or None
    when the metadata server does not answer. `info` describes the identity, `token` is its token."""
    def request(self, method, url, **kwargs):
        reply = token if "/token" in url else info
        if reply is None:
            raise requests.ConnectionError("no answer")
        response = requests.Response()
        response.status_code, body = reply
        response._content = body.encode()
        response.headers["content-type"] = "application/json"
        return response

    monkeypatch.setattr("time.sleep", lambda seconds: None)
    monkeypatch.setattr(requests.Session, "request", request)
    monkeypatch.setattr(
        vertex_auth.google.auth, "default", lambda **kw: (compute_engine.Credentials(), "proj-one"),
    )


INFO = (200, json.dumps({"email": EMAIL, "scopes": [], "aliases": ["default"]}))


@pytest.mark.parametrize("info, token, message", [
    ((404, "no service account"), None, NO_IDENTITY),
    # GKE: a Kubernetes service account that may not act as the Google one, or a missing one
    (INFO, (403, "Unable to generate access token; IAM returned 403 Forbidden"), IDENTITY_REFUSED),
    (INFO, (404, "Unable to generate access token; IAM returned 404 Not Found"), IDENTITY_REFUSED),
])
async def test_verify_a_metadata_identity(monkeypatch, info, token, message):
    _metadata_answers(monkeypatch, info, token)
    assert await vertex_auth.check_credentials(None) == {"valid": False, "message": message}


@pytest.mark.parametrize("token", [None, (503, "try later")])
async def test_an_identity_whose_token_could_not_be_asked_for_is_not_refused(monkeypatch, token):
    _metadata_answers(monkeypatch, INFO, token)
    assert await vertex_auth.check_credentials(None) == {"valid": True, "message": UNREACHABLE}


async def test_verify_an_identity_google_turns_down(monkeypatch):
    # Application default credentials from a file: Google answers with an OAuth error
    credentials = MagicMock()
    credentials.refresh.side_effect = RefreshError("invalid_grant", {"error": "invalid_grant"})
    monkeypatch.setattr(vertex_auth.google.auth, "default", lambda **kw: (credentials, None))
    assert await vertex_auth.check_credentials(None) == {"valid": False, "message": IDENTITY_REFUSED}


async def test_no_key_material_in_logs_or_answers(crud, google, caplog):
    caplog.set_level(logging.DEBUG)
    google.reply = (400, {"error": "invalid_grant", "error_description": PEM})
    answers = [
        await router.verify_api_key(_request(_body())),
        await router.verify_saved_api_key(5, _request()),
        await router.create_key(_request(_body())),
        await router.update_key(5, _request({"api_key": RAW_KEY})),
    ]
    broken = RAW_KEY.replace("MII", "XII", 1)
    answers.append((await _refused(router.create_key(_request(_body(api_key=broken))))).detail)
    text = json.dumps(answers) + caplog.text
    for line in PEM.splitlines()[1:-1]:
        assert line not in text
