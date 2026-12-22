import { describe, expect, it } from "vitest";
import { translations } from "../../../../../i18n/translations";
import {
  VENDOR_ASSESSMENT_STATUSES,
  VendorQuestion,
} from "../../../../../domain/interfaces/i.vendorAssessment";
import { answerText, fileSizeText, questionsBySection } from "../answerText";
import {
  draftProblems,
  moveWithinSection,
  questionFromPalette,
  toSchema,
} from "../questionnaireDraft";
import {
  INVITATION_LABEL,
  STATUS_LABEL,
  availableActions,
  isOverdue,
  todayDate,
} from "../statusCopy";

const question = (over: Partial<VendorQuestion>): VendorQuestion => ({
  id: "q1",
  type: "text",
  label: "Question",
  order: 0,
  evidence: "none",
  ...over,
});

describe("status copy", () => {
  it("has a label for every status", () => {
    for (const status of VENDOR_ASSESSMENT_STATUSES) expect(STATUS_LABEL[status]).toBeTruthy();
  });

  it.each(["de", "fr", "es"] as const)("is translated into %s", (lang) => {
    const texts = [...Object.values(STATUS_LABEL), ...Object.values(INVITATION_LABEL)];
    expect(texts.filter((text) => !translations[lang]?.[text])).toEqual([]);
  });

  it("is overdue only while the vendor still has to answer", () => {
    expect(isOverdue({ status: "sent", due_date: "2026-12-01" }, "2026-12-18")).toBe(true);
    expect(isOverdue({ status: "in_progress", due_date: "2026-12-18" }, "2026-12-18")).toBe(false);
    expect(isOverdue({ status: "submitted", due_date: "2026-12-01" }, "2026-12-18")).toBe(false);
    expect(isOverdue({ status: "draft", due_date: "2026-12-01" }, "2026-12-18")).toBe(false);
    expect(isOverdue({ status: "sent", due_date: null }, "2026-12-18")).toBe(false);
  });

  it("writes today as a calendar date of the local time zone", () => {
    expect(todayDate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });

  it("offers the actions the server accepts in each state", () => {
    const invitation = { state: "active" as const, expires_at: null, last_opened_at: null };
    expect(
      availableActions({ status: "draft", invitation: { ...invitation, state: "none" } }),
    ).toEqual({ edit: true, send: true, resend: false, revoke: false, cancel: true });
    expect(availableActions({ status: "in_progress", invitation })).toEqual({
      edit: false,
      send: false,
      resend: true,
      revoke: true,
      cancel: true,
    });
    expect(
      availableActions({ status: "sent", invitation: { ...invitation, state: "revoked" } }).revoke,
    ).toBe(false);
    expect(availableActions({ status: "submitted", invitation })).toEqual({
      edit: false,
      send: false,
      resend: false,
      revoke: false,
      cancel: false,
    });
  });
});

describe("answerText", () => {
  const select = question({
    type: "select",
    options: [
      { value: "yes", label: "Yes, certified" },
      { value: "no", label: "Not certified" },
    ],
  });

  it("shows the label of a chosen option, not its stored value", () => {
    expect(answerText(select, { value: "yes" }).text).toBe("Yes, certified");
    expect(answerText({ ...select, type: "multiselect" }, { value: ["yes", "no"] }).text).toBe(
      "Yes, certified, Not certified",
    );
  });

  it("keeps a value whose option is gone", () => {
    expect(answerText(select, { value: "old" }).text).toBe("old");
  });

  it("reads a checkbox as one of the app's own words", () => {
    expect(answerText(question({ type: "checkbox" }), { value: true })).toEqual({
      text: "Yes",
      translated: true,
    });
    expect(answerText(question({ type: "checkbox" }), { value: false }).text).toBe("No");
  });

  it("is empty for a question that was not answered", () => {
    expect(answerText(question({}), undefined).text).toBe("");
    expect(answerText(question({}), { value: "" }).text).toBe("");
    expect(answerText(question({ type: "checkbox" }), {}).text).toBe("");
    expect(answerText(question({ type: "number" }), { value: 0 }).text).toBe("0");
  });

  it("writes file sizes for people", () => {
    expect(fileSizeText(null)).toBe("");
    expect(fileSizeText(512)).toBe("512 B");
    expect(fileSizeText(2048)).toBe("2 KB");
    expect(fileSizeText(5 * 1024 * 1024)).toBe("5.0 MB");
  });

  it("groups questions by section in order, and leaves out empty sections", () => {
    const groups = questionsBySection(
      [
        { id: "a", title: "A" },
        { id: "b", title: "B" },
        { id: "c", title: "C" },
      ],
      [
        question({ id: "q2", order: 1, sectionId: "b" }),
        question({ id: "q1", order: 0, sectionId: "a" }),
        question({ id: "q3", order: 2, sectionId: "a" }),
      ],
    );
    expect(groups.map((group) => [group.title, group.questions.map((q) => q.id)])).toEqual([
      ["A", ["q1", "q3"]],
      ["B", ["q2"]],
    ]);
  });

  it("puts questions without a section first", () => {
    const groups = questionsBySection([], [question({ id: "q1" })]);
    expect(groups).toEqual([{ id: "", title: null, questions: [question({ id: "q1" })] }]);
  });
});

describe("questionnaire draft", () => {
  it("makes a vendor question of a palette field, without intake-only keys", () => {
    const made = questionFromPalette(
      {
        id: "field_1",
        type: "select",
        label: "Dropdown",
        order: 3,
        validation: { maxLength: 255 },
        options: [{ label: "Option 1", value: "option1" }],
      },
      "s1",
    );
    expect(made).toEqual({
      id: "field_1",
      type: "select",
      label: "Dropdown",
      order: 3,
      sectionId: "s1",
      validation: { required: false },
      options: [{ label: "Option 1", value: "option1" }],
      evidence: "none",
    });
  });

  it("moves a question among those of its own section only", () => {
    const list = [
      question({ id: "a1", sectionId: "a" }),
      question({ id: "b1", sectionId: "b" }),
      question({ id: "a2", sectionId: "a" }),
    ];
    expect(moveWithinSection(list, "a2", -1).map((q) => q.id)).toEqual(["a2", "b1", "a1"]);
    expect(moveWithinSection(list, "a1", -1)).toBe(list);
    expect(moveWithinSection(list, "b1", 1)).toBe(list);
  });

  it("says what stops a save", () => {
    expect(draftProblems("", [{ id: "s", title: " " }], [question({ label: "" })])).toEqual([
      "Give the questionnaire a name.",
      "Give every section a title.",
      "Give every question a label.",
    ]);
    expect(draftProblems("Name", [], [question({ type: "select", options: [] })])).toEqual([
      "Give every dropdown and multi-select question at least one option.",
    ]);
    expect(draftProblems("Name", [{ id: "s", title: "S" }], [question({})])).toEqual([]);
  });

  it("orders the questions by section and numbers them", () => {
    const schema = toSchema(
      [
        { id: "b", title: " B " },
        { id: "a", title: "A" },
      ],
      [
        question({ id: "a1", sectionId: "a" }),
        question({ id: "b1", sectionId: "b" }),
        question({ id: "a2", sectionId: "a" }),
      ],
    );
    expect(schema.sections).toEqual([
      { id: "b", title: "B" },
      { id: "a", title: "A" },
    ]);
    expect(schema.fields.map((field) => [field.id, field.order])).toEqual([
      ["b1", 0],
      ["a1", 1],
      ["a2", 2],
    ]);
  });

  it("keeps evidence settings only where they apply", () => {
    const options = [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No", risk: undefined },
    ];
    const [required, allowed, none] = toSchema(
      [],
      [
        question({
          id: "r",
          type: "select",
          options,
          evidence: "required",
          evidenceRequiredFor: ["yes", "gone"],
          evidenceHint: "Certificate",
          clauses: [" ISO 42001 A.10 ", ""],
        }),
        question({
          id: "a",
          type: "select",
          options,
          evidence: "allowed",
          evidenceRequiredFor: ["yes"],
        }),
        question({ id: "n", evidence: "none", evidenceHint: "Hint", sectionId: "old" }),
      ],
    ).fields;
    expect(required.evidenceRequiredFor).toEqual(["yes"]);
    expect(required.evidenceHint).toBe("Certificate");
    expect(required.clauses).toEqual(["ISO 42001 A.10"]);
    expect(allowed.evidenceRequiredFor).toBeUndefined();
    expect(none.evidenceHint).toBeUndefined();
    expect(none.sectionId).toBeUndefined();
    expect(none.options).toBeUndefined();
  });

  it.each(["de", "fr", "es"] as const)("has its problems translated into %s", (lang) => {
    const texts = [
      ...draftProblems("", [{ id: "s", title: "" }], [question({ label: "" })]),
      ...draftProblems("n", [], [question({ type: "select", options: [] })]),
    ];
    expect(texts.filter((text) => !translations[lang]?.[text])).toEqual([]);
  });
});
