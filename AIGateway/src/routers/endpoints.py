import re
import logging
from fastapi import APIRouter, HTTPException, Request
from typing import Any, Optional

from services.litellm_network import check_model_address
from utils.auth import get_org_id, get_user_id, get_role_id, require_admin
from utils.notifications import config_event, notify_config_change
from utils.change_history import record_endpoint_change
from utils.endpoint_model import normalize_endpoint_model
from utils.safe_outbound_url import UnsafeOutboundUrlError
from utils.vertex import VERTEX_PROVIDER, is_vertex_model, region_problem
import crud.api_keys as api_keys_crud
import crud.endpoints as endpoints_crud

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/endpoints", tags=["endpoints"])


SLUG_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def _validate_slug(slug: str) -> None:
    if not SLUG_PATTERN.match(slug):
        raise HTTPException(
            status_code=400,
            detail=(
                "Invalid slug. Must start with a lowercase letter or digit and "
                "contain only lowercase letters, digits, and hyphens."
            ),
        )


def _validate_text_fields(body: dict) -> None:
    for field in ("provider", "model"):
        if field in body and body[field] is not None and not isinstance(body[field], str):
            raise HTTPException(status_code=400, detail=f"{field} must be a string")


def _clean_model(body: dict) -> None:
    """Trim a string model in the body; a blank one is refused.

    The stored model is exactly what the user typed, trimmed (a custom
    server's "openai/" routing prefix is added only at call time).
    """
    model = body.get("model")
    if isinstance(model, str):
        body["model"] = model.strip()
        if not body["model"]:
            raise HTTPException(status_code=400, detail="model is required")


async def _check_model_address(provider: str, model: str) -> None:
    """Refuse a model name that leads to an address this deployment does not
    allow. A custom server's model is plain text to the gateway."""
    from routers.api_keys import CUSTOM_PROVIDER

    if provider == CUSTOM_PROVIDER:
        return
    try:
        await check_model_address(model)
    except UnsafeOutboundUrlError as error:
        raise HTTPException(status_code=400, detail=str(error))


async def _check_key_provider_match(
    org_id: int, provider: str, model: Optional[str], api_key_id: Optional[int]
) -> None:
    """Refuse an endpoint whose key is not this organization's, or whose
    provider disagrees with its key about being a custom server or Vertex AI.

    The key row decides routing (a custom key carries the base URL, a Vertex
    key the project and region), so such a key under another provider, or
    another key under that provider, would be routed somewhere the endpoint
    does not say. A Vertex endpoint's model must also be one the gateway
    serves there, in the key's region.
    """
    # Imported here like utils.endpoint_model does, so this router does not
    # load the api_keys router at import time.
    from routers.api_keys import CUSTOM_PROVIDER

    if provider == VERTEX_PROVIDER and not is_vertex_model(model):
        raise HTTPException(
            status_code=400,
            detail="Google Vertex AI endpoints take a Gemini, Claude or Google text embedding "
            "model, such as vertex_ai/gemini-2.5-flash",
        )
    if api_key_id is None:
        return
    # bool is an int subclass; "2" would reach the DB as a type error (500)
    if isinstance(api_key_id, bool) or not isinstance(api_key_id, int):
        raise HTTPException(status_code=400, detail="api_key_id must be an integer")
    # Fail closed: a missing key, or one from another organization, is refused
    key = await api_keys_crud.get_api_key_by_id(org_id, api_key_id)
    if not key:
        raise HTTPException(status_code=400, detail="API key not found")
    for special in (CUSTOM_PROVIDER, VERTEX_PROVIDER):
        if (provider == special) != (key.get("provider") == special):
            raise HTTPException(
                status_code=400,
                detail="The endpoint's provider must match its API key's provider",
            )
    if provider == VERTEX_PROVIDER:
        problem = region_problem(model, key["vertex_location"])
        if problem:
            raise HTTPException(status_code=400, detail=problem)


@router.get("")
async def list_endpoints(request: Request) -> Any:

    org_id = get_org_id(request)
    role_id = get_role_id(request)

    endpoints = await endpoints_crud.get_all_endpoints(org_id, role_id=role_id)
    return {"endpoints": endpoints}


