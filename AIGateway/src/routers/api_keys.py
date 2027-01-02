"""
API Keys router — CRUD for provider API keys + key verification.

Mounted at /internal/keys (behind internal key + tenant middleware).
"""

import asyncio
import logging
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request

from config import settings
from crud.api_keys import (
    get_all_api_keys,
    get_api_key_by_id,
    create_api_key,
    update_api_key,
    delete_api_key,
)
from services import vertex_auth
from utils.auth import (
    get_org_id,
    get_user_id,
    require_llm_keys_admin,
    require_llm_keys_writer,
)
from utils.encryption import decrypt
from utils.notifications import config_event, notify_config_change
from utils.outbound_client import check_outbound_url, create_outbound_client
from utils.safe_outbound_url import BlockedAddressError, UnsafeOutboundUrlError
from utils.vertex import (
    VERTEX_PROVIDER,
    VertexConfigError,
    clean_location,
    clean_project,
    clean_service_account,
)

logger = logging.getLogger("uvicorn")

router = APIRouter(prefix="/keys", tags=["API Keys"])


# Providers that LiteLLM can call with a single API key. Keep in sync with
# API_KEY_PROVIDERS in Clients/src/presentation/pages/AIGateway/shared.ts.
# Azure OpenAI and AWS Bedrock also need a base URL / API version or cloud
# credentials, which ai_gateway_api_keys has no columns for, so they are not
# accepted here.
# custom_openai is the exception: any OpenAI-compatible server (vLLM, Ollama, LM Studio),
# stored with a base URL in api_base and an optional key.
# vertex_ai is the other one: a project and a region in columns of their own, and a service
# account key (JSON) as the key.
CUSTOM_PROVIDER = "custom_openai"
VALID_PROVIDERS = {
    "openai", "anthropic", "gemini", "xai", "mistral", "openrouter", "together_ai", "cohere",
    CUSTOM_PROVIDER, VERTEX_PROVIDER,
}

BASE_URL_ERROR = (
    "This base URL is not allowed. Use an http or https address without credentials, "
    "query string or fragment."
)
ADDRESS_NOT_PUBLIC_ERROR = (
    "This base URL is not allowed. This deployment only connects to model servers at "
    "public addresses."
)
# Total time for the custom server probe (httpx's timeout is per operation, so a slow-drip
# server could hold a request far longer).
CUSTOM_VERIFY_TIMEOUT_SECONDS = 10.0
UNREACHABLE_MESSAGE = "Could not reach the server at this address. The key was not checked."
# Any status other than 2xx, 401/403 or 429: something answered, but not an OpenAI-style models list
# (a wrong path, an error page, a redirect).
NOT_COMPATIBLE_MESSAGE = (
    "The server answered, but not as an OpenAI-compatible API. "
    "Check the base URL, which usually ends in /v1."
)
NO_SERVER_IDENTITY_ERROR = (
    "Enter a service account key. This deployment does not allow the gateway's own "
    "Google Cloud identity."
)
# How each Vertex column of a key row is checked
VERTEX_FIELDS = {"vertex_project": clean_project, "vertex_location": clean_location}


def _require_string_key(body: dict) -> None:
    """A present api_key must be a string (null counts as absent)."""
    if body.get("api_key") is not None and not isinstance(body["api_key"], str):
        raise HTTPException(status_code=400, detail="api_key must be a string")


def _blocked_address_message() -> str:
    return ADDRESS_NOT_PUBLIC_ERROR if settings.outbound_block_private_networks else BASE_URL_ERROR


async def _safe_api_base(raw: str) -> str:
    """Validate a custom server's base URL and return it without a trailing slash.

    The helper's own message names the host, so a fixed message is returned instead."""
    try:
        url = await check_outbound_url(raw)
        parts = urlsplit(url)
    except BlockedAddressError:
        raise HTTPException(status_code=400, detail=_blocked_address_message())
    except (UnsafeOutboundUrlError, ValueError):
        raise HTTPException(status_code=400, detail=BASE_URL_ERROR)
    if parts.query or parts.fragment:
        raise HTTPException(status_code=400, detail=BASE_URL_ERROR)
    return url.rstrip("/")



