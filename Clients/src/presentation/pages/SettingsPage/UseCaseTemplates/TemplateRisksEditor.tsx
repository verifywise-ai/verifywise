import { useState } from "react";
import { Box, Stack, Typography, useTheme } from "@mui/material";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import AutoCompleteField from "../../../components/Inputs/Autocomplete";
import {
  aiLifecyclePhase,
  likelihoodItems,
  riskCategoryItems,
  riskSeverityItems,
  type riskType,
} from "../../../components/AddNewRiskForm/projectRiskValue";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import { radiusPx } from "../../../themes/palette";
import type { OrgUseCaseTemplateRiskInput } from "../../../../domain/types/OrgUseCaseTemplate";

/** The server's cap on risks per template. */
export const MAX_TEMPLATE_RISKS = 50;

/** A risk being edited. `key` tells rows apart before the server has given an id. */
export type RiskDraft = OrgUseCaseTemplateRiskInput & { key: string };

let nextKey = 0;
export const newRiskKey = () => `new-${++nextKey}`;

export const emptyRisk = (): RiskDraft => ({
  key: newRiskKey(),
  risk_name: "",
  risk_description: null,
  risk_category: [],
  likelihood: null,
  severity: null,
  ai_lifecycle_phase: null,
  impact: null,
});

/** The longest impact the risk register stores (risks.impact is VARCHAR(255)). */
export const MAX_IMPACT_LENGTH = 255;

/** A select's empty choice: "" clears the value, which is saved as null. */
export const NOT_SET = "";

/**
 * Select items with a leading "Not set" that clears the value. The risk form's
 * values are the stored ones, so each item's name is also its value.
 */
export const clearableItems = (names: string[], notSetLabel: string) => [
  { _id: NOT_SET, name: notSetLabel },
  ...names.map((name) => ({ _id: name, name })),
];
const names = (items: riskType[]) => items.map((item) => item.name);
const LIKELIHOODS = names(likelihoodItems);
const SEVERITIES = names(riskSeverityItems);
const PHASES = names(aiLifecyclePhase);

/** Text that is empty or only whitespace is stored as null. */
export const optional = (value: string): string | null => (value.trim() === "" ? null : value);

/** Errors on one risk row. */
export interface RiskRowErrors {
  name?: string;
  impact?: string;
}

interface TemplateRisksEditorProps {
  risks: RiskDraft[];
  onChange: (risks: RiskDraft[]) => void;
  /** Errors by risk key. */
  errors: Record<string, RiskRowErrors>;
}

