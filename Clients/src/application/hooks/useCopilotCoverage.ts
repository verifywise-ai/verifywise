import { useQuery } from "@tanstack/react-query";
import { getCopilotUsageCoverage } from "../repository/copilotUsage.repository";
import { useAuth } from "./useAuth";

/** What the checks covered and stored, for the Overview tab. Needs the `results` access. */
export function useCopilotCoverage() {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ["copilot-usage-coverage", organizationId],
    queryFn: getCopilotUsageCoverage,
  });
}
