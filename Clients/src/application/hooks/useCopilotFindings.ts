import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  dismissCopilotUsageFinding,
  getCopilotUsageFinding,
  getCopilotUsageFindings,
  type CopilotUsageDismissReason,
  type CopilotUsageFinding,
} from "../repository/copilotUsage.repository";
import { useAuth } from "./useAuth";
import { COPILOT_COVERAGE_QUERY_KEY } from "./useCopilotCoverage";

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

/**
 * Closes a finding as a false alarm or an acceptable use. Done once the list is read again, after
 * a refusal too: somebody else may have closed it, or prompts joined it.
 */
export function useDismissCopilotFinding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      finding,
      reason,
    }: {
      finding: CopilotUsageFinding;
      reason: CopilotUsageDismissReason;
    }) => dismissCopilotUsageFinding(finding, reason),
    onSettled: () => {
      // The Overview counts the open findings.
      void queryClient.invalidateQueries({ queryKey: COPILOT_COVERAGE_QUERY_KEY });
      return queryClient.invalidateQueries({ queryKey: COPILOT_FINDINGS_QUERY_KEY });
    },
  });
}
