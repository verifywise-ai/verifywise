import type {
  CopilotUsageApproval,
  CopilotUsageApprovalState,
  CopilotUsagePromptStatus,
  CopilotUsagePurposeRule,
} from "../../../application/repository/copilotUsage.repository";
import type { ChipVariant } from "../../types/interfaces/i.chip";

/** Keys for t(). */
export const RULE_LABELS: Record<CopilotUsagePurposeRule, string> = {
  prohibited: "Not allowed",
  needs_approval: "Needs approval",
};

export const APPROVAL_STATES: Record<
  CopilotUsageApprovalState,
  { label: string; variant: ChipVariant }
> = {
  active: { label: "Active", variant: "success" },
  upcoming: { label: "Not started yet", variant: "info" },
  ended: { label: "Ended", variant: "default" },
  not_linked: { label: "Not linked to the Copilot app", variant: "warning" },
  use_case_pending: { label: "Use case waiting for approval", variant: "warning" },
  use_case_rejected: { label: "Use case rejected", variant: "error" },
  no_effect: { label: "No effect", variant: "default" },
};

/** What a check made of a prompt. Null for one that nothing can be said about. */
export const PROMPT_RESULTS: Record<
  CopilotUsagePromptStatus,
  { label: string; variant: ChipVariant } | null
> = {
  finding: { label: "Finding", variant: "error" },
  possible: { label: "Possible match", variant: "warning" },
  checked: { label: "Checked", variant: "success" },
  not_checked: { label: "Not checked", variant: "default" },
  unknown: null,
};

/** A use case as the app's pickers name it. */
export const labelOfUseCase = (ucId: string | null | undefined, title: string) =>
  ucId ? `${ucId} - ${title}` : title;

export const approvedUseCase = (
  { use_case }: Pick<CopilotUsageApproval, "use_case">,
  t: (key: string) => string,
) => labelOfUseCase(use_case.uc_id, use_case.title ?? t("Use case you cannot open"));

export const fullName = ({ name, surname }: { name: string; surname: string }) =>
  `${name} ${surname ?? ""}`.trim();

/** A real calendar day as YYYY-MM-DD, four digits of year: what the server accepts. */
export const isCalendarDay = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  // Date.UTC reads the years 0 to 99 as 1900 to 1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
};