def _refuse_vertex_fields(body: dict) -> None:
    """Project and region belong to a Vertex AI key; an empty one is dropped from the body."""
    for field in VERTEX_FIELDS:
        if body.pop(field, None) not in (None, ""):
            raise HTTPException(status_code=400, detail=f"{field} is only for Google Vertex AI")


def _clean_vertex_fields(body: dict, fields) -> dict:
    """The named project and region fields of the body, each checked."""
    if body.get("api_base"):
        raise HTTPException(status_code=400, detail="api_base is only for custom servers")
    try:
        return {field: VERTEX_FIELDS[field](body.get(field)) for field in fields}
    except VertexConfigError as error:
        raise HTTPException(status_code=400, detail=str(error))


def _require_server_identity(request: Request) -> None:
    """The gateway's own Google Cloud identity: Admins only, where the deployment allows it."""
    require_llm_keys_admin(request)
    if not settings.vertex_server_identity_enabled:
        raise HTTPException(status_code=400, detail=NO_SERVER_IDENTITY_ERROR)


def _clean_vertex_key(request: Request, api_key: str | None) -> str | None:
    """The service account key as it is stored, or None for the gateway's own identity."""
    if not (api_key or "").strip():
        _require_server_identity(request)
        return None
    try:
        return clean_service_account(api_key)
    except VertexConfigError as error:
        raise HTTPException(status_code=400, detail=str(error))


# Provider verification endpoints. Each must reject a bad key (401/403); a public
# endpoint that answers any key would report every key as valid.
PROVIDER_VERIFY_ENDPOINTS: dict[str, dict] = {
    "openai": {
        "url": lambda _k: "https://api.openai.com/v1/models",
        "headers": lambda k: {"Authorization": f"Bearer {k}"},
    },
    "anthropic": {
        "url": lambda _k: "https://api.anthropic.com/v1/models",
        "headers": lambda k: {"x-api-key": k, "anthropic-version": "2023-06-01"},
    },
    "gemini": {
        "url": lambda k: f"https://generativelanguage.googleapis.com/v1beta/models?key={k}",
        "headers": lambda _k: {},
    },
    "xai": {
        "url": lambda _k: "https://api.x.ai/v1/models",
        "headers": lambda k: {"Authorization": f"Bearer {k}"},
    },
    "mistral": {
        "url": lambda _k: "https://api.mistral.ai/v1/models",
        "headers": lambda k: {"Authorization": f"Bearer {k}"},
    },
    "openrouter": {
        # /models is public and answers 200 to any key; /key needs a valid one (401 otherwise).
        "url": lambda _k: "https://openrouter.ai/api/v1/key",
        "headers": lambda k: {"Authorization": f"Bearer {k}"},
    },
    "together_ai": {
        "url": lambda _k: "https://api.together.xyz/v1/models",
        "headers": lambda k: {"Authorization": f"Bearer {k}"},
    },
    "cohere": {
        "url": lambda _k: "https://api.cohere.com/v1/models",
        "headers": lambda k: {"Authorization": f"Bearer {k}"},
    },
}


def _google_error(resp: httpx.Response) -> tuple[str, list[str]]:
    """The status and detail reasons of a Google API error body; empty when it isn't one."""
    try:
        error = resp.json().get("error") or {}
        status = str(error.get("status") or "")
    except (ValueError, AttributeError):
        return "", []
    # A malformed details list must not throw away a valid status
    details = error.get("details")
    if not isinstance(details, list):
        return status, []
    return status, [d.get("reason", "") for d in details if isinstance(d, dict)]


