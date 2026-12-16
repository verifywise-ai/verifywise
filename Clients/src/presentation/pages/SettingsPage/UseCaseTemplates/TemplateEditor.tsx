import { useMemo, useState } from "react";
import { Stack, Typography, useTheme } from "@mui/material";
import StandardModal from "../../../components/Modals/StandardModal";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import AutoCompleteField from "../../../components/Inputs/Autocomplete";
import HighRiskRolesField from "../../../components/Inputs/HighRiskRolesField";
import useFrameworks from "../../../../application/hooks/useFrameworks";
import {
  useCreateOrgUseCaseTemplate,
  useUpdateOrgUseCaseTemplate,
} from "../../../../application/hooks/useOrgUseCaseTemplates";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { getClientErrorReason } from "../../../../application/utils/apiErrorReason";
import { normalizeHighRiskRoles } from "../../../../application/utils/highRiskRoles";
import { AiRiskClassification } from "../../../../domain/enums/aiRiskClassification.enum";
import type { HighRiskRole } from "../../../../domain/enums/highRiskRole.enum";
import type {
  OrgUseCaseTemplate,
  OrgUseCaseTemplateInput,
} from "../../../../domain/types/OrgUseCaseTemplate";
import { fill } from "../../../../i18n/fill";
import { checkStringValidation } from "../../../../application/validations/stringValidation";
import TemplateRisksEditor, {
  MAX_IMPACT_LENGTH,
  NOT_SET,
  clearableItems,
  type RiskDraft,
  type RiskRowErrors,
} from "./TemplateRisksEditor";

/** The server's limits (orgUseCaseTemplate.validator.ts). */
const MAX_NAME_LENGTH = 128;
const MAX_GOAL_LENGTH = 256;

/** The classifications a template may carry: the ones the server accepts for templates. */
const CLASSIFICATIONS: string[] = [
  AiRiskClassification.HIGH_RISK,
  AiRiskClassification.LIMITED_RISK,
  AiRiskClassification.MINIMAL_RISK,
];

interface FrameworkOption {
  id: number;
  name: string;
}

interface TemplateEditorProps {
  /** The template to edit; none to create one. */
  template: OrgUseCaseTemplate | null;
  onClose: () => void;
}

const toDrafts = (template: OrgUseCaseTemplate | null): RiskDraft[] =>
  [...(template?.risks ?? [])]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(({ sort_order: _sortOrder, ...risk }) => ({ ...risk, key: `risk-${risk.id}` }));

/** Trimmed text, or null when empty or only whitespace. */
const blankToNull = (text: string | null | undefined) => text?.trim() || null;

