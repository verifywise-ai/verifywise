import { useQuery } from "@tanstack/react-query";
import {
  getCopilotUsageFinding,
  getCopilotUsageFindings,
} from "../repository/copilotUsage.repository";
import { useAuth } from "./useAuth";

export const COPILOT_FINDINGS_QUERY_KEY = ["copilot-usage-findings"] as const;

/** The findings of the organization. Needs the `results` access. */
export function useCopilotFindings() {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: [...COPILOT_FINDINGS_QUERY_KEY, organizationId],
    queryFn: getCopilotUsageFindings,
  });
}

/**
 * The apps and the employees behind one finding. It names people, so it is forgotten as soon as
 * no screen shows it: names that were turned off meanwhile must not come back from the cache.
 */
export function useCopilotFinding(id: number) {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: [...COPILOT_FINDINGS_QUERY_KEY, organizationId, id],
    queryFn: () => getCopilotUsageFinding(id),
    gcTime: 0,
  });
}
