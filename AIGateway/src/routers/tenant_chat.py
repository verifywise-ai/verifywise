"""
Tenant chat router — handles JWT-authenticated chat/stream/embedding requests
proxied from Express via http-proxy-middleware.

Mounted at /internal (so paths are /internal/chat, /internal/chat/stream, etc.)

Also serves /internal/providers and /internal/models/catalog as thin wrappers
around the existing /internal/v1/models service.
"""

import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from routers.models import build_model_catalog, build_models_grouped
from services.prompt_errors import PromptRoute, without_error_text
from services.tenant_proxy import (
    check_before_stream,
    checks_answers,
    respond_checked,
    stream_guardrail_config,
    tenant_chat_completion,
    tenant_embedding,
    tenant_stream_completion,
)
from utils.auth import get_org_id, get_user_id, get_role_id

logger = logging.getLogger("uvicorn")

router = APIRouter(tags=["Tenant Proxy"], route_class=PromptRoute)

ROLE_NAME_TO_ID = {"Admin": 1, "Reviewer": 2, "Editor": 3, "Auditor": 4}


MAX_TOKENS_LIMIT = 128000  # as on /v1 (routers/proxy.py)


def _max_tokens(body: dict) -> Optional[int]:
    """The request's output limit. The budget check is priced from it, so
    anything but a whole number in range is refused."""
    value = body.get("max_tokens")
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= MAX_TOKENS_LIMIT:
        raise HTTPException(
            status_code=400, detail=f"max_tokens must be a whole number from 1 to {MAX_TOKENS_LIMIT}",
        )
    return value


@router.post("/chat")
async def chat_completion(request: Request):
    """Proxy a chat completion for a JWT-authenticated user."""
    org_id = get_org_id(request)
    user_id = get_user_id(request)
    role_id = get_role_id(request)

    body = await request.json()
    endpoint_slug = body.get("endpoint_slug")
    messages = body.get("messages")

    if not endpoint_slug or not messages:
        raise HTTPException(status_code=400, detail="endpoint_slug and messages are required")
    max_tokens = _max_tokens(body)

    result = await tenant_chat_completion(
        organization_id=org_id,
        endpoint_slug=endpoint_slug,
        messages=messages,
        user_id=user_id,
        role_id=role_id,
        max_tokens=max_tokens,
        temperature=body.get("temperature"),
        top_p=body.get("top_p"),
        metadata=body.get("metadata"),
    )

    return {"data": result}


@router.post("/chat/stream")
async def chat_completion_stream(request: Request):
    """Proxy a streaming chat completion for a JWT-authenticated user."""
    org_id = get_org_id(request)
    user_id = get_user_id(request)
    role_id = get_role_id(request)

    body = await request.json()
    endpoint_slug = body.get("endpoint_slug")
    messages = body.get("messages")

    if not endpoint_slug or not messages:
        raise HTTPException(status_code=400, detail="endpoint_slug and messages are required")
    max_tokens = _max_tokens(body)

    await check_before_stream(org_id, endpoint_slug, messages, role_id)
    config = await stream_guardrail_config(org_id)
    stream = tenant_stream_completion(
        organization_id=org_id,
        endpoint_slug=endpoint_slug,
        messages=messages,
        user_id=user_id,
        role_id=role_id,
        max_tokens=max_tokens,
        temperature=body.get("temperature"),
        top_p=body.get("top_p"),
        metadata=body.get("metadata"),
        guardrail_config=config,
    )

    if checks_answers(config):
        return await respond_checked(request, org_id, stream)
    return StreamingResponse(without_error_text(org_id, stream), media_type="text/event-stream")


@router.post("/embeddings")
async def embedding_proxy(request: Request):
    """Proxy an embedding request for a JWT-authenticated user."""
    org_id = get_org_id(request)
    user_id = get_user_id(request)
    role_id = get_role_id(request)

    body = await request.json()
    endpoint_slug = body.get("endpoint_slug")
    input_data = body.get("input")

    if not endpoint_slug or not input_data:
        raise HTTPException(status_code=400, detail="endpoint_slug and input are required")

    result = await tenant_embedding(
        organization_id=org_id,
        endpoint_slug=endpoint_slug,
        input_data=input_data,
        user_id=user_id,
        role_id=role_id,
    )

    return {"data": result}


@router.get("/providers")
async def get_providers(request: Request):
    """Get available LLM providers and their models from LiteLLM cost DB."""

    try:
        return {"data": build_models_grouped()}
    except Exception as e:
        logger.error(f"Failed to get providers: {e}")
        return {"data": {"providers": [], "models": {}, "total": 0}}


@router.get("/models/catalog")
async def get_model_catalog(request: Request):
    """
    Get the full model catalog from the LiteLLM cost DB.

    Returns the same records as /internal/v1/models/catalog (id, mode,
    per-million prices, feature flags), which is the shape the Models page
    (catalog, cost calculator, comparison) is built on.
    """

    try:
        models = build_model_catalog()
    except Exception as e:
        # Fail loudly so the Models page shows its error banner instead of an
        # empty catalog that looks like "no models match your filters".
        logger.error(f"Failed to get model catalog: {e}")
        raise HTTPException(status_code=500, detail="Failed to load model catalog")
    return {"data": {"models": models, "total": len(models)}}
