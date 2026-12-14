import type { ExtensionRun } from "../../../../application/repository/extensionSync.repository";
import { getApiErrorCode } from "../../../../application/utils/apiErrorReason";
import type { SyncPanelMessages } from "../../../components/ExtensionSyncPanel";
import {
  describeRunCounts,
  type Translate,
} from "../../../components/ExtensionSyncPanel/runCounts";

/**
 * The texts for what the server says about a sync. It answers in English and with a code, so
 * its own text is never shown: a code without a text here gets UNKNOWN_REASON.
 */

/** By the code of a run: sync.ts (ended early) and syncErrors.ts (failed) of the extension. */
export const RUN_REASONS: Record<string, string> = {
  time_limit: "The time limit was reached. The next sync goes on from there.",
  daily_limit: "The daily limit was reached. The remaining prompts wait for the next day.",
  turned_off: "Copilot usage was turned off during the sync.",
  group_not_found: "Microsoft 365 no longer has the group of at least one team.",
  consent_withdrawn:
    "Microsoft 365 no longer gives VerifyWise the permissions it needs. Connect again to restore them.",
  microsoft_unavailable: "Microsoft is temporarily unavailable. The next sync tries again.",
  microsoft_error: "Microsoft did not complete the request.",
  model_unavailable: "The language model did not answer. Check the LLM key in the settings.",
  not_ready: "Copilot usage is not set up completely. Check its settings.",
  unexpected: "The sync stopped because of an unexpected error.",
  skipped: "Another sync was running, so this one did not start.",
  abandoned: "The sync stopped responding. Try again.",
};
export const UNKNOWN_REASON = "The sync reported a problem.";

/** What a sync needs first, by the code of the refusal (copilotUsageReadiness in sync.ts). */
export const MISSING_STEPS: Record<string, string> = {
  not_connected: "Microsoft 365 is not connected",
  notice_missing: "Confirm the employee notice first",
  team_missing: "Add a team first",
  key_missing: "Choose an LLM key first",
  purpose_missing: "Turn on at least one sensitive use first",
};

export const runReason = (code: string, t: Translate): string =>
  t(Object.keys(RUN_REASONS).includes(code) ? RUN_REASONS[code] : UNKNOWN_REASON);

export const COPILOT_SYNC_MESSAGES: SyncPanelMessages = {
  run: ({ status, code, message }, t) => {
    if (code) return runReason(code, t);
    return status === "completed" && !message ? null : t(UNKNOWN_REASON);
  },
  refusal: (error, t) => {
    const code = getApiErrorCode(error);
    return code && Object.keys(MISSING_STEPS).includes(code) ? t(MISSING_STEPS[code]) : null;
  },
};

/** The line after "Sync now". Why it ended early stands with the last sync. */
export function describeCopilotRun({ counts }: ExtensionRun, t: Translate, lang: string): string {
  const checked = counts.prompts_checked ?? 0;
  const notChecked = counts.prompts_not_checked ?? 0;
  if (checked + notChecked === 0) return t("Sync completed. No prompts were checked.");
  return describeRunCounts(
    [
      { count: checked, one: "{count} prompt checked", other: "{count} prompts checked" },
      {
        count: notChecked,
        one: "{count} prompt not checked",
        other: "{count} prompts not checked",
      },
    ],
    t,
    lang,
  );
}
