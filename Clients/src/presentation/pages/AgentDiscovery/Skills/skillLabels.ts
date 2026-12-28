import type { SkillListStatus } from "../../../../domain/interfaces/i.agentSkill";

/** Label and chip variant of a skill's or version's status. Translate the label with `t()`. */
export const SKILL_STATUS_DISPLAY: Record<
  SkillListStatus,
  { label: string; variant: "success" | "info" | "default" }
> = {
  draft: { label: "Draft", variant: "default" },
  in_review: { label: "In review", variant: "info" },
  approved: { label: "Approved", variant: "success" },
  retired: { label: "Retired", variant: "default" },
};
