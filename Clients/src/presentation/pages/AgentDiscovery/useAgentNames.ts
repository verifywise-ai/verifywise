import { useQuery } from "@tanstack/react-query";
import { getAllEntities } from "../../../application/repository/entity.repository";

/** Every agent of the organization, to choose from. */
export function useAgentNames() {
  return useQuery({
    queryKey: ["agent-primitives", "names"],
    queryFn: async (): Promise<Array<{ id: number; display_name: string }>> => {
      const response = await getAllEntities({ routeUrl: "/agent-primitives" });
      return response?.data ?? [];
    },
  });
}
