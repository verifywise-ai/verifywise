import asyncio
import logging
import os
import sys
from contextlib import asynccontextmanager
from importlib.metadata import version
from typing import Optional

import litellm
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import settings
from middlewares.invalid_unicode import InvalidUnicodeMiddleware
from middlewares.send_limit import SendLimitMiddleware
from middlewares.tenant import TenantMiddleware
from routers.completions import router as completions_router
from routers.models import router as models_router
from routers.guardrails import router as guardrails_router
from routers.messages import router as messages_router
from routers.proxy import router as proxy_router, wait_for_stream_accounting
from routers.api_keys import router as api_keys_router
from routers.budget import router as budget_router
from routers.spend_limits import router as spend_limits_router
from routers.log_integrity import router as log_integrity_router
from routers.endpoints import router as endpoints_router
from routers.spend import router as spend_router
from routers.guardrails_crud import router as guardrails_crud_router
from routers.virtual_keys import router as virtual_keys_router
from routers.prompts import router as prompts_router
from routers.raw_prompts import router as raw_prompts_router
from routers.risk import router as risk_router
from routers.cache import router as cache_router
from routers.retention import router as retention_router
from routers.mcp_agent_keys import router as mcp_agent_keys_router
from routers.mcp_servers import router as mcp_servers_router
from routers.mcp_approvals import router as mcp_approvals_router
from routers.mcp_audit import router as mcp_audit_router
from routers.mcp_runs import router as mcp_runs_router
from routers.mcp_guardrails import router as mcp_guardrails_router
from routers.mcp_tool_check import router as mcp_tool_check_router
from routers.mcp_tools import router as mcp_tools_router
from routers.mcp_tool_roles import router as mcp_tool_roles_router
from routers.mcp_proxy import router as mcp_proxy_router
from routers.mcp_hook import router as mcp_hook_router
from routers.tenant_chat import router as tenant_chat_router
from middlewares.auth import include_internal_router
from services import budget_alerts, cache_previews, library_logs, log_redaction, raw_prompt_crypto, raw_prompt_writer, spend_writer
from services.guardrail_service import preload_pii_engine, shutdown_scan_executor
from services.mcp_argument_worker import shutdown_argument_workers
from database.db import get_db
from sqlalchemy import text

# Disable LiteLLM verbose logging to prevent key leakage
litellm.suppress_debug_info = True

# Fail fast if the internal API key is missing or is a placeholder value
_PLACEHOLDER_VALUES = {"", "changeme", "change-me", "your-secret-key", "secret"}
if settings.ai_gateway_internal_key.lower() in _PLACEHOLDER_VALUES:
    print(
        "FATAL: AI_GATEWAY_INTERNAL_KEY is not set or is a placeholder. "
        "Set a strong random value before starting the gateway.",
        file=sys.stderr,
    )
    sys.exit(1)

logger = logging.getLogger(__name__)


async def _warn_if_pii_rules_without_engine() -> None:
    """Log one warning at startup when active PII guardrail rules exist but
    Presidio or its spaCy model is not installed: such rules then refuse MCP
    calls whose arguments they should mask, and stored results are dropped."""
    try:
        from services import presidio_engine

        def engine_missing() -> bool:
            return not presidio_engine.is_available() or bool(presidio_engine._missing_spacy_models())

        if not await asyncio.to_thread(engine_missing):
            return
        async with get_db() as db:
            found = (await db.execute(text("""
                SELECT 1 FROM ai_gateway_mcp_guardrail_rules WHERE rule_type = 'pii' AND is_active = true
                UNION ALL
                SELECT 1 FROM ai_gateway_guardrails WHERE guardrail_type = 'pii' AND is_active = true
                LIMIT 1
            """))).first()
        if found:
            logger.warning(
                "Active PII guardrail rules exist but the PII scanner (Presidio / spaCy model) is not "
                "installed: MCP calls those rules must mask are refused and stored results are dropped"
            )
    except Exception as e:
        logger.debug(f"PII engine startup check skipped: {e}")