def _rejects_key(provider: str, resp: httpx.Response, forbidden_rejects: bool) -> bool:
    """True when the provider refused the key itself."""
    if resp.status_code == 401:
        return True
    # A 403 can also mean a working key without permission to list models (an OpenAI
    # restricted key, an Anthropic permission_error). Unless the caller counts every 403,
    # only Google's own PERMISSION_DENIED from Gemini does: its key travels in the URL, so
    # that reply means the key is leaked, blocked or has the API disabled, and every model
    # call through the gateway would fail too. A proxy's or firewall's 403 page doesn't.
    if resp.status_code == 403:
        return forbidden_rejects or (
            provider == "gemini" and _google_error(resp)[0] == "PERMISSION_DENIED"
        )
    # Gemini answers an invalid or expired key with 400 API_KEY_INVALID, not 401.
    return (
        provider == "gemini"
        and resp.status_code == 400
        and "API_KEY_INVALID" in _google_error(resp)[1]
    )


async def _probe_custom_status(url: str, headers: dict) -> int:
    """Status code of a GET to the custom server. The body is never read."""
    async with create_outbound_client(
        timeout=CUSTOM_VERIFY_TIMEOUT_SECONDS, follow_redirects=False
    ) as client:
        async with client.stream("GET", url, headers=headers) as resp:
            return resp.status_code


async def _check_provider_key(
    provider: str,
    api_key: str,
    forbidden_rejects: bool = True,
    api_base: str | None = None,
) -> dict:
    """Ask the provider's models endpoint whether it accepts the key."""
    trimmed = (api_key or "").strip()
    if provider == CUSTOM_PROVIDER:
        try:
            status = await asyncio.wait_for(
                _probe_custom_status(
                    f"{(api_base or '').rstrip('/')}/models",
                    {"Authorization": f"Bearer {trimmed}"} if trimmed else {},
                ),
                CUSTOM_VERIFY_TIMEOUT_SECONDS,
            )
        except BlockedAddressError:
            return {"valid": False, "message": _blocked_address_message()}
        except Exception:
            # asyncio.TimeoutError included: an unreachable or slow server is not a bad key
            return {"valid": True, "message": UNREACHABLE_MESSAGE}
        if status in (401, 403):
            return {"valid": False, "message": "Invalid API key — authentication failed"}
        if status == 429:
            return {"valid": True, "message": "Key is valid (rate limited)"}
        if 200 <= status < 300:
            return {"valid": True, "message": "Key is valid"}
        return {"valid": True, "message": NOT_COMPATIBLE_MESSAGE}

    config = PROVIDER_VERIFY_ENDPOINTS.get(provider)

    if not config:
        return {"valid": True, "message": "Provider does not support live verification"}

    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            resp = await client.get(
                config["url"](trimmed),
                headers=config["headers"](trimmed),
            )

        if _rejects_key(provider, resp, forbidden_rejects):
            return {"valid": False, "message": "Invalid API key — authentication failed"}

        if resp.status_code == 429:
            return {"valid": True, "message": "Key is valid (rate limited)"}

        return {"valid": True, "message": "Key is valid"}
    except Exception:
        # Network error — assume valid (provider might be down)
        return {"valid": True, "message": "Could not reach provider — key assumed valid"}


@router.post("/verify")
async def verify_api_key(request: Request):
    """Verify a provider API key by hitting the provider's models endpoint."""
    require_llm_keys_admin(request)

    body = await request.json()
    _require_string_key(body)
    provider = body.get("provider", "").lower()
    api_key = body.get("api_key") or ""
    if provider != VERTEX_PROVIDER:
        _refuse_vertex_fields(body)

    if provider == CUSTOM_PROVIDER:
        api_base = await _safe_api_base(body.get("api_base") or "")
        return {"data": await _check_provider_key(provider, api_key, api_base=api_base)}

    if provider == VERTEX_PROVIDER:
        _clean_vertex_fields(body, VERTEX_FIELDS)
        return {"data": await vertex_auth.check_credentials(_clean_vertex_key(request, api_key))}

    if not provider or not api_key:
        raise HTTPException(status_code=400, detail="provider and api_key are required")

    return {"data": await _check_provider_key(provider, api_key)}


