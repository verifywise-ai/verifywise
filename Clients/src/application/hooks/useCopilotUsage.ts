import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  checkCopilotUsageConnection,
  confirmCopilotUsageNotice,
  disconnectCopilotUsage,
  getCopilotUsage,
  saveCopilotUsageReviewers,
  saveCopilotUsageSettings,
  saveCopilotUsageTeams,
  type CopilotUsageConnection,
  type CopilotUsageOverview,
} from "../repository/copilotUsage.repository";
import { useAuth } from "./useAuth";
import { COPILOT_ACCESS_QUERY_KEY } from "./useCopilotAccess";
import { COPILOT_COVERAGE_QUERY_KEY } from "./useCopilotCoverage";

export const COPILOT_USAGE_QUERY_KEY = ["copilot-usage"] as const;

/**
 * Connection, teams, settings and reviewers, as one cached answer per organization. Needs
 * extension.admin: pass `enabled: false` for somebody without it.
 */
export function useCopilotUsage({ enabled = true }: { enabled?: boolean } = {}) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: [...COPILOT_USAGE_QUERY_KEY, organizationId],
    queryFn: getCopilotUsage,
    enabled,
  });
}

/**
 * A write whose answer replaces its part of the cached overview. After a refusal the overview
 * is read again, since it may be out of date (an app deleted, a connection ended elsewhere).
 */
function useOverviewWrite<Input, Result>(
  write: (input: Input) => Promise<Result>,
  apply: (result: Result) => Partial<CopilotUsageOverview>,
  /** Other cached answers the write changes; they are read again. */
  alsoChanged: ReadonlyArray<readonly string[]> = [],
) {
  const queryClient = useQueryClient();
  const { organizationId } = useAuth();
  const queryKey = [...COPILOT_USAGE_QUERY_KEY, organizationId];
  return useMutation({
    mutationFn: write,
    onSuccess: async (result) => {
      // An older read still in flight would undo the change.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<CopilotUsageOverview>(queryKey, (overview) =>
        overview ? { ...overview, ...apply(result) } : overview,
      );
      for (const key of alsoChanged) void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey });
    },
  });
}

const asConnection = (connection: CopilotUsageConnection) => ({ connection });

export const useSaveCopilotUsageTeams = () =>
  useOverviewWrite(saveCopilotUsageTeams, (teams) => ({ teams }));
/** The Overview tab says whether names are shown and earlier prompts checked. */
export const useSaveCopilotUsageSettings = () =>
  useOverviewWrite(saveCopilotUsageSettings, (settings) => ({ settings }), [
    COPILOT_COVERAGE_QUERY_KEY,
  ]);
/** Reviewers may open the results, so saving them can change the user's own access. */
export const useSaveCopilotUsageReviewers = () =>
  useOverviewWrite(saveCopilotUsageReviewers, (reviewers) => ({ reviewers }), [
    COPILOT_ACCESS_QUERY_KEY,
  ]);
export const useConfirmCopilotUsageNotice = () =>
  useOverviewWrite<void, CopilotUsageConnection>(confirmCopilotUsageNotice, asConnection);
export const useCheckCopilotUsageConnection = () =>
  useOverviewWrite<void, CopilotUsageConnection>(checkCopilotUsageConnection, asConnection);
/** Disconnecting also deletes the teams. */
export const useDisconnectCopilotUsage = () =>
  useOverviewWrite<void, CopilotUsageConnection>(disconnectCopilotUsage, (connection) => ({
    connection,
    teams: [],
  }));
