import fs from "fs";
import path from "path";
import {
  EU_AI_ACT_FRAMEWORK_ID,
  USE_CASE_TEMPLATES,
  findCatalogEntry,
  resolveUseCaseTemplates,
  useCaseFrameworkName,
} from "..";
import { getStructureById } from "../../index";

const RISK_CLASSIFICATIONS = ["High risk", "Limited risk", "Minimal risk"];

describe("use case templates", () => {
  it("has unique ids", () => {
    const ids = USE_CASE_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("references only frameworks a use case can take", () => {
    for (const template of USE_CASE_TEMPLATES) {
      expect(template.framework_ids.length).toBeGreaterThan(0);
      for (const id of template.framework_ids) {
        if (id === EU_AI_ACT_FRAMEWORK_ID) continue;
        const structure = getStructureById(id);
        // Unknown ids and organizational frameworks are never recommended.
        expect({ template: template.id, id, exists: !!structure }).toEqual({
          template: template.id,
          id,
          exists: true,
        });
        expect(structure!.seed.is_organizational).toBe(false);
      }
    }
  });

  it("references only risk catalog entries that exist", () => {
    for (const template of USE_CASE_TEMPLATES) {
      expect(template.likely_risks.length).toBeGreaterThanOrEqual(3);
      expect(template.likely_risks.length).toBeLessThanOrEqual(5);
      for (const ref of template.likely_risks) {
        expect({ template: template.id, ref, found: !!findCatalogEntry(ref) }).toEqual({
          template: template.id,
          ref,
          found: true,
        });
      }
    }
  });

  it("fits the use case form", () => {
    for (const template of USE_CASE_TEMPLATES) {
      expect(template.goal.length).toBeGreaterThan(0);
      expect(template.goal.length).toBeLessThanOrEqual(256);
      expect(RISK_CLASSIFICATIONS).toContain(template.ai_risk_classification);
      // High-risk templates suggest a role, since the form requires one with EU AI Act.
      if (template.ai_risk_classification === "High risk") {
        expect(template.high_risk_roles.length).toBeGreaterThan(0);
      }
      for (const role of template.high_risk_roles) {
        expect(["Provider", "Deployer"]).toContain(role);
      }
    }
  });

  it("resolves framework names and risk titles", () => {
    const resolved = resolveUseCaseTemplates();
    expect(resolved).toHaveLength(USE_CASE_TEMPLATES.length);
    const resume = resolved.find((t) => t.id === "resume-screening")!;
    expect(resume.frameworks).toEqual([
      { id: 1, name: "EU AI Act" },
      { id: 12, name: "NYC Local Law 144 - Automated Employment Decision Tools" },
      { id: 23, name: "Colorado Artificial Intelligence Act Framework" },
    ]);
    expect(resume.likely_risks[0]).toEqual({
      source: "ibm",
      id: 26,
      title: "Embedded dataset bias",
    });
    for (const template of resolved) {
      const source = USE_CASE_TEMPLATES.find((t) => t.id === template.id)!;
      expect(template.frameworks).toHaveLength(source.framework_ids.length);
      expect(template.likely_risks).toHaveLength(source.likely_risks.length);
      expect(template).not.toHaveProperty("framework_ids");
    }
  });

  it("names no organizational or unknown framework", () => {
    expect(useCaseFrameworkName(2)).toBeNull(); // ISO 42001, organizational
    expect(useCaseFrameworkName(29)).toBeNull(); // EU AI Act (organization)
    expect(useCaseFrameworkName(9999)).toBeNull();
  });

  it("uses no em dashes", () => {
    for (const template of USE_CASE_TEMPLATES) {
      expect(JSON.stringify(template)).not.toContain("\u2014");
    }
  });

  // The screen translates template text with its own dictionary. The route that
  // opens the "Create use case" form (/overview) loads the dashboard module, and
  // the common module on every page.
  it("has a German, French and Spanish entry for every string the screen shows", () => {
    const read = (name: string) =>
      fs.readFileSync(
        path.join(__dirname, `../../../../Clients/src/i18n/modules/${name}.ts`),
        "utf8",
      );
    const dictionaries = read("dashboard") + read("common");
    const missing: string[] = [];
    for (const template of USE_CASE_TEMPLATES) {
      for (const text of [
        template.name,
        template.description,
        template.goal,
        template.target_industry,
        template.risk_classification_reason,
        template.ai_risk_classification,
      ]) {
        const key = `${JSON.stringify(text)}:`;
        const count = dictionaries.split(key).length - 1;
        // One entry per language block (de, fr, es).
        if (count < 3) missing.push(text);
      }
    }
    expect(missing).toEqual([]);
  });
});
