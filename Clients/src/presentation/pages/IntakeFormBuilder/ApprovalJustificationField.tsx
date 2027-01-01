import Field from "../../components/Inputs/Field";

export const MIN_JUSTIFICATION_LENGTH = 10;

interface ApprovalJustificationFieldProps {
  /** The reviewer picked another level than the computed one. */
  changed: boolean;
  value: string;
  onChange: (value: string) => void;
}

/** The justification for changing the EU AI Act level, or for approving a Prohibited one. */
export default function ApprovalJustificationField({
  changed,
  value,
  onChange,
}: ApprovalJustificationFieldProps) {
  const length = value.trim().length;
  return (
    <Field
      id="eu-ai-act-justification"
      label="Justification"
      placeholder={
        changed
          ? "Explain why you are changing the computed classification (min. 10 characters)"
          : "Explain why you are approving a prohibited use case (min. 10 characters)"
      }
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={2}
      error={
        length > 0 && length < MIN_JUSTIFICATION_LENGTH
          ? "Justification must be at least 10 characters"
          : undefined
      }
    />
  );
}
