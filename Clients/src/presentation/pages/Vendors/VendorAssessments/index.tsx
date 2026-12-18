import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  Box,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableRow,
  Typography,
} from "@mui/material";
import { CirclePlus, ClipboardList, FileText, Mail, Paperclip } from "lucide-react";
import { CustomizableButton } from "../../../components/button/customizable-button";
import SearchBox from "../../../components/Search/SearchBox";
import Chip from "../../../components/Chip";
import { EmptyState } from "../../../components/EmptyState";
import EmptyStateTip from "../../../components/EmptyState/EmptyStateTip";
import CustomizableSkeleton from "../../../components/Skeletons";
import StandardTableHead from "../../../components/Table/StandardTableHead";
import StandardTablePagination from "../../../components/Table/StandardTablePagination";
import { TableEmptyStateLayout } from "../../../components/Table/TableEmptyStateLayout";
import { TableFilter } from "../../../components/Table/TableFilter";
import type { FilterColumn } from "../../../components/Table/FilterBy";
import { singleTheme } from "../../../themes";
import { useStandardTable } from "../../../../application/hooks/useStandardTable";
import { useFilterBy } from "../../../../application/hooks/useFilterBy";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useCan } from "../../../../application/hooks/useCan";
import { useVendorAssessments } from "../../../../application/hooks/useVendorAssessments";
import {
  VENDOR_ASSESSMENT_STATUSES,
  VendorAssessmentSummary,
} from "../../../../domain/interfaces/i.vendorAssessment";
import type { StandardColumn } from "../../../../domain/types/standardTable";
import InlineError from "../VendorResearchFindings/InlineError";
import { vendorActionsStyle, vendorFilterRowStyle, vendorToolbarStyle } from "../style";
import AssessmentActions from "./AssessmentActions";
import NewAssessmentModal from "./NewAssessmentModal";
import { INVITATION_LABEL, STATUS_LABEL, STATUS_VARIANT, isOverdue } from "./statusCopy";

export const QUESTIONNAIRES_PATH = "/vendors/assessments/questionnaires";
export const assessmentPath = (id: number): string => `/vendors/assessments/${id}`;

const COLUMNS: StandardColumn[] = [
  { id: "vendor_name", label: "VENDOR", sortable: true },
  { id: "template_name", label: "QUESTIONNAIRE", sortable: true },
  { id: "contact", label: "CONTACT", sortable: false },
  { id: "status", label: "STATUS", sortable: true },
  { id: "due_date", label: "DUE DATE", sortable: true },
  { id: "invitation", label: "INVITATION", sortable: false },
  { id: "actions", label: "", sortable: false },
];

const cellStyle = singleTheme.tableStyles.primary.body.cell;