export default function TemplateEditor({ template, onClose }: TemplateEditorProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const { allFrameworks } = useFrameworks({ listOfFrameworks: [] });
  const createTemplate = useCreateOrgUseCaseTemplate();
  const updateTemplate = useUpdateOrgUseCaseTemplate();

  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [goal, setGoal] = useState(template?.goal ?? "");
  const [industry, setIndustry] = useState(template?.target_industry ?? "");
  const [classification, setClassification] = useState(template?.ai_risk_classification ?? "");
  const [roles, setRoles] = useState<HighRiskRole[]>(
    normalizeHighRiskRoles(template?.high_risk_roles ?? []),
  );
  const [frameworkIds, setFrameworkIds] = useState<number[]>(
    template?.frameworks.map((framework) => framework.id) ?? [],
  );
  const [risks, setRisks] = useState<RiskDraft[]>(() => toDrafts(template));
  const [errors, setErrors] = useState<{ name?: string; goal?: string }>({});
  const [riskErrors, setRiskErrors] = useState<Record<string, RiskRowErrors>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Use case frameworks only, as the create form offers them.
  const frameworkOptions = useMemo<FrameworkOption[]>(
    () =>
      allFrameworks
        .filter((framework) => framework.is_organizational === false)
        .map((framework) => ({ id: Number(framework.id), name: framework.name })),
    [allFrameworks],
  );
  const selectedFrameworks = useMemo(() => {
    // A framework on the template that the list does not (yet) hold keeps its saved name.
    const known = new Map(frameworkOptions.map((option) => [option.id, option]));
    const saved = new Map((template?.frameworks ?? []).map((f) => [f.id, f]));
    return frameworkIds.flatMap((id) => {
      const option = known.get(id) ?? saved.get(id);
      return option ? [option] : [];
    });
  }, [frameworkIds, frameworkOptions, template]);

  const validate = (): boolean => {
    const nextErrors: { name?: string; goal?: string } = {};
    const trimmed = name.trim();
    if (!trimmed) nextErrors.name = t("Enter a template name");
    else if (trimmed.length > MAX_NAME_LENGTH) {
      nextErrors.name = fill(t("Use at most {max} characters"), { max: MAX_NAME_LENGTH });
    }
    if (goal.trim().length > MAX_GOAL_LENGTH) {
      nextErrors.goal = fill(t("Use at most {max} characters"), { max: MAX_GOAL_LENGTH });
    }
    const nextRiskErrors: Record<string, RiskRowErrors> = {};
    for (const risk of risks) {
      const rowErrors: RiskRowErrors = {};
      if (!risk.risk_name.trim()) rowErrors.name = t("Enter a risk name");
      // The same limit and message as the risk form (RisksSection), on the stored text.
      const impact = checkStringValidation(
        "Potential impact",
        (risk.impact ?? "").trim(),
        0,
        MAX_IMPACT_LENGTH,
      );
      if (!impact.accepted) rowErrors.impact = t(impact.message);
      if (rowErrors.name || rowErrors.impact) nextRiskErrors[risk.key] = rowErrors;
    }
    setErrors(nextErrors);
    setRiskErrors(nextRiskErrors);
    return Object.keys(nextErrors).length === 0 && Object.keys(nextRiskErrors).length === 0;
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setServerError(null);
    if (!validate()) return;
    const input: OrgUseCaseTemplateInput = {
      name: name.trim(),
      description: blankToNull(description),
      goal: blankToNull(goal),
      target_industry: blankToNull(industry),
      ai_risk_classification: classification === NOT_SET ? null : classification,
      high_risk_roles: roles,
      framework_ids: frameworkIds,
      // An id keeps an existing risk in place, so use cases do not see it as missing.
      risks: risks.map(({ key: _key, id, ...risk }) => ({
        ...(id === undefined ? {} : { id }),
        ...risk,
        risk_name: risk.risk_name.trim(),
        risk_description: blankToNull(risk.risk_description),
        impact: blankToNull(risk.impact),
      })),
    };
    setIsSubmitting(true);
    try {
      if (template) await updateTemplate.mutateAsync({ id: template.id, input });
      else await createTemplate.mutateAsync(input);
      onClose();
    } catch (error) {
      setServerError(getClientErrorReason(error) ?? t("The template could not be saved."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <StandardModal
      isOpen
      onClose={onClose}
      title={template ? t("Edit template") : t("New template")}
      description={t("A new use case made from this template starts with these values.")}
      onSubmit={handleSubmit}
      submitButtonText={t("Save")}
      isSubmitting={isSubmitting}
      maxWidth="880px"
    >
      <Stack sx={{ gap: "16px" }}>
        {serverError && (
          <Typography role="alert" sx={{ fontSize: 13, color: theme.palette.error.main }}>
            {serverError}
          </Typography>
        )}
        <Field
          id="template-name"
          label={t("Name")}
          isRequired
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
        />
        <Field
          id="template-description"
          label={t("Description")}
          type="description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <Field
          id="template-goal"
          label={t("Goal")}
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          error={errors.goal}
        />
        <Stack direction={{ xs: "column", md: "row" }} sx={{ gap: "16px" }}>
          <Stack sx={{ flex: 1, minWidth: 0 }}>
            <Field
              id="template-industry"
              label={t("Target industry")}
              value={industry}
              onChange={(event) => setIndustry(event.target.value)}
            />
          </Stack>
          <Select
            id="template-classification"
            label={t("AI risk classification")}
            placeholder={t("Not set")}
            items={clearableItems(CLASSIFICATIONS, t("Not set"))}
            value={classification}
            onChange={(event) => setClassification(String(event.target.value))}
            sx={{ flex: 1, minWidth: 0 }}
          />
        </Stack>
        <HighRiskRolesField id="template-high-risk-roles" value={roles} onChange={setRoles} />
        <AutoCompleteField<FrameworkOption, true>
          id="template-frameworks"
          label={t("Frameworks")}
          multiple
          options={frameworkOptions}
          value={selectedFrameworks}
          getOptionLabel={(option) => option.name}
          isOptionEqualToValue={(option, value) => option.id === value.id}
          onChange={(_event, options) => setFrameworkIds(options.map((option) => option.id))}
          placeholder={frameworkIds.length === 0 ? t("Select frameworks") : undefined}
          filterSelectedOptions
        />
        <TemplateRisksEditor risks={risks} onChange={setRisks} errors={riskErrors} />
      </Stack>
    </StandardModal>
  );
}
