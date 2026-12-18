import { useState } from "react";
import { Box, Divider, Typography, useTheme } from "@mui/material";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import Checkbox from "../../../components/Inputs/Checkbox";
import {
  VendorEvidenceMode,
  VendorQuestion,
  VendorQuestionSection,
} from "../../../../domain/interfaces/i.vendorAssessment";
import OptionRisks from "./OptionRisks";
import { hasOptions } from "./questionnaireDraft";

const EVIDENCE_ITEMS: Array<{ _id: VendorEvidenceMode; name: string }> = [
  { _id: "none", name: "No files" },
  { _id: "allowed", name: "Files allowed" },
  { _id: "required", name: "Files required" },
];

interface QuestionSettingsProps {
  question: VendorQuestion;
  sections: VendorQuestionSection[];
  onChange: (patch: Partial<VendorQuestion>) => void;
}

/**
 * The settings only a vendor question has, shown in the field editor after Validation: its
 * section, whether the vendor uploads evidence with the answer, the risk an answer suggests,
 * and the framework references staff see next to it.
 */
export default function QuestionSettings({ question, sections, onChange }: QuestionSettingsProps) {
  const theme = useTheme();
  // Kept as typed, so a line being written is not cut while it is still empty.
  const [clauseText, setClauseText] = useState((question.clauses ?? []).join("\n"));
  const headingSx = {
    fontWeight: 600,
    color: theme.palette.other.icon,
    fontSize: "10px",
    letterSpacing: "0.5px",
    textTransform: "uppercase" as const,
    mb: "12px",
  };
  const requiredFor = question.evidenceRequiredFor ?? [];

  return (
    <>
      {sections.length > 1 && (
        <>
          <Divider sx={{ borderColor: theme.palette.border.dark }} />
          <Select
            id="vendor-question-section"
            label="Section"
            value={question.sectionId ?? ""}
            items={sections.map((section) => ({
              _id: section.id,
              name: section.title || "Untitled section",
              noTranslate: Boolean(section.title),
            }))}
            onChange={(event) => onChange({ sectionId: String(event.target.value) })}
          />
        </>
      )}
      <Divider sx={{ borderColor: theme.palette.border.dark }} />
      <Box>
        <Typography sx={headingSx}>Evidence</Typography>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <Select
            id="vendor-question-evidence"
            label="Files from the vendor"
            value={question.evidence}
            items={EVIDENCE_ITEMS}
            onChange={(event) =>
              onChange({
                evidence: event.target.value as VendorEvidenceMode,
                ...(event.target.value === "required" ? {} : { evidenceRequiredFor: undefined }),
              })
            }
          />
          {question.evidence === "required" && hasOptions(question) && (
            <Box>
              <Typography sx={{ fontSize: 13, fontWeight: 500, color: "text.secondary" }}>
                Required only for these answers
              </Typography>
              {(question.options ?? []).map((option) => (
                <Box key={option.value} data-vw-no-translate="true">
                  <Checkbox
                    id={`vendor-question-evidence-for-${option.value}`}
                    label={option.label || option.value}
                    value={option.value}
                    size="small"
                    isChecked={requiredFor.includes(option.value)}
                    onChange={() => {
                      const next = requiredFor.includes(option.value)
                        ? requiredFor.filter((value) => value !== option.value)
                        : [...requiredFor, option.value];
                      onChange({ evidenceRequiredFor: next.length > 0 ? next : undefined });
                    }}
                  />
                </Box>
              ))}
              <Typography sx={{ fontSize: 11, color: theme.palette.other.icon, mt: "4px" }}>
                With none ticked, a file is required whatever the answer.
              </Typography>
            </Box>
          )}
          {question.evidence !== "none" && (
            <Field
              id="vendor-question-evidence-hint"
              label="What to upload"
              placeholder="For example: your latest SOC 2 report"
              value={question.evidenceHint ?? ""}
              onChange={(event) => onChange({ evidenceHint: event.target.value || undefined })}
            />
          )}
        </Box>
      </Box>
      {hasOptions(question) && (question.options ?? []).length > 0 && (
        <>
          <Divider sx={{ borderColor: theme.palette.border.dark }} />
          <Box>
            <Typography sx={headingSx}>Suggested risks</Typography>
            <OptionRisks
              options={question.options ?? []}
              onChange={(options) => onChange({ options })}
            />
          </Box>
        </>
      )}
      <Divider sx={{ borderColor: theme.palette.border.dark }} />
      <Box>
        <Typography sx={headingSx}>Framework references</Typography>
        <Field
          id="vendor-question-clauses"
          label=""
          multiline
          minRows={2}
          placeholder="One per line"
          value={clauseText}
          onChange={(event) => {
            setClauseText(event.target.value);
            const clauses = event.target.value
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean);
            onChange({ clauses: clauses.length > 0 ? clauses : undefined });
          }}
        />
        <Typography sx={{ fontSize: 11, color: theme.palette.other.icon, mt: "4px" }}>
          Shown to your team on the assessment, never to the vendor.
        </Typography>
      </Box>
    </>
  );
}
