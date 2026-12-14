import { useQuery } from "@tanstack/react-query";
import { useExtensions } from "../contexts/Extensions.context";
import { getCopilotUsageAccess } from "../repository/copilotUsage.repository";
import { useAuth } from "./useAuth";

export const COPILOT_ACCESS_QUERY_KEY = ["copilot-usage-access"] as const;

/** After a failure the question is asked again this often, by whatever shows the answer. */
const RETRY_AFTER_MS = 60_000;

/**
 * What the current user may open on the Copilot usage pages. The only place that asks for it:
 * the sidebars, the page and its link to the settings all read it here. Nothing is asked while
 * the extension is off, and there is no access while the answer loads or after it failed.
 */
export function useCopilotAccess() {
  const { isEnabled } = useExtensions();
  const { userId, organizationId } = useAuth();
  const enabled = isEnabled("copilot-usage");
  const query = useQuery({
    queryKey: [...COPILOT_ACCESS_QUERY_KEY, userId, organizationId],
    queryFn: getCopilotUsageAccess,
    enabled,
    // Changes only when an Admin edits a role or the reviewers.
    staleTime: 5 * 60 * 1000,
    refetchInterval: ({ state }) => (state.status === "error" ? RETRY_AFTER_MS : false),
  });
  const access = (enabled && query.data) || null;
  return {
    access,
    /** Whether there is anything on the page for this user. */
    canOpen: !!access && (access.settings || access.purposes || access.results),
    isLoading: query.isFetching && !access,
    refetch: query.refetch,
  };
}
