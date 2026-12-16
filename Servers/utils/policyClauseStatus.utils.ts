/**
 * Policy clauses: link types, limits and the status a clause shows.
 *
 * Pure: the caller reads the linked item and the guardrail activity, and
 * resolvePolicyClauseStatus turns them into one state. The client words each
 * state ("Enforced by guardrail: ...", "Written only", ...); the server only
 * decides which one applies, so the rules live in one place.
 */

export const POLICY_CLAUSE_LINK_TYPES = [
  "ai_gateway_guardrail",
  "agent_control_key",
  "shadow_ai_rule",
  "approval_workflow",
  "training",
] as const;

export type PolicyClauseLinkType = (typeof POLICY_CLAUSE_LINK_TYPES)[number];

export const POLICY_CLAUSE_MAX_LENGTH = 1000;

/** How many clauses one policy may hold. */
export const POLICY_CLAUSE_MAX_PER_POLICY = 200;

export const isPolicyClauseLinkType = (value: unknown): value is PolicyClauseLinkType =>
  typeof value === "string" && (POLICY_CLAUSE_LINK_TYPES as readonly string[]).includes(value);

/** The linked item as read from its table, scoped to the organization. */
export interface PolicyClauseLinkTarget {
  id: number;
  name: string;
  /**
   * Whether the item is on. For an Agent Control key this is false when the
   * key is inactive, revoked or expired. Unused for approval workflows and
   * trainings.
   */
  is_active?: boolean | null;
  /** Guardrail action: "block" or "mask". */
  action?: string | null;
  /** Guardrail type: "pii" or "content_filter". */
  guardrail_type?: string | null;
  /** Agent Control key mode: "enforce" or "monitor". */
  enforcement_mode?: string | null;
}

/** Guardrail log rows for one guardrail in the last 30 days. */
export interface GuardrailActivity {
  masked: number;
  blocked: number;
}

export type PolicyClauseState =
  | "guardrail_blocks"
  | "guardrail_masks"
  | "guardrail_on"
  | "guardrail_off"
  | "agent_key_enforce"
  | "agent_key_monitor"
  | "agent_key_off"
  | "shadow_rule_on"
  | "shadow_rule_off"
  | "approval_workflow"
  | "training"
  | "written_only";

/**
 * Why a clause is written only: no link stored, the linked item is gone, or
 * its table could not be read (the link is kept and may still be valid).
 */
export type PolicyClauseUnlinkedReason = "not_linked" | "missing" | "unavailable";

export interface PolicyClauseStatus {
  state: PolicyClauseState;
  /** The clause points at an item that still exists in the organization. */
  linked: boolean;
  /** Set for a written-only clause; null when linked. */
  reason: PolicyClauseUnlinkedReason | null;
  /** action and guardrail_type are set for a guardrail only. */
  target: {
    type: PolicyClauseLinkType;
    id: number;
    name: string;
    action?: string | null;
    guardrail_type?: string | null;
  } | null;
  /** Guardrails only: the guardrail's log counts; null when they cannot be read. */
  last_30_days: GuardrailActivity | null;
}

const writtenOnly = (reason: PolicyClauseUnlinkedReason): PolicyClauseStatus => ({
  state: "written_only",
  linked: false,
  reason,
  target: null,
  last_30_days: null,
});

const guardrailState = (target: PolicyClauseLinkTarget): PolicyClauseState => {
  if (!target.is_active) return "guardrail_off";
  if (target.action === "block") return "guardrail_blocks";
  if (target.action === "mask") return "guardrail_masks";
  // The gateway accepts only block and mask; any other value is not claimed
  // as enforcement.
  return "guardrail_on";
};

const agentKeyState = (target: PolicyClauseLinkTarget): PolicyClauseState => {
  if (!target.is_active) return "agent_key_off";
  return target.enforcement_mode === "monitor" ? "agent_key_monitor" : "agent_key_enforce";
};

/**
 * The status of one clause. A clause with no link, or whose linked item was
 * not found (deleted, another organization's, or its table is not readable
 * here), is "Written only"; `reason` says which. `unavailable` is true when
 * the link's table could not be read.
 */
export function resolvePolicyClauseStatus(
  linkType: string | null | undefined,
  target: PolicyClauseLinkTarget | null | undefined,
  activity?: GuardrailActivity | null,
  unavailable = false,
): PolicyClauseStatus {
  if (!isPolicyClauseLinkType(linkType)) return writtenOnly("not_linked");
  if (!target) return writtenOnly(unavailable ? "unavailable" : "missing");

  let state: PolicyClauseState;
  switch (linkType) {
    case "ai_gateway_guardrail":
      state = guardrailState(target);
      break;
    case "agent_control_key":
      state = agentKeyState(target);
      break;
    case "shadow_ai_rule":
      state = target.is_active ? "shadow_rule_on" : "shadow_rule_off";
      break;
    case "approval_workflow":
      state = "approval_workflow";
      break;
    case "training":
      state = "training";
      break;
  }

  return {
    state,
    linked: true,
    reason: null,
    target:
      linkType === "ai_gateway_guardrail"
        ? {
            type: linkType,
            id: target.id,
            name: target.name,
            action: target.action ?? null,
            guardrail_type: target.guardrail_type ?? null,
          }
        : { type: linkType, id: target.id, name: target.name },
    last_30_days: linkType === "ai_gateway_guardrail" ? (activity ?? null) : null,
  };
}

/** The value a history entry shows for a link: "AI Gateway guardrail: PII mask", or "-". */
export const POLICY_CLAUSE_LINK_LABELS: Record<PolicyClauseLinkType, string> = {
  ai_gateway_guardrail: "AI Gateway guardrail",
  agent_control_key: "Agent Control key",
  shadow_ai_rule: "Shadow AI rule",
  approval_workflow: "Approval workflow",
  training: "Training",
};

export function describeClauseLink(
  linkType: string | null | undefined,
  name: string | null | undefined,
): string {
  if (!isPolicyClauseLinkType(linkType)) return "-";
  return `${POLICY_CLAUSE_LINK_LABELS[linkType]}: ${name ?? "-"}`;
}
