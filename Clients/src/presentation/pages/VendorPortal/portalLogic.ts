import type { VendorAnswer } from "../../../domain/interfaces/i.vendorAssessment";
import type {
  PortalAnswers,
  PortalFile,
  PortalProblem,
  PortalQuestion,
  PortalQuestions,
} from "../../../domain/interfaces/i.vendorPortal";
import type { FormField } from "../IntakeFormBuilder/types";

/** The limits the server applies, so the portal can say so before an upload is sent. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_QUESTION = 10;
export const MAX_NOTE_LENGTH = 2000;
export const EVIDENCE_ACCEPT = ".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.txt,.csv";
const EVIDENCE_EXTENSIONS = EVIDENCE_ACCEPT.split(",");

export const hasAllowedExtension = (filename: string): boolean =>
  EVIDENCE_EXTENSIONS.some((extension) => filename.toLowerCase().endsWith(extension));

/** A portal question as the field the public form renderer draws. */
export const toFormField = (question: PortalQuestion): FormField => ({
  id: question.id,
  type: question.type,
  label: question.label,
  order: question.order,
  helpText: question.helpText,
  placeholder: question.placeholder,
  options: question.options,
  validation: { required: question.required },
});

export const sortedQuestions = (questions: PortalQuestions): PortalQuestion[] =>
  [...questions.fields].sort((a, b) => a.order - b.order);

/** The stored answers as the form's values: what each control shows when nothing was answered. */
export function formValues(
  questions: PortalQuestions,
  answers: PortalAnswers,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const question of questions.fields) {
    const value = answers[question.id]?.value;
    if (question.type === "checkbox") values[question.id] = value === true;
    else if (question.type === "multiselect")
      values[question.id] = Array.isArray(value) ? value : [];
    else values[question.id] = value ?? "";
  }
  return values;
}

export function notesOf(answers: PortalAnswers): Record<string, string> {
  const notes: Record<string, string> = {};
  for (const [id, answer] of Object.entries(answers)) {
    if (answer.note) notes[id] = answer.note;
  }
  return notes;
}

/** One form value as the server stores it; `undefined` when it is no answer. */
function storedValue(question: PortalQuestion, raw: unknown): VendorAnswer["value"] | undefined {
  switch (question.type) {
    case "checkbox":
      // An unticked box is no answer: a box nobody touched must not read as "No".
      return raw === true ? true : undefined;
    case "multiselect":
      return Array.isArray(raw) && raw.length > 0 ? (raw as string[]) : undefined;
    case "number": {
      if (raw === "" || raw === null || raw === undefined) return undefined;
      const number = typeof raw === "number" ? raw : Number(raw);
      return Number.isFinite(number) ? number : undefined;
    }
    default:
      return typeof raw === "string" && raw.trim() !== "" ? raw : undefined;
  }
}

/** The form's values and the notes as the answers the server takes. */
export function toAnswers(
  questions: PortalQuestions,
  values: Record<string, unknown>,
  notes: Record<string, string>,
): PortalAnswers {
  const answers: PortalAnswers = {};
  for (const question of questions.fields) {
    const value = storedValue(question, values[question.id]);
    const note = notes[question.id]?.trim() ? notes[question.id] : undefined;
    if (value === undefined && note === undefined) continue;
    answers[question.id] = {
      ...(value !== undefined ? { value } : {}),
      ...(note !== undefined ? { note } : {}),
    };
  }
  return answers;
}

export const isAnswered = (answer: VendorAnswer | undefined): boolean =>
  answer?.value !== undefined && answer.value !== null;

/** Whether this answer makes a file mandatory for its question (the server's own rule). */
export function evidenceIsRequired(
  question: PortalQuestion,
  answer: VendorAnswer | undefined,
): boolean {
  if (question.evidence !== "required") return false;
  if (!question.evidenceRequiredFor) return true;
  const value = answer?.value;
  const chosen = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  return chosen.some((option) => question.evidenceRequiredFor!.includes(option));
}

/** What still stands between the answers and a submit, in the order of the questionnaire. */
export function findProblems(
  questions: PortalQuestions,
  answers: PortalAnswers,
  files: Pick<PortalFile, "question_id">[],
): PortalProblem[] {
  // Files of every round: a document uploaded before a clarification still stands.
  const withFile = new Set(files.map((file) => file.question_id));
  const problems: PortalProblem[] = [];
  for (const question of sortedQuestions(questions)) {
    const answer = answers[question.id];
    if (question.required && !isAnswered(answer)) {
      problems.push({ questionId: question.id, problem: "answer_required" });
    }
    if (evidenceIsRequired(question, answer) && !withFile.has(question.id)) {
      problems.push({ questionId: question.id, problem: "evidence_required" });
    }
  }
  return problems;
}

/** How many questions have an answer, of how many. */
export function progressOf(
  questions: PortalQuestion[],
  answers: PortalAnswers,
): { answered: number; total: number } {
  return {
    answered: questions.filter((question) => isAnswered(answers[question.id])).length,
    total: questions.length,
  };
}

// ---- The portal session, kept for the tab only ----

const SESSION_KEY = "vw-vendor-portal-session";

interface StoredSession {
  /** A mark of the link the session was given for, so another link starts afresh. */
  link: string;
  session: string;
  expiresAt: number;
}

/**
 * A mark of the link token that says nothing about it: the token itself is never stored. A
 * 32-bit FNV-1a hash is enough to tell one link from another in the same tab.
 */
const linkMark = (token: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
};

export function readStoredSession(token: string, now: number = Date.now()): string | null {
  try {
    const stored = JSON.parse(
      sessionStorage.getItem(SESSION_KEY) ?? "null",
    ) as StoredSession | null;
    if (!stored || stored.link !== linkMark(token) || stored.expiresAt <= now) return null;
    return typeof stored.session === "string" ? stored.session : null;
  } catch {
    return null;
  }
}

export function storeSession(
  token: string,
  session: string,
  expiresInSeconds: number,
  now: number = Date.now(),
): void {
  try {
    const stored: StoredSession = {
      link: linkMark(token),
      session,
      expiresAt: now + expiresInSeconds * 1000,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(stored));
  } catch {
    // Without storage the session lasts until the page is reloaded.
  }
}

export function clearStoredSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing was stored.
  }
}

/** The invitation token of the link: what follows `#`. Null when it cannot be one. */
export function tokenFromHash(hash: string): string | null {
  const token = hash.replace(/^#/, "").trim();
  return /^[A-Za-z0-9_-]{20,200}$/.test(token) ? token : null;
}
