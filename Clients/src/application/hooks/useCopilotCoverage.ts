import { useQuery } from "@tanstack/react-query";
import { getCopilotUsageCoverage } from "../repository/copilotUsage.repository";
import { useAuth } from "./useAuth";

/** What the checks covered. Needs the `results` access. */
export function useCopilotCoverage() {
  const { organizationId } = useAuth();
  return useQuery({
    queryKey: ["copilot-usage-coverage", organizationId],
    queryFn: getCopilotUsageCoverage,
  });
}
