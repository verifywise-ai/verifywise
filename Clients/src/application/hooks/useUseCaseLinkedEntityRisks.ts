import { useQuery } from "@tanstack/react-query";
import { getUseCaseLinkedEntityRisks } from "../repository/project.repository";
import type { UseCaseLinkedEntityRisks } from "../../domain/types/useCaseLinkedEntityRisk";

/**
 * The risks of the models and vendors linked to a use case. They are edited
 * on other pages, so the list is read again each time the risks tab mounts.
 */
export function useUseCaseLinkedEntityRisks(projectId: number) {
  return useQuery<UseCaseLinkedEntityRisks>({
    queryKey: ["useCaseLinkedEntityRisks", projectId],
    queryFn: ({ signal }) => getUseCaseLinkedEntityRisks({ id: projectId, signal }),
    enabled: Number.isInteger(projectId) && projectId > 0,
    staleTime: 0,
  });
}
