import { Stack, Typography } from "@mui/material";
import type { SelectChangeEvent } from "@mui/material";
import Select from "../../Inputs/Select";
import useTranslation from "../../../../application/hooks/useTranslation";
import { useCan } from "../../../../application/hooks/useCan";
import { VWLink } from "../../Link";
import { fill } from "../../../../i18n/fill";
import type { UseCaseTemplate } from "../../../../application/repository/useCaseTemplates.repository";
import type { OrgUseCaseTemplate } from "../../../../domain/types/OrgUseCaseTemplate";
import { border, radiusPx, text } from "../../../themes/palette";
import { BLANK_TEMPLATE_ID, orgTemplatePickerId } from "./useCaseTemplateFill";

interface UseCaseTemplatePickerProps {
  /** The built-in templates. Their text is English and goes through t(). */
  templates: UseCaseTemplate[];
  /** The organization's templates, listed first. Their text is shown as typed. */
  orgTemplates: OrgUseCaseTemplate[];
  /** No template could be loaded: a note and the hint are shown instead of the picker. */
  loadFailed: boolean;
  /** The organization's templates loaded and there are none: the hint stands out a little more. */
  noOrgTemplates: boolean;
  value: string;
  onChange: (templateId: string) => void;
  /**
   * EU AI Act is selected and no high-risk role is: the form cannot be saved
   * yet. Some templates suggest no role, so the preview says so up front.
   */
  roleNeeded?: boolean;
}

const lineSx = { fontSize: "13px", color: text.secondary } as const;
const previewSx = {
  gap: "4px",
  padding: "12px",
  border: `1px solid ${border.light}`,
  borderRadius: radiusPx.sm,
} as const;

const TEMPLATES_SETTINGS_PATH = "/settings/use-case-templates";

/**
 * Where templates come from. An Admin gets a link to the library, opened in a new tab so the
 * half-filled form stays; anyone else is told their Admin adds them. The link text is found in the
 * translated sentence, so a language can place it where it needs; a translation that lost it still
 * gets the link after the sentence.
 */
function TemplateHint({ emphasized }: { emphasized: boolean }) {
  const { t } = useTranslation();
  const isAdmin = useCan("organization.admin");
  const sx = { fontSize: "13px", color: emphasized ? text.secondary : text.tertiary };

  if (!isAdmin) {
    return (
      <Typography data-testid="use-case-template-hint" sx={sx}>
        {t("Your Admin can add your organization's templates in Settings.")}
      </Typography>
    );
  }

  const sentence = t("Save your own standards as templates in Settings → Use case templates.");
  const linkText = t("Use case templates");
  const link = (
    <VWLink
      url={TEMPLATES_SETTINGS_PATH}
      openInNewTab
      testId="use-case-template-hint-link"
      sx={{ fontSize: "inherit", fontWeight: "inherit" }}
    >
      {linkText}
    </VWLink>
  );
  const at = sentence.indexOf(linkText);
  return (
    // Already translated: the DOM translator must not look up the split parts.
    <Typography data-testid="use-case-template-hint" data-vw-no-translate="true" sx={sx}>
      {at === -1 ? (
        <>
          {sentence} {link}
        </>
      ) : (
        <>
          {sentence.slice(0, at)}
          {link}
          {sentence.slice(at + linkText.length)}
        </>
      )}
    </Typography>
  );
}

/** "Start from a template" on the create use case form, with a preview of the chosen one. */
export default function UseCaseTemplatePicker({
  templates,
  orgTemplates,
  loadFailed,
  noOrgTemplates,
  value,
  onChange,
  roleNeeded = false,
}: UseCaseTemplatePickerProps) {
  const { t } = useTranslation();
  const hint = <TemplateHint emphasized={noOrgTemplates} />;

  if (loadFailed) {
    return (
      <Stack sx={{ gap: "8px" }}>
        <Typography data-testid="use-case-template-error" sx={lineSx}>
          {t("Templates could not be loaded.")}
        </Typography>
        {hint}
      </Stack>
    );
  }

  const selected = templates.find((template) => template.id === value);
  const selectedOrg = orgTemplates.find((template) => orgTemplatePickerId(template.id) === value);
  const items = [
    { _id: BLANK_TEMPLATE_ID, name: t("Blank use case") },
    ...orgTemplates.map((template) => ({
      _id: orgTemplatePickerId(template.id),
      name: template.name,
      noTranslate: true,
    })),
    ...templates.map((template) => ({ _id: template.id, name: t(template.name) })),
  ];
  // Group labels show only when both groups have entries; a lone label adds nothing.
  const dividers =
    orgTemplates.length > 0 && templates.length > 0
      ? [
          { index: 1, label: t("Your templates") },
          { index: 1 + orgTemplates.length, label: t("Built-in") },
        ]
      : [];
  const classificationNote = (
    <Typography sx={{ fontSize: "13px", color: text.tertiary }}>
      {t(
        "The risk classification is a starting point. Confirm it with Calculate your AI risk classification on the use case's Settings tab.",
      )}
    </Typography>
  );

  // Some templates suggest no high-risk role, so the preview says up front that one is needed.
  const roleNote = roleNeeded && (
    <Typography data-testid="use-case-template-role-needed" sx={{ ...lineSx, fontWeight: 600 }}>
      {t("Choose a high-risk role below: EU AI Act needs one before you can save.")}
    </Typography>
  );

  return (
    <Stack sx={{ gap: "8px" }}>
      <Select
        id="use-case-template-input"
        dataTestId="use-case-template-select"
        label={t("Start from a template")}
        value={value}
        items={items}
        dividers={dividers}
        onChange={(event: SelectChangeEvent<string | number>) =>
          onChange(String(event.target.value))
        }
      />
      <Typography sx={{ fontSize: "13px", color: text.tertiary }}>
        {t(
          "A template fills in the description, goal, industry, risk classification, high-risk role and frameworks. You can change any of them before saving.",
        )}
      </Typography>
      {hint}
      {selected && (
        <Stack data-testid="use-case-template-preview" sx={previewSx}>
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
          {roleNote}
          <Typography sx={lineSx}>
            {fill(t("Likely risks: {titles}"), {
              titles: selected.likely_risks.map((risk) => risk.title).join(", "),
            })}
          </Typography>
          {classificationNote}
        </Stack>
      )}
      {selectedOrg && (
        <Stack data-testid="use-case-template-preview" sx={previewSx}>
          {selectedOrg.ai_risk_classification && (
            <Typography sx={{ ...lineSx, fontWeight: 600 }}>
              {fill(t("Suggested risk classification: {classification}"), {
                classification: t(selectedOrg.ai_risk_classification),
              })}
            </Typography>
          )}
          {selectedOrg.frameworks.length > 0 && (
            <Typography sx={lineSx}>
              {fill(t("Recommended frameworks: {names}"), {
                names: selectedOrg.frameworks.map((fw) => fw.name).join(", "),
              })}
            </Typography>
          )}
          {roleNote}
          <Typography sx={lineSx} data-vw-no-translate="true">
            {selectedOrg.risks.length > 0
              ? fill(t("Risks added to the risk register: {names}"), {
                  names: selectedOrg.risks.map((risk) => risk.risk_name).join(", "),
                })
              : t("No risks will be added")}
          </Typography>
          {selectedOrg.ai_risk_classification && classificationNote}
        </Stack>
      )}
    </Stack>
  );
}
