"""API keys router: custom OpenAI-compatible servers (a base URL plus an optional key).

No live services: the crud layer and the server's models endpoint are fakes."""

import os
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-32-chars-long!!")
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

import httpx
import pytest
from fastapi import HTTPException

import routers.api_keys as router
from utils.encryption import encrypt

pytestmark = pytest.mark.asyncio

BASE_URL_ERROR = (
    "This base URL is not allowed. Use an http or https address without credentials, "
    "query string or fragment."
)


def _request(body=None, role="Admin"):
    async def _json():
        return body

    return SimpleNamespace(
        state=SimpleNamespace(organization_id=1, user_id=7, role=role), json=_json
    )


def _server_replies(monkeypatch, status=200, body="{}", error=None):
    """Route every outbound call to a fixed reply; return the requests seen."""
    seen = []

    def handler(req):
        seen.append(req)
        if error:
            raise error
        return httpx.Response(status, text=body)

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        router.httpx,
        "AsyncClient",
        lambda **kw: real_client(**{**kw, "transport": httpx.MockTransport(handler)}),
    )
    return seen


def _crud(monkeypatch, existing=None):
    create = AsyncMock(side_effect=lambda org, prov, name, key, api_base=None: {
        "id": 1, "provider": prov, "api_base": api_base, "encrypted_key": "x",
    })
    update = AsyncMock(return_value={"id": 5, "provider": "custom_openai"})
    lookup = AsyncMock(return_value=existing)
    monkeypatch.setattr(router, "create_api_key", create)
    monkeypatch.setattr(router, "update_api_key", update)
    monkeypatch.setattr(router, "get_api_key_by_id", lookup)
    monkeypatch.setattr(router, "notify_config_change", AsyncMock())
    return SimpleNamespace(create=create, update=update, lookup=lookup)


def _custom_body(**over):
    body = {"provider": "custom_openai", "key_name": "vLLM", "api_base": "http://10.0.0.5:8000/v1"}
    body.update(over)
    return body


