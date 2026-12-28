import { describe, it, expect, jest, beforeEach } from "@jest/globals";

const mockQuery = jest.fn(async (..._args: any[]): Promise<any> => []);
jest.mock("../../database/db", () => ({
  sequelize: { query: (...args: any[]) => mockQuery(...args) },
}));

import { FRAMEWORK_STRUCTURES, getStructureById } from "..";
import type { FrameworkStructure } from "..";
import { frameworkAdditionMap, frameworkDeletionMap } from "../../types/framework.type";
import { NotesAttachedToEnum } from "../../domain.layer/models/notes/notes.model";

const ORG_ID = 7;
const PROJECT_ID = 11;
const PF_ID = 13;
const tx = { id: "tx" } as any;

const popa = getStructureById(31) as FrameworkStructure;

const sqlOf = (call: any[]) => String(call[0]).replace(/\s+/g, " ");

/**
 * The Act's Parts and Divisions that place duties on a public body, and the
 * sections of the Act (s.) and of the Ministerial Regulation (Reg. s.) each
 * requirement covers, in the Act's order.
 */
const POPA_OUTLINE: Array<[string, string[]]> = [
  [
    "Part 1, Division 1: Collection, accuracy and protection",
    [
      "s. 4 Authority to collect personal information",
      "s. 5(1) Direct collection",
      "s. 5(2) Notice at collection, including automated systems",
      "s. 6 Accuracy and retention for decisions",
      "s. 7 to 9 Correction of personal information",
      "s. 10(1) and Reg. s. 2 to 3 Security arrangements",
      "s. 10(2) and Reg. s. 4 Privacy breach notification",
    ],
  ],
  [
    "Part 1, Division 2: Use and disclosure",
    [
      "s. 11 Sale of personal information prohibited",
      "s. 12 Use of personal information",
      "s. 13 and 14 Disclosure of personal information",
      "s. 15 Disclosure for research or statistical purposes",
    ],
  ],
  [
    "Part 3, Division 1: Data matching and data derived from personal information",
    [
      "s. 17 Data matching",
      "s. 18 Retention and use of derived data",
      "s. 19 Disclosure of derived data",
      "s. 20 and Reg. s. 3(2) Protection, human oversight and validation",
    ],
  ],
  [
    "Part 3, Division 2: Non-personal data",
    [
      "s. 21(1) to (3) and Reg. s. 5(1) Creation and quality assurance",
      "s. 21(4) Record of creation",
      "s. 22 and 23 and Reg. s. 5(2) Use and disclosure after a re-identification assessment",
      "s. 24 Protection of non-personal data",
    ],
  ],
  [
    "Part 4: Privacy management program",
    [
      "s. 25 and Reg. s. 6(1)(a) Program and privacy officer",
      "Reg. s. 6(1)(b) Policies, including automated systems",
      "Reg. s. 6(1)(c) Security classification system",
      "Reg. s. 6(1)(d) Mandatory privacy training",
      "Reg. s. 6(1)(e) and s. 25(3) Review and public availability",
      "Reg. s. 6(2) High-volume or high-sensitivity programs, including AI policies",
    ],
  ],
  [
    "Part 4: Privacy impact assessments",
    [
      "s. 26 and Reg. s. 7(1) to (4) Preparing a privacy impact assessment",
      "Reg. s. 7(5) and (6) Submission to the Commissioner",
    ],
  ],
  [
    "Parts 5 to 7: Oversight, complaints and offences",
    [
      "s. 27, 37 to 38 and 42 Commissioner oversight and complaints",
      "s. 60 Offences and foreign demands",
    ],
  ],
];

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue([]);
});

