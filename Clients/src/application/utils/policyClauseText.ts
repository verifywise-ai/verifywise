/**
 * Words a policy clause's status. The server decides the state
 * (GET /api/v1/policies/:id/clauses); this picks the English key for it,
 * which the caller passes through t(). Keys keep "{name}" so the target's name
 * can be rendered as a link between the text before and after it.
 */
import type {
  PolicyClauseLinkType,
  PolicyClauseState,
  PolicyClauseStatus,
} from "../../domain/interfaces/i.policy";

export const WRITTEN_ONLY_TEXT = "Written only";

const CARRIED_OUT_KEYS: Record<Exclude<PolicyClauseState, "written_only">, string> = {
  guardrail_blocks: "Enforced by guardrail: {name} (on, blocks)",
  guardrail_masks: "Enforced by guardrail: {name} (on, masks)",
  guardrail_on: "Linked to guardrail: {name} (on)",
  guardrail_off: "Linked to guardrail: {name} (off)",
  agent_key_enforce: "Enforced by Agent Control key: {name} (enforce mode)",
  agent_key_monitor: "Linked to Agent Control key: {name} (monitor mode, does not block)",
  agent_key_off: "Linked to Agent Control key: {name} (off)",
  shadow_rule_on: "Monitored by Shadow AI rule: {name} (on)",
  shadow_rule_off: "Monitored by Shadow AI rule: {name} (off)",
  approval_workflow: "Supported by approval workflow: {name}",
  training: "Supported by training: {name}",
};

/** The page where each kind of item is managed. */
const CLAUSE_TARGET_ROUTES: Record<PolicyClauseLinkType, string> = {
  ai_gateway_guardrail: "/ai-gateway/guardrails",
  agent_control_key: "/ai-gateway/mcp/agent-keys",
  shadow_ai_rule: "/shadow-ai/rules",
  approval_workflow: "/approval-workflows",
  training: "/training",
};

/** The guardrails page's tab for each guardrail type (routes.tsx, /ai-gateway/guardrails/:tab). */
const GUARDRAIL_TABS: Record<string, string> = {
  pii: "pii",
  content_filter: "content-filter",
};

/** Where a linked item is managed: a guardrail's own tab, else its kind's page. */
export function clauseTargetRoute(target: NonNullable<PolicyClauseStatus["target"]>): string {
  const base = CLAUSE_TARGET_ROUTES[target.type];
  if (target.type !== "ai_gateway_guardrail") return base;
  const tab = target.guardrail_type ? GUARDRAIL_TABS[target.guardrail_type] : undefined;
  return tab ? `${base}/${tab}` : base;
}

/** One item of each kind, for a link the picker has no option for. */
export const CLAUSE_LINK_KIND_LABELS: Record<PolicyClauseLinkType, string> = {
  ai_gateway_guardrail: "AI Gateway guardrail",
  agent_control_key: "Agent Control key",
  shadow_ai_rule: "Shadow AI rule",
  approval_workflow: "Approval workflow",
  training: "Training",
};

/** Picker group headings, in the order the server returns the groups. */
export const CLAUSE_LINK_GROUP_LABELS: Record<PolicyClauseLinkType, string> = {
  ai_gateway_guardrail: "AI Gateway guardrails",
  agent_control_key: "Agent Control keys",
  shadow_ai_rule: "Shadow AI rules",
  approval_workflow: "Approval workflows",
  training: "Training",
};

/**
 * The translated "Carried out by" text, split around the target's name:
 * { before, name, after }. null for a clause that is written only.
 */
export function carriedOutParts(
  status: PolicyClauseStatus,
  t: (key: string) => string,
): { before: string; name: string; after: string } | null {
  if (status.state === "written_only" || !status.target) return null;
  const text = t(CARRIED_OUT_KEYS[status.state]);
  const at = text.indexOf("{name}");
  if (at === -1) return { before: `${text} `, name: status.target.name, after: "" };
  return {
    before: text.slice(0, at),
    name: status.target.name,
    after: text.slice(at + "{name}".length),
  };
}

/**
 * The "Last 30 days" cell: guardrails only, "{n} masked" and/or "{n} blocked".
 * With no activity, the count matching the guardrail's action ("0 blocked" for
 * a blocking guardrail). Every other row, or unreadable logs: an em dash.
 */
export function lastThirtyDaysText(
  status: PolicyClauseStatus,
  t: (key: string) => string,
  fill: (template: string, vars: Record<string, string | number>) => string,
): string {
  const activity = status.last_30_days;
  if (!activity || status.target?.type !== "ai_gateway_guardrail") return "—";
  const parts: string[] = [];
  if (activity.masked > 0) parts.push(fill(t("{count} masked"), { count: activity.masked }));
  if (activity.blocked > 0) parts.push(fill(t("{count} blocked"), { count: activity.blocked }));
  if (parts.length > 0) return parts.join(", ");
  return status.target.action === "mask"
    ? fill(t("{count} masked"), { count: 0 })
    : fill(t("{count} blocked"), { count: 0 });
}
