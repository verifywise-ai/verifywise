import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import {
  copilotUsageErrorMessage,
  type CopilotUsageApproval,
  type CopilotUsageApprovalInput,
  type CopilotUsagePurpose,
  type CopilotUsageSettings,
  type CopilotUsageTeam,
} from "../../../application/repository/copilotUsage.repository";
import { useProjects } from "../../../application/hooks/useProjects";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { CustomizableButton } from "../../components/button/customizable-button";
import AutoCompleteField from "../../components/Inputs/Autocomplete";
import Checkbox from "../../components/Inputs/Checkbox";
import Field from "../../components/Inputs/Field";
import StandardModal from "../../components/Modals/StandardModal";
import { palette } from "../../themes/palette";
import { FeedbackAlert, Note } from "../Extensions/copilot-usage/parts";
import { approvedUseCase, isCalendarDay, labelOfUseCase } from "./purposeLabels";

interface UseCaseOption {
  id: number;
  label: string;
}

interface PurposeApprovalModalProps {
  purpose: CopilotUsagePurpose;
  /** Null for a new approval. */
  approval: CopilotUsageApproval | null;
  teams: CopilotUsageTeam[];
  app: CopilotUsageSettings["ai_app"];
  onSave: (
    input: CopilotUsageApprovalInput | Partial<CopilotUsageApprovalInput>,
  ) => Promise<unknown>;
  onDelete: () => void;
  onClose: () => void;
}

const sameGroups = (a: string[] | null, b: string[] | null) =>
  a === null || b === null
    ? a === b
    : a.length === b.length && a.every((groupId) => b.includes(groupId));

