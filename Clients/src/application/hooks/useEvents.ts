import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Event } from "../../domain/types/Event";
import { getPaginationRowCount, setPaginationRowCount } from "../utils/paginationStorage";
import { getEventsPage } from "../repository/event.repository";

const DEFAULT_ROWS_PER_PAGE = 10;

/**
 * Server-paginated event logs for the Event Tracker table. Keeps the previous
 * page visible while the next page loads, and persists the chosen page size.
 */
export function useEvents() {
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(() =>
    getPaginationRowCount("eventTracker", DEFAULT_ROWS_PER_PAGE),
  );

  const query = useQuery({
    queryKey: ["logger-events", page, rowsPerPage],
    queryFn: () => getEventsPage(rowsPerPage, page * rowsPerPage),
    placeholderData: keepPreviousData,
  });

  const handleChangePage = (_event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = parseInt(event.target.value, 10);
    setRowsPerPage(next);
    setPaginationRowCount("eventTracker", next);
    setPage(0);
  };

  return {
    events: (query.data?.events ?? []) as Event[],
    totalCount: query.data?.total ?? 0,
    page,
    rowsPerPage,
    isLoading: query.isLoading,
    error: query.isError,
    handleChangePage,
    handleChangeRowsPerPage,
  };
}
