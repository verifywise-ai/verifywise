import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";
import { GetClausesByProjectFrameworkId } from "../../../../../application/repository/clause_struct_iso.repository";
import { ClauseStructISO } from "../../../../../domain/types/ClauseStructISO";
import { useCallback, useEffect, useState, useMemo } from "react";
import { styles } from "../../ISO27001/Clause/style";
import { ArrowRight as RightArrowBlack } from "lucide-react";
import { GetSubClausesById } from "../../../../../application/repository/subClause_iso.repository";
import { handleAlert } from "../../../../../application/tools/alertUtils";
import Alert from "../../../../components/Alert";
import { AlertProps } from "../../../../types/alert.types";
import VWISO42001ClauseDrawerDialog from "../../../../components/Drawer/ClauseDrawerDialog";
import { getEntityById } from "../../../../../application/repository/entity.repository";
import { useSearchParams } from "react-router";
import StatusDropdown from "../../../../components/StatusDropdown";
import { updateISO42001ClauseStatus } from "../../../../components/StatusDropdown/statusUpdateApi";
import { useAuth } from "../../../../../application/hooks/useAuth";
import { useCanCheck } from "../../../../../application/hooks/useCan";
import { Project } from "../../../../../domain/types/Project";
import { TabFilterBar } from "../../../../components/FrameworkFilter/TabFilterBar";
import { StatsCard } from "../../../../components/Cards/StatsCard";
import { text, palette as vwPalette } from "../../../../themes/palette";
import { textStyles } from "../../../../themes/typography";

