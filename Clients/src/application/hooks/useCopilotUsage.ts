import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  checkCopilotUsageConnection,
  confirmCopilotUsageNotice,
  disconnectCopilotUsage,
  getCopilotUsage,
  getCopilotUsageAppRegistration,
  removeCopilotUsageAppRegistration,
  saveCopilotUsageAppRegistration,
  saveCopilotUsageSettings,
  saveCopilotUsageTeams,
  type CopilotUsageAppRegistration,
  type CopilotUsageConnection,
  type CopilotUsageOverview,
} from "../repository/copilotUsage.repository";
import { useAuth } from "./useAuth";
import { COPILOT_COVERAGE_QUERY_KEY } from "./useCopilotCoverage";
import { COPILOT_FINDINGS_QUERY_KEY } from "./useCopilotFindings";

export const COPILOT_USAGE_QUERY_KEY = ["copilot-usage"] as const;

/**
 * Connection, teams, settings and Admins, as one cached answer per organization. Needs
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
/** The results tabs depend on whether names are shown and earlier prompts checked. */
export const useSaveCopilotUsageSettings = () =>
  useOverviewWrite(saveCopilotUsageSettings, (settings) => ({ settings }), [
    COPILOT_COVERAGE_QUERY_KEY,
    COPILOT_FINDINGS_QUERY_KEY,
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

/**
 * The Microsoft app registration, as its own cached answer: it is under the overview's key, so
 * a refresh of the overview reads it again too. Needs extension.admin.
 */
export function useCopilotUsageAppRegistration() {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: [...COPILOT_USAGE_QUERY_KEY, organizationId, "app-registration"],
    queryFn: getCopilotUsageAppRegistration,
  });
}

/** The server answers with the registration as it is now; a refusal reads it again. */
function useAppRegistrationWrite<Input>(
  write: (input: Input) => Promise<CopilotUsageAppRegistration>,
) {
  const queryClient = useQueryClient();
  const { organizationId } = useAuth();
  const overviewKey = [...COPILOT_USAGE_QUERY_KEY, organizationId];
  const queryKey = [...overviewKey, "app-registration"];
  return useMutation({
    mutationFn: write,
    onSuccess: async (registration) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, registration);
      void queryClient.invalidateQueries({ queryKey: overviewKey, exact: true });
    },
    // A refusal may mean the connection changed elsewhere: read both again.
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: overviewKey });
    },
  });
}

export const useSaveCopilotUsageAppRegistration = () =>
  useAppRegistrationWrite(saveCopilotUsageAppRegistration);
export const useRemoveCopilotUsageAppRegistration = () =>
  useAppRegistrationWrite<void>(removeCopilotUsageAppRegistration);
