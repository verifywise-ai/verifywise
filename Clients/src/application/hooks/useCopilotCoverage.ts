import { useQuery } from "@tanstack/react-query";
import { getCopilotUsageCoverage } from "../repository/copilotUsage.repository";
import { useAuth } from "./useAuth";

export const COPILOT_COVERAGE_QUERY_KEY = ["copilot-usage-coverage"] as const;

/** What the checks covered and stored, for the Overview tab. Needs the `results` access. */
export function useCopilotCoverage() {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: [...COPILOT_COVERAGE_QUERY_KEY, organizationId],
    queryFn: getCopilotUsageCoverage,
  });
}
