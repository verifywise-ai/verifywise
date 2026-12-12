import { GetRequestParams } from "../../domain/interfaces/i.requestParams";
import { ClauseStructISO } from "../../domain/types/ClauseStructISO";
import type { ApiResponse } from "../../infrastructure/api/api.types";
import { apiServices } from "../../infrastructure/api/networkServices";

export interface ClauseAssignmentCounts {
  totalSubclauses?: number;
  assignedSubclauses?: number;
}

/** Clause list that also exposes assignment counts on `/assignments/` endpoints. */
export type ClauseListPayload = ClauseStructISO[] & {
  data?: ClauseAssignmentCounts | undefined;
};

export async function GetClausesByProjectFrameworkId({
  routeUrl,
  signal,
  responseType = "json",
}: GetRequestParams): Promise<ClauseListPayload> {
  const response = await apiServices.get<ClauseListPayload>(routeUrl, {
    signal,
    responseType,
  });
  return response.data;
}

export async function Iso27001GetClauseStructByFrameworkID({
  routeUrl, // Example: /api/iso27001/clauses/struct/byProjectId/1
  signal,
  responseType = "json",
}: GetRequestParams): Promise<ApiResponse<ClauseStructISO[]>> {
  const response = await apiServices.get<ClauseStructISO[]>(routeUrl, {
    signal,
    responseType,
  });
  return response;
}