/** Days stay YYYY-MM-DD text from the server to the date input and back: no Date, no time zone. */
export function PurposeApprovalModal({
  purpose,
  approval,
  teams,
  app,
  onSave,
  onDelete,
  onClose,
}: PurposeApprovalModalProps) {
  const { t } = useTranslation();
  const { approvedProjects, isLoading, isError } = useProjects();
  const [useCase, setUseCase] = useState<UseCaseOption | null>(
    approval && { id: approval.use_case.id, label: approvedUseCase(approval, t) },
  );
  /** Null is all teams. An empty list is no choice yet, and cannot be saved. */
  const [groups, setGroups] = useState<string[] | null>(approval ? approval.group_ids : []);
  // The server counts days in UTC.
  const [startsOn, setStartsOn] = useState(
    () => approval?.starts_on ?? new Date().toISOString().slice(0, 10),
  );
  const [endsOn, setEndsOn] = useState(approval?.ends_on ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listed: UseCaseOption[] = approvedProjects
    .filter((project) => !project.is_organizational)
    .map(({ id, uc_id, project_title }) => ({ id, label: labelOfUseCase(uc_id, project_title) }));
  const options =
    useCase && !listed.some(({ id }) => id === useCase.id) ? [useCase, ...listed] : listed;

  /** Teams of the approval that are no longer covered. They can be taken off, not told apart. */
  const gone = (approval?.group_ids ?? []).filter(
    (groupId) => !teams.some((team) => team.group_id === groupId),
  );
  const choices = [
    ...teams.map((team) => ({ key: team.group_id, label: team.name, groupIds: [team.group_id] })),
    ...(gone.length > 0
      ? [{ key: "gone", label: t("Team no longer covered"), groupIds: gone }]
      : []),
  ];
  const edit = (apply: () => void) => {
    apply();
    setError(null);
  };

  const toggle = (groupIds: string[], checked: boolean) =>
    edit(() =>
      setGroups((current) => [
        ...(current ?? []).filter((groupId) => !groupIds.includes(groupId)),
        ...(checked ? groupIds : []),
      ]),
    );

  const startWrong = startsOn !== "" && !isCalendarDay(startsOn);
  const endWrong = endsOn !== "" && !isCalendarDay(endsOn);
  const wrongOrder =
    endsOn !== "" && startsOn !== "" && !startWrong && !endWrong && endsOn < startsOn;
  const complete =
    useCase !== null &&
    groups?.length !== 0 &&
    startsOn !== "" &&
    !startWrong &&
    !endWrong &&
    !wrongOrder;
  const input: Partial<CopilotUsageApprovalInput> = approval
    ? {
        // Sent unchanged for an approval that lost its link: saving it links the use case again.
        ...((useCase?.id !== approval.use_case.id || approval.state === "not_linked") && {
          project_id: useCase?.id,
        }),
        ...(!sameGroups(groups, approval.group_ids) && { group_ids: groups }),
        ...(startsOn !== approval.starts_on && { starts_on: startsOn }),
        ...(endsOn !== (approval.ends_on ?? "") && { ends_on: endsOn || null }),
      }
    : {
        purpose_id: purpose.id,
        project_id: useCase?.id,
        group_ids: groups,
        starts_on: startsOn,
        ends_on: endsOn || null,
      };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(input);
      onClose();
    } catch (cause) {
      setError(copilotUsageErrorMessage(cause) ?? t("Could not save the approval. Try again."));
      setSaving(false);
    }
  };

  const placeholder = () => {
    if (isLoading) return t("Loading use cases...");
    if (isError) return t("Could not load use cases");
    return options.length === 0 ? t("No use cases can be linked yet") : t("Select a use case");
  };

  return (
    <StandardModal
      isOpen
      onClose={() => !saving && onClose()}
      title={approval ? t("Edit approval") : t("Add approval")}
      description={fill(t("A use case that approves: {name}"), { name: purpose.name })}
      onSubmit={handleSave}
      submitButtonText={t("Save")}
      cancelButtonText={t("Cancel")}
      isSubmitting={saving}
      isSubmitDisabled={!complete || Object.keys(input).length === 0}
      maxWidth="600px"
    >
      <Stack sx={{ gap: "16px" }}>
        <Stack sx={{ gap: "4px" }}>
          <Box role="group" aria-label={t("Use case")}>
            <AutoCompleteField<UseCaseOption, false>
              label={t("Use case")}
              isRequired
              placeholder={placeholder()}
              options={options}
              value={useCase}
              onChange={(_event, value) => edit(() => setUseCase(value as UseCaseOption | null))}
              getOptionLabel={(option) => option.label}
              getOptionKey={(option) => option.id}
              isOptionEqualToValue={(option, value) => option.id === value.id}
              disabled={saving || options.length === 0}
              sx={{ "& .MuiInputBase-input": { fontSize: "13px" } }}
            />
          </Box>
          <Note>
            {app
              ? fill(
                  t(
                    "Saving links the use case to the Copilot app {name}, unless it is linked already.",
                  ),
                  { name: app.name },
                )
              : t("The Copilot app must be chosen in Copilot settings before you save.")}
          </Note>
          {isError && <Note>{t("Could not load the use cases.")}</Note>}
        </Stack>

        <Box role="group" aria-labelledby="copilot-approval-teams">
          <Typography
            id="copilot-approval-teams"
            sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.secondary, mb: "8px" }}
          >
            {t("Teams")}
          </Typography>
          <Stack sx={{ gap: "8px", alignItems: "flex-start" }}>
            <Checkbox
              id="copilot-approval-all-teams"
              label={t("All teams")}
              size="small"
              value="all"
              isChecked={groups === null}
              isDisabled={saving}
              onChange={(event) => edit(() => setGroups(event.target.checked ? null : []))}
            />
            {choices.map(({ key, label, groupIds }) => (
              <Box key={key} data-vw-no-translate="true" sx={{ overflowWrap: "anywhere" }}>
                <Checkbox
                  id={`copilot-approval-team-${key}`}
                  label={label}
                  size="small"
                  value={key}
                  isChecked={groupIds.every((groupId) => groups?.includes(groupId))}
                  isDisabled={saving}
                  onChange={(event) => toggle(groupIds, event.target.checked)}
                />
              </Box>
            ))}
          </Stack>
        </Box>

        <Stack sx={{ gap: "4px" }}>
          <Stack sx={{ gap: "16px", flexDirection: { xs: "column", sm: "row" } }}>
            <Field
              id="copilot-approval-start"
              dataTestId="field-copilot-approval-start"
              type="date"
              label={t("Start date")}
              isRequired
              width="100%"
              max="9999-12-31"
              value={startsOn}
              disabled={saving}
              error={startWrong ? t("The start date is not a valid date") : undefined}
              onChange={(event) => edit(() => setStartsOn(event.target.value))}
            />
            <Field
              id="copilot-approval-end"
              dataTestId="field-copilot-approval-end"
              type="date"
              label={t("End date")}
              isOptional
              optionalLabel={t("(optional)")}
              width="100%"
              value={endsOn}
              disabled={saving}
              max="9999-12-31"
              error={
                endWrong
                  ? t("The end date is not a valid date")
                  : wrongOrder
                    ? t("The end date is before the start date")
                    : undefined
              }
              onChange={(event) => edit(() => setEndsOn(event.target.value))}
            />
          </Stack>
          <Note>{t("Start and end dates use UTC time.")}</Note>
        </Stack>

        <FeedbackAlert feedback={error ? { variant: "error", text: error } : null} />
        {approval && (
          <Box>
            <CustomizableButton
              variant="outlined"
              color="error"
              text={t("Delete approval")}
              testId="button-copilot-approval-delete"
              isDisabled={saving}
              onClick={onDelete}
            />
          </Box>
        )}
      </Stack>
    </StandardModal>
  );
}
