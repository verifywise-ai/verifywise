import { VENDOR_QUESTION_TYPES } from "../../../domain.layer/interfaces/i.vendorAssessment";
import { buildSeededTemplateSchema } from "../seededTemplate";
import { parseTemplateSchema } from "../templateSchema";

describe("seeded vendor due diligence questionnaire", () => {
  const schema = buildSeededTemplateSchema();

  it("has 23 required questions in 6 sections", () => {
    expect(schema.sections).toHaveLength(6);
    expect(schema.fields).toHaveLength(23);
    expect(schema.fields.every((field) => field.validation?.required === true)).toBe(true);
    const perSection = schema.sections.map(
      (section) => schema.fields.filter((field) => field.sectionId === section.id).length,
    );
    expect(perSection).toEqual([4, 5, 4, 4, 3, 3]);
  });

  it("carries the 30 prepared risks", () => {
    const risks = schema.fields.flatMap((field) =>
      (field.options ?? []).flatMap((option) => (option.risk ? [option.risk] : [])),
    );
    // "In transit only" and "Neither" share one risk, so 31 options carry 30 texts.
    expect(risks).toHaveLength(31);
    expect(new Set(risks.map((risk) => risk.description)).size).toBe(30);
  });

  it("gives a middle answer a lower default than the weakest answer", () => {
    const question = schema.fields.find((field) => field.id === "q2_5")!;
    const byValue = Object.fromEntries(question.options!.map((option) => [option.value, option]));
    expect(byValue.partially.risk).toMatchObject({ likelihood: "Possible", severity: "Minor" });
    expect(byValue.no.risk).toMatchObject({ likelihood: "Possible", severity: "Moderate" });
    expect(byValue.yes.risk).toBeUndefined();
  });

  it("requires evidence only for the answers the draft names", () => {
    const byId = Object.fromEntries(schema.fields.map((field) => [field.id, field]));
    expect(byId.q1_3).toMatchObject({
      evidence: "required",
      evidenceRequiredFor: ["yes", "partially"],
    });
    expect(byId.q3_2.evidenceRequiredFor).toEqual(["yes_shared"]);
    expect(byId.q4_1.evidenceRequiredFor).not.toContain("none");
    expect(byId.q1_1.evidence).toBe("none");
  });

  it("uses only the vendor field types and cites a clause on every question", () => {
    for (const field of schema.fields) {
      expect(VENDOR_QUESTION_TYPES).toContain(field.type);
      expect(field.clauses?.length).toBeGreaterThan(0);
    }
  });

  it("passes the template checks unchanged", () => {
    const parsed = parseTemplateSchema(schema);
    expect(parsed).toEqual({ ok: true, schema });
  });

  it("returns a fresh copy each time", () => {
    const first = buildSeededTemplateSchema();
    first.fields[2].options![2].risk!.description = "changed";
    first.sections[0].title = "changed";
    expect(buildSeededTemplateSchema()).toEqual(schema);
  });
});