const ISO42001Clause = ({
  project: _project,
  projectFrameworkId,
  statusFilter,
  ownerFilter,
  reviewerFilter,
  dueDateFilter,
  initialClauseId,
  initialSubClauseId,
  searchTerm,
  onStatusChange,
  onOwnerChange,
  onReviewerChange,
  onDueDateChange,
  onSearchTermChange,
  statusOptions,
  ownerOptions,
  reviewerOptions,
}: {
  project: Project;
  projectFrameworkId: number | string;
  statusFilter?: string;
  ownerFilter?: string;
  reviewerFilter?: string;
  dueDateFilter?: string;
  initialClauseId?: string | null;
  initialSubClauseId?: string | null;
  searchTerm: string;
  onStatusChange?: (val: string) => void;
  onOwnerChange?: (val: string) => void;
  onReviewerChange?: (val: string) => void;
  onDueDateChange?: (val: string) => void;
  onSearchTermChange?: (val: string) => void;
  statusOptions?: { label: string; value: string }[];
  ownerOptions?: { label: string; value: string }[];
  reviewerOptions?: { label: string; value: string }[];
}) => {
  const { userId } = useAuth();
  const can = useCanCheck();
  const [clauses, setClauses] = useState<ClauseStructISO[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedSubClause, setSelectedSubClause] = useState<any>(null);
  const [selectedClause, setSelectedClause] = useState<any>(null);
  const [_selectedIndex, setSelectedIndex] = useState<number>(0);
  const [expanded, setExpanded] = useState<number | false>(false);
  const [alert, setAlert] = useState<AlertProps | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [flashingRowId, setFlashingRowId] = useState<number | null>(null);
  const [subClausesMap, setSubClausesMap] = useState<{ [key: number]: any[] }>({});
  const [loadingSubClauses, setLoadingSubClauses] = useState<{
    [key: number]: boolean;
  }>({});
  const [clauseProgress, setClauseProgress] = useState<{
    totalSubclauses: number;
    doneSubclauses: number;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const clauseId = initialClauseId;
  const subClauseId = initialSubClauseId;
  const [lastProcessedLink, setLastProcessedLink] = useState<string | null>(null);

  // Shared function to filter subclauses based on all active filters
  const filterSubClauses = useCallback(
    (subClauses: any[]) => {
      let filtered = subClauses;

      // Filter by status
      if (statusFilter && statusFilter !== "") {
        filtered = filtered.filter((sc) => sc.status?.toLowerCase() === statusFilter.toLowerCase());
      }

      // Filter by owner
      if (ownerFilter && ownerFilter !== "") {
        filtered = filtered.filter((sc) => sc.owner?.toString() === ownerFilter);
      }

      // Filter by reviewer
      if (reviewerFilter && reviewerFilter !== "") {
        filtered = filtered.filter((sc) => sc.reviewer?.toString() === reviewerFilter);
      }

      // Filter by due date
      if (dueDateFilter && dueDateFilter !== "") {
        filtered = filtered.filter((sc) => {
          if (sc.due_date) {
            const dueDate = new Date(sc.due_date);
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const daysUntilDue = Math.ceil(
              (dueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
            );
            const filterDays = parseInt(dueDateFilter);
            return daysUntilDue >= 0 && daysUntilDue <= filterDays;
          }
          return false;
        });
      }

      return filtered;
    },
    [statusFilter, ownerFilter, reviewerFilter, dueDateFilter],
  );

  // Check if any filter is active
  const hasActiveFilters = useMemo(() => {
    return !!(
      (statusFilter && statusFilter !== "") ||
      (ownerFilter && ownerFilter !== "") ||
      (reviewerFilter && reviewerFilter !== "") ||
      (dueDateFilter && dueDateFilter !== "")
    );
  }, [statusFilter, ownerFilter, reviewerFilter, dueDateFilter]);

  // Calculate filtered subclauses count for all clauses
  const filteredSubClausesCountMemo = useMemo(() => {
    const counts: { [key: number]: number } = {};

    clauses.forEach((clause) => {
      const subClauses = subClausesMap[clause.id ?? 0] || clause.subClauses || [];
      const filteredSubClauses = filterSubClauses(subClauses);
      counts[clause.id ?? 0] = filteredSubClauses.length;
    });

    return counts;
  }, [clauses, subClausesMap, filterSubClauses]);

  const fetchClauses = useCallback(async () => {
    try {
      const clauseProgressResponse = await getEntityById({
        routeUrl: `/iso-42001/clauses/progress/${projectFrameworkId}`,
      });
      setClauseProgress(clauseProgressResponse.data);

      const response = await GetClausesByProjectFrameworkId({
        routeUrl: `/iso-42001/clauses/struct/byProjectId/${projectFrameworkId}`,
      });
      setClauses(response);
      setSubClausesMap({});
    } catch (error) {
      console.error("Error fetching clauses:", error);
      setClauses([]);
    }
  }, [projectFrameworkId]);

  useEffect(() => {
    fetchClauses();
  }, [fetchClauses, refreshTrigger]);

  const fetchSubClauses = useCallback(
    async (clauseId: number, clauseSubClausesWithStatus: any[]) => {
      setLoadingSubClauses((prev) => ({ ...prev, [clauseId]: true }));
      try {
        const response = await GetSubClausesById({
          routeUrl: `/iso-42001/subClauses/byClauseId/${clauseId}?projectFrameworkId=${projectFrameworkId}`,
        });
        const detailedSubClauses = response.data;

        const mergedSubClauses = detailedSubClauses.map((detailed: any) => {
          const match = clauseSubClausesWithStatus.find((s) => s.id === detailed.id);
          return {
            ...detailed,
            status: match?.status ?? "Not started",
          };
        });
        setSubClausesMap((prev) => ({ ...prev, [clauseId]: mergedSubClauses }));
      } catch (error) {
        console.error("Error fetching detailed subclauses:", error);
        setSubClausesMap((prev) => ({ ...prev, [clauseId]: [] }));
      } finally {
        setLoadingSubClauses((prev) => ({ ...prev, [clauseId]: false }));
      }
    },
    [],
  );

  useEffect(() => {
    if (expanded !== false && !subClausesMap[expanded]) {
      const clause = clauses.find((c) => c.id === expanded);
      if (clause) {
        fetchSubClauses(expanded, clause.subClauses);
      }
    }
  }, [clauses, expanded, fetchSubClauses, subClausesMap]);

  const handleAccordionChange =
    (panel: number) => async (_: React.SyntheticEvent, isExpanded: boolean) => {
      setExpanded(isExpanded ? panel : false);
    };

  const handleSubClauseClick = useCallback((clause: any, subClause: any, index: number) => {
    setSelectedClause(clause);
    setSelectedSubClause(subClause);
    setSelectedIndex(index);
    setDrawerOpen(true);
  }, []);

  const handleDrawerClose = () => {
    setDrawerOpen(false);
    setSelectedSubClause(null);
    setSelectedClause(null);
    if (clauseId && subClauseId) {
      searchParams.delete("clauseId");
      searchParams.delete("subClauseId");
      searchParams.delete("framework");
      setSearchParams(searchParams);
    }
  };

  const handleSaveSuccess = async (
    success: boolean,
    message?: string,
    savedSubClauseId?: number,
  ) => {
    handleAlert({
      variant: success ? "success" : "error",
      body: message || (success ? "Changes saved successfully" : "Failed to save changes"),
      setAlert,
    });

    if (success && savedSubClauseId) {
      setFlashingRowId(savedSubClauseId);
      setTimeout(() => setFlashingRowId(null), 2000);

      setRefreshTrigger((prev) => prev + 1);
    }
  };

  const handleStatusChange = async (subClause: any, newStatus: string): Promise<boolean> => {
    try {
      const success = await updateISO42001ClauseStatus({
        id: subClause.id,
        newStatus,
        projectFrameworkId: Number(projectFrameworkId),
        userId: userId || 1,
        currentData: subClause,
      });

      if (success) {
        handleAlert({
          variant: "success",
          body: "Status updated successfully",
          setAlert,
        });

        setFlashingRowId(subClause.id);
        setTimeout(() => setFlashingRowId(null), 2000);

        setRefreshTrigger((prev) => prev + 1);
      } else {
        handleAlert({
          variant: "error",
          body: "Failed to update status",
          setAlert,
        });
      }

      return success;
    } catch (error) {
      console.error("Error updating status:", error);
      handleAlert({
        variant: "error",
        body: "Error updating status",
        setAlert,
      });
      return false;
    }
  };

  // Filter clauses by search query
  const filteredClauses = useMemo(() => {
    if (!searchTerm.trim()) {
      return clauses;
    }
    return clauses.filter((clause: any) =>
      clause.title?.toLowerCase().includes(searchTerm.toLowerCase()),
    );
  }, [clauses, searchTerm]);

  function dynamicSubClauses(clause: any) {
    const subClauses = subClausesMap[clause.id ?? 0] || [];
    const isLoading = loadingSubClauses[clause.id ?? 0];

    // Use shared filtering function
    const filteredSubClauses = filterSubClauses(subClauses);

    return (
      <AccordionDetails sx={{ padding: 0 }}>
        {isLoading ? (
          <Stack sx={styles.loadingContainer}>
            <CircularProgress size={24} />
          </Stack>
        ) : filteredSubClauses.length > 0 ? (
          // Enrich the list with synthetic parent-header rows for any group
          // of 3-level subclauses (e.g. 6.1.1-6.1.4 gets a "6.1" header above
          // it). Parent titles are taken from the well-known ISO standard
          // names — headers are display-only, not fillable.
          (() => {
            const PARENT_TITLES: Record<string, string> = {
              "6.1": "Actions to address risks and opportunities",
            };
            const enriched: any[] = [];
            let currentPrefix: string | null = null;
            for (const sc of filteredSubClauses) {
              const id = sc.subclause_id;
              const isThreeLevel = typeof id === "string" && (id.match(/\./g) || []).length >= 2;
              if (isThreeLevel) {
                const prefix = id.split(".").slice(0, 2).join(".");
                if (prefix !== currentPrefix) {
                  enriched.push({
                    __isParent: true,
                    subclause_id: prefix,
                    title: PARENT_TITLES[prefix] ?? prefix,
                  });
                  currentPrefix = prefix;
                }
              } else {
                currentPrefix = null;
              }
              enriched.push(sc);
            }
            return enriched;
          })().map((subClause: any, index: number, arr: any[]) => {
            // A subclause is "nested" (third-level, e.g. 6.1.1) when its
            // canonical subclause_id contains two dots. Visually indent these
            // relative to flat items like 6.2, and add a left border so the
            // nested group reads as a grouped sub-section.
            const isNested =
              !subClause.__isParent &&
              typeof subClause.subclause_id === "string" &&
              (subClause.subclause_id.match(/\./g) || []).length >= 2;
            const isLast = arr.length - 1 === index;

            // Synthetic parent header — not fillable, no status dropdown,
            // different styling so users see it as a section header.
            if (subClause.__isParent) {
              return (
                <Stack
                  key={`parent-${subClause.subclause_id}`}
                  sx={{
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "center",
                    padding: "10px 16px",
                    backgroundColor: vwPalette.background.alt,
                    borderBottom: `1px solid ${vwPalette.border.light}`,
                  }}
                >
                  <Typography
                    sx={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: vwPalette.text.tertiary,
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                    }}
                  >
                    {subClause.subclause_id} · {subClause.title}
                  </Typography>
                </Stack>
              );
            }

            return (
              <Stack
                key={subClause.id}
                onClick={() => {
                  handleSubClauseClick(clause, subClause, index);
                }}
                sx={{
                  ...styles.subClauseRow(isLast, flashingRowId === subClause.id),
                  // Subtle indent + hairline tree-tick to mark nested children.
                  ...(isNested
                    ? {
                        "padding": "16px 16px 16px 40px",
                        "position": "relative",
                        "&::before": {
                          content: '""',
                          position: "absolute",
                          left: "20px",
                          top: "50%",
                          width: "12px",
                          height: "1px",
                          backgroundColor: vwPalette.border.dark,
                        },
                      }
                    : {}),
                }}
              >
                <Typography
                  sx={{
                    fontSize: 13,
                  }}
                >
                  {subClause.subclause_id ?? `${clause.clause_no}.${index + 1}`}{" "}
                  {subClause.title ?? "Untitled"}
                </Typography>
                <StatusDropdown
                  currentStatus={subClause.status ?? "Not started"}
                  onStatusChange={(newStatus) => handleStatusChange(subClause, newStatus)}
                  size="small"
                  canEdit={can("framework.edit")}
                />
              </Stack>
            );
          })
        ) : (
          <Stack sx={styles.noSubClausesContainer}>No matching subclauses</Stack>
        )}
      </AccordionDetails>
    );
  }

  // Deep link - Step 1: Expand the clause accordion to trigger subclause fetching
  useEffect(() => {
    if (!clauseId || !subClauseId || !clauses || clauses.length === 0) return;

    const linkKey = `${clauseId}-${subClauseId}`;
    if (lastProcessedLink === linkKey) return;

    const parsedClauseId = parseInt(clauseId);
    const clause = clauses.find((c) => c.id === parsedClauseId);
    if (clause) {
      // Expand the clause to trigger subclause fetch
      setExpanded(parsedClauseId);
    }
  }, [clauseId, subClauseId, clauses, lastProcessedLink]);

  // Deep link - Step 2: Open the drawer when subclauses are loaded
  useEffect(() => {
    if (!clauseId || !subClauseId) return;

    const linkKey = `${clauseId}-${subClauseId}`;
    if (lastProcessedLink === linkKey) return;

    const parsedClauseId = parseInt(clauseId);
    const parsedSubClauseId = parseInt(subClauseId);
    const subClauses = subClausesMap[parsedClauseId];

    if (subClauses && subClauses.length > 0) {
      const clause = clauses.find((c) => c.id === parsedClauseId);
      const subClause = subClauses.find((sc: any) => sc.id === parsedSubClauseId);

      if (clause && subClause) {
        const idx = subClauses.findIndex((sc: any) => sc.id === parsedSubClauseId);
        setLastProcessedLink(linkKey);
        handleSubClauseClick(clause, subClause, idx);
      }
    }
  }, [clauseId, subClauseId, subClausesMap, clauses, lastProcessedLink, handleSubClauseClick]);

  return (
    <Stack className="iso-42001-clauses">
      {alert && <Alert {...alert} isToast={true} onClick={() => setAlert(null)} />}
      <Typography sx={{ ...styles.title, mt: 4 }}>{"Management System Clauses"}</Typography>
      <Typography sx={{ ...textStyles.body, color: text.tertiary, mb: 2 }}>
        The core requirements from Clauses 4-10 that define what your AI management system must
        include.
      </Typography>
      <TabFilterBar
        statusFilter={statusFilter}
        onStatusChange={onStatusChange}
        ownerFilter={ownerFilter}
        onOwnerChange={onOwnerChange}
        reviewerFilter={reviewerFilter}
        onReviewerChange={onReviewerChange}
        dueDateFilter={dueDateFilter}
        onDueDateChange={onDueDateChange}
        showStatusFilter={true}
        showOwnerFilter={true}
        showReviewerFilter={true}
        showDueDateFilter={true}
        statusOptions={statusOptions}
        ownerOptions={ownerOptions}
        reviewerOptions={reviewerOptions}
        showSearchBar={true}
        searchTerm={searchTerm}
        setSearchTerm={onSearchTermChange as any}
      />
      <Stack sx={{ mt: 2 }}>
        <StatsCard
          title="Clauses"
          completed={clauseProgress?.doneSubclauses}
          total={clauseProgress?.totalSubclauses}
        />
      </Stack>
      {filteredClauses &&
        filteredClauses.map((clause: any) => {
          const count = filteredSubClausesCountMemo[clause.id ?? 0];
          const chipColor =
            count !== undefined && count > 0
              ? { bg: vwPalette.status.success.bg, color: "status.success.text" }
              : { bg: vwPalette.risk.medium.bg, color: vwPalette.risk.medium.text };
          return (
            <Stack key={clause.id} sx={styles.container}>
              <Accordion
                key={clause.id}
                expanded={expanded === clause.id}
                sx={styles.accordion}
                onChange={handleAccordionChange(clause.id ?? 0)}
              >
                <AccordionSummary sx={styles.accordionSummary}>
                  <RightArrowBlack
                    size={16}
                    style={styles.expandIcon(expanded === clause.id) as React.CSSProperties}
                  />
                  <Typography sx={{ paddingLeft: "2.5px", fontSize: 13 }}>
                    {clause.arrangement} {clause.title}
                  </Typography>
                  {hasActiveFilters && count !== undefined && (
                    <Box
                      component="span"
                      sx={{
                        backgroundColor: chipColor.bg,
                        color: chipColor.color,
                        padding: "4px 8px",
                        borderRadius: "2px",
                        fontSize: 13,
                        fontWeight: 500,
                        ml: 4,
                      }}
                    >
                      {count} filtered
                    </Box>
                  )}
                </AccordionSummary>
                {dynamicSubClauses(clause)}
              </Accordion>
            </Stack>
          );
        })}
      {drawerOpen && (
        <VWISO42001ClauseDrawerDialog
          open={drawerOpen}
          onClose={(_event?: any, reason?: string) => {
            if (reason === "backdropClick") {
              return; // block closing on backdrop click
            }
            handleDrawerClose();
          }}
          subclause={selectedSubClause}
          clause={selectedClause}
          projectFrameworkId={Number(projectFrameworkId)}
          onSaveSuccess={(success, message) =>
            handleSaveSuccess(success, message, selectedSubClause?.id)
          }
        />
      )}
    </Stack>
  );
};

export default ISO42001Clause;
