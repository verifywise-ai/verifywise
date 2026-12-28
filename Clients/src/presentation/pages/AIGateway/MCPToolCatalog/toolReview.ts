import { isClientError } from "../../../../application/utils/apiErrorReason";
import type { ChipVariant } from "../../../types/interfaces/i.chip";

export type ReviewState = "approved" | "changed" | "new" | "rejected";

export interface MCPTool {
  id: number;
  server_id: number;
  server_name?: string;
  tool_name: string;
  /** The exact name agents see, built by the gateway; never rebuilt here. */
  agent_name?: string;
  description: string | null;
  risk_level: "low" | "medium" | "high" | "critical";
  requires_approval: boolean;
  input_schema: Record<string, unknown> | null;
  is_active: boolean;
  created_at: string;
  review_state?: ReviewState;
  /** Agents can run it now. */
  available?: boolean;
  needs_review?: boolean;
  /** Approved when definition checks were turned on, not by a person. */
  accepted_at_upgrade?: boolean;
  offered_hash?: string | null;
  /** Admins only. Null for a tool that was never approved. */
  approved_definition?: Record<string, unknown> | null;
  /** Admins only. */
  offered_definition?: Record<string, unknown> | null;
}

export const RISK_LEVEL_ITEMS = [
  { _id: "low", name: "Low" },
  { _id: "medium", name: "Medium" },
  { _id: "high", name: "High" },
  { _id: "critical", name: "Critical" },
];

type Translate = (key: string) => string;

/** The chip of a tool; null for one that a person approved. */
export function reviewChip(
  t: Translate,
  tool: MCPTool,
): { label: string; variant: ChipVariant; tooltip?: string } | null {
  switch (tool.review_state) {
    case "new":
      return { label: t("New"), variant: "info" };
    case "changed":
      return {
        label: tool.available ? t("Changed, running") : t("Changed"),
        variant: "warning",
      };
    case "rejected":
      return { label: t("Rejected"), variant: "error" };
    default:
      return tool.accepted_at_upgrade
        ? {
            label: t("Accepted at upgrade"),
            variant: "default",
            tooltip: t(
              "This tool was already in use when definition checks were turned on. Nobody reviewed its definition.",
            ),
          }
        : null;
  }
}

/** The tools named by a 409 (the reviewed definition is no longer offered); null for other errors. */
export function staleToolNames(error: unknown): string[] | null {
  if (!isClientError(error) || error.status !== 409) return null;
  const names: unknown = error.response?.tools;
  return Array.isArray(names) ? names.filter((name) => typeof name === "string") : [];
}
