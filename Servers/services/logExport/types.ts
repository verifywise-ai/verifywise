/**
 * Locked copy of sealed AI Gateway logs and the audit ledger.
 *
 * The export writes files plus a manifest; the job uploads them without
 * replacing anything, and only then does recordLogExport advance
 * ai_gateway_log_exports.exported_through from the manifest's ranges.
 */

export const GATEWAY_LOG_TYPES = ["spend", "guardrail", "agent_control", "raw_prompt"] as const;
export type GatewayLogType = (typeof GATEWAY_LOG_TYPES)[number];
export type LogType = GatewayLogType | "audit_ledger";
export const LOG_TYPES: readonly LogType[] = [...GATEWAY_LOG_TYPES, "audit_ledger"];

/** Log table of each gateway log type (as in gateway migrations a0022 and a0030). */
export const GATEWAY_LOG_TABLES: Record<GatewayLogType, string> = {
  spend: "ai_gateway_spend_logs",
  guardrail: "ai_gateway_guardrail_logs",
  agent_control: "ai_gateway_mcp_audit_logs",
  raw_prompt: "ai_gateway_raw_prompts",
};

export interface ManifestFile {
  /** Path relative to the export directory, also the object name in the bucket. */
  path: string;
  sha256: string;
  bytes: number;
}

/**
 * What one run copied for one organization and log type: seal seqs (gateway)
 * or audit_ledger ids (ledger) in [from, through]. A range with through =
 * from - 1 is empty: nothing new, but the organization was looked at.
 * rowsPruned counts sealed rows that were deleted before they could be copied.
 */
export interface ManifestRange {
  organizationId: number;
  logType: LogType;
  from: number;
  through: number;
  rowsPruned: number;
}

export interface Manifest {
  version: 1;
  createdAt: string;
  files: ManifestFile[];
  ranges: ManifestRange[];
}
