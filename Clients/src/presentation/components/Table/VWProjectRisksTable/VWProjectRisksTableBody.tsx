import {
  Box,
  TableBody,
  TableCell,
  TableRow,
  Dialog,
  useTheme,
  Typography,
  Stack,
  Tooltip,
} from "@mui/material";
import { VWLink } from "../../Link";
import singleTheme from "../../../themes/v1SingleTheme";
import Checkbox from "../../Inputs/Checkbox";
import { Suspense, useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { ProjectRisk } from "../../../../domain/types/ProjectRisk";
import { setInputValues } from "../../../../application/redux/ui/uiSlice";
import IconButton from "../../IconButton";
import ViewRelationshipsButton from "../../ViewRelationshipsButton";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useCanCheck } from "../../../../application/hooks/useCan";
import { useSearchParams } from "react-router";
import { ProjectRiskMitigation } from "../../ProjectRiskMitigation/ProjectRiskMitigation";
import useUsers from "../../../../application/hooks/useUsers";
import { IVWProjectRisksTableRow } from "../../../types/interfaces/i.risk";
import { RiskModel } from "../../../../domain/models/Common/risks/risk.model";
import { User } from "../../../../domain/types/User";
import Chip from "../../Chip";
import ProjectRiskLinkedPolicies from "../../../components/ProjectRiskMitigation/ProjectRiskLinkedPolicies";
import { text, palette as vwPalette } from "../../../themes/palette";
import { formatCustomFieldValue } from "../../CustomFieldsSection/formatCustomFieldValue";
import { riskCalendarDay } from "../../../tools/isoDateToString";
import { getEffectiveRiskLevel } from "../../../../application/utils/riskLevel";
import { getMitigationStatus } from "../../../../application/utils/mitigationStatus";

function getDummyEvent() {
  const realEvent = new Event("click", { bubbles: true, cancelable: true });

  let defaultPrevented = false;
  let propagationStopped = false;

  const syntheticEvent = {
    ...realEvent,
    nativeEvent: realEvent,
    persist: () => {},
    preventDefault: () => {
      defaultPrevented = true;
      realEvent.preventDefault();
    },
    stopPropagation: () => {
      propagationStopped = true;
      realEvent.stopPropagation();
    },
    isDefaultPrevented: () => defaultPrevented,
    isPropagationStopped: () => propagationStopped,
    target: document.createElement("div"),
    currentTarget: document.createElement("div"),
    type: "click",
    timeStamp: Date.now(),
  } as unknown as React.SyntheticEvent;

  return syntheticEvent;
}

