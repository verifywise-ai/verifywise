import { apiServices } from "../../infrastructure/api/networkServices";

export type EventSortBy = "id" | "event_type" | "description" | "user" | "timestamp";

export interface EventsSort {
  sortBy: EventSortBy;
  sortDir: "asc" | "desc";
}

export interface EventsPage {
  events: Array<Record<string, any>>;
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

/**
 * Fetches one page of the organization's event logs. The server sorts, so a
 * sort covers every event and not just the page on screen; without one the
 * newest come first.
 */
export async function getEventsPage(
  limit: number,
  offset: number,
  sort?: EventsSort,
): Promise<EventsPage> {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (sort) {
    query.set("sort_by", sort.sortBy);
    query.set("sort_dir", sort.sortDir);
  }
  const response = await apiServices.get<{ data: EventsPage }>(`/v1/event-logs?${query}`);
  return response.data.data;
}
