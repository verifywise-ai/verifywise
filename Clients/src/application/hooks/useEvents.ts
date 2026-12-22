import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Event } from "../../domain/types/Event";
import { getPaginationRowCount, setPaginationRowCount } from "../utils/paginationStorage";
import { getEventsPage, type EventSortBy, type EventsSort } from "../repository/event.repository";

const DEFAULT_ROWS_PER_PAGE = 10;

export const EVENTS_TABLE_SORTING_KEY = "verifywise_events_table_sorting";

/** The table's sort: `key` is the label of the sorted column, "" for none. */
export interface EventsTableSort {
  key: string;
  direction: "asc" | "desc" | null;
}

const NO_SORT: EventsTableSort = { key: "", direction: null };

const SORT_BY_COLUMN_LABEL: Record<string, EventSortBy> = {
  "ID": "id",
  "EVENT TYPE": "event_type",
  "DESCRIPTION": "description",
  "USER (ID)": "user",
  "TIMESTAMP": "timestamp",
};

/** The sort saved by an earlier visit; anything unreadable is no sort. */
export function readSavedEventsSort(): EventsTableSort {
  try {
    const saved = JSON.parse(localStorage.getItem(EVENTS_TABLE_SORTING_KEY) ?? "null");
    if (
      saved &&
      typeof saved.key === "string" &&
      (saved.direction === "asc" || saved.direction === "desc")
    ) {
      return { key: saved.key, direction: saved.direction };
    }
  } catch {
    // Fall through to no sort.
  }
  return NO_SORT;
}

function toServerSort(sort: EventsTableSort): EventsSort | undefined {
  const sortBy = SORT_BY_COLUMN_LABEL[sort.key];
  return sortBy && sort.direction ? { sortBy, sortDir: sort.direction } : undefined;
}

/**
 * Server-paginated and server-sorted event logs for the Event Tracker table.
 * Keeps the previous page visible while the next one loads, and persists the
 * chosen page size and sort.
 */
export function useEvents() {
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(() =>
    getPaginationRowCount("eventTracker", DEFAULT_ROWS_PER_PAGE),
  );
  const [sort, setSort] = useState<EventsTableSort>(readSavedEventsSort);
  const serverSort = toServerSort(sort);

  const query = useQuery({
    queryKey: ["logger-events", page, rowsPerPage, serverSort?.sortBy, serverSort?.sortDir],
    queryFn: () => getEventsPage(rowsPerPage, page * rowsPerPage, serverSort),
    placeholderData: keepPreviousData,
  });

  // A page past the end (events pruned, or a failed request leaving no total)
  // shows an empty table without its pager; step back to a page that exists.
  const total = query.data?.total ?? 0;
  const isSettled = !query.isFetching;
  useEffect(() => {
    if (isSettled && page > 0 && page * rowsPerPage >= total) {
      setPage(Math.max(0, Math.ceil(total / rowsPerPage) - 1));
    }
  }, [isSettled, page, rowsPerPage, total]);

  const handleChangePage = (_event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = parseInt(event.target.value, 10);
    setRowsPerPage(next);
    setPaginationRowCount("eventTracker", next);
    setPage(0);
  };

  const handleChangeSort = (next: EventsTableSort) => {
    setSort(next);
    localStorage.setItem(EVENTS_TABLE_SORTING_KEY, JSON.stringify(next));
    setPage(0);
  };

  return {
    events: (query.data?.events ?? []) as Event[],
    totalCount: query.data?.total ?? 0,
    page,
    rowsPerPage,
    sort,
    isLoading: query.isLoading,
    error: query.isError,
    handleChangePage,
    handleChangeRowsPerPage,
    handleChangeSort,
  };
}