const VWProjectRisksTableBody = ({
  rows,
  page,
  rowsPerPage,
  setSelectedRow,
  setAnchor,
  onDeleteRisk,
  flashRow,
  sortConfig,
  visibleColumns,
  customFieldDefs = [],
  selection,
}: IVWProjectRisksTableRow) => {
  const formatDate = useFormattedDate();
  const formatDeadline = (value: unknown) => {
    const day = riskCalendarDay(value);
    return day ? formatDate(day) : "NA";
  };
  const isColVisible = (colId: string) => !visibleColumns || visibleColumns.has(colId);
  const theme = useTheme();
  const dispatch = useDispatch();
  const can = useCanCheck();
  const { users } = useUsers();
  const isDeletingAllowed = can("risks.edit");
  const cellStyle = singleTheme.tableStyles.primary.body.cell;

  const getCellStyle = (row: RiskModel) => ({
    ...cellStyle,
    ...(row.is_deleted && {
      textDecoration: "line-through",
    }),
  });
  const handleEditRisk = (row: RiskModel, event?: React.SyntheticEvent) => {
    setSelectedRow(row);
    dispatch(
      setInputValues({
        ...row,
        assessment_mapping: row.assessment_mapping ? Number(row.assessment_mapping) : 0,
      }),
    );
    // ensure the anchor is an HTMLElement or null to satisfy the setter type
    const anchorEl = (event?.currentTarget as unknown as HTMLElement) ?? null;
    setAnchor(anchorEl);
  };
  const [showMitigations, setShowMitigations] = useState(false);
  const [showMitigationProjectRisk, setShowMitigationProjectRisk] = useState<ProjectRisk | null>(
    null,
  );

  const [showLinkedPoliciesToRisk, setShowLinkedPoliciesToRisk] = useState(false);

  const [searchParams] = useSearchParams();
  const riskId = searchParams.get("riskId");

  const [selectedRiskId, setSelectedRiskId] = useState<number | null>(null);

  useEffect(() => {
    if (riskId) {
      const risk = rows.find((r: RiskModel) => r.id === parseInt(riskId));
      if (risk) {
        handleEditRisk(risk, getDummyEvent());
      }
    }
  }, []);

  const toggleMitigations = (risk: RiskModel, e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    setShowMitigations((prev) => !prev);
    const riskMitigation: ProjectRisk = {
      ...risk,
      risk_owner: risk.risk_owner?.toString(),
      risk_approval:
        risk.risk_approval !== undefined && risk.risk_approval !== null
          ? String(risk.risk_approval)
          : "",
    } as unknown as ProjectRisk;
    setShowMitigationProjectRisk(riskMitigation);
  };

  const handleDeleteRisk = async (riskId: number) => {
    onDeleteRisk(riskId);
  };

  const handleViewLinkedPolicies = async (riskId: number) => {
    setSelectedRiskId(riskId);
    setShowLinkedPoliciesToRisk(true);
  };

  const displayUserFullName = (userId: number) => {
    const currentUser = users.find((user: User) => user.id === userId);
    if (!currentUser) return "-";
    const fullName = `${currentUser.name} ${currentUser.surname}`;
    return fullName.length > 30 ? `${fullName.slice(0, 30)}...` : fullName;
  };

  return (
    <>
      <TableBody>
        {rows &&
          rows
            .slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage)
            .map((row: RiskModel, index: number) => (
              <TableRow
                key={index}
                sx={{
                  ...singleTheme.tableStyles.primary.body.row,
                  ...(row.is_deleted && {
                    opacity: 0.7,
                    backgroundColor: theme.palette.action?.hover || vwPalette.background.alt,
                  }),
                }}
                onClick={(e) => handleEditRisk(row, e)}
              >
                {selection && (
                  <TableCell
                    padding="checkbox"
                    sx={{
                      width: 40,
                      minWidth: 40,
                      maxWidth: 40,
                      padding: 0,
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        height: "100%",
                      }}
                    >
                      <Checkbox
                        id={`project-risk-row-checkbox-${row.id}`}
                        value={String(row.id)}
                        isChecked={selection.isSelected(Number(row.id))}
                        onChange={() => selection.onToggle(Number(row.id))}
                        isDisabled={row.is_deleted}
                        ariaLabel={`Select project risk ${row.risk_name}`}
                        size="small"
                        sx={{ p: 0 }}
                      />
                    </Box>
                  </TableCell>
                )}
                <TableCell
                  sx={{
                    ...getCellStyle(row),
                    backgroundColor:
                      flashRow === row.id
                        ? singleTheme.flashColors.background
                        : sortConfig.key === "risk_name"
                          ? vwPalette.border.light
                          : vwPalette.background.alt,
                  }}
                >
                  {row.risk_name
                    ? row.risk_name?.length > 30
                      ? `${row.risk_name.slice(0, 30)}...`
                      : row.risk_name
                    : "-"}
                  {row.evidence_stale_at && (
                    // VW Chip takes neither title nor sx, so both move to the wrapper.
                    <Box
                      component="span"
                      sx={{ display: "inline-flex", ml: 2 }}
                      title={new Date(row.evidence_stale_at).toLocaleString()}
                    >
                      <Chip size="small" variant="warning" label="Evidence stale" />
                    </Box>
                  )}
                </TableCell>
                {isColVisible("risk_owner") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        flashRow === row.id
                          ? singleTheme.flashColors.background
                          : sortConfig.key === "risk_owner"
                            ? "background.surface"
                            : "",
                    }}
                  >
                    {row.risk_owner ? displayUserFullName(Number(row.risk_owner)) : "-"}
                  </TableCell>
                )}
                {isColVisible("severity") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        flashRow === row.id
                          ? singleTheme.flashColors.background
                          : sortConfig.key === "severity"
                            ? "background.surface"
                            : "",
                    }}
                  >
                    {row.severity ? <Chip label={row.severity} /> : "-"}
                  </TableCell>
                )}
                {isColVisible("ale_estimate") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        flashRow === row.id
                          ? singleTheme.flashColors.background
                          : sortConfig.key === "ale_estimate"
                            ? "background.surface"
                            : "",
                    }}
                  >
                    {row.ale_estimate != null
                      ? `$${Number(row.ale_estimate).toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                      : "-"}
                  </TableCell>
                )}
                {isColVisible("mitigation_status") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        flashRow === row.id
                          ? singleTheme.flashColors.background
                          : sortConfig.key === "mitigation_status"
                            ? "background.surface"
                            : "",
                    }}
                  >
                    <Chip label={getMitigationStatus(row)} />
                  </TableCell>
                )}
                {isColVisible("risk_level_autocalculated") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        flashRow === row.id
                          ? singleTheme.flashColors.background
                          : sortConfig.key === "risk_level_autocalculated"
                            ? "background.surface"
                            : "",
                    }}
                  >
                    {getEffectiveRiskLevel(row) ? (
                      <Tooltip
                        title={
                          row.risk_level_autocalculated
                            ? `Inherent level: ${row.risk_level_autocalculated}`
                            : ""
                        }
                      >
                        <span>
                          <Chip label={getEffectiveRiskLevel(row)} />
                        </span>
                      </Tooltip>
                    ) : (
                      "-"
                    )}
                  </TableCell>
                )}
                {isColVisible("deadline") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        flashRow === row.id
                          ? singleTheme.flashColors.background
                          : sortConfig.key === "deadline"
                            ? "background.surface"
                            : "",
                    }}
                  >
                    {formatDeadline(row.deadline)}
                  </TableCell>
                )}
                {isColVisible("controls_mapping") && (
                  <TableCell
                    sx={{
                      ...getCellStyle(row),
                      backgroundColor:
                        flashRow === row.id ? singleTheme.flashColors.background : "",
                    }}
                  >
                    <VWLink
                      onClick={(e: React.MouseEvent<HTMLElement>) => toggleMitigations(row, e)}
                    >
                      View controls
                    </VWLink>
                  </TableCell>
                )}
                {customFieldDefs.map((def) => {
                  const match = (row as any).custom_fields?.find(
                    (cf: { definition_id: number; value: unknown }) => cf.definition_id === def.id,
                  );
                  return (
                    <TableCell
                      key={`cf_${def.id}`}
                      sx={{
                        ...singleTheme.tableStyles.primary.body.cell,
                        backgroundColor:
                          flashRow === row.id ? singleTheme.flashColors.background : "",
                      }}
                    >
                      {formatCustomFieldValue(def, match?.value, users as User[], formatDate)}
                    </TableCell>
                  );
                })}
                <TableCell
                  sx={{
                    ...singleTheme.tableStyles.primary.body.cell,
                    minWidth: "80px",
                    backgroundColor:
                      flashRow === row.id
                        ? singleTheme.flashColors.background
                        : sortConfig.key === "actions"
                          ? "background.surface"
                          : "",
                  }}
                >
                  <Stack
                    direction="row"
                    sx={{
                      alignItems: "center",
                      gap: 0.5,
                    }}
                  >
                    <ViewRelationshipsButton
                      entityId={(row.id || 0) + 100000}
                      entityType="risk"
                      entityLabel={row.risk_name?.substring(0, 30) || undefined}
                    />
                    {isDeletingAllowed && (
                      <IconButton
                        id={row.id!}
                        type="risk"
                        onMouseEvent={(e) => handleEditRisk(row, e)}
                        onDelete={() => {
                          handleDeleteRisk(row.id!);
                        }}
                        onEdit={() => handleEditRisk(row)}
                        openLinkedPolicies={() => handleViewLinkedPolicies(row.id!)}
                        warningTitle="Delete this project risk?"
                        warningMessage={
                          <Stack
                            sx={{
                              gap: 2,
                            }}
                          >
                            <Typography
                              color={text.secondary}
                              sx={{
                                fontSize: 13,
                              }}
                            >
                              Are you sure you want to delete this project risk?
                            </Typography>
                            <Typography
                              color={text.secondary}
                              sx={{
                                fontSize: 13,
                              }}
                            >
                              This action is non-recoverable.
                            </Typography>
                          </Stack>
                        }
                      />
                    )}
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
      </TableBody>
      {showMitigations && (
        <Dialog
          open={showMitigations}
          onClose={() => {
            setShowMitigations(false);
            setShowMitigationProjectRisk(null);
          }}
          slotProps={{
            paper: {
              sx: {
                width: "800px",
                maxWidth: "800px",
                minHeight: "300px",
              },
            },
          }}
        >
          <Suspense fallback={"loading..."}>
            <ProjectRiskMitigation
              annexCategories={
                showMitigationProjectRisk?.annexCategories?.map((item) => ({
                  ...item,
                  type: "annexcategory",
                })) || []
              }
              subClauses={
                showMitigationProjectRisk?.subClauses?.map((item) => ({
                  ...item,
                  type: "subclause",
                })) || []
              }
              assessments={
                showMitigationProjectRisk?.assessments?.map((item) => ({
                  ...item,
                  type: "assessment",
                })) || []
              }
              controls={
                showMitigationProjectRisk?.controls?.map((item) => ({
                  ...item,
                  type: "control",
                })) || []
              }
              annexControls_27001={
                showMitigationProjectRisk?.annexControls_27001?.map((item) => ({
                  ...item,
                  type: "annexcontrol_27001",
                })) || []
              }
              subClauses_27001={
                showMitigationProjectRisk?.subClauses_27001?.map((item) => ({
                  ...item,
                  type: "annexsubclause_27001",
                })) || []
              }
              onClose={() => {
                setShowMitigations(false);
                setShowMitigationProjectRisk(null);
              }}
            />
          </Suspense>
        </Dialog>
      )}

      {showLinkedPoliciesToRisk && (
        <ProjectRiskLinkedPolicies
          type="risk"
          riskId={selectedRiskId}
          isOpen={showLinkedPoliciesToRisk}
          onClose={() => {
            setShowLinkedPoliciesToRisk(false);
          }}
        />
      )}
    </>
  );
};

export default VWProjectRisksTableBody;
