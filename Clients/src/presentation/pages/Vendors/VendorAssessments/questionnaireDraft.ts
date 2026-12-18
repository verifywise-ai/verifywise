import {
  VendorQuestion,
  VendorQuestionSection,
  VendorQuestionnaireSchema,
} from "../../../../domain/interfaces/i.vendorAssessment";
import type { PortalQuestions } from "../../../../domain/interfaces/i.vendorPortal";
import type { FormField } from "../../IntakeFormBuilder/types";

export const SCHEMA_VERSION = "1";
const OPTION_TYPES = new Set(["select", "multiselect"]);

const randomPart = () => Math.random().toString(36).substring(2, 9);
export const newSectionId = (): string => `section_${Date.now()}_${randomPart()}`;
export const newQuestionId = (): string => `field_${Date.now()}_${randomPart()}`;

export const hasOptions = (question: Pick<VendorQuestion, "type">): boolean =>
  OPTION_TYPES.has(question.type);

/** A field the palette made, as a vendor question of `sectionId`. */
export function questionFromPalette(
  field: FormField,
  sectionId: string | undefined,
): VendorQuestion {
  const type = field.type as VendorQuestion["type"];
  return {
    id: field.id,
    type,
    label: field.label,
    order: field.order,
    ...(sectionId ? { sectionId } : {}),
    ...(field.placeholder ? { placeholder: field.placeholder } : {}),
    validation: { required: false },
    ...(OPTION_TYPES.has(type) ? { options: field.options ?? [] } : {}),
    evidence: "none",
  };
}

/** The questions of one section, in the order they are kept. Every question when there are no sections. */
export const questionsOf = (
  questions: VendorQuestion[],
  sectionId: string | null,
): VendorQuestion[] =>
  sectionId === null ? questions : questions.filter((question) => question.sectionId === sectionId);

/**
 * Moves a question one place up or down among the questions of its own section; the questions
 * of other sections keep their places.
 */
export function moveWithinSection(
  questions: VendorQuestion[],
  id: string,
  direction: -1 | 1,
): VendorQuestion[] {
  const index = questions.findIndex((question) => question.id === id);
  if (index < 0) return questions;
  const sectionId = questions[index].sectionId;
  let other = index + direction;
  while (other >= 0 && other < questions.length && questions[other].sectionId !== sectionId) {
    other += direction;
  }
  if (other < 0 || other >= questions.length) return questions;
  const next = [...questions];
  [next[index], next[other]] = [next[other], next[index]];
  return next;
}

/** What stops a questionnaire from being saved, as sentences; empty when nothing does. */
export function draftProblems(
  name: string,
  sections: VendorQuestionSection[],
  questions: VendorQuestion[],
): string[] {
  const problems: string[] = [];
  if (!name.trim()) problems.push("Give the questionnaire a name.");
  if (sections.some((section) => !section.title.trim())) {
    problems.push("Give every section a title.");
  }
  if (questions.some((question) => !question.label.trim())) {
    problems.push("Give every question a label.");
  }
  if (questions.some((question) => hasOptions(question) && (question.options ?? []).length === 0)) {
    problems.push("Give every dropdown and multi-select question at least one option.");
  }
  const incomplete = (question: VendorQuestion) =>
    hasOptions(question) &&
    (question.options ?? []).some(
      ({ risk }) =>
        risk !== undefined &&
        (!risk.description.trim() || !risk.impact.trim() || !risk.actionPlan.trim()),
    );
  if (questions.some(incomplete)) {
    problems.push(
      "Give every suggested risk a description, an impact and an action plan, or untick the answer.",
    );
  }
  return problems;
}

/**
 * The schema the server stores: the questions in section order with their place as `order`,
 * and the evidence settings kept only where they apply (answers that need a file must still be
 * options of the question).
 */
export function toSchema(
  sections: VendorQuestionSection[],
  questions: VendorQuestion[],
): VendorQuestionnaireSchema {
  const ordered =
    sections.length === 0
      ? questions
      : sections.flatMap((section) => questionsOf(questions, section.id));
  return {
    version: SCHEMA_VERSION,
    sections: sections.map((section) => ({ id: section.id, title: section.title.trim() })),
    fields: ordered.map((question, order) => {
      const options = hasOptions(question) ? (question.options ?? []) : undefined;
      const values = new Set((options ?? []).map((option) => option.value));
      const requiredFor =
        question.evidence === "required" && options
          ? (question.evidenceRequiredFor ?? []).filter((value) => values.has(value))
          : [];
      const clauses = (question.clauses ?? []).map((clause) => clause.trim()).filter(Boolean);
      return {
        id: question.id,
        type: question.type,
        label: question.label,
        order,
        ...(sections.length > 0 && question.sectionId ? { sectionId: question.sectionId } : {}),
        ...(question.helpText?.trim() ? { helpText: question.helpText } : {}),
        ...(question.placeholder?.trim() ? { placeholder: question.placeholder } : {}),
        validation: { required: question.validation?.required === true },
        ...(options ? { options } : {}),
        evidence: question.evidence ?? "none",
        ...(requiredFor.length > 0 ? { evidenceRequiredFor: requiredFor } : {}),
        ...(question.evidence !== "none" && question.evidenceHint?.trim()
          ? { evidenceHint: question.evidenceHint }
          : {}),
        ...(clauses.length > 0 ? { clauses } : {}),
      };
    }),
  };
}

/**
 * A questionnaire as the vendor portal gets it: what the server sends a vendor contact, so
 * without the framework references and the risks on options, which are for staff.
 */
export function previewQuestions(schema: VendorQuestionnaireSchema): PortalQuestions {
  return {
    sections: schema.sections,
    fields: schema.fields.map((question) => ({
      id: question.id,
      type: question.type,
      label: question.label,
      order: question.order,
      sectionId: question.sectionId,
      helpText: question.helpText,
      placeholder: question.placeholder,
      required: question.validation?.required === true,
      options: question.options?.map(({ value, label }) => ({ value, label })),
      evidence: question.evidence,
      evidenceRequiredFor: question.evidenceRequiredFor,
      evidenceHint: question.evidenceHint,
    })),
  };
}
