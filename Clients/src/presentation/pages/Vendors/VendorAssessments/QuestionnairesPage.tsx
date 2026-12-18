import { useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import {
  Box,
  MenuItem,
  Popover,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableRow,
  Typography,
} from "@mui/material";
import { CirclePlus, FileText, MoreVertical } from "lucide-react";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import Alert from "../../../components/Alert";
import Chip from "../../../components/Chip";
import Checkbox from "../../../components/Inputs/Checkbox";
import SearchBox from "../../../components/Search/SearchBox";
import CustomizableSkeleton from "../../../components/Skeletons";
import ConfirmationModal from "../../../components/Dialogs/ConfirmationModal";
import { EmptyState } from "../../../components/EmptyState";
import StandardTableHead from "../../../components/Table/StandardTableHead";
import StandardTablePagination from "../../../components/Table/StandardTablePagination";
import { TableEmptyStateLayout } from "../../../components/Table/TableEmptyStateLayout";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { singleTheme } from "../../../themes";
import { useExtensions } from "../../../../application/contexts/Extensions.context";
import { useCan } from "../../../../application/hooks/useCan";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useStandardTable } from "../../../../application/hooks/useStandardTable";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  useVendorQuestionnaireTemplateAction,
  useVendorQuestionnaireTemplates,
} from "../../../../application/hooks/useVendorAssessments";
import { readVendorAssessmentError } from "../../../../application/repository/vendorAssessment.repository";
import {
  VENDOR_ASSESSMENTS_EXTENSION_KEY,
  VendorQuestionnaireTemplateSummary,
} from "../../../../domain/interfaces/i.vendorAssessment";
import type { StandardColumn } from "../../../../domain/types/standardTable";
import { fill } from "../../../../i18n/fill";
import InlineError from "../VendorResearchFindings/InlineError";
import { vendorActionsStyle, vendorFilterRowStyle, vendorToolbarStyle } from "../style";

const LIST_PATH = "/vendors/assessments/questionnaires";

const COLUMNS: StandardColumn[] = [
  { id: "name", label: "NAME", sortable: true },
  { id: "question_count", label: "QUESTIONS", sortable: true },
  { id: "assessment_count", label: "ASSESSMENTS", sortable: true },
  { id: "updated_at", label: "LAST UPDATED", sortable: true },
  { id: "actions", label: "", sortable: false },
];

const cellStyle = singleTheme.tableStyles.primary.body.cell;

function compare(
  a: VendorQuestionnaireTemplateSummary,
  b: VendorQuestionnaireTemplateSummary,
  key: string,
): number {
  switch (key) {
    case "name":
      return a.name.localeCompare(b.name);
    case "question_count":
      return a.question_count - b.question_count;
    case "assessment_count":
      return a.assessment_count - b.assessment_count;
    case "updated_at":
      return a.updated_at.localeCompare(b.updated_at);
    default:
      return 0;
  }
}

