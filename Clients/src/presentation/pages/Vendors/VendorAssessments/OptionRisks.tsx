import { Box, Typography, useTheme } from "@mui/material";
import Checkbox from "../../../components/Inputs/Checkbox";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import {
  VENDOR_RISK_LIKELIHOODS,
  VENDOR_RISK_SEVERITIES,
  type VendorOptionRisk,
  type VendorQuestionOption,
} from "../../../../domain/interfaces/i.vendorAssessment";

/** What a risk starts as when an option is first given one: the middle of both scales. */
export const NEW_OPTION_RISK: VendorOptionRisk = {
  description: "",
  impact: "",
  actionPlan: "",
  likelihood: "Possible",
  severity: "Moderate",
};

const LIKELIHOOD_ITEMS = VENDOR_RISK_LIKELIHOODS.map((name) => ({ _id: name, name }));
const SEVERITY_ITEMS = VENDOR_RISK_SEVERITIES.map((name) => ({ _id: name, name }));

interface OptionRisksProps {
  options: VendorQuestionOption[];
  onChange: (options: VendorQuestionOption[]) => void;
}

/**
 * The vendor risk each answer option suggests, in the builder. When the vendor picks an option
 * that carries one, the risk is suggested on the assessment; nothing reaches the register until
 * a person reviews it. The vendor never sees these.
 */
export default function OptionRisks({ options, onChange }: OptionRisksProps) {
  const theme = useTheme();
  const patch = (value: string, risk: VendorOptionRisk | undefined) =>
    onChange(
      options.map((option) => {
        if (option.value !== value) return option;
        const { risk: _previous, ...rest } = option;
        return risk ? { ...rest, risk } : rest;
      }),
    );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {options.map((option) => {
        const risk = option.risk;
        const idOf = (part: string) => `vendor-option-risk-${part}-${option.value}`;
        return (
          <Box key={option.value}>
            <Box data-vw-no-translate="true">
              <Checkbox
                id={idOf("on")}
                label={option.label || option.value}
                value={option.value}
                size="small"
                isChecked={risk !== undefined}
                onChange={() => patch(option.value, risk ? undefined : { ...NEW_OPTION_RISK })}
              />
            </Box>
            {risk && (
              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  pl: "12px",
                  ml: "8px",
                  borderLeft: `1px solid ${theme.palette.border.dark}`,
                }}
              >
                <Field
                  id={idOf("description")}
                  label="Risk description"
                  multiline
                  minRows={2}
                  value={risk.description}
                  onChange={(event) =>
                    patch(option.value, { ...risk, description: event.target.value })
                  }
                />
                <Field
                  id={idOf("impact")}
                  label="Impact"
                  multiline
                  minRows={2}
                  value={risk.impact}
                  onChange={(event) => patch(option.value, { ...risk, impact: event.target.value })}
                />
                <Field
                  id={idOf("action-plan")}
                  label="Action plan"
                  multiline
                  minRows={2}
                  value={risk.actionPlan}
                  onChange={(event) =>
                    patch(option.value, { ...risk, actionPlan: event.target.value })
                  }
                />
                <Select
                  id={idOf("likelihood")}
                  label="Likelihood"
                  value={risk.likelihood}
                  items={LIKELIHOOD_ITEMS}
                  onChange={(event) =>
                    patch(option.value, {
                      ...risk,
                      likelihood: event.target.value as VendorOptionRisk["likelihood"],
                    })
                  }
                />
                <Select
                  id={idOf("severity")}
                  label="Severity"
                  value={risk.severity}
                  items={SEVERITY_ITEMS}
                  onChange={(event) =>
                    patch(option.value, {
                      ...risk,
                      severity: event.target.value as VendorOptionRisk["severity"],
                    })
                  }
                />
              </Box>
            )}
          </Box>
        );
      })}
      <Typography sx={{ fontSize: 11, color: theme.palette.other.icon }}>
        Tick an answer to suggest a vendor risk when the vendor picks it. Your team reviews each
        suggestion before it is added to the register. The vendor never sees these.
      </Typography>
    </Box>
  );
}
