import { getStructureById } from "../index";
import {
  frameworksWithRelations,
  relatedRequirementsFor,
  relationsOf,
  requirementCode,
} from "../relatedRequirements";

describe("related requirements", () => {
  it("reads the code a requirement title starts with", () => {
    expect(requirementCode("2.1.4 Enterprise-level model inventory")).toBe("2.1.4");
    expect(requirementCode("3.6.10 Retired model kept")).toBe("3.6.10");
    expect(requirementCode("A.1 Minimum information")).toBe("A.1");
    expect(requirementCode("Model inventory")).toBeNull();
    expect(requirementCode("2026 plan")).toBeNull();
  });

  it.each(frameworksWithRelations())(
    "framework %i: every group is mapped exactly once, and every mapping names a group",
    (frameworkId) => {
      const groups = getStructureById(frameworkId)!.seed.structure.map((g) => g.title);
      const relations = relationsOf(frameworkId);
      for (const title of groups) {
        expect(relations.filter((r) => title.startsWith(r.group)).map((r) => r.group)).toHaveLength(
          1,
        );
      }
      for (const relation of relations) {
        expect(groups.filter((title) => title.startsWith(relation.group))).toHaveLength(1);
        expect(relation.related.length).toBeGreaterThan(0);
      }
    },
  );

  it.each(frameworksWithRelations())(
    "framework %i: every requirement has a unique code and its group's mappings",
    (frameworkId) => {
      const structure = getStructureById(frameworkId)!.seed.structure;
      const codes = structure.flatMap((g) => (g.items ?? []).map((i) => requirementCode(i.title)));
      expect(codes).not.toContain(null);
      expect(new Set(codes).size).toBe(codes.length);
      for (const group of structure) {
        for (const item of group.items ?? []) {
          expect(relatedRequirementsFor(frameworkId, item.title)?.group).toBe(group.title);
        }
      }
    },
  );

  it("gives an OSFI E-23 requirement its principle's mappings", () => {
    const related = relatedRequirementsFor(
      26,
      "2.1.4 Enterprise-level model inventory as system of record",
    );
    expect(related?.group).toBe("Principle 2.1 – Model identification (C.1)");
    expect(related?.items[0]).toEqual({
      framework: "NIST AI RMF",
      code: "GOVERN 1.6",
      title: "Inventory of AI systems",
      strength: "direct",
      rationale: "Both require an inventory of models or AI systems.",
    });
  });

  it("matches by code, so a reworded title keeps its mappings", () => {
    expect(relatedRequirementsFor(26, "3.4.7 Reworded title")?.group).toBe("Model approval (D.2)");
  });

  it("has 52 OSFI E-23 mappings, each with a reason", () => {
    const all = relationsOf(26).flatMap((r) => r.related);
    expect(all).toHaveLength(52);
    for (const item of all) expect(item.rationale.length).toBeGreaterThan(20);
  });

  it("returns null for anything unknown", () => {
    expect(relatedRequirementsFor(26, "9.9.9 Not a requirement")).toBeNull();
    expect(relatedRequirementsFor(26, null)).toBeNull();
    expect(relatedRequirementsFor(5, "1.1.1 Something")).toBeNull();
    expect(relatedRequirementsFor(999, "1.1.1 Something")).toBeNull();
  });
});