interface RowMenuProps {
  template: VendorQuestionnaireTemplateSummary;
  onEdit: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

function RowMenu({ template, onEdit, onDuplicate, onArchive, onDelete }: RowMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const item = (label: string, run: () => void, danger = false) => (
    <MenuItem
      sx={{ fontSize: 13, ...(danger ? { color: "status.error.text" } : {}) }}
      onClick={() => {
        setAnchor(null);
        run();
      }}
    >
      {label}
    </MenuItem>
  );
  return (
    <Box onClick={(event) => event.stopPropagation()}>
      <CustomizableButton
        variant="text"
        iconOnly
        ariaLabel="Questionnaire actions"
        icon={<MoreVertical size={16} />}
        onClick={(event: React.MouseEvent<HTMLElement>) => setAnchor(event.currentTarget)}
      />
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <Box sx={{ py: "4px", minWidth: 160 }}>
          {item("Edit", onEdit)}
          {item("Duplicate", onDuplicate)}
          {item(template.archived_at ? "Restore" : "Archive", onArchive)}
          {!template.is_system && item("Delete", onDelete, true)}
        </Box>
      </Popover>
    </Box>
  );
}

/** The questionnaire templates of the organization. */
export default function QuestionnairesPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const canEdit = useCan("vendor.edit");
  const { isEnabled, loaded } = useExtensions();
  const on = isEnabled(VENDOR_ASSESSMENTS_EXTENSION_KEY);
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [alert, setAlert] = useState<{ variant: "success" | "error"; body: string } | null>(null);
  const [deleting, setDeleting] = useState<VendorQuestionnaireTemplateSummary | null>(null);
  const { data, isLoading, isError, refetch } = useVendorQuestionnaireTemplates(on, showArchived);
  const action = useVendorQuestionnaireTemplateAction();

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const all = data ?? [];
    return needle ? all.filter((row) => row.name.toLowerCase().includes(needle)) : all;
  }, [data, search]);

  const table = useStandardTable<VendorQuestionnaireTemplateSummary>({
    rows,
    storageKey: "vendor_questionnaires_table",
    defaultSortColumn: "",
    defaultSortDirection: null,
    sortComparator: compare,
  });

  if (loaded && !on) return <Navigate to="/vendors" replace />;

  const run = async (
    work: Parameters<typeof action.mutateAsync>[0],
    done: string,
  ): Promise<void> => {
    try {
      await action.mutateAsync(work);
      setAlert({ variant: "success", body: done });
    } catch (error) {
      const { assessments } = readVendorAssessmentError(error);
      setAlert({
        variant: "error",
        body:
          work.kind === "delete" && assessments
            ? fill(
                t(
                  "This questionnaire is used by {count} assessments and cannot be deleted. Archive it instead.",
                ),
                { count: assessments },
              )
            : (error as Error).message,
      });
    }
  };

  const columns = canEdit ? COLUMNS : COLUMNS.filter((column) => column.id !== "actions");
  const head = (
    <StandardTableHead columns={columns} sortConfig={table.sortConfig} onSort={table.handleSort} />
  );
  const open = (template: VendorQuestionnaireTemplateSummary) => {
    if (canEdit) navigate(`${LIST_PATH}/${template.id}`);
  };

  let body: React.ReactNode;
  if (!loaded || isLoading) {
    body = <CustomizableSkeleton variant="rectangular" width="100%" height={320} />;
  } else if (isError) {
    body = (
      <InlineError message="The questionnaires could not be loaded." onRetry={() => refetch()} />
    );
  } else if (rows.length === 0) {
    body = (
      <TableEmptyStateLayout header={head}>
        <EmptyState icon={FileText} message="No questionnaires match your search." />
      </TableEmptyStateLayout>
    );
  } else {
    body = (
      <TableContainer sx={{ overflowX: "auto" }}>
        <Table sx={singleTheme.tableStyles.primary.frame}>
          {head}
          <TableBody>
            {table.sortedRows
              .slice(
                table.validPage * table.rowsPerPage,
                table.validPage * table.rowsPerPage + table.rowsPerPage,
              )
              .map((template) => (
                <TableRow
                  key={template.id}
                  onClick={() => open(template)}
                  sx={{
                    ...singleTheme.tableStyles.primary.body.row,
                    cursor: canEdit ? "pointer" : "default",
                  }}
                >
                  <TableCell sx={cellStyle}>
                    <Stack direction="row" sx={{ alignItems: "center", gap: "8px" }}>
                      <Typography
                        sx={{ fontSize: 13 }}
                        {...(template.is_system ? {} : { "data-vw-no-translate": "true" })}
                      >
                        {template.name}
                      </Typography>
                      {template.is_system && (
                        <Chip label="Built in" variant="info" uppercase={false} size="small" />
                      )}
                      {template.archived_at && (
                        <Chip label="Archived" variant="default" uppercase={false} size="small" />
                      )}
                    </Stack>
                    {template.description && (
                      <Typography
                        sx={{ fontSize: 12, color: "text.tertiary", maxWidth: 560 }}
                        {...(template.is_system ? {} : { "data-vw-no-translate": "true" })}
                      >
                        {template.description}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell sx={cellStyle}>{template.question_count}</TableCell>
                  <TableCell sx={cellStyle}>{template.assessment_count}</TableCell>
                  <TableCell sx={cellStyle} data-vw-no-translate="true">
                    {formatDate(template.updated_at)}
                  </TableCell>
                  {canEdit && (
                    <TableCell sx={{ ...cellStyle, width: 48 }}>
                      <RowMenu
                        template={template}
                        onEdit={() => open(template)}
                        onDuplicate={() =>
                          run({ kind: "duplicate", id: template.id }, "Questionnaire duplicated.")
                        }
                        onArchive={() =>
                          run(
                            { kind: "archive", id: template.id, archived: !template.archived_at },
                            template.archived_at
                              ? "Questionnaire restored."
                              : "Questionnaire archived.",
                          )
                        }
                        onDelete={() => setDeleting(template)}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
          </TableBody>
          <StandardTablePagination
            totalCount={table.totalCount}
            page={table.validPage}
            rowsPerPage={table.rowsPerPage}
            onPageChange={table.handleChangePage}
            onRowsPerPageChange={table.handleChangeRowsPerPage}
            getRange={table.getRange}
            entityLabel="questionnaire"
            colSpan={columns.length}
          />
        </Table>
      </TableContainer>
    );
  }

  return (
    <PageHeaderExtended
      title="Vendor questionnaires"
      description="The questionnaires you send to vendor contacts. An assessment keeps the questions it was sent with, so editing a questionnaire changes only what you send next."
      helpArticlePath="risk-management/vendor-assessments"
      breadcrumbItems={[
        { label: "Vendors", path: "/vendors" },
        { label: "Assessments", path: "/vendors/assessments" },
        { label: "Questionnaires", disabled: true },
      ]}
      alert={
        alert && (
          <Alert variant={alert.variant} body={alert.body} isToast onClick={() => setAlert(null)} />
        )
      }
    >
      <Stack sx={{ gap: "16px" }}>
        <Stack direction="row" sx={vendorToolbarStyle}>
          <Box sx={vendorFilterRowStyle}>
            <SearchBox
              placeholder="Search questionnaires..."
              value={search}
              onChange={setSearch}
              fullWidth={false}
              inputProps={{ "aria-label": "Search questionnaires" }}
            />
            <Checkbox
              id="vendor-questionnaires-archived"
              label="Show archived"
              value="archived"
              size="small"
              isChecked={showArchived}
              onChange={() => setShowArchived((current) => !current)}
            />
          </Box>
          {canEdit && (
            <Stack direction="row" sx={vendorActionsStyle}>
              <CustomizableButton
                variant="contained"
                icon={<CirclePlus size={16} />}
                onClick={() => navigate(`${LIST_PATH}/new`)}
              >
                New questionnaire
              </CustomizableButton>
            </Stack>
          )}
        </Stack>
        {body}
      </Stack>
      {deleting && (
        <ConfirmationModal
          title="Delete this questionnaire?"
          body="The questionnaire is removed for good. Assessments are not affected: one that uses it stops the delete."
          cancelText="Keep questionnaire"
          proceedText="Delete"
          proceedButtonVariant="contained"
          proceedButtonColor="error"
          isLoading={action.isPending}
          onCancel={() => setDeleting(null)}
          onProceed={async () => {
            const target = deleting;
            await run({ kind: "delete", id: target.id }, "Questionnaire deleted.");
            setDeleting(null);
          }}
        />
      )}
    </PageHeaderExtended>
  );
}
