import { Stack, Typography } from "@mui/material";
import type { SelectChangeEvent } from "@mui/material";
import Select from "../../Inputs/Select";
import useTranslation from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import type { UseCaseTemplate } from "../../../../application/repository/useCaseTemplates.repository";
import { border, radiusPx, text } from "../../../themes/palette";
import { BLANK_TEMPLATE_ID } from "./useCaseTemplateFill";

interface UseCaseTemplatePickerProps {
  templates: UseCaseTemplate[];
  /** The templates could not be loaded: only a note is shown. */
  loadFailed: boolean;
  value: string;
  onChange: (templateId: string) => void;
  /**
   * EU AI Act is selected and no high-risk role is: the form cannot be saved
   * yet. Some templates suggest no role, so the preview says so up front.
   */
  roleNeeded?: boolean;
}

const lineSx = { fontSize: "13px", color: text.secondary } as const;

/** "Start from a template" on the create use case form, with a preview of the chosen one. */
export default function UseCaseTemplatePicker({
  templates,
  loadFailed,
  value,
  onChange,
  roleNeeded = false,
}: UseCaseTemplatePickerProps) {
  const { t } = useTranslation();

  if (loadFailed) {
    return (
      <Typography data-testid="use-case-template-error" sx={lineSx}>
        {t("Templates could not be loaded.")}
      </Typography>
    );
  }

  const selected = templates.find((template) => template.id === value);
  const items = [
    { _id: BLANK_TEMPLATE_ID, name: t("Blank use case") },
    ...templates.map((template) => ({ _id: template.id, name: t(template.name) })),
  ];

  return (
    <Stack sx={{ gap: "8px" }}>
      <Select
        id="use-case-template-input"
        dataTestId="use-case-template-select"
        label={t("Start from a template")}
        value={value}
        items={items}
        onChange={(event: SelectChangeEvent<string | number>) =>
          onChange(String(event.target.value))
        }
      />
      <Typography sx={{ fontSize: "13px", color: text.tertiary }}>
        {t(
          "A template fills in the description, goal, industry, risk classification, high-risk role and frameworks. You can change any of them before saving.",
        )}
      </Typography>
      {selected && (
        <Stack
          data-testid="use-case-template-preview"
          sx={{
            gap: "4px",
            padding: "12px",
            border: `1px solid ${border.light}`,
            borderRadius: radiusPx.sm,
          }}
        >
          <Typography sx={{ ...lineSx, fontWeight: 600 }}>
            {fill(t("Suggested risk classification: {classification}"), {
              classification: t(selected.ai_risk_classification),
            })}
          </Typography>
          <Typography sx={lineSx}>
            {fill(t("Why: {reason}"), { reason: t(selected.risk_classification_reason) })}
          </Typography>
          <Typography sx={lineSx}>
            {fill(t("Recommended frameworks: {names}"), {
              names: selected.frameworks.map((fw) => fw.name).join(", "),
            })}
          </Typography>
          {roleNeeded && (
            <Typography
              data-testid="use-case-template-role-needed"
              sx={{ ...lineSx, fontWeight: 600 }}
            >
              {t("Choose a high-risk role below: EU AI Act needs one before you can save.")}
            </Typography>
          )}
          <Typography sx={lineSx}>
            {fill(t("Likely risks: {titles}"), {
              titles: selected.likely_risks.map((risk) => risk.title).join(", "),
            })}
          </Typography>
          <Typography sx={{ fontSize: "13px", color: text.tertiary }}>
            {t(
              "The risk classification is a starting point. Confirm it with Calculate your AI risk classification on the use case's Settings tab.",
            )}
          </Typography>
        </Stack>
      )}
    </Stack>
  );
}