describe("Alberta POPA registry entry", () => {
  it("registers the framework as id 31 at organization level", () => {
    expect(popa.key).toBe("alberta-popa");
    expect(popa.framework_type).toBe("alberta_popa");
    expect(popa.seed.name).toBe("Alberta Protection of Privacy Act (POPA)");
    expect(popa.seed.is_organizational).toBe(true);
    expect(popa.seed.hierarchy.type).toBe("two_level");
  });

  it("does not share an id, key, framework_type or table with any other registry framework", () => {
    const others = FRAMEWORK_STRUCTURES.filter((other) => other !== popa);
    const otherTables = new Set(others.flatMap((other) => Object.values(other.tables)));
    expect(others.map((other) => other.id)).not.toContain(popa.id);
    expect(others.map((other) => other.key)).not.toContain(popa.key);
    expect(others.map((other) => other.framework_type)).not.toContain(popa.framework_type);
    for (const table of Object.values(popa.tables)) expect(otherTables.has(table)).toBe(false);
  });

  it("has a notes enum value for its entity type, within the 50-character column", () => {
    const value = `${popa.framework_type.toUpperCase()}_${popa.entity_types.l2_impl.toUpperCase()}`;
    expect(Object.values(NotesAttachedToEnum)).toContain(value);
    expect(value.length).toBeLessThanOrEqual(50);
  });

  it("says its questions and evidence examples are VerifyWise guidance", () => {
    expect(popa.seed.description).toContain("VerifyWise guidance, not official text");
  });
});

describe("Alberta POPA structure", () => {
  it("follows the Act's outline: 7 groups and 29 requirements", () => {
    const actual = popa.seed.structure.map(
      (l1) => [l1.title, (l1.items ?? []).map((l2) => l2.title)] as [string, string[]],
    );
    expect(actual).toEqual(POPA_OUTLINE);
    expect(actual.flatMap(([, items]) => items)).toHaveLength(29);
  });

  it("starts every requirement title with its section reference", () => {
    for (const l1 of popa.seed.structure) {
      for (const l2 of l1.items ?? []) expect(l2.title).toMatch(/^(s\.|Reg\. s\.) \d/);
    }
  });

  it("numbers groups 1-7 and requirements from 1 within each group", () => {
    popa.seed.structure.forEach((l1, i) => {
      expect(l1.order_no).toBe(i + 1);
      (l1.items ?? []).forEach((l2, j) => expect(l2.order_no).toBe(j + 1));
    });
  });

  it("gives every group a description and every requirement full guidance", () => {
    for (const l1 of popa.seed.structure) {
      expect(l1.description).toBeTruthy();
      for (const l2 of l1.items ?? []) {
        expect(l2.description).toBeTruthy();
        expect(l2.summary).toBeTruthy();
        expect(l2.questions?.length).toBeGreaterThanOrEqual(2);
        expect(l2.evidence_examples?.length).toBeGreaterThanOrEqual(2);
      }
    }
  });
});

describe("Alberta POPA add and remove dispatch", () => {
  it("seeds its own impl table", async () => {
    mockQuery
      .mockResolvedValueOnce([{ id: PF_ID, owner: null, is_demo: false }])
      .mockResolvedValueOnce([{ status_type: "verifywise.enum_alberta_popa_requirements_status" }])
      .mockResolvedValueOnce([[{ id: 1 }, { id: 2 }]]);

    await frameworkAdditionMap[31](PROJECT_ID, false, ORG_ID, tx);

    const [, , insert] = mockQuery.mock.calls;
    expect(sqlOf(insert)).toContain("INSERT INTO alberta_popa_requirements ");
    expect(sqlOf(insert)).toContain(
      "FROM alberta_popa_requirements_struct l2 JOIN alberta_popa_parts_struct l1",
    );
    expect(sqlOf(insert)).toContain(
      "'Not started'::verifywise.enum_alberta_popa_requirements_status",
    );
    expect((insert[1] as any).replacements).toMatchObject({ frameworkId: 31, pfId: PF_ID });
  });

  it("removes only its own file links", async () => {
    mockQuery
      .mockResolvedValueOnce([{ id: PF_ID, owner: null, is_demo: false }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: PF_ID }]);

    const removed = await frameworkDeletionMap[31](PROJECT_ID, ORG_ID, tx);

    expect(removed).toBe(true);
    const [lookup, fileLinks, projectFramework] = mockQuery.mock.calls;
    expect((lookup[1] as any).replacements).toMatchObject({ frameworkId: 31 });
    expect(sqlOf(fileLinks)).toContain(
      "SELECT id FROM alberta_popa_requirements WHERE projects_frameworks_id = :pfId",
    );
    expect((fileLinks[1] as any).replacements).toMatchObject({
      framework_type: "alberta_popa",
      entity_type: "requirement",
      pfId: PF_ID,
    });
    expect(sqlOf(projectFramework)).toContain("DELETE FROM projects_frameworks WHERE id = :pfId");
  });
});