function compare(a: VendorAssessmentSummary, b: VendorAssessmentSummary, key: string): number {
  switch (key) {
    case "vendor_name":
      return a.vendor_name.localeCompare(b.vendor_name);
    case "template_name":
      return a.template_name.localeCompare(b.template_name);
    case "status":
      return (
        VENDOR_ASSESSMENT_STATUSES.indexOf(a.status) - VENDOR_ASSESSMENT_STATUSES.indexOf(b.status)
      );
    case "due_date":
      return (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");
    default:
      return 0;
  }
}

const fieldValue = (assessment: VendorAssessmentSummary, fieldId: string) => {
  switch (fieldId) {
    case "status":
      return assessment.status;
    case "vendor_name":
      return assessment.vendor_name;
    case "template_name":
      return assessment.template_name;
    case "due_date":
      return assessment.due_date;
    case "overdue":
      return isOverdue(assessment) ? "yes" : "no";
    default:
      return null;
  }
};

interface VendorAssessmentsProps {
  vendors: Array<{ id?: number; vendor_name: string }>;
  onNotify: (variant: "success" | "error", body: string) => void;
}

/** The Assessments tab of the Vendors page: every assessment of the organization. */
export default function VendorAssessments({ vendors, onNotify }: VendorAssessmentsProps) {
  const navigate = useNavigate();
  const canEdit = useCan("vendor.edit");
  const formatDate = useFormattedDate();
  const { data, isLoading, isError, refetch } = useVendorAssessments(true);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<{ draft: VendorAssessmentSummary | null } | null>(null);

  const rows = useMemo(() => data ?? [], [data]);
  const { filterData, handleFilterChange } = useFilterBy<VendorAssessmentSummary>(fieldValue);

  const filterColumns: FilterColumn[] = useMemo(
    () => [
      {
        id: "status",
        label: "Status",
        type: "select" as const,
        options: VENDOR_ASSESSMENT_STATUSES.map((status) => ({
          value: status,
          label: STATUS_LABEL[status],
        })),
      },
      { id: "vendor_name", label: "Vendor name", type: "text" as const },
      { id: "template_name", label: "Questionnaire", type: "text" as const },
      { id: "due_date", label: "Due date", type: "date" as const },
      {
        id: "overdue",
        label: "Overdue",
        type: "select" as const,
        options: [
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ],
      },
    ],
    [],
  );

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = filterData(rows);
    if (!needle) return filtered;
    return filtered.filter((row) =>
      [row.vendor_name, row.template_name, row.contact_name ?? "", row.ai_app_name ?? ""].some(
        (text) => text.toLowerCase().includes(needle),
      ),
    );
  }, [rows, filterData, search]);

  const table = useStandardTable<VendorAssessmentSummary>({
    rows: visible,
    storageKey: "vendor_assessments_table",
    defaultSortColumn: "",
    defaultSortDirection: null,
    sortComparator: compare,
  });

  const notifyDone = useCallback((message: string) => onNotify("success", message), [onNotify]);
  const notifyError = useCallback((message: string) => onNotify("error", message), [onNotify]);

  const columns = canEdit ? COLUMNS : COLUMNS.filter((column) => column.id !== "actions");
  const head = (
    <StandardTableHead columns={columns} sortConfig={table.sortConfig} onSort={table.handleSort} />
  );

  let body: React.ReactNode;
  if (isLoading) {
    body = <CustomizableSkeleton variant="rectangular" width="100%" height={400} />;
  } else if (isError) {
    body = <InlineError message="The assessments could not be loaded." onRetry={() => refetch()} />;
  } else if (rows.length === 0) {
    body = (
      <TableEmptyStateLayout header={head}>
        <EmptyState
          icon={ClipboardList}
          message="No assessments yet. Send a questionnaire to a contact at a vendor."
        >
          <EmptyStateTip
            icon={FileText}
            title="Start from a questionnaire"
            description="Use the AI vendor due diligence questionnaire as it is, or build your own under Questionnaires."
          />
          <EmptyStateTip
            icon={Mail}
            title="The vendor needs no account"
            description="The contact opens a link from the invitation email and signs in with a code sent to the same address."
          />
          <EmptyStateTip
            icon={Paperclip}
            title="Answers come with evidence"
            description="The contact uploads files next to the answers they support. You read them here once the questionnaire is submitted."
          />
        </EmptyState>
      </TableEmptyStateLayout>
    );
  } else if (visible.length === 0) {
    body = (
      <TableEmptyStateLayout header={head}>
        <EmptyState message="No assessments match your search or filters." />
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
              .map((assessment) => (
                <TableRow
                  key={assessment.id}
                  onClick={() => navigate(assessmentPath(assessment.id))}
                  sx={{ ...singleTheme.tableStyles.primary.body.row, cursor: "pointer" }}
                >
                  <TableCell sx={cellStyle}>
                    <Typography data-vw-no-translate="true" sx={{ fontSize: 13 }}>
                      {assessment.vendor_name}
                    </Typography>
                    {assessment.ai_app_name && (
                      <Typography
                        data-vw-no-translate="true"
                        sx={{ fontSize: 12, color: "text.tertiary" }}
                      >
                        {assessment.ai_app_name}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell sx={cellStyle} data-vw-no-translate="true">
                    {assessment.template_name}
                  </TableCell>
                  <TableCell sx={cellStyle} data-vw-no-translate="true">
                    {assessment.contact_name || "—"}
                  </TableCell>
                  <TableCell sx={cellStyle}>
                    <Chip
                      label={STATUS_LABEL[assessment.status]}
                      variant={STATUS_VARIANT[assessment.status]}
                      uppercase={false}
                      size="small"
                    />
                  </TableCell>
                  <TableCell sx={cellStyle}>
                    <Stack direction="row" sx={{ alignItems: "center", gap: "8px" }}>
                      <span data-vw-no-translate="true">{formatDate(assessment.due_date)}</span>
                      {isOverdue(assessment) && (
                        <Chip label="Overdue" variant="error" uppercase={false} size="small" />
                      )}
                    </Stack>
                  </TableCell>
                  <TableCell sx={cellStyle}>
                    {INVITATION_LABEL[assessment.invitation.state]}
                  </TableCell>
                  {canEdit && (
                    <TableCell sx={{ ...cellStyle, width: 48 }}>
                      <AssessmentActions
                        assessment={assessment}
                        onEdit={() => setModal({ draft: assessment })}
                        onDone={notifyDone}
                        onError={notifyError}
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
            entityLabel="assessment"
            colSpan={columns.length}
          />
        </Table>
      </TableContainer>
    );
  }

  return (
    <Stack sx={{ gap: "16px" }}>
      <Stack direction="row" sx={vendorToolbarStyle}>
        <Box sx={vendorFilterRowStyle}>
          <TableFilter
            columns={filterColumns}
            onFilterChange={handleFilterChange}
            data={rows}
            getFieldValue={fieldValue}
          />
          <SearchBox
            placeholder="Search assessments..."
            value={search}
            onChange={setSearch}
            fullWidth={false}
            inputProps={{ "aria-label": "Search assessments" }}
          />
        </Box>
        <Stack direction="row" sx={vendorActionsStyle}>
          <CustomizableButton
            variant="outlined"
            icon={<FileText size={16} />}
            onClick={() => navigate(QUESTIONNAIRES_PATH)}
          >
            Questionnaires
          </CustomizableButton>
          {canEdit && (
            <CustomizableButton
              variant="contained"
              icon={<CirclePlus size={16} />}
              onClick={() => setModal({ draft: null })}
            >
              New assessment
            </CustomizableButton>
          )}
        </Stack>
      </Stack>
      {body}
      {modal && (
        <NewAssessmentModal
          vendors={vendors}
          draft={modal.draft}
          onClose={() => setModal(null)}
          onDone={(message) => {
            setModal(null);
            notifyDone(message);
          }}
        />
      )}
    </Stack>
  );
}
