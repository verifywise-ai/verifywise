import { useState, useEffect, useCallback, useRef } from "react";
import {
  getAuditLedger,
  verifyAuditLedger,
  type AuditLedgerEntry,
  type VerifyResult,
} from "../../../../../application/repository/auditLedger.repository";

interface Filters {
  entity_type: string;
  entry_type: string;
  searchUser: string;
}

export function useAuditLedger() {
  const [entries, setEntries] = useState<AuditLedgerEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [filters, setFilters] = useState<Filters>({
    entity_type: "",
    entry_type: "",
    searchUser: "",
  });

  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  // Debounce the user-name search so typing does not fire a query per keystroke.
  const [debouncedUserName, setDebouncedUserName] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedUserName(filters.searchUser.trim()), 300);
    return () => clearTimeout(timer);
  }, [filters.searchUser]);

  // Only the newest request may fill the table: a slow answer to an older
  // search must not replace the results of the current one.
  const latestRequest = useRef(0);

  const fetchEntries = useCallback(async () => {
    const requestId = ++latestRequest.current;
    setIsLoading(true);
    try {
      const params: Record<string, string | number> = {
        limit: rowsPerPage,
        offset: page * rowsPerPage,
      };
      if (filters.entity_type) params.entity_type = filters.entity_type;
      if (filters.entry_type) params.entry_type = filters.entry_type;
      if (debouncedUserName) params.user_name = debouncedUserName;

      const data = await getAuditLedger(params);
      if (requestId !== latestRequest.current) return;
      setEntries(data.entries);
      setTotal(data.total);
    } catch (error) {
      if (requestId !== latestRequest.current) return;
      console.error("Failed to fetch audit ledger:", error);
      setEntries([]);
      setTotal(0);
    } finally {
      if (requestId === latestRequest.current) setIsLoading(false);
    }
  }, [page, rowsPerPage, filters.entity_type, filters.entry_type, debouncedUserName]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  // Reset page when filters change
  const updateFilters = useCallback((newFilters: Partial<Filters>) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
    setPage(0);
  }, []);

  const handleChangePage = useCallback(
    (_event: React.MouseEvent<HTMLButtonElement> | null, newPage: number) => {
      setPage(newPage);
    },
    [],
  );

  const handleChangeRowsPerPage = useCallback(
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setRowsPerPage(parseInt(event.target.value, 10));
      setPage(0);
    },
    [],
  );

  const verify = useCallback(async () => {
    setIsVerifying(true);
    try {
      const result = await verifyAuditLedger();
      setVerifyResult(result);
    } catch (error) {
      console.error("Failed to verify audit ledger:", error);
      // Don't report "compromised" on network errors — leave as unverified
      setVerifyResult(null);
    } finally {
      setIsVerifying(false);
    }
  }, []);

  return {
    entries,
    total,
    isLoading,
    filters,
    updateFilters,
    page,
    rowsPerPage,
    handleChangePage,
    handleChangeRowsPerPage,
    verify,
    verifyResult,
    isVerifying,
  };
}
