/**
 * Generic Framework Page
 *
 * Renders the L1 → L2 (→ L3) tree for any framework served by the generic
 * impl endpoints (Servers/structures/-driven). Structured to match ISO
 * 27001's clause page exactly: TabFilterBar at the top, accordion list of
 * L1 sections, StatusDropdown per row, shared drawer on click.
 *
 * Usable two ways:
 *   1. As a page at route /projects/:projectId/framework/:frameworkId.
 *   2. Embedded inside another component (e.g. ProjectFrameworks) by
 *      passing `projectId` and `frameworkId` as props.
 *
 * Imported frameworks (#5254) use the same page with `source="imported"` and
 * the use case's link id: the tree, impl and status calls then go to
 * /v1/imported-framework-assessments/links/:linkId/... instead.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";
import { ArrowRight as RightArrowBlack } from "lucide-react";

import { getEntityById } from "../../../../application/repository/entity.repository";
import GenericFrameworkDrawer from "../../../components/Drawer/GenericFrameworkDrawer";
import StatusDropdown from "../../../components/StatusDropdown";
import { updateGenericImplStatus } from "../../../components/StatusDropdown/statusUpdateApi";
import { TabFilterBar } from "../../../components/FrameworkFilter/TabFilterBar";
import Alert from "../../../components/Alert";
import { AlertProps } from "../../../types/alert.types";
import { handleAlert } from "../../../../application/tools/alertUtils";
import { useAuth } from "../../../../application/hooks/useAuth";
import { useCanCheck } from "../../../../application/hooks/useCan";
import { StatsCard } from "../../../components/Cards/StatsCard";
import { pluralizeEntityType } from "../../../tools/pluralizeEntityType";
import { isCompletedStatus } from "../../../../domain/types/Status";
import { importedAssessmentPaths } from "../../../../application/repository/importedFrameworkAssessment.repository";
import { styles } from "./style";
import { getPositionPrefix } from "../../../../application/constants/frameworks";
import {
  adoptionLevelRowLabel,
  summarizeAdoptionLevels,
} from "../../../../application/constants/adoptionLevels";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill, pluralKey } from "../../../../i18n/fill";
import StatusBadge from "../../../components/StatusBadge";

interface FrameworkMeta {
  id: number;
  key: string;
  framework_type: string;
  display_name: string;
  entity_types: { l2_impl: string; l3_impl?: string | null };
  hierarchy_type: "two_level" | "three_level";
  /** Level 2 rows carry a self-assessed adoption level 0-5 (Saudi NAII). */
  adoption_levels?: boolean;
}

interface TreeNode {
  struct_id: number;
  impl_id: number | null;
  title: string;
  description?: string | null;
  summary?: string | null;
  questions?: string[] | null;
  evidence_examples?: string[] | null;
  status?: string | null;
  /** 0-5 or null; only set when the framework has adoption levels. */
  adoption_level?: number | null;
  order_no?: number | null;
  /** Imported frameworks only: removed from the source file but kept for its data. */
  retired?: boolean;
  /** Imported frameworks only: topic/subtopic number from the spreadsheet. */
  number?: string | null;
  children?: TreeNode[];
}

interface L1Node {
  id: number;
  title: string;
  description?: string | null;
  order_no?: number | null;
  children: TreeNode[];
}

interface TreeResponse {
  projects_frameworks_id: number;
  framework: FrameworkMeta;
  tree: L1Node[];
}

interface SelectedRow {
  level: "l2" | "l3";
  node: TreeNode;
}

interface GenericFrameworkProps {
  projectId?: number;
  frameworkId?: number;
  /** "imported" renders an organization-imported framework attached to a use case. */
  source?: "bundled" | "imported";
  /** projects_imported_frameworks id; required when source is "imported". */
  linkId?: number;
}

