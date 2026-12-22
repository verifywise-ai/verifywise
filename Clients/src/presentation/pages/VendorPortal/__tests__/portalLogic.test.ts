import { beforeEach, describe, expect, it } from "vitest";
import type { PortalQuestion, PortalQuestions } from "../../../../domain/interfaces/i.vendorPortal";
import {
  clearStoredSession,
  evidenceIsRequired,
  findProblems,
  formValues,
  hasAllowedExtension,
  notesOf,
  progressOf,
  readStoredSession,
  storeSession,
  toAnswers,
  toFormField,
  tokenFromHash,
} from "../portalLogic";

const q = (over: Partial<PortalQuestion>): PortalQuestion => ({
  id: "q",
  type: "text",
  label: "Question",
  order: 0,
  required: false,
  evidence: "none",
  ...over,
});

const OPTIONS = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const QUESTIONS: PortalQuestions = {
  sections: [],
  fields: [
    q({ id: "name", required: true }),
    q({ id: "count", type: "number", order: 1 }),
    q({ id: "agree", type: "checkbox", order: 2, required: true }),
    q({ id: "regions", type: "multiselect", order: 3, options: OPTIONS }),
    q({
      id: "certified",
      type: "select",
      order: 4,
      options: OPTIONS,
      evidence: "required",
      evidenceRequiredFor: ["yes"],
    }),
    q({ id: "policy", order: 5, evidence: "required" }),
  ],
};

describe("tokenFromHash", () => {
  it("reads the token after #", () => {
    const token = "A".repeat(43);
    expect(tokenFromHash(`#${token}`)).toBe(token);
    expect(tokenFromHash(token)).toBe(token);
  });

  it("is null for what cannot be a token", () => {
    expect(tokenFromHash("")).toBeNull();
    expect(tokenFromHash("#")).toBeNull();
    expect(tokenFromHash("#short")).toBeNull();
    expect(tokenFromHash(`#${"A".repeat(43)}/../x`)).toBeNull();
    expect(tokenFromHash(`#${"A".repeat(43)}?x=1`)).toBeNull();
  });
});

describe("the stored session", () => {
  const token = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ";
  beforeEach(() => sessionStorage.clear());

  it("is read back for the link it was given for, until it expires", () => {
    storeSession(token, "session-jwt", 7200, 1_000);
    expect(readStoredSession(token, 2_000)).toBe("session-jwt");
    expect(readStoredSession(token, 1_000 + 7200 * 1000)).toBeNull();
    expect(readStoredSession(`${token.slice(0, -1)}X`, 2_000)).toBeNull();
  });

  it("never holds the link token, or a part of it", () => {
    storeSession(token, "session-jwt", 7200);
    const stored = JSON.stringify({ ...sessionStorage });
    for (let start = 0; start + 6 <= token.length; start += 1) {
      expect(stored).not.toContain(token.slice(start, start + 6));
    }
    expect(localStorage.length).toBe(0);
  });

  it("is gone once cleared, and survives unreadable storage", () => {
    storeSession(token, "session-jwt", 7200);
    clearStoredSession();
    expect(readStoredSession(token)).toBeNull();
    sessionStorage.setItem("vw-vendor-portal-session", "{not json");
    expect(readStoredSession(token)).toBeNull();
  });
});

describe("answers", () => {
  it("shows stored answers on the form and reads them back unchanged", () => {
    const answers = {
      name: { value: "Acme", note: "As registered" },
      count: { value: 12 },
      agree: { value: true },
      regions: { value: ["yes"] },
    };
    const values = formValues(QUESTIONS, answers);
    expect(values).toEqual({
      name: "Acme",
      count: 12,
      agree: true,
      regions: ["yes"],
      certified: "",
      policy: "",
    });
    expect(toAnswers(QUESTIONS, values, notesOf(answers))).toEqual(answers);
  });

  it("leaves out what is no answer", () => {
    expect(
      toAnswers(
        QUESTIONS,
        { name: "  ", count: "", agree: false, regions: [], certified: "", policy: "" },
        { name: "  " },
      ),
    ).toEqual({});
  });

  it("sends a number as a number and keeps a note without an answer", () => {
    expect(toAnswers(QUESTIONS, { count: "42" }, { policy: "On request" })).toEqual({
      count: { value: 42 },
      policy: { note: "On request" },
    });
    expect(toAnswers(QUESTIONS, { count: "abc" }, {})).toEqual({});
    expect(toAnswers(QUESTIONS, { count: 0 }, {})).toEqual({ count: { value: 0 } });
  });

  it("draws a question with the public form renderer's field", () => {
    expect(toFormField(q({ id: "a", required: true, helpText: "Help", options: OPTIONS }))).toEqual(
      {
        id: "a",
        type: "text",
        label: "Question",
        order: 0,
        helpText: "Help",
        placeholder: undefined,
        options: OPTIONS,
        validation: { required: true },
      },
    );
  });
});

describe("what is missing before a submit", () => {
  it("needs a file always, or only for the answers named", () => {
    const always = q({ evidence: "required" });
    const some = q({ type: "select", evidence: "required", evidenceRequiredFor: ["yes"] });
    expect(evidenceIsRequired(always, undefined)).toBe(true);
    expect(evidenceIsRequired(some, { value: "yes" })).toBe(true);
    expect(evidenceIsRequired(some, { value: "no" })).toBe(false);
    expect(evidenceIsRequired(some, undefined)).toBe(false);
    expect(evidenceIsRequired({ ...some, type: "multiselect" }, { value: ["no", "yes"] })).toBe(
      true,
    );
    expect(evidenceIsRequired(q({ evidence: "allowed" }), { value: "x" })).toBe(false);
  });

  it("lists unanswered required questions and missing files, in order", () => {
    expect(findProblems(QUESTIONS, { certified: { value: "yes" } }, [], 1)).toEqual([
      { questionId: "name", problem: "answer_required" },
      { questionId: "agree", problem: "answer_required" },
      { questionId: "certified", problem: "evidence_required" },
      { questionId: "policy", problem: "evidence_required" },
    ]);
  });

  it("counts only the files of the round being answered", () => {
    const answers = { name: { value: "Acme" }, agree: { value: true } };
    expect(findProblems(QUESTIONS, answers, [{ question_id: "policy", round: 1 }], 2)).toEqual([
      { questionId: "policy", problem: "evidence_required" },
    ]);
    expect(findProblems(QUESTIONS, answers, [{ question_id: "policy", round: 2 }], 2)).toEqual([]);
  });

  it("counts answered questions", () => {
    expect(progressOf(QUESTIONS.fields, { name: { value: "A" }, policy: { note: "n" } })).toEqual({
      answered: 1,
      total: 6,
    });
  });

  it("knows the file types the server takes", () => {
    expect(hasAllowedExtension("Report.PDF")).toBe(true);
    expect(hasAllowedExtension("photo.jpeg")).toBe(true);
    expect(hasAllowedExtension("run.exe")).toBe(false);
    expect(hasAllowedExtension("archive.pdf.zip")).toBe(false);
  });
});
