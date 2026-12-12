import { apiServices } from "../../infrastructure/api/networkServices";
import type { ApiResponse } from "../../infrastructure/api/api.types";
import type { ControlCategory } from "../../domain/types/ControlCategory";

export async function getControlCategoryById({
  id,
  signal,
  responseType = "json",
}: {
  id: number;
  signal?: AbortSignal;
  responseType?: string;
}): Promise<ControlCategory> {
  const response = await apiServices.get<ControlCategory>(`/controlCategory/${id}`, {
    signal,
    responseType,
  });
  return response.data;
}

export async function createControlCategory({
  body,
}: {
  body: Partial<ControlCategory> & Record<string, unknown>;
}): Promise<ApiResponse<ControlCategory>> {
  const response = await apiServices.post<ControlCategory>("/controlCategory", body, {});
  return response;
}

export async function updateControlCategory({
  id,
  body,
}: {
  id: number;
  body: Partial<ControlCategory> & Record<string, unknown>;
}): Promise<ApiResponse<ControlCategory>> {
  const response = await apiServices.patch<ControlCategory>(`/controlCategory/${id}`, body);
  return response;
}

export async function deleteControlCategory({ id }: { id: number }): Promise<ApiResponse<unknown>> {
  const response = await apiServices.delete<unknown>(`/controlCategory/${id}`);
  return response;
}

export async function getAllControlCategories(): Promise<ControlCategory[]> {
  const response = await apiServices.get<ControlCategory[]>("/controlCategory");
  return response.data;
}

export async function getControlCategoriesByProjectId({
  projectId,
  signal,
}: {
  projectId: number;
  signal?: AbortSignal;
}): Promise<ControlCategory[]> {
  const response = await apiServices.get<ControlCategory[]>(
    `/controlCategory/byprojectid/${projectId}`,
    {
      signal,
    },
  );
  return response.data;
}
