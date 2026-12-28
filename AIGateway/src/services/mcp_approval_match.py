"""
Hook-only matcher for require_approval guardrail rules.

Imported ONLY by mcp_hook.py — never by the shared scan_text / scan_tool_input.
Matches the serialized command string against active require_approval rules
(regex or keyword). The pattern compilation (with cache) and the windowed scan
are SHARED with the content-filter scanner
(guardrail_service._get_compiled_pattern / _run_regex_safe) so the two matchers
can never diverge on what a pattern means or how they read a long command.
"""

import logging
from typing import Optional

from sqlalchemy import text

from database.db import get_db
from services.guardrail_service import (
    ScanTimeout,
    _get_compiled_pattern,
    _run_regex_safe,
    run_on_scan_thread,
)
from services.mcp_guardrail_service import scanned_forms
from utils.agent_run_id import matched_tool_names

logger = logging.getLogger("uvicorn")


def _matches(config: dict, text_in: str) -> bool:
    filter_type = config.get("type", "keyword")
    pattern_str = config.get("pattern", "")
    if not pattern_str:
        return False
    compiled = _get_compiled_pattern(pattern_str, filter_type)
    if compiled is None:  # invalid pattern — already logged by the shared helper
        return False
    try:
        return bool(_run_regex_safe(compiled, text_in))
    except ScanTimeout:
        logger.warning("require_approval rule ran out of time on %d characters: asking for approval", len(text_in))
        return True


def _first_match(rules: list[dict], forms: list[str]) -> Optional[dict]:
    return next(
        (rule for rule in rules if any(_matches(rule.get("config") or {}, form) for form in forms)), None
    )


async def check_require_approval(
    org_id: int,
    tool_name: str,
    arguments: dict,
    *,
    # Required, so no caller can forget it (see scan_tool_input).
    agent_key_id: Optional[int],
) -> Optional[dict]:
    """Return the first active require_approval rule matching the command, else None.

    A rule applies to this call only when its agent scope matches: agent_scope
    'all' means every agent, 'selected' means the calling agent_key_id must be in
    applies_to_agent_keys.
    """
    # The same text as the guardrail scanner reads.
    forms = scanned_forms(tool_name, arguments, field_aware=True)
    if not any(form.strip() for form in forms):
        return None

    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT id, name, config
                FROM ai_gateway_mcp_guardrail_rules
                WHERE organization_id = :org_id
                  AND rule_type = 'require_approval'
                  AND is_active = true
                  AND (
                      applies_to_tools IS NULL
                      OR array_length(applies_to_tools, 1) IS NULL
                      OR applies_to_tools && CAST(:tool_names AS text[])
                  )
                  AND (
                      agent_scope = 'all'
                      OR :agent_key_id = ANY(applies_to_agent_keys)
                  )
                ORDER BY created_at
            """),
            {"org_id": org_id, "tool_names": matched_tool_names(tool_name), "agent_key_id": agent_key_id},
        )
        rules = [dict(r) for r in result.mappings().fetchall()]

    return await run_on_scan_thread(_first_match, rules, forms) if rules else None
