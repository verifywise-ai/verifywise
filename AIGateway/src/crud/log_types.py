"""The gateway log types that are sealed and copied to the locked bucket.

Each type's SQL is written out in crud/log_seals.py, and the export status
query in crud/log_export.py names the types; no table name is put into SQL by
code. scripts/verify_log_copy.py and the backend's log export
(Servers/services/logExport/types.ts) keep their own lists.
"""

from dataclasses import dataclass
from datetime import timedelta


@dataclass(frozen=True)
class LogType:
    table: str
    # How long a row has to settle before it is sealed.
    settle: timedelta
    # Rows per seal. A seal holds the organization's log lock exclusively
    # while it hashes its rows, so writers of those logs wait for at most one
    # seal.
    seal_max_rows: int


LOG_TYPES: dict[str, LogType] = {
    # Spend rows can carry whole prompts and responses (the /v1 path stores
    # them untruncated), so their seals are small.
    "spend": LogType("ai_gateway_spend_logs", timedelta(hours=1), 1_000),
    "guardrail": LogType("ai_gateway_guardrail_logs", timedelta(hours=1), 5_000),
    # An Agent Control row is still completed after it is written (its tool
    # result comes from the agent's PostToolUse hook, after an approval if one
    # is needed, and approvals expire after 15 minutes), so it waits a day.
    "agent_control": LogType("ai_gateway_mcp_audit_logs", timedelta(hours=24), 2_000),
    # Original prompts, encrypted: one can be 10 MB, so few go into a seal.
    "raw_prompt": LogType("ai_gateway_raw_prompts", timedelta(hours=1), 100),
}