@router.post("/{key_id}/verify")
async def verify_saved_api_key(key_id: int, request: Request):
    """Verify a saved key without sending it to the client. Only says valid or not."""
    require_llm_keys_writer(request)
    org_id = get_org_id(request)

    key = await get_api_key_by_id(org_id, key_id)
    if not key:
        raise HTTPException(status_code=404, detail="API key not found")
    provider = str(key.get("provider") or "").strip().lower()
    if provider == CUSTOM_PROVIDER:
        # The probe goes to an address the row names: like the unsaved check, Admins only.
        require_llm_keys_admin(request)
    elif provider == VERTEX_PROVIDER and key.get("encrypted_key") is None:
        _require_server_identity(request)
        return {"data": await vertex_auth.check_credentials(None)}
    elif not key.get("encrypted_key"):
        return {"data": {"valid": False, "message": "No key is stored"}}

    api_key = ""
    if key.get("encrypted_key"):
        try:
            api_key = decrypt(key["encrypted_key"])
        except Exception:
            logger.warning("Saved provider entry %s could not be decrypted", key_id)
            return {"data": {"valid": False, "message": "Stored key cannot be read"}}

    if provider == CUSTOM_PROVIDER:
        # A keyless server is probed without credentials; the key leniency below is for hosted providers.
        return {"data": await _check_provider_key(
            provider, api_key, api_base=await _safe_api_base(key.get("api_base") or "")
        )}
    if provider == VERTEX_PROVIDER:
        try:
            stored = clean_service_account(api_key)
        except VertexConfigError:
            return {"data": {"valid": False, "message": "Stored key cannot be read"}}
        return {"data": await vertex_auth.check_credentials(stored)}
    if provider == "google":
        provider = "gemini"
    # The wizard runs this check on every open: a 403 for missing permissions must not
    # lock out a key that can still call models.
    return {"data": await _check_provider_key(provider, api_key, forbidden_rejects=False)}


@router.get("")
async def list_api_keys(request: Request):
    """Get all API keys for the organization (masked)."""
    org_id = get_org_id(request)
    keys = await get_all_api_keys(org_id)
    return {"data": keys}


def _safe_key(key: dict) -> dict:
    """Strip encrypted_key from a key row before returning to the client."""
    return {k: v for k, v in key.items() if k != "encrypted_key"}


@router.post("")
async def create_key(request: Request):
    """Create a new provider API key."""
    require_llm_keys_writer(request)
    org_id = get_org_id(request)
    user_id = get_user_id(request)

    body = await request.json()
    provider = body.get("provider", "").lower()
    key_name = body.get("key_name")
    api_key = body.get("api_key")
    api_base = body.get("api_base")
    is_custom = provider == CUSTOM_PROVIDER
    is_vertex = provider == VERTEX_PROVIDER
    if is_custom:
        # A base URL lets the gateway call any reachable host, so Admins only (as on update).
        require_llm_keys_admin(request)
    _require_string_key(body)

    if not provider or not key_name or (not api_key and not is_custom and not is_vertex):
        raise HTTPException(
            status_code=400, detail="provider, key_name, and api_key are required"
        )

    if provider not in VALID_PROVIDERS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid provider '{provider}'. Must be one of: {', '.join(sorted(VALID_PROVIDERS))}",
        )

    vertex_fields = {}
    if is_vertex:
        vertex_fields = _clean_vertex_fields(body, VERTEX_FIELDS)
        api_key = _clean_vertex_key(request, api_key)
        api_base = None
    else:
        _refuse_vertex_fields(body)

    if is_custom:
        if not api_base:
            raise HTTPException(status_code=400, detail="api_base is required for a custom server")
        api_base = await _safe_api_base(api_base)
        api_key = api_key or None
    elif api_base:
        raise HTTPException(status_code=400, detail="api_base is only for custom servers")

    key = await create_api_key(org_id, provider, key_name, api_key, api_base, **vertex_fields)

    # Fire-and-forget notification
    await notify_config_change(
        org_id,
        user_id,
        config_event("api_key", "created", key_name, detail=f"Provider: {provider}"),
    )

    return {"data": _safe_key(key)}


