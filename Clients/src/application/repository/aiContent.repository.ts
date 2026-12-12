import { apiServices } from "../../infrastructure/api/networkServices";

const BASE_URL = "/ai-content";

export interface AIContentBadge {
  id: number;
  entity_type: string;
  entity_id: number;
  review_status?: string;
  [key: string]: unknown;
}

export interface UnreviewedContentPage {
  items: Array<Record<string, unknown>>;
  total: number;
}

export interface AIContentStats {
  total: number;
  reviewed: number;
  review_rate?: number;
  avg_confidence?: number;
  by_badge_type: Record<string, number>;
  unreviewed?: number;
}

export async function getBadges(
  entityType: string,
  entityId: number,
): Promise<{ data: AIContentBadge[] }> {
  const response = await apiServices.get<{ data: AIContentBadge[] }>(
    `${BASE_URL}/${entityType}/${entityId}`,
  );
  return response.data;
}

export async function reviewContent(
  id: number,
  reviewAction: string,
  notes?: string,
): Promise<{ data: unknown }> {
  const response = await apiServices.patch<{ data: unknown }>(`${BASE_URL}/${id}/review`, {
    review_action: reviewAction,
    review_notes: notes,
  });
  return response.data;
}

export async function getUnreviewed(
  limit?: number,
  offset?: number,
): Promise<{ data: UnreviewedContentPage }> {
  const query = new URLSearchParams();
  if (limit) query.set("limit", String(limit));
  if (offset) query.set("offset", String(offset));
  const qs = query.toString();
  const response = await apiServices.get<{ data: UnreviewedContentPage }>(
    `${BASE_URL}/unreviewed${qs ? `?${qs}` : ""}`,
  );
  return response.data;
}

export async function getStats(): Promise<{ data: AIContentStats }> {
  const response = await apiServices.get<{ data: AIContentStats }>(`${BASE_URL}/stats`);
  return response.data;
}
