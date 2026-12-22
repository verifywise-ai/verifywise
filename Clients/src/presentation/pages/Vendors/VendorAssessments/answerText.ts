import { VendorAnswer, VendorQuestion } from "../../../../domain/interfaces/i.vendorAssessment";

/** What a checkbox answer reads as. Whole words, so each one translates. */
export const CHECKBOX_TEXT = { yes: "Yes", no: "No" } as const;

/**
 * The answer to a question as text: the label of a chosen option, not its stored value. An
 * empty string when the question was not answered. `translated` says whether the text is one
 * of the app's own words (a checkbox) and not something a person wrote.
 */
export function answerText(
  question: VendorQuestion,
  answer: VendorAnswer | undefined,
): { text: string; translated: boolean } {
  const value = answer?.value;
  if (question.type === "checkbox") {
    if (value === undefined || value === null) return { text: "", translated: false };
    return { text: value === true ? CHECKBOX_TEXT.yes : CHECKBOX_TEXT.no, translated: true };
  }
  const label = (stored: string) =>
    question.options?.find((option) => option.value === stored)?.label ?? stored;
  if (Array.isArray(value)) return { text: value.map(label).join(", "), translated: false };
  if (value === undefined || value === null || value === "") {
    return { text: "", translated: false };
  }
  if (question.type === "select") return { text: label(String(value)), translated: false };
  return { text: String(value), translated: false };
}

/** A file size for people: bytes up to megabytes. */
export function fileSizeText(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The questions grouped by section, in order; questions without a section come first. */
export function questionsBySection<Q extends { sectionId?: string; order: number }>(
  sections: Array<{ id: string; title: string }>,
  fields: Q[],
): Array<{ id: string; title: string | null; questions: Q[] }> {
  const ordered = [...fields].sort((a, b) => a.order - b.order);
  const known = new Set(sections.map((section) => section.id));
  const loose = ordered.filter((field) => !field.sectionId || !known.has(field.sectionId));
  const groups = sections
    .map((section) => ({
      id: section.id,
      title: section.title as string | null,
      questions: ordered.filter((field) => field.sectionId === section.id),
    }))
    .filter((group) => group.questions.length > 0);
  return loose.length > 0 ? [{ id: "", title: null, questions: loose }, ...groups] : groups;
}
