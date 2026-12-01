import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getSuperAdminActivity } from "../repository/superAdmin.repository";
import type {
  SuperAdminActivityPage,
  SuperAdminActivityQuery,
} from "../../domain/types/SuperAdminActivity";

export const superAdminActivityKeys = {
  all: ["super-admin-activity"] as const,
  list: (query: SuperAdminActivityQuery) => [...superAdminActivityKeys.all, query] as const,
};

/**
 * One page of the super admin activity log. The previous page stays on screen
 * while the next one loads, so paging and filtering do not flash empty.
 */
export function useSuperAdminActivity(query: SuperAdminActivityQuery) {
  return useQuery({
    queryKey: superAdminActivityKeys.list(query),
    queryFn: async (): Promise<SuperAdminActivityPage> => {
      const response = await getSuperAdminActivity(query);
      return response.data.data;
    },
    placeholderData: keepPreviousData,
  });
}
