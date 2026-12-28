"""POST /mcp/tool-check: check the tool definitions of every organization's MCP
servers; only for the backend's job (require_internal_job)."""

from fastapi import APIRouter, Request

from services.mcp_tool_check import run_tool_check
from utils.auth import require_internal_job

router = APIRouter(prefix="/mcp/tool-check", tags=["mcp-tool-check"])


@router.post("")
async def check_tool_definitions(request: Request):
    require_internal_job(request)
    return await run_tool_check()