const STATUS_OPTIONS = [
  { label: "Not started", value: "Not started" },
  { label: "Draft", value: "Draft" },
  { label: "In progress", value: "In progress" },
  { label: "Awaiting review", value: "Awaiting review" },
  { label: "Awaiting approval", value: "Awaiting approval" },
  { label: "Implemented", value: "Implemented" },
  { label: "Audited", value: "Audited" },
  { label: "Needs rework", value: "Needs rework" },
];

/**
 * Shown after an imported topic/subtopic that is no longer in the source file
 * but is kept because it already holds assessment data.
 */
const RetiredMarker = () => (
  <Typography
    component="span"
    title="Removed from the imported file. Kept because it has assessment data."
    sx={{
      fontSize: 12,
      color: "text.secondary",
      marginLeft: "8px",
    }}
  >
    Retired
  </Typography>
);

const GenericFramework = ({
  projectId: propProjectId,
  frameworkId: propFrameworkId,
  source = "bundled",
  linkId,
}: GenericFrameworkProps = {}) => {
  const params = useParams<{ frameworkId: string; projectId: string }>();
  const { userId } = useAuth();
  const can = useCanCheck();

  const fwIdNum = propFrameworkId ?? (params.frameworkId ? parseInt(params.frameworkId, 10) : NaN);
  const projectIdNum = propProjectId ?? (params.projectId ? parseInt(params.projectId, 10) : NaN);
  const isImported = source === "imported";
  const { t, lang } = useTranslation();
  const linkIdNum = linkId ?? NaN;
  // Imported impl rows live under the link, not under a framework id.
  const implBaseUrl = isImported ? importedAssessmentPaths.impl(linkIdNum) : undefined;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<TreeResponse | null>(null);
  const [expanded, setExpanded] = useState<number | false>(false);
  const [selected, setSelected] = useState<SelectedRow | null>(null);
  const [alert, setAlert] = useState<AlertProps | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [flashingRowId, setFlashingRowId] = useState<number | null>(null);

  const [statusFilter, setStatusFilter] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  const fetchTree = useCallback(async () => {
    const hasValidIds = isImported
      ? Number.isFinite(linkIdNum) && Number.isFinite(projectIdNum)
      : Number.isFinite(fwIdNum) && Number.isFinite(projectIdNum);
    if (!hasValidIds) {
      setError("Invalid framework or project id");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await getEntityById({
        routeUrl: isImported
          ? importedAssessmentPaths.tree(linkIdNum)
          : `/frameworks/${fwIdNum}/tree/${projectIdNum}`,
      });
      if (response?.data) {
        const tree = response.data as TreeResponse;
        setData(tree);
        // An imported framework has a single group node (the framework itself):
        // open it so its topics show without an extra click.
        if (isImported && tree.tree?.length === 1) {
          const onlyId = tree.tree[0].id;
          setExpanded((prev) => (prev === false ? onlyId : prev));
        }
      } else {
        setError("Empty response");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load framework");
    } finally {
      setLoading(false);
    }
  }, [fwIdNum, projectIdNum, isImported, linkIdNum]);

  useEffect(() => {
    fetchTree();
  }, [fetchTree, refreshTrigger]);

  // Progress = # of trackable rows with status "Implemented" over total
  // trackable rows. For two-level frameworks we count L2 impls; for three-
  // level frameworks we count both L2 and L3 (both have their own status
  // and drawer, so both contribute to overall completion).
  const progress = useMemo(() => {
    if (!data) return { completed: 0, total: 0, title: "Items" };
    const isThreeLevel = data.framework.hierarchy_type === "three_level";
    let total = 0;
    let completed = 0;
    for (const l1 of data.tree) {
      for (const l2 of l1.children) {
        if (l2.impl_id != null) {
          total += 1;
          if (isCompletedStatus(l2.status)) completed += 1;
        }
        if (isThreeLevel) {
          for (const l3 of l2.children || []) {
            if (l3.impl_id != null) {
              total += 1;
              if (isCompletedStatus(l3.status)) completed += 1;
            }
          }
        }
      }
    }
    return {
      completed,
      total,
      title: isImported
        ? "Topics and subtopics"
        : pluralizeEntityType(data.framework.entity_types.l2_impl),
    };
  }, [data, isImported]);

  const drawerProps = useMemo(() => {
    if (!selected || !data) return null;
    const entityType =
      selected.level === "l2"
        ? data.framework.entity_types.l2_impl
        : data.framework.entity_types.l3_impl || "";
    // Matches NotesAttachedToEnum values in Servers/domain.layer/models/notes/notes.model.ts.
    // That enum has no imported-framework values, so imported rows get no Notes tab.
    const notesAttachedTo = isImported
      ? undefined
      : `${data.framework.framework_type.toUpperCase()}_${entityType.toUpperCase()}`;
    return {
      // Imported: 0 keeps the risk picker on this use case's risks (framework id 1
      // would switch it to the organization-wide EU AI Act list).
      frameworkId: isImported ? 0 : data.framework.id,
      implBaseUrl,
      frameworkType: data.framework.framework_type,
      entityType,
      level: selected.level,
      entityId: selected.node.impl_id!,
      projectFrameworkId: data.projects_frameworks_id,
      project_id: projectIdNum,
      title: selected.node.title,
      summary: selected.node.summary,
      questions: selected.node.questions,
      evidenceExamples: selected.node.evidence_examples,
      adoptionLevels: !isImported && !!data.framework.adoption_levels && selected.level === "l2",
      notesAttachedTo,
    };
  }, [selected, data, projectIdNum, isImported, implBaseUrl]);

  const handleAccordionChange =
    (panel: number) => (_: React.SyntheticEvent, isExpanded: boolean) => {
      setExpanded(isExpanded ? panel : false);
    };

  const handleRowClick = useCallback((level: "l2" | "l3", node: TreeNode) => {
    if (node.impl_id == null) return;
    setSelected({ level, node });
  }, []);

  const handleDrawerClose = () => {
    setSelected(null);
  };

  const handleSaveSuccess = (success: boolean, message?: string, savedRowId?: number) => {
    handleAlert({
      variant: success ? "success" : "error",
      body: message || (success ? "Changes saved successfully" : "Failed to save changes"),
      setAlert,
    });
    if (success) {
      // Refresh on any successful save. Flash only when we have a concrete row
      // id — guard with != null (not truthiness) so a legitimate id of 0 still
      // flashes and never blocks the refresh.
      if (savedRowId != null) {
        setFlashingRowId(savedRowId);
        setTimeout(() => setFlashingRowId(null), 2000);
      }
      setRefreshTrigger((prev) => prev + 1);
    }
  };

  const handleStatusChange = async (
    level: "l2" | "l3",
    node: TreeNode,
    newStatus: string,
  ): Promise<boolean> => {
    if (node.impl_id == null || !data) return false;
    const success = await updateGenericImplStatus({
      frameworkId: data.framework.id,
      level,
      implId: node.impl_id,
      newStatus,
      userId: userId || 1,
      implBaseUrl,
    });
    if (success) {
      // Patch only the changed row in local state. Avoids the whole-tree
      // refetch (and cascading re-render) that setRefreshTrigger would cause.
      const targetImplId = node.impl_id;
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tree: prev.tree.map((l1) => ({
            ...l1,
            children: (l1.children ?? []).map((l2) => {
              if (level === "l2" && l2.impl_id === targetImplId) {
                return { ...l2, status: newStatus };
              }
              if (level === "l3" && l2.children?.length) {
                return {
                  ...l2,
                  children: l2.children.map((l3) =>
                    l3.impl_id === targetImplId ? { ...l3, status: newStatus } : l3,
                  ),
                };
              }
              return l2;
            }),
          })),
        };
      });
      handleAlert({
        variant: "success",
        body: "Status updated successfully",
        setAlert,
      });
      setFlashingRowId(targetImplId);
      setTimeout(() => setFlashingRowId(null), 2000);
    } else {
      handleAlert({
        variant: "error",
        body: "Failed to update status",
        setAlert,
      });
      // The status update did not persist. Refetch so the tree re-syncs to the
      // server's actual value rather than leaving the row (and the dropdown)
      // showing a state the backend rejected. This runs only on the rare
      // failure path, so the happy-path optimistic patch above stays refetch-free.
      setRefreshTrigger((prev) => prev + 1);
    }
    return success;
  };

  const matchesStatus = (status?: string | null) =>
    !statusFilter || (status ?? "Not started").toLowerCase() === statusFilter.toLowerCase();

  const filteredL1 = useMemo(() => {
    if (!data) return [];
    if (!searchTerm.trim()) return data.tree;
    const q = searchTerm.toLowerCase();
    return data.tree.filter((l1) => l1.title?.toLowerCase().includes(q));
  }, [data, searchTerm]);

  /**
   * "2 of 3 domains assessed · levels 2 to 4" for a sub-pillar heading, or null
   * when it has no domains. Counts only domains with an impl row, as the report
   * does (a domain without one cannot hold a level). Ignores the status filter
   * on purpose: it describes the whole sub-pillar, not the visible rows.
   */
  const adoptionSummaryText = (l1: L1Node): string | null => {
    const s = summarizeAdoptionLevels(
      l1.children.filter((l2) => l2.impl_id != null).map((l2) => l2.adoption_level),
    );
    if (s.total === 0) return null;
    const count = fill(
      t(
        pluralKey(
          lang,
          s.total,
          "{assessed} of {total} domain assessed",
          "{assessed} of {total} domains assessed",
        ),
      ),
      { assessed: s.assessed, total: s.total },
    );
    if (s.min == null || s.max == null) return count;
    const range =
      s.min === s.max
        ? fill(t("level {level}"), { level: s.min })
        : fill(t("levels {min} to {max}"), { min: s.min, max: s.max });
    return `${count} · ${range}`;
  };

  const renderAdoptionSummary = (l1: L1Node) => {
    const summary = adoptionSummaryText(l1);
    return summary ? <Typography sx={styles.adoptionSummary}>{summary}</Typography> : null;
  };

  const renderL2 = (l1: L1Node) => {
    const isThreeLevel = data?.framework.hierarchy_type === "three_level";
    type RenderRow =
      { kind: "l2"; node: TreeNode; label: string } | { kind: "l3"; node: TreeNode; label: string };
    const rows: RenderRow[] = [];
    const l1Prefix = l1.order_no ?? "";

    l1.children.forEach((l2, l2Index) => {
      const l2Matches = matchesStatus(l2.status);
      const l3Filtered = isThreeLevel
        ? (l2.children || []).filter((l3) => matchesStatus(l3.status))
        : [];

      if (isThreeLevel && !l2Matches && l3Filtered.length === 0) return;
      if (!isThreeLevel && !l2Matches) return;

      const l2Num = l2.order_no ?? l2Index + 1;
      // Imported rows carry the number from the spreadsheet ("1", "1.2"); the
      // group node above them is the framework itself, not a numbered section.
      const l2Label = isImported ? (l2.number ?? `${l2Num}`) : `${l1Prefix}.${l2Num}`;
      rows.push({ kind: "l2", node: l2, label: l2Label });

      l3Filtered.forEach((l3, l3Index) => {
        const l3Num = l3.order_no ?? l3Index + 1;
        const l3Label = `${l2Label}.${l3Num}`;
        rows.push({
          kind: "l3",
          node: l3,
          label: isImported ? (l3.number ?? l3Label) : l3Label,
        });
      });
    });

    if (rows.length === 0) {
      return (
        <AccordionDetails sx={{ padding: 0 }}>
          <Stack sx={styles.noSubClausesContainer}>No matching items</Stack>
        </AccordionDetails>
      );
    }

    return (
      <AccordionDetails sx={{ padding: 0 }}>
        {rows.map((row, index) => {
          const isLast = index === rows.length - 1;
          if (row.kind === "l3") {
            return (
              <Stack
                key={`l3-${row.node.struct_id}`}
                onClick={() => handleRowClick("l3", row.node)}
                sx={{
                  ...styles.subClauseRow(isLast, flashingRowId === row.node.impl_id),
                  padding: "16px 16px 16px 40px",
                }}
              >
                <Typography
                  sx={{
                    fontSize: 13,
                  }}
                >
                  {getPositionPrefix(data?.framework.framework_type, row.label)}
                  {row.node.title}
                  {row.node.retired && <RetiredMarker />}
                </Typography>
                <StatusDropdown
                  currentStatus={row.node.status ?? "Not started"}
                  onStatusChange={(newStatus) => handleStatusChange("l3", row.node, newStatus)}
                  size="small"
                  canEdit={can("framework.edit")}
                />
              </Stack>
            );
          }
          return (
            <Stack
              key={`l2-${row.node.struct_id}`}
              onClick={() => handleRowClick("l2", row.node)}
              sx={styles.subClauseRow(isLast, flashingRowId === row.node.impl_id)}
            >
              <Typography
                sx={{
                  fontSize: 13,
                }}
              >
                {getPositionPrefix(data?.framework.framework_type, row.label)}
                {row.node.title}
                {row.node.retired && <RetiredMarker />}
              </Typography>
              <Stack
                direction="row"
                sx={{
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                {adoptionLevelRowLabel(row.node.adoption_level) && (
                  <StatusBadge
                    label={adoptionLevelRowLabel(row.node.adoption_level)!}
                    variant="info"
                  />
                )}
                <StatusDropdown
                  currentStatus={row.node.status ?? "Not started"}
                  onStatusChange={(newStatus) => handleStatusChange("l2", row.node, newStatus)}
                  size="small"
                  canEdit={can("framework.edit")}
                />
              </Stack>
            </Stack>
          );
        })}
      </AccordionDetails>
    );
  };

  if (loading) {
    return (
      <Stack sx={styles.loadingContainer}>
        <CircularProgress />
      </Stack>
    );
  }

  if (error) {
    return (
      <Stack sx={styles.errorContainer}>
        <Typography color="error">{error}</Typography>
      </Stack>
    );
  }

  if (!data) return null;

  const showAdoptionSummary = !isImported && !!data.framework.adoption_levels;

  return (
    <Stack className={`generic-framework-${data.framework.key}`}>
      {alert && <Alert {...alert} isToast={true} onClick={() => setAlert(null)} />}
      <Typography sx={{ ...styles.title, mt: 4 }}>{data.framework.display_name}</Typography>
      <TabFilterBar
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        showStatusFilter={true}
        statusOptions={STATUS_OPTIONS}
        showSearchBar={true}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm as any}
      />
      {progress.total > 0 && (
        <Stack sx={{ mt: 2 }}>
          <StatsCard title={progress.title} completed={progress.completed} total={progress.total} />
        </Stack>
      )}
      {filteredL1.map((l1) => (
        <Stack key={l1.id} sx={styles.container}>
          <Accordion
            key={l1.id}
            expanded={expanded === l1.id}
            sx={styles.accordion}
            onChange={handleAccordionChange(l1.id)}
          >
            <AccordionSummary sx={styles.accordionSummary}>
              <RightArrowBlack
                size={16}
                style={styles.expandIcon(expanded === l1.id) as React.CSSProperties}
              />
              <Typography sx={{ paddingLeft: "2.5px", fontSize: 13 }}>
                {getPositionPrefix(data.framework.framework_type, l1.order_no)}
                {l1.title}
              </Typography>
              {showAdoptionSummary && renderAdoptionSummary(l1)}
            </AccordionSummary>
            {renderL2(l1)}
          </Accordion>
        </Stack>
      ))}
      {drawerProps && (
        <GenericFrameworkDrawer
          open={selected !== null}
          onClose={handleDrawerClose}
          drawerClassName={`generic-framework-drawer-${data.framework.key}`}
          onSaveSuccess={(ok, message) =>
            handleSaveSuccess(ok, message, selected?.node.impl_id ?? undefined)
          }
          {...drawerProps}
        />
      )}
    </Stack>
  );
};

export default GenericFramework;
