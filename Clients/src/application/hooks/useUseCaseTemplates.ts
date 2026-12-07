import { useQuery } from "@tanstack/react-query";
import {
  getUseCaseTemplates,
  type UseCaseTemplate,
} from "../repository/useCaseTemplates.repository";

export const USE_CASE_TEMPLATES_KEY = ["useCaseTemplates"] as const;

/** The built-in use case templates; they ship with the server and rarely change. */
export function useUseCaseTemplates({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery<UseCaseTemplate[]>({
    queryKey: USE_CASE_TEMPLATES_KEY,
    queryFn: getUseCaseTemplates,
    staleTime: 60 * 60 * 1000,
    enabled,
  });
}
