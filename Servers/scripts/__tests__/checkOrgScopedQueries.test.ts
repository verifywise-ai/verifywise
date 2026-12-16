/**
 * The organization scope check: what it flags, what it lets through, and how
 * the baseline counts findings.
 */
import { describe, expect, it } from "@jest/globals";
import {
  compareWithBaseline,
  looksLikeSql,
  scanSource,
  tablesReferenced,
  type Finding,
} from "../orgScope/checkOrgScopedQueries";

const ORG_TABLES = new Set(["projects", "risks", "task_assignees"]);
const MODELS = new Map([
  ["ProjectModel", "projects"],
  ["FrameworkModel", "frameworks"],
]);

const scan = (source: string) => scanSource("utils/example.ts", source, ORG_TABLES, MODELS);

describe("SQL text", () => {
  it("flags a query on an organization table that never names the organization", () => {
    const findings = scan(
      "const q = () => sequelize.query(`SELECT * FROM projects WHERE id = :id`);",
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toEqual(
      expect.objectContaining({ kind: "sql", table: "projects", line: 1 }),
    );
  });

  it("lets a query through when it names organization_id", () => {
    expect(
      scan(
        "sequelize.query(`UPDATE risks SET name = :n WHERE organization_id = :organizationId AND id = :id`);",
      ),
    ).toEqual([]);
  });

  it("ignores tables that are not organization tables, and prose", () => {
    expect(scan('sequelize.query("SELECT * FROM frameworks WHERE id = :id");')).toEqual([]);
    expect(scan('const prompt = "You help users manage projects and risks.";')).toEqual([]);
  });

  it("checks a + concatenation as one query", () => {
    expect(
      scan('sequelize.query("SELECT * FROM projects " + "WHERE organization_id = :o");'),
    ).toEqual([]);
    expect(scan('sequelize.query("DELETE FROM risks " + "WHERE id = :id");')).toHaveLength(1);
  });

  it("checks a template with ${...} parts, and templates nested inside it", () => {
    const findings = scan(
      "const q = `SELECT * FROM projects p WHERE ${cond} AND p.id IN (${`SELECT project_id FROM task_assignees WHERE user_id = :u`})`;",
    );
    expect(findings.map((f) => f.table).sort()).toEqual(["projects", "task_assignees"]);
  });

  it("skips a query with an org-scope reason on the line before it", () => {
    expect(
      scan(
        [
          "// org-scope: the share token is the only key; the row carries its organization",
          "sequelize.query(`SELECT * FROM projects WHERE id = :id`);",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("does not take a bare org-scope marker as a reason", () => {
    expect(
      scan(
        ["// org-scope:", "sequelize.query(`SELECT * FROM projects WHERE id = :id`);"].join("\n"),
      ),
    ).toHaveLength(1);
  });
});

describe("Sequelize model calls", () => {
  it("flags update, destroy and find calls without the organization", () => {
    const findings = scan(
      [
        "ProjectModel.update(data, { where: { id } });",
        "ProjectModel.destroy({ where: { id } });",
        "ProjectModel.findAll({ where: { status } });",
      ].join("\n"),
    );
    expect(findings.map((f) => f.line)).toEqual([1, 2, 3]);
    expect(findings.every((f) => f.kind === "model")).toBe(true);
  });

  it("lets through calls whose where names the organization", () => {
    expect(
      scan("ProjectModel.update(data, { where: { id, organization_id: organizationId } });"),
    ).toEqual([]);
  });

  it("always flags findByPk, which cannot carry the organization", () => {
    expect(scan("ProjectModel.findByPk(id, { where: { organization_id } });")).toHaveLength(1);
  });

  it("ignores models of other tables, create, and instance calls", () => {
    expect(
      scan(
        [
          "FrameworkModel.findAll({ where: { id } });",
          "ProjectModel.create({ name });",
          "project.update({ name });",
        ].join("\n"),
      ),
    ).toEqual([]);
  });
});

describe("helpers", () => {
  it("reads the tables a statement reads or writes", () => {
    expect(
      tablesReferenced(
        'SELECT * FROM verifywise.projects p JOIN "risks" r ON r.project_id = p.id, unnest(:ids)',
      ).sort(),
    ).toEqual(["projects", "risks"]);
    expect(tablesReferenced("INSERT INTO task_assignees (task_id) VALUES (1)")).toEqual([
      "task_assignees",
    ]);
  });

  it("tells SQL from prose", () => {
    expect(looksLikeSql("DELETE FROM risks WHERE id = 1")).toBe(true);
    expect(looksLikeSql("Update the risk")).toBe(false);
    expect(looksLikeSql("Insert a row")).toBe(false);
  });
});

describe("compareWithBaseline", () => {
  const finding = (fingerprint: string): Finding => ({
    file: "utils/a.ts",
    line: 1,
    kind: "sql",
    table: "projects",
    text: "SELECT",
    fingerprint,
  });
  const entry = (fingerprint: string, count: number) => ({
    file: "utils/a.ts",
    fingerprint,
    count,
    table: "projects",
    sample: "SELECT",
  });

  it("reports only findings beyond the baseline's count", () => {
    const { added, stale } = compareWithBaseline(
      [finding("a"), finding("a"), finding("b")],
      [entry("a", 1)],
    );
    expect(added.map((f) => f.fingerprint)).toEqual(["a", "b"]);
    expect(stale).toEqual([]);
  });

  it("reports baseline entries no longer found as stale", () => {
    const { added, stale } = compareWithBaseline([finding("a")], [entry("a", 2), entry("c", 1)]);
    expect(added).toEqual([]);
    expect(stale.map((e) => e.fingerprint)).toEqual(["a", "c"]);
  });
});