export default function TemplateRisksEditor({ risks, onChange, errors }: TemplateRisksEditorProps) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const update = (key: string, patch: Partial<RiskDraft>) =>
    onChange(risks.map((risk) => (risk.key === key ? { ...risk, ...patch } : risk)));

  const move = (index: number, by: -1 | 1) => {
    const next = [...risks];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };

  const toggle = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const addRisk = () => {
    const risk = emptyRisk();
    onChange([...risks, risk]);
  };

  const notSet = t("Not set");

  return (
    <Stack sx={{ gap: "8px" }}>
      <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{t("Risks")}</Typography>
      {risks.length === 0 && (
        <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
          {t("No risks yet. Each risk is added to the risk register of a new use case.")}
        </Typography>
      )}
      {risks.map((risk, index) => {
        const label = risk.risk_name.trim() || fill(t("risk {n}"), { n: index + 1 });
        const rowErrors = errors[risk.key];
        // An impact error lives in the details, so they open to show it.
        const isOpen = expanded.has(risk.key) || Boolean(rowErrors?.impact);
        return (
          <Stack
            key={risk.key}
            data-testid={`template-risk-${index}`}
            sx={{
              gap: "12px",
              p: "12px",
              border: `1px solid ${theme.palette.border.light}`,
              borderRadius: radiusPx.sm,
            }}
          >
            <Stack direction="row" sx={{ gap: "8px", alignItems: "flex-start" }}>
              <Box sx={{ flex: 2, minWidth: 0 }}>
                <Field
                  id={`template-risk-name-${risk.key}`}
                  label={t("Risk name")}
                  isRequired
                  value={risk.risk_name}
                  onChange={(event) => update(risk.key, { risk_name: event.target.value })}
                  error={errors[risk.key]?.name}
                />
              </Box>
              <Select
                id={`template-risk-likelihood-${risk.key}`}
                label={t("Likelihood")}
                placeholder={notSet}
                items={clearableItems(LIKELIHOODS, notSet)}
                value={risk.likelihood ?? ""}
                onChange={(event) =>
                  update(risk.key, { likelihood: optional(String(event.target.value)) })
                }
                sx={{ flex: 1, minWidth: 0 }}
              />
              <Select
                id={`template-risk-severity-${risk.key}`}
                label={t("Severity")}
                placeholder={notSet}
                items={clearableItems(SEVERITIES, notSet)}
                value={risk.severity ?? ""}
                onChange={(event) =>
                  update(risk.key, { severity: optional(String(event.target.value)) })
                }
                sx={{ flex: 1, minWidth: 0 }}
              />
              <Stack direction="row" sx={{ gap: "4px", pt: "22px" }}>
                <CustomizableButton
                  iconOnly
                  variant="text"
                  color="secondary"
                  ariaLabel={fill(t(isOpen ? "Hide details of {name}" : "Show details of {name}"), {
                    name: label,
                  })}
                  onClick={() => toggle(risk.key)}
                >
                  {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </CustomizableButton>
                <CustomizableButton
                  iconOnly
                  variant="text"
                  color="secondary"
                  ariaLabel={fill(t("Move {name} up"), { name: label })}
                  isDisabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={16} />
                </CustomizableButton>
                <CustomizableButton
                  iconOnly
                  variant="text"
                  color="secondary"
                  ariaLabel={fill(t("Move {name} down"), { name: label })}
                  isDisabled={index === risks.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={16} />
                </CustomizableButton>
                <CustomizableButton
                  iconOnly
                  variant="text"
                  color="secondary"
                  ariaLabel={fill(t("Remove {name}"), { name: label })}
                  onClick={() => onChange(risks.filter((r) => r.key !== risk.key))}
                >
                  <Trash2 size={16} />
                </CustomizableButton>
              </Stack>
            </Stack>
            {isOpen && (
              <Stack sx={{ gap: "12px" }}>
                <Field
                  id={`template-risk-description-${risk.key}`}
                  label={t("Description")}
                  type="description"
                  value={risk.risk_description ?? ""}
                  onChange={(event) =>
                    update(risk.key, { risk_description: optional(event.target.value) })
                  }
                />
                <AutoCompleteField<riskType, true>
                  id={`template-risk-categories-${risk.key}`}
                  label={t("Risk categories")}
                  multiple
                  options={riskCategoryItems}
                  value={riskCategoryItems.filter((item) => risk.risk_category.includes(item.name))}
                  getOptionLabel={(item) => item.name}
                  isOptionEqualToValue={(option, value) => option._id === value._id}
                  onChange={(_event, items) =>
                    update(risk.key, { risk_category: items.map((item) => item.name) })
                  }
                  placeholder={risk.risk_category.length === 0 ? t("Select categories") : undefined}
                  filterSelectedOptions
                />
                <Stack direction={{ xs: "column", md: "row" }} sx={{ gap: "12px" }}>
                  <Select
                    id={`template-risk-phase-${risk.key}`}
                    label={t("AI lifecycle phase")}
                    placeholder={notSet}
                    items={clearableItems(PHASES, notSet)}
                    value={risk.ai_lifecycle_phase ?? ""}
                    onChange={(event) =>
                      update(risk.key, {
                        ai_lifecycle_phase: optional(String(event.target.value)),
                      })
                    }
                    sx={{ flex: 1, minWidth: 0 }}
                  />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Field
                      id={`template-risk-impact-${risk.key}`}
                      label={t("Potential impact")}
                      value={risk.impact ?? ""}
                      onChange={(event) =>
                        update(risk.key, { impact: optional(event.target.value) })
                      }
                      error={rowErrors?.impact}
                    />
                  </Box>
                </Stack>
              </Stack>
            )}
          </Stack>
        );
      })}
      <Box>
        <CustomizableButton
          variant="outlined"
          text={t("Add risk")}
          icon={<Plus size={16} />}
          onClick={addRisk}
          isDisabled={risks.length >= MAX_TEMPLATE_RISKS}
          testId="template-add-risk"
        />
      </Box>
      {risks.length >= MAX_TEMPLATE_RISKS && (
        <Typography sx={{ fontSize: 12, color: theme.palette.text.secondary }}>
          {fill(t("A template holds at most {max} risks."), { max: MAX_TEMPLATE_RISKS })}
        </Typography>
      )}
    </Stack>
  );
}
