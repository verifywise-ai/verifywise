import { GetRequestParams } from "../../domain/interfaces/i.requestParams";
import type { AnnexData } from "../utils/frameworkDataUtils";
import { apiServices } from "../../infrastructure/api/networkServices";

/** Counts returned by the ISO annex assignment-summary endpoints. */
export interface AnnexAssignmentCounts {
  totalAnnexControls?: number;
  assignedAnnexControls?: number;
  totalAnnexcategories?: number;
  assignedAnnexcategories?: number;
}

/** Array payload that may also carry a nested `data` list or summary in some responses. */
export type AnnexListPayload = AnnexData[] & {
  data?: (AnnexData[] & AnnexAssignmentCounts) | undefined;
};

export async function GetAllAnnexes({
  routeUrl,
  signal,
  responseType = "json",
}: GetRequestParams): Promise<{ status: number; data: AnnexListPayload }> {
  const response = await apiServices.get<AnnexListPayload>(routeUrl, {
    signal,
    responseType,
  });
  return {
    status: response.status,
    data: response.data,
  };
}

export async function GetAnnexesByProjectFrameworkId({
  routeUrl,
  signal,
  responseType = "json",
}: GetRequestParams): Promise<{ status: number; data: AnnexListPayload }> {
  const response = await apiServices.get<AnnexListPayload>(routeUrl, {
    signal,
    responseType,
  });
  return {
    status: response.status,
    data: response.data,
  };
}

export async function GetAnnexControlISO27001ById({
  routeUrl,
  signal,
  responseType = "json",
}: GetRequestParams): Promise<unknown> {
  const response = await apiServices.get(routeUrl, {
    signal,
    responseType,
  });
  return response.data;
}
