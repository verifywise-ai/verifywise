import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { useEvents } from "../useEvents";

const mockGetEventsPage = vi.fn();
vi.mock("../../repository/event.repository", () => ({
  getEventsPage: (...args: unknown[]) => mockGetEventsPage(...args),
}));

function createWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
}

describe("useEvents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockGetEventsPage.mockResolvedValue({
      events: [{ id: 1, event_type: "Create", description: "Created vendor", user_id: 1 }],
      total: 45,
      limit: 10,
      offset: 0,
      hasMore: true,
    });
  });

  it("fetches the first page with default limit 10 and exposes totalCount", async () => {
    const { result } = renderHook(() => useEvents(), { wrapper: createWrapper() });

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(mockGetEventsPage).toHaveBeenCalledWith(10, 0, undefined);
    expect(result.current.events).toHaveLength(1);
    expect(result.current.totalCount).toBe(45);
  });

  it("threads page changes through as offset = page * rowsPerPage", async () => {
    const { result } = renderHook(() => useEvents(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.handleChangePage(null, 2));

    await waitFor(() => expect(mockGetEventsPage).toHaveBeenLastCalledWith(10, 20, undefined));
  });

  it("updates rowsPerPage, persists it, and resets to page 0", async () => {
    const { result } = renderHook(() => useEvents(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.handleChangePage(null, 3));
    await waitFor(() => expect(result.current.page).toBe(3));

    act(() =>
      result.current.handleChangeRowsPerPage({
        target: { value: "25" },
      } as React.ChangeEvent<HTMLInputElement>),
    );

    await waitFor(() => {
      expect(result.current.page).toBe(0);
      expect(result.current.rowsPerPage).toBe(25);
      expect(mockGetEventsPage).toHaveBeenLastCalledWith(25, 0, undefined);
    });
  });

  it("sorts on the server, from the first page, and remembers the sort", async () => {
    const { result } = renderHook(() => useEvents(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.handleChangePage(null, 3));
    await waitFor(() => expect(result.current.page).toBe(3));

    act(() => result.current.handleChangeSort({ key: "USER (ID)", direction: "asc" }));

    await waitFor(() =>
      expect(mockGetEventsPage).toHaveBeenLastCalledWith(10, 0, { sortBy: "user", sortDir: "asc" }),
    );
    expect(result.current.page).toBe(0);
    expect(JSON.parse(localStorage.getItem("verifywise_events_table_sorting")!)).toEqual({
      key: "USER (ID)",
      direction: "asc",
    });
  });

  it("starts from the saved sort and ignores a broken one", async () => {
    localStorage.setItem(
      "verifywise_events_table_sorting",
      JSON.stringify({ key: "TIMESTAMP", direction: "asc" }),
    );
    renderHook(() => useEvents(), { wrapper: createWrapper() });
    await waitFor(() =>
      expect(mockGetEventsPage).toHaveBeenCalledWith(10, 0, {
        sortBy: "timestamp",
        sortDir: "asc",
      }),
    );

    mockGetEventsPage.mockClear();
    localStorage.setItem("verifywise_events_table_sorting", "{not json");
    renderHook(() => useEvents(), { wrapper: createWrapper() });
    await waitFor(() => expect(mockGetEventsPage).toHaveBeenCalledWith(10, 0, undefined));
  });

  it("steps back to the last page when the current one no longer exists", async () => {
    const { result } = renderHook(() => useEvents(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    mockGetEventsPage.mockResolvedValue({
      events: [],
      total: 12,
      limit: 10,
      offset: 40,
      hasMore: false,
    });
    act(() => result.current.handleChangePage(null, 4));

    await waitFor(() => expect(result.current.page).toBe(1));
    expect(mockGetEventsPage).toHaveBeenLastCalledWith(10, 10, undefined);
  });

  it("returns to the first page when a later page fails to load", async () => {
    const { result } = renderHook(() => useEvents(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    mockGetEventsPage.mockRejectedValueOnce(new Error("boom"));
    act(() => result.current.handleChangePage(null, 2));

    await waitFor(() => expect(result.current.page).toBe(0));
    expect(result.current.totalCount).toBe(45);
  });
});