@router.patch("/{key_id}")
async def update_key(key_id: int, request: Request):
    """Update an existing API key."""
    require_llm_keys_admin(request)
    org_id = get_org_id(request)

    body = await request.json()
    existing = await get_api_key_by_id(org_id, key_id)
    if not existing:
        raise HTTPException(status_code=404, detail="API key not found")
    row_provider = str(existing.get("provider") or "").strip().lower()
    row_is_custom = row_provider == CUSTOM_PROVIDER
    row_is_vertex = row_provider == VERTEX_PROVIDER

    if "provider" in body:
        provider = str(body.get("provider") or "").strip().lower()
        if provider not in VALID_PROVIDERS:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid provider '{provider}'. Must be one of: {', '.join(sorted(VALID_PROVIDERS))}",
            )
        if (provider == CUSTOM_PROVIDER) != row_is_custom:
            raise HTTPException(
                status_code=400, detail="The provider cannot be switched to or from a custom server"
            )
        if (provider == VERTEX_PROVIDER) != row_is_vertex:
            raise HTTPException(
                status_code=400, detail="The provider cannot be switched to or from Google Vertex AI"
            )
        body["provider"] = provider

    if "api_key" in body and body["api_key"] is not None and not isinstance(body["api_key"], str):
        raise HTTPException(status_code=400, detail="api_key must be a string")

    if not row_is_vertex:
        _refuse_vertex_fields(body)

    if row_is_vertex:
        # The key can stay as it is: its token only ever goes to Google
        body.update(_clean_vertex_fields(body, [f for f in VERTEX_FIELDS if f in body]))
        body.pop("api_base", None)
        if "api_key" in body:
            body["api_key"] = _clean_vertex_key(request, body["api_key"])
    elif row_is_custom:
        # Only a custom server may clear its key (api_key "" or null stores NULL)
        if "api_base" in body:
            body["api_base"] = await _safe_api_base(body["api_base"] or "")
            if body["api_base"] != (existing.get("api_base") or "").rstrip("/") and not isinstance(
                body.get("api_key"), str
            ):
                # A re-pointed URL must not inherit the stored key: it would be sent to the new host
                raise HTTPException(
                    status_code=400, detail="Enter the API key again when you change the base URL."
                )
    else:
        if body.get("api_base"):
            raise HTTPException(status_code=400, detail="api_base is only for custom servers")
        body.pop("api_base", None)
        if "api_key" in body and not (body["api_key"] or "").strip():
            raise HTTPException(status_code=400, detail="api_key cannot be empty")
        # "google" is the older name of gemini
        stored_provider = "gemini" if row_provider == "google" else row_provider
        if body.get("provider", stored_provider) != stored_provider and "api_key" not in body:
            # A new provider must not inherit the stored key: it would be sent to that provider
            raise HTTPException(
                status_code=400, detail="Enter the API key again when you change the provider."
            )
    updated = await update_api_key(org_id, key_id, body)

    if not updated:
        raise HTTPException(status_code=404, detail="API key not found")

    return {"data": _safe_key(updated)}


@router.delete("/{key_id}")
async def delete_key(key_id: int, request: Request):
    """Delete an API key."""
    require_llm_keys_admin(request)
    org_id = get_org_id(request)
    user_id = get_user_id(request)

    deleted = await delete_api_key(org_id, key_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="API key not found")

    await notify_config_change(
        org_id,
        user_id,
        config_event("api_key", "deleted", deleted["name"], key_id),
    )

    return {"data": {"deleted": True}}