async def _original_prompts_kept() -> Optional[bool]:
    """Whether any organization keeps original prompts. None when the database
    cannot say."""
    try:
        async with get_db() as db:
            return (await db.execute(text(
                "SELECT 1 FROM ai_gateway_guardrail_settings WHERE store_raw_prompts LIMIT 1"
            ))).first() is not None
    except Exception as e:
        logger.debug(f"Startup check for original prompts skipped: {e}")
        return None


async def _report_raw_prompt_key() -> None:
    """Log one error at startup when RAW_PROMPT_ENCRYPTION_KEY cannot be used.
    Most deployments have no key and do not need one, so a missing key is an
    error only when an organization keeps original prompts."""
    problem = raw_prompt_crypto.key_problem()
    if problem is None or (problem == "missing" and not await _original_prompts_kept()):
        return
    logger.error("Original prompts cannot be stored: %s", raw_prompt_crypto.KEY_PROBLEM_MESSAGES[problem])


async def _hold_library_logs() -> None:
    """Keep requests out of what LiteLLM and openai log where original prompts
    are or can be kept, and when that is not known."""
    if raw_prompt_crypto.key_problem() == "missing" and await _original_prompts_kept() is False:
        return
    library_logs.hold()


async def _start_log_redaction() -> None:
    """Load the redaction worker's model before the first prompt needs it. When
    this is skipped, that prompt starts the worker (log_redaction.start). A key
    that is gone changes nothing here: the logs stay redacted."""
    if await _original_prompts_kept():
        await log_redaction.ensure_started()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.guardrails_preload_pii:
        # Fire and forget: serving starts at once, and the model loads on the
        # guardrail scan thread, where PII scans wait for it anyway.
        try:
            preload_pii_engine()
        except Exception as e:
            logger.error(f"Could not start PII engine preload: {e}")
    # One warning when PII rules exist but the scanner is not installed.
    pii_check = asyncio.create_task(_warn_if_pii_rules_without_engine())
    key_check = asyncio.create_task(_report_raw_prompt_key())
    library_hold = asyncio.create_task(_hold_library_logs())
    redaction_start = asyncio.create_task(_start_log_redaction())
    spend_writer.start()
    raw_prompt_writer.start()
    yield
    pii_check.cancel()
    key_check.cancel()
    library_hold.cancel()
    redaction_start.cancel()
    await cache_previews.stop()
    # Spend rows and budget releases of streams whose client disconnected run
    # in tasks of their own; give them a moment before the loop closes.
    # The rows that wait for their redaction get what is left of its time, and a
    # little to be handed over.
    if not await wait_for_stream_accounting(timeout=log_redaction.GRACE_SECONDS + 3):
        logger.warning(
            "Stream accounting was still running at shutdown: some spend rows "
            "or budget releases of finished calls may be missing"
        )
    # After the streams: their accounting queues here too. Both writers at the
    # same time, so that the second does not add to how long a stop takes.
    spend_written, prompts_written = await asyncio.gather(
        spend_writer.stop(timeout=10),
        raw_prompt_writer.stop(timeout=10),  # logs what it could not write
        return_exceptions=True,  # the steps below run in any case
    )
    for name, result in (("spend writer", spend_written), ("raw prompt writer", prompts_written)):
        if isinstance(result, BaseException):
            logger.error("Stopping the %s failed: %s", name, type(result).__name__)
    if spend_written is False:
        logger.warning(
            "The spend writer was still writing at shutdown: some spend rows "
            "or budget releases of the last calls may be missing"
        )
    # After the writer: its last batches start alert checks.
    if not await budget_alerts.flush(timeout=5):
        logger.warning("Budget alert checks were still running at shutdown: an alert may be missing")
    shutdown_scan_executor()
    # MCP argument check worker processes: terminate and join them.
    await shutdown_argument_workers()
    # After the streams and the writer: what they still log is redacted first.
    await log_redaction.shutdown()


app = FastAPI(
    title="VerifyWise AI Gateway",
    version="1.0.0",
    redirect_slashes=False,
    lifespan=lifespan,
)

# Reject request bodies carrying a lone UTF-16 surrogate or invalid UTF-8 with a
# 400 before any route runs; otherwise they fail as 500s when echoed, stored
# or logged. Added first so it sits inside CORS (its 400s carry CORS headers).
app.add_middleware(InvalidUnicodeMiddleware)

