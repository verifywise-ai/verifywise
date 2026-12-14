import { requestHasPermission } from "../../utils/rolePermissions.utils";
import type { SyncProvider } from "../sync-engine/types";
import { mayOpenResults } from "./access.service";
import {
  COPILOT_USAGE_KEY,
  COPILOT_USAGE_RUN_KINDS,
  SYNC_DEADLINE_MS,
} from "./copilotUsage.constants";
import { notifyNewFindings } from "./findingNotifications.service";
import { copilotUsageReadiness, runCopilotUsageSync } from "./sync";

/** Copilot usage on the sync engine: reads and checks the prompts of the chosen teams. */
export const copilotUsageSyncProvider: SyncProvider = {
  key: COPILOT_USAGE_KEY,
  displayName: "Copilot usage",
  kinds: COPILOT_USAGE_RUN_KINDS,
  scheduledKind: "scheduled",
  runDeadlineMs: SYNC_DEADLINE_MS,
  readiness: copilotUsageReadiness,
  canSchedule: copilotUsageReadiness,
  // The counts of a run are results; the settings page shows them to whoever manages it.
  mayReadRuns: async (caller) =>
    (await mayOpenResults(caller)) || requestHasPermission(caller, "extension.admin"),
  run: async (ctx) => {
    try {
      return await runCopilotUsageSync(ctx);
    } finally {
      // Also after a run that failed: what it had saved until then stays. Never throws.
      await notifyNewFindings(ctx.orgId);
    }
  },
};
