import { Stack, Table, TableBody, TableCell, TableContainer, TableRow } from "@mui/material";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useStandardTable } from "../../../../application/hooks/useStandardTable";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import type { SkillListItem } from "../../../../domain/interfaces/i.agentSkill";
import { fill } from "../../../../i18n/fill";
import Chip from "../../../components/Chip";
import StandardTableHead from "../../../components/Table/StandardTableHead";
import StandardTablePagination from "../../../components/Table/StandardTablePagination";
import { singleTheme } from "../../../themes";
import { SKILL_STATUS_DISPLAY } from "./skillLabels";

const { frame, body } = singleTheme.tableStyles.primary;
const nameCell = {
  ...body.cell,
  minWidth: "200px",
  whiteSpace: "normal",
  overflowWrap: "anywhere",
};

const COLUMNS = [
  { id: "name", label: "Name", sortable: true },
  { id: "owner", label: "Owner", sortable: true },
  { id: "status", label: "Status", sortable: true },
  { id: "current_version", label: "Current version", sortable: true },
  { id: "agent_count", label: "Agents", sortable: true },
  { id: "updated_at", label: "Last updated", sortable: true },
];

function compareSkills(a: SkillListItem, b: SkillListItem, column: string): number {
  switch (column) {
    case "owner":
      return (a.owner?.name ?? "").localeCompare(b.owner?.name ?? "");
    case "status":
      return a.status.localeCompare(b.status);
    case "current_version":
      return (a.current_version?.version ?? 0) - (b.current_version?.version ?? 0);
    case "agent_count":
      return a.agent_count - b.agent_count;
    case "updated_at":
      return new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
    default:
      return a.name.localeCompare(b.name);
  }
}

interface SkillTableProps {
  skills: SkillListItem[];
  onRowClick: (skill: SkillListItem) => void;
}

export function SkillTable({ skills, onRowClick }: SkillTableProps) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const table = useStandardTable({
    rows: skills,
    storageKey: "agent_skills",
    defaultSortColumn: "name",
    defaultSortDirection: "asc",
    sortComparator: compareSkills,
  });
  const { validPage, rowsPerPage } = table;

  return (
    <TableContainer sx={{ overflowX: "auto" }}>
      <Table sx={frame}>
        <StandardTableHead
          columns={COLUMNS}
          sortConfig={table.sortConfig}
          onSort={table.handleSort}
        />
        <TableBody>
          {table.sortedRows
            .slice(validPage * rowsPerPage, (validPage + 1) * rowsPerPage)
            .map((skill) => (
              <TableRow key={skill.id} sx={body.row} onClick={() => onRowClick(skill)}>
                <TableCell sx={nameCell} data-vw-no-translate="true">
                  {skill.name}
                </TableCell>
                <TableCell sx={body.cell} data-vw-no-translate="true">
                  {skill.owner?.name || t("No owner")}
                </TableCell>
                <TableCell sx={body.cell}>
                  <SkillStatus skill={skill} />
                </TableCell>
                <TableCell sx={body.cell}>{skill.current_version?.version ?? "—"}</TableCell>
                <TableCell sx={body.cell}>{skill.agent_count}</TableCell>
                <TableCell sx={body.cell}>{formatDate(skill.updated_at)}</TableCell>
              </TableRow>
            ))}
        </TableBody>
        <StandardTablePagination
          totalCount={table.totalCount}
          page={validPage}
          rowsPerPage={rowsPerPage}
          onPageChange={table.handleChangePage}
          onRowsPerPageChange={table.handleChangeRowsPerPage}
          getRange={table.getRange}
          entityLabel="skill"
          colSpan={COLUMNS.length}
        />
      </Table>
    </TableContainer>
  );
}

/** The status, and for an approved skill also its newer version that is not approved yet. */
export function SkillStatus({
  skill: { status, open_version: open },
}: {
  skill: Pick<SkillListItem, "status" | "open_version">;
}) {
  const { t } = useTranslation();
  const { label, variant } = SKILL_STATUS_DISPLAY[status];
  return (
    <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap" }} data-vw-no-translate="true">
      <Chip label={t(label)} variant={variant} />
      {status === "approved" && open && (
        <Chip
          label={fill(
            t(
              open.status === "in_review"
                ? "Version {version} in review"
                : "Version {version} in draft",
            ),
            { version: open.version },
          )}
          variant={SKILL_STATUS_DISPLAY[open.status].variant}
        />
      )}
    </Stack>
  );
}