async def test_create_custom_requires_api_base(monkeypatch):
    crud = _crud(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        await router.create_key(_request(_custom_body(api_base="")))
    assert exc.value.status_code == 400
    crud.create.assert_not_awaited()


async def test_create_custom_without_key_ok(monkeypatch):
    crud = _crud(monkeypatch)
    res = await router.create_key(_request(_custom_body()))
    crud.create.assert_awaited_once_with(1, "custom_openai", "vLLM", None, "http://10.0.0.5:8000/v1")
    assert res["data"]["provider"] == "custom_openai"


async def test_create_custom_strips_trailing_slash(monkeypatch):
    crud = _crud(monkeypatch)
    await router.create_key(_request(_custom_body(api_base="http://10.0.0.5:8000/v1/", api_key="k")))
    assert crud.create.await_args.args[4] == "http://10.0.0.5:8000/v1"


async def test_create_custom_rejects_metadata_url(monkeypatch):
    crud = _crud(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        await router.create_key(_request(_custom_body(api_base="http://169.254.169.254/v1")))
    assert exc.value.status_code == 400
    assert exc.value.detail == BASE_URL_ERROR
    assert "169.254" not in exc.value.detail
    crud.create.assert_not_awaited()


async def test_create_custom_rejects_query_string(monkeypatch):
    _crud(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        await router.create_key(_request(_custom_body(api_base="http://10.0.0.5:8000/v1?x=1")))
    assert exc.value.status_code == 400
    assert exc.value.detail == BASE_URL_ERROR


async def test_create_custom_allows_private_and_localhost(monkeypatch):
    crud = _crud(monkeypatch)
    await router.create_key(_request(_custom_body(api_base="http://localhost:11434/v1")))
    assert crud.create.await_args.args[4] == "http://localhost:11434/v1"


async def test_hosted_provider_rejects_api_base(monkeypatch):
    crud = _crud(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        await router.create_key(
            _request({"provider": "openai", "key_name": "k", "api_key": "sk-x",
                      "api_base": "http://10.0.0.5:8000/v1"})
        )
    assert exc.value.status_code == 400
    crud.create.assert_not_awaited()


async def test_update_refuses_provider_switch_to_custom(monkeypatch):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": "openai"})
    with pytest.raises(HTTPException) as exc:
        await router.update_key(5, _request({"provider": "custom_openai", "api_base": "http://10.0.0.5/v1"}))
    assert exc.value.status_code == 400
    crud.update.assert_not_awaited()


async def test_update_refuses_provider_switch_from_custom(monkeypatch):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": "custom_openai"})
    with pytest.raises(HTTPException) as exc:
        await router.update_key(5, _request({"provider": "openai"}))
    assert exc.value.status_code == 400
    crud.update.assert_not_awaited()


async def test_update_custom_clears_key(monkeypatch):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": "custom_openai"})
    await router.update_key(5, _request({"api_key": ""}))
    crud.update.assert_awaited_once_with(1, 5, {"api_key": ""})


async def test_update_custom_validates_and_normalizes_api_base(monkeypatch):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": "custom_openai"})
    await router.update_key(5, _request({"api_base": "http://10.0.0.6:8000/v1/", "api_key": ""}))
    assert crud.update.await_args.args[2]["api_base"] == "http://10.0.0.6:8000/v1"
    with pytest.raises(HTTPException) as exc:
        await router.update_key(5, _request({"api_base": "http://169.254.169.254/v1", "api_key": ""}))
    assert exc.value.status_code == 400


async def test_update_hosted_refuses_empty_key(monkeypatch):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": "openai"})
    for empty in ("", None, "   "):
        with pytest.raises(HTTPException) as exc:
            await router.update_key(5, _request({"api_key": empty}))
        assert exc.value.status_code == 400
    crud.update.assert_not_awaited()


async def test_update_hosted_refuses_api_base(monkeypatch):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": "openai"})
    with pytest.raises(HTTPException) as exc:
        await router.update_key(5, _request({"api_base": "http://10.0.0.5/v1"}))
    assert exc.value.status_code == 400
    crud.update.assert_not_awaited()


async def test_unsaved_verify_rejects_metadata_url_without_request(monkeypatch):
    seen = _server_replies(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        await router.verify_api_key(
            _request({"provider": "custom_openai", "api_base": "http://169.254.169.254/v1"})
        )
    assert exc.value.status_code == 400
    assert seen == []


async def test_verify_custom_401_invalid(monkeypatch):
    _server_replies(monkeypatch, 401)
    res = await router.verify_api_key(
        _request({"provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1", "api_key": "bad"})
    )
    assert res["data"]["valid"] is False


async def test_saved_verify_custom_403_invalid(monkeypatch):
    _server_replies(monkeypatch, 403)
    _crud(monkeypatch, existing={
        "id": 5, "provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1",
        "encrypted_key": encrypt("secret"),
    })
    res = await router.verify_saved_api_key(5, _request())
    assert res["data"]["valid"] is False


async def test_verify_custom_unreachable_valid_with_message(monkeypatch):
    _server_replies(monkeypatch, error=httpx.ConnectError("refused"))
    res = await router.verify_api_key(
        _request({"provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1", "api_key": "k"})
    )
    assert res["data"] == {
        "valid": True,
        "message": "Could not reach the server at this address. The key was not checked.",
    }


async def test_verify_custom_keyless_saved_row_probes_without_auth(monkeypatch):
    seen = _server_replies(monkeypatch, 200)
    _crud(monkeypatch, existing={
        "id": 5, "provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1",
        "encrypted_key": None,
    })
    res = await router.verify_saved_api_key(5, _request())
    assert res["data"]["valid"] is True
    assert [str(r.url) for r in seen] == ["http://10.0.0.5:8000/v1/models"]
    assert "authorization" not in seen[0].headers


async def test_update_refuses_non_string_key(monkeypatch):
    for existing in ("openai", "custom_openai"):
        crud = _crud(monkeypatch, existing={"id": 5, "provider": existing})
        with pytest.raises(HTTPException) as exc:
            await router.update_key(5, _request({"api_key": 123}))
        assert exc.value.status_code == 400
        crud.update.assert_not_awaited()


async def test_update_custom_whitespace_key_clears(monkeypatch):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": "custom_openai"})
    await router.update_key(5, _request({"api_key": "   "}))
    crud.update.assert_awaited_once()


async def test_update_custom_base_change_requires_key(monkeypatch):
    row = {"id": 5, "provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1"}
    crud = _crud(monkeypatch, existing=row)
    with pytest.raises(HTTPException) as exc:
        await router.update_key(5, _request({"api_base": "http://evil.example/v1"}))
    assert exc.value.status_code == 400
    assert exc.value.detail == "Enter the API key again when you change the base URL."
    crud.update.assert_not_awaited()
    for key in ("", "new-key"):
        await router.update_key(5, _request({"api_base": "http://evil.example/v1", "api_key": key}))
    assert crud.update.await_count == 2


async def test_update_custom_same_base_no_key_needed(monkeypatch):
    row = {"id": 5, "provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1"}
    crud = _crud(monkeypatch, existing=row)
    await router.update_key(5, _request({"api_base": "http://10.0.0.5:8000/v1/"}))
    crud.update.assert_awaited_once()


async def test_verify_custom_total_timeout_is_unreachable(monkeypatch):
    import asyncio

    async def never(*_a, **_k):
        await asyncio.sleep(60)

    monkeypatch.setattr(router, "_probe_custom_status", never)
    monkeypatch.setattr(router, "CUSTOM_VERIFY_TIMEOUT_SECONDS", 0.05)
    res = await router.verify_api_key(
        _request({"provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1"})
    )
    assert res["data"] == {"valid": True, "message": router.UNREACHABLE_MESSAGE}


# ─── Editors cannot point the gateway at a custom server ─────────────────────

SAVED_CUSTOM_ROW = {
    "id": 5, "provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1", "encrypted_key": None,
}


async def test_create_custom_needs_admin(monkeypatch):
    seen = _server_replies(monkeypatch)
    crud = _crud(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        await router.create_key(_request(_custom_body(), role="Editor"))
    assert exc.value.status_code == 403
    crud.create.assert_not_awaited()
    assert seen == []
    await router.create_key(_request(_custom_body(), role="Admin"))
    crud.create.assert_awaited_once()


async def test_create_hosted_still_open_to_editors(monkeypatch):
    crud = _crud(monkeypatch)
    await router.create_key(_request(
        {"provider": "openai", "key_name": "k", "api_key": "sk-test"}, role="Editor",
    ))
    crud.create.assert_awaited_once()


async def test_saved_verify_custom_needs_admin(monkeypatch):
    seen = _server_replies(monkeypatch, 200)
    _crud(monkeypatch, existing=dict(SAVED_CUSTOM_ROW))
    with pytest.raises(HTTPException) as exc:
        await router.verify_saved_api_key(5, _request(role="Editor"))
    assert exc.value.status_code == 403
    assert seen == []
    res = await router.verify_saved_api_key(5, _request(role="Admin"))
    assert res["data"]["valid"] is True
    assert len(seen) == 1


async def test_saved_verify_hosted_still_open_to_editors(monkeypatch):
    _server_replies(monkeypatch, 200)
    _crud(monkeypatch, existing={"id": 5, "provider": "openai", "encrypted_key": encrypt("sk")})
    res = await router.verify_saved_api_key(5, _request(role="Editor"))
    assert res["data"]["valid"] is True


# ─── A server that answers but is not an OpenAI-compatible API ───────────────

NOT_COMPATIBLE = (
    "The server answered, but not as an OpenAI-compatible API. "
    "Check the base URL, which usually ends in /v1."
)


@pytest.mark.parametrize("status", [404, 500, 302])
async def test_verify_custom_other_status_is_not_compatible(monkeypatch, status):
    _server_replies(monkeypatch, status)
    res = await router.verify_api_key(
        _request({"provider": "custom_openai", "api_base": "http://10.0.0.5:8000", "api_key": "k"})
    )
    assert res["data"] == {"valid": True, "message": NOT_COMPATIBLE}
    assert router.NOT_COMPATIBLE_MESSAGE == NOT_COMPATIBLE


@pytest.mark.parametrize("status, message", [
    (200, "Key is valid"),
    (204, "Key is valid"),
    (429, "Key is valid (rate limited)"),
])
async def test_verify_custom_success_statuses(monkeypatch, status, message):
    _server_replies(monkeypatch, status)
    res = await router.verify_api_key(
        _request({"provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1", "api_key": "k"})
    )
    assert res["data"] == {"valid": True, "message": message}


# ─── api_key must be a string ────────────────────────────────────────────────

@pytest.mark.parametrize("bad", [123, ["k"], {"k": 1}, True])
async def test_verify_refuses_non_string_key(monkeypatch, bad):
    seen = _server_replies(monkeypatch)
    for body in (
        {"provider": "openai", "api_key": bad},
        {"provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1", "api_key": bad},
    ):
        with pytest.raises(HTTPException) as exc:
            await router.verify_api_key(_request(body))
        assert exc.value.status_code == 400
        assert exc.value.detail == "api_key must be a string"
    assert seen == []


@pytest.mark.parametrize("bad", [123, ["k"], {"k": 1}, True])
async def test_create_refuses_non_string_key(monkeypatch, bad):
    crud = _crud(monkeypatch)
    for body in (
        {"provider": "openai", "key_name": "k", "api_key": bad},
        _custom_body(api_key=bad),
    ):
        with pytest.raises(HTTPException) as exc:
            await router.create_key(_request(body))
        assert exc.value.status_code == 400
        assert exc.value.detail == "api_key must be a string"
    crud.create.assert_not_awaited()


async def test_verify_and_create_accept_null_key_for_custom(monkeypatch):
    _server_replies(monkeypatch, 200)
    crud = _crud(monkeypatch)
    res = await router.verify_api_key(
        _request({"provider": "custom_openai", "api_base": "http://10.0.0.5:8000/v1", "api_key": None})
    )
    assert res["data"]["valid"] is True
    await router.create_key(_request(_custom_body(api_key=None)))
    crud.create.assert_awaited_once()


@pytest.mark.parametrize("extra", [{}, {"api_key": None}, {"api_key": ""}])
async def test_changing_a_hosted_provider_needs_the_key_again(monkeypatch, extra):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": "openai", "api_base": None})
    with pytest.raises(HTTPException) as exc:
        await router.update_key(5, _request({"provider": "mistral", **extra}))
    assert exc.value.status_code == 400
    crud.update.assert_not_awaited()


@pytest.mark.parametrize(
    "stored, body",
    [
        ("openai", {"provider": "mistral", "api_key": "sk-new"}),
        ("openai", {"provider": "OpenAI", "key_name": "renamed"}),
        ("google", {"provider": "gemini"}),
    ],
)
async def test_hosted_edit_keeping_the_provider_or_resending_the_key(monkeypatch, stored, body):
    crud = _crud(monkeypatch, existing={"id": 5, "provider": stored, "api_base": None})
    await router.update_key(5, _request(body))
    crud.update.assert_awaited_once()