# CORS: allow the Express backend plus any explicitly configured origins.
# Never use "*": key-authenticated endpoints must not be callable from
# arbitrary websites via browser JS (a leaked virtual key would be usable
# cross-origin). Extra SDK origins can be opted in via env var.
origins = [os.environ.get("BACKEND_URL", "http://localhost:3000")]
_extra_origins = os.environ.get("AI_GATEWAY_EXTRA_CORS_ORIGINS", "")
origins.extend(o.strip() for o in _extra_origins.split(",") if o.strip())
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Tenant middleware — extracts org/user/role from headers for CRUD routes
# Skips /v1/* (virtual key auth) and /health
app.add_middleware(TenantMiddleware)

# Added after TenantMiddleware, so that it goes around it.
app.add_middleware(SendLimitMiddleware)

# Observability — push OTLP metrics/logs to the central stack (no-op if disabled)
from observability import setup_observability  # noqa: E402

setup_observability(app, "verifywise-ai-gateway")

# Internal routes (Express backend → Gateway). include_internal_router mounts
# each under /internal with the x-internal-key check as a router dependency.
# Mounted under /internal prefix to avoid conflict with public /v1 routes
include_internal_router(app, completions_router, tags=["Internal"])
include_internal_router(app, models_router, tags=["Internal"])

# CRUD routes (Express backend → Gateway, authenticated via internal key + tenant headers)
include_internal_router(app, api_keys_router, tags=["CRUD"])
include_internal_router(app, budget_router, tags=["CRUD"])
include_internal_router(app, spend_limits_router, tags=["CRUD"])
include_internal_router(app, endpoints_router, tags=["CRUD"])
include_internal_router(app, spend_router, tags=["CRUD"])
include_internal_router(app, guardrails_router, tags=["CRUD"])
include_internal_router(app, guardrails_crud_router, tags=["CRUD"])
include_internal_router(app, virtual_keys_router, tags=["CRUD"])
include_internal_router(app, prompts_router, tags=["CRUD"])
include_internal_router(app, risk_router, tags=["CRUD"])
include_internal_router(app, cache_router, tags=["CRUD"])
include_internal_router(app, retention_router, tags=["CRUD"])
include_internal_router(app, log_integrity_router, tags=["CRUD"])
include_internal_router(app, raw_prompts_router, tags=["CRUD"])

# MCP Gateway CRUD routes (internal)
include_internal_router(app, mcp_agent_keys_router, tags=["MCP CRUD"])
include_internal_router(app, mcp_servers_router, tags=["MCP CRUD"])
include_internal_router(app, mcp_approvals_router, tags=["MCP CRUD"])
include_internal_router(app, mcp_audit_router, tags=["MCP CRUD"])
include_internal_router(app, mcp_tool_check_router, tags=["MCP CRUD"])
include_internal_router(app, mcp_runs_router, tags=["MCP CRUD"])
include_internal_router(app, mcp_guardrails_router, tags=["MCP CRUD"])
include_internal_router(app, mcp_tools_router, tags=["MCP CRUD"])
include_internal_router(app, mcp_tool_roles_router, tags=["MCP CRUD"])

# Tenant proxy routes (Express proxy → Gateway, JWT-authenticated via headers)
# Chat, streaming, embeddings, providers, model catalog
include_internal_router(app, tenant_chat_router, tags=["Tenant Proxy"])

# Public routes (Employee SDK → Gateway, authenticated via virtual key)
# OpenAI-compatible: /v1/chat/completions, /v1/embeddings, /v1/models
# Anthropic-compatible: /v1/messages, /v1/models
app.include_router(proxy_router, tags=["Proxy"])
app.include_router(messages_router, tags=["Proxy"])

# MCP Gateway public routes (Agent SDK → Gateway, authenticated via agent key)
# Streamable HTTP: POST /v1/mcp, GET /v1/mcp
app.include_router(mcp_proxy_router, tags=["MCP Proxy"])
app.include_router(mcp_hook_router, tags=["MCP Proxy"])


@app.get("/health")
async def health():
    litellm_version = "unknown"
    try:
        litellm_version = version("litellm")
    except Exception:
        pass
    return {
        "status": "ok",
        "litellm_version": litellm_version,
        "models_in_cost_db": len(litellm.model_cost),
    }
