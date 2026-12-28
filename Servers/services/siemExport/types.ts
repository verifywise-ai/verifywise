export type SiemSource =
  "audit_ledger" | "gateway_call" | "guardrail_decision" | "agent_action" | "agent_action_final";

export const SIEM_SOURCES: readonly SiemSource[] = [
  "audit_ledger",
  "gateway_call",
  "guardrail_decision",
  "agent_action",
  "agent_action_final",
];

export const SOURCE_TABLE: Record<SiemSource, string> = {
  audit_ledger: "audit_ledger",
  gateway_call: "ai_gateway_spend_logs",
  guardrail_decision: "ai_gateway_guardrail_logs",
  agent_action: "ai_gateway_mcp_audit_logs",
  agent_action_final: "ai_gateway_mcp_audit_logs",
};

export type SiemTable =
  | "audit_ledger"
  | "ai_gateway_spend_logs"
  | "ai_gateway_guardrail_logs"
  | "ai_gateway_mcp_audit_logs";

export interface BuildEventOptions {
  includePrompts: boolean;
  deployment: string;
}
