import { apiServices } from "../../infrastructure/api/networkServices";
import { RequestParams } from "../../domain/interfaces/i.requestParams";

/**
 * Retrieves all events from the server.
 *
 * @returns {Promise<Event[]>} A promise that resolves to an array of events.
 * @throws Will throw an error if the request fails.
 */
export async function getAllEvents({ routeUrl }: RequestParams): Promise<any> {
  const response = await apiServices.get(routeUrl);
  return response;
}

export interface EventsPage {
  events: Array<Record<string, any>>;
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

/** Fetches one server-paginated page of the organization's event logs. */
export async function getEventsPage(limit: number, offset: number): Promise<EventsPage> {
  const response = await apiServices.get<{ data: EventsPage }>(
    `/logger/events?limit=${limit}&offset=${offset}`,
  );
  return response.data.data;
}