@router.get("/{endpoint_id}")
async def get_endpoint(endpoint_id: int, request: Request) -> Any:

    org_id = get_org_id(request)
    role_id = get_role_id(request)

    # Role visibility as the gateway enforces it (empty or NULL
    # allowed_role_ids = open to every role): an endpoint the caller's role
    # cannot see is reported as missing rather than leaking its configuration.
    endpoint = await endpoints_crud.get_endpoint_by_id(
        org_id, endpoint_id, role_id=role_id
    )
    if not endpoint:
        raise HTTPException(status_code=404, detail="Endpoint not found")

    return {"endpoint": endpoint}


@router.post("")
async def create_endpoint(request: Request) -> Any:
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    body: dict = await request.json()

    slug: Optional[str] = body.get("slug")
    if not slug:
        raise HTTPException(status_code=400, detail="slug is required")
    _validate_slug(slug)

    if not body.get("display_name"):
        raise HTTPException(status_code=400, detail="display_name is required")

    if not body.get("provider"):
        raise HTTPException(status_code=400, detail="provider is required")

    if not body.get("model"):
        raise HTTPException(status_code=400, detail="model is required")
    _validate_text_fields(body)
    _clean_model(body)

    body["model"] = normalize_endpoint_model(body["provider"], body["model"])
    await _check_model_address(body["provider"], body["model"])
    await _check_key_provider_match(org_id, body["provider"], body["model"], body.get("api_key_id"))

    endpoint = await endpoints_crud.create_endpoint(org_id, body)
    if not endpoint:
        raise HTTPException(status_code=500, detail="Failed to create endpoint")

    await notify_config_change(
        org_id,
        user_id,
        config_event("endpoint", "created", endpoint.get("display_name"), endpoint["id"]),
    )

    return {"endpoint": endpoint}


@router.patch("/{endpoint_id}")
async def update_endpoint(endpoint_id: int, request: Request) -> Any:
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    body: dict = await request.json()

    slug: Optional[str] = body.get("slug")
    if slug is not None:
        _validate_slug(slug)

    existing = await endpoints_crud.get_endpoint_by_id(
        org_id, endpoint_id, role_id=None  # Admin-only route: unfiltered read
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Endpoint not found")

    _validate_text_fields(body)
    _clean_model(body)
    if body.get("model"):
        body["model"] = normalize_endpoint_model(
            body.get("provider") or existing.get("provider"), body["model"]
        )
    provider = body.get("provider") or existing.get("provider")
    if body.get("model"):
        await _check_model_address(provider, body["model"])
    if "provider" in body or "api_key_id" in body or ("model" in body and provider == VERTEX_PROVIDER):
        await _check_key_provider_match(
            org_id,
            provider,
            body["model"] if "model" in body else existing.get("model"),
            body["api_key_id"] if "api_key_id" in body else existing.get("api_key_id"),
        )

    updated = await endpoints_crud.update_endpoint(org_id, endpoint_id, body)
    if not updated:
        raise HTTPException(status_code=500, detail="Failed to update endpoint")

    try:
        await record_endpoint_change(
            organization_id=org_id,
            endpoint_id=endpoint_id,
            changed_by=user_id,
            action="updated",
        )
    except Exception:
        logger.exception(
            "Failed to record change history for endpoint id=%s", endpoint_id
        )

    await notify_config_change(
        org_id,
        user_id,
        config_event("endpoint", "updated", updated.get("display_name"), endpoint_id),
    )

    return {"endpoint": updated}


@router.delete("/{endpoint_id}")
async def delete_endpoint(endpoint_id: int, request: Request) -> Any:
    require_admin(request)

    org_id = get_org_id(request)
    user_id = get_user_id(request)

    existing = await endpoints_crud.get_endpoint_by_id(
        org_id, endpoint_id, role_id=None  # Admin-only route: unfiltered read
    )
    if not existing:
        raise HTTPException(status_code=404, detail="Endpoint not found")

    deleted = await endpoints_crud.delete_endpoint(org_id, endpoint_id)
    if not deleted:
        # Another request deleted it after the lookup above.
        raise HTTPException(status_code=404, detail="Endpoint not found")

    await notify_config_change(
        org_id,
        user_id,
        config_event("endpoint", "deleted", existing.get("display_name"), endpoint_id),
    )

    return {"deleted": True, "endpoint_id": endpoint_id}
