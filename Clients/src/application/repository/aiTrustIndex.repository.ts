// Clients/src/application/repository/aiTrustIndex.repository.ts
import { apiServices } from "../../infrastructure/api/networkServices";
import type { TrustIndexRow } from "../../presentation/pages/AITrustIndex/shared";

const BASE = "/ai-trust-index";

export type AITrustIndexApp = TrustIndexRow;

export interface AITrustIndexAppsPage {
  apps: AITrustIndexApp[];
  total: number;
  categories: string[];
  categoryCounts: Record<string, number>;
  gradeCounts: Record<string, number>;
  page?: number;
  pageSize?: number;
  [key: string]: unknown;
}

export interface AITrustIndexSettings {
  recipientUserIds: number[];
  recipientEmails: string[];
  lastRunWeek?: string;
}

export async function getApps(
  params: {
    search?: string;
    category?: string;
    grade?: string;
    page?: number;
    pageSize?: number;
    sort?: string;
    dir?: "asc" | "desc";
  } = {},
): Promise<{ data: AITrustIndexAppsPage }> {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== "") q.set(k, String(v));
  });
  const response = await apiServices.get<{ data: AITrustIndexAppsPage }>(
    `${BASE}/apps?${q.toString()}`,
  );
  return response.data;
}

export async function getApp(slug: string): Promise<{ data: AITrustIndexApp }> {
  const response = await apiServices.get<{ data: AITrustIndexApp }>(
    `${BASE}/apps/${encodeURIComponent(slug)}`,
  );
  return response.data;
}

export async function getTracked(): Promise<{ data: AITrustIndexApp[] }> {
  const response = await apiServices.get<{ data: AITrustIndexApp[] }>(`${BASE}/tracked`);
  return response.data;
}

export async function trackApp(slug: string): Promise<{ data: unknown }> {
  return (await apiServices.post<{ data: unknown }>(`${BASE}/tracked`, { slug })).data;
}

export async function trackAppsBulk(slugs: string[]): Promise<{ data: unknown }> {
  return (await apiServices.post<{ data: unknown }>(`${BASE}/tracked/bulk`, { slugs })).data;
}

export async function untrackApp(slug: string): Promise<{ data: unknown }> {
  return (
    await apiServices.delete<{ data: unknown }>(`${BASE}/tracked/${encodeURIComponent(slug)}`)
  ).data;
}

export async function getSettings(): Promise<{ data: AITrustIndexSettings }> {
  return (await apiServices.get<{ data: AITrustIndexSettings }>(`${BASE}/settings`)).data;
}

export async function updateSettings(body: {
  recipientUserIds: number[];
  recipientEmails: string[];
}): Promise<{ data: AITrustIndexSettings }> {
  return (await apiServices.put<{ data: AITrustIndexSettings }>(`${BASE}/settings`, body)).data;
}
