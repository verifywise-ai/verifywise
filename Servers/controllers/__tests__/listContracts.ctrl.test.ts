import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockGetEventsQuery = jest.fn<(...args: any[]) => Promise<any>>();
const mockGetNotificationsQuery = jest.fn<(...args: any[]) => Promise<any>>();

jest.mock("../../utils/logger.util", () => ({
  getEventsQuery: (...args: any[]) => mockGetEventsQuery(...args),
  getLogsQuery: jest.fn(),
  isEventSortBy: (value: unknown) => value === "user" || value === "timestamp",
}));
jest.mock("../../utils/notification.utils", () => ({
  NOTIFICATIONS_MAX_ROWS: 1000,
  getNotificationsQuery: (...args: any[]) => mockGetNotificationsQuery(...args),
  getNotificationSummaryQuery: jest.fn(),
  getUnreadCountQuery: jest.fn(),
  markNotificationAsReadQuery: jest.fn(),
  markAllNotificationsAsReadQuery: jest.fn(),
  deleteNotificationQuery: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    401: (data: any) => ({ message: "Unauthorized", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

import { getEvents, getEventsPage, LEGACY_EVENTS_MAX_ROWS } from "../logger.ctrl";
import { getNotifications, getNotificationsPage } from "../notification.ctrl";

const createReq = (query: Record<string, unknown> = {}): any => ({
  query,
  userId: 5,
  organizationId: 2,
  t: (key: string) => key,
});
const createRes = (): any => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const eventsPage = { events: [{ id: 1 }], total: 40, limit: 50, offset: 0, hasMore: false };
const notificationsPage = {
  notifications: [{ id: 9 }],
  total: 12,
  limit: 50,
  offset: 0,
  hasMore: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockGetEventsQuery.mockResolvedValue(eventsPage);
  mockGetNotificationsQuery.mockResolvedValue(notificationsPage);
});

// ADR 0001: an unversioned endpoint keeps the response it always had.
describe("legacy list contracts", () => {
  it("GET /api/logger/events still answers a plain array, newest first, now bounded", async () => {
    const res = createRes();
    await getEvents(createReq(), res);

    expect(res.json).toHaveBeenCalledWith({ message: "OK", data: eventsPage.events });
    expect(mockGetEventsQuery).toHaveBeenCalledWith(2, {
      limit: LEGACY_EVENTS_MAX_ROWS,
      offset: 0,
    });
  });

  it("GET /api/logger/events never returns more than the bound", async () => {
    await getEvents(createReq({ limit: "999999" }), createRes());

    expect(mockGetEventsQuery).toHaveBeenCalledWith(2, {
      limit: LEGACY_EVENTS_MAX_ROWS,
      offset: 0,
    });
  });

  it("GET /api/notifications still answers a plain array", async () => {
    const res = createRes();
    await getNotifications(createReq({ limit: "500", offset: "-3" }), res);

    expect(res.json).toHaveBeenCalledWith({ message: "OK", data: notificationsPage.notifications });
    expect(mockGetNotificationsQuery).toHaveBeenCalledWith(
      5,
      2,
      expect.objectContaining({ limit: 500, offset: 0 }),
    );
  });

  it("GET /api/notifications reads limit=0 as the default of 50 and stops at 1000", async () => {
    await getNotifications(createReq({ limit: "0" }), createRes());
    await getNotifications(createReq({ limit: "999999" }), createRes());

    expect(mockGetNotificationsQuery.mock.calls[0][2]).toMatchObject({ limit: 50 });
    expect(mockGetNotificationsQuery.mock.calls[1][2]).toMatchObject({ limit: 1000 });
  });
});

describe("v1 paged lists", () => {
  it("GET /api/v1/event-logs answers one page with its total", async () => {
    const res = createRes();
    await getEventsPage(createReq({ limit: "25", offset: "50" }), res);

    expect(res.json).toHaveBeenCalledWith({ message: "OK", data: eventsPage });
    expect(mockGetEventsQuery).toHaveBeenCalledWith(2, {
      limit: 25,
      offset: 50,
      sortBy: undefined,
      sortDir: "desc",
    });
  });

  it("GET /api/v1/event-logs passes a known sort and drops an unknown one", async () => {
    await getEventsPage(createReq({ sort_by: "user", sort_dir: "asc" }), createRes());
    await getEventsPage(
      createReq({ sort_by: "id; DROP TABLE users", sort_dir: "up" }),
      createRes(),
    );

    expect(mockGetEventsQuery.mock.calls[0][1]).toMatchObject({ sortBy: "user", sortDir: "asc" });
    expect(mockGetEventsQuery.mock.calls[1][1]).toMatchObject({
      sortBy: undefined,
      sortDir: "desc",
    });
  });

  it("GET /api/v1/notifications answers one page with its total", async () => {
    const res = createRes();
    await getNotificationsPage(createReq({ limit: "500" }), res);

    expect(res.json).toHaveBeenCalledWith({ message: "OK", data: notificationsPage });
    expect(mockGetNotificationsQuery.mock.calls[0][2]).toMatchObject({ limit: 100 });
  });

  it.each([
    ["event-logs", getEventsPage],
    ["notifications", getNotificationsPage],
  ])("GET /api/v1/%s refuses a request without an organization", async (_name, handler) => {
    const res = createRes();
    await handler({ ...createReq(), organizationId: undefined }, res);

    expect(res.status).toHaveBeenCalledWith(401);
  });
});
