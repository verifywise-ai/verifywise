import { apiServices } from "../../infrastructure/api/networkServices";
import type { ApiResponse } from "../../infrastructure/api/api.types";
import type { Control } from "../../domain/types/Control";
import type { ControlCategory } from "../../domain/types/ControlCategory";
import type { ComplianceData } from "../../domain/interfaces/i.compliance";
import type { Subcontrol } from "../../domain/types/Subcontrol";

export async function getControlById({
  id,
  signal,
  responseType = "json",
}: {
  id: number;
  signal?: AbortSignal;
  responseType?: string;
}): Promise<Control> {
  const response = await apiServices.get<Control>(`/controls/${id}`, {
    signal,
    responseType,
  });
  return response.data;
}

export async function createControl({
  body,
}: {
  body: Partial<Control> & Record<string, unknown>;
}): Promise<ApiResponse<Control>> {
  const response = await apiServices.post<Control>("/controls", body);
  return response;
}

export async function deleteControl({ id }: { id: number }): Promise<ApiResponse<unknown>> {
  const response = await apiServices.delete<unknown>(`/controls/${id}`);
  return response;
}

export async function getControlByIdAndProject({
  controlId,
  projectFrameworkId,
  owner,
  approver,
  dueDateFilter,
  signal,
}: {
  controlId: number;
  projectFrameworkId: number;
  owner?: string;
  approver?: string;
  dueDateFilter?: string;
  signal?: AbortSignal;
}): Promise<{ data: Control }> {
  const params = new URLSearchParams({
    controlId: controlId.toString(),
    projectFrameworkId: projectFrameworkId.toString(),
  });

  if (owner && owner !== "") params.append("owner", owner);
  if (approver && approver !== "") params.append("approver", approver);
  if (dueDateFilter && dueDateFilter !== "") params.append("dueDateFilter", dueDateFilter);

  const response = await apiServices.get<{ data: Control }>(
    `/eu-ai-act/controlById?${params.toString()}`,
    {
      signal,
    },
  );
  return response.data;
}

export async function getControlCategoriesByProject({
  projectFrameworkId,
  signal,
}: {
  projectFrameworkId: number;
  signal?: AbortSignal;
}): Promise<ControlCategory[]> {
  const response = await apiServices.get<ControlCategory[]>(
    `/eu-ai-act/controlCategories?projectFrameworkId=${projectFrameworkId}`,
    {
      signal,
    },
  );
  return response.data;
}

export async function getComplianceProgress({
  projectFrameworkId,
  signal,
}: {
  projectFrameworkId: number;
  signal?: AbortSignal;
}): Promise<{ data: ComplianceData }> {
  const response = await apiServices.get<{ data: ComplianceData }>(
    `/eu-ai-act/compliances/progress/${projectFrameworkId}`,
    {
      signal,
    },
  );
  return response.data;
}

export async function updateControl({
  controlId,
  body,
  headers,
}: {
  controlId: number | undefined;
  body: FormData | Record<string, unknown>;
  headers?: Record<string, string>;
}): Promise<
  ApiResponse<{
    data?: { response?: { subControls?: Subcontrol[] } };
    response?: { subControls?: Subcontrol[] };
    subControls?: Subcontrol[];
  }>
> {
  const response = await apiServices.patch<{
    data?: { response?: { subControls?: Subcontrol[] } };
    response?: { subControls?: Subcontrol[] };
    subControls?: Subcontrol[];
  }>(`/eu-ai-act/saveControls/${controlId}`, body, {
    headers: { ...headers },
  });
  return response;
}

export async function getControlsByControlCategoryId({
  controlCategoryId,
  projectFrameworkId,
  owner,
  approver,
  dueDateFilter,
  signal,
}: {
  controlCategoryId: number;
  projectFrameworkId: number;
  owner?: string;
  approver?: string;
  dueDateFilter?: string;
  signal?: AbortSignal;
}): Promise<Control[]> {
  const params = new URLSearchParams({
    projectFrameworkId: projectFrameworkId.toString(),
  });

  if (owner && owner !== "") params.append("owner", owner);
  if (approver && approver !== "") params.append("approver", approver);
  if (dueDateFilter && dueDateFilter !== "") params.append("dueDateFilter", dueDateFilter);

  const response = await apiServices.get<Control[]>(
    `/eu-ai-act/controls/byControlCategoryId/${controlCategoryId}?${params.toString()}`,
    {
      signal,
    },
  );
  return response.data;
}
