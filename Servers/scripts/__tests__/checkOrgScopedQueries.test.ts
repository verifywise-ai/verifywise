/**
 * The organization scope check: what it flags, what it lets through, and how
 * the baseline counts findings.
 */
import { describe, expect, it } from "@jest/globals";
import {
  compareWithBaseline,
  DYNAMIC_TABLE,
  looksLikeSql,
  modelTablesInSource,
  orgTablesInPythonMigrations,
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

describe("shapes that once slipped through", () => {
  it("flags an aliased UPDATE", () => {
    expect(
      scan("sequelize.query(`UPDATE projects p SET name = :n WHERE p.id = :id`);"),
    ).toHaveLength(1);
    expect(
      scan("sequelize.query(`UPDATE risks AS r SET name = :n WHERE r.id = :id`);"),
    ).toHaveLength(1);
  });

  it("flags a query on an interpolated table that never names the organization", () => {
    const findings = scan("sequelize.query(`DELETE FROM ${table} WHERE id IN (:ids)`);");
    expect(findings).toHaveLength(1);
    expect(findings[0].table).toBe(DYNAMIC_TABLE);
    expect(scan("sequelize.query(`UPDATE ${table} SET x = 1 WHERE id = :id`);")).toHaveLength(1);
    expect(
      scan("sequelize.query(`SELECT * FROM ${table} WHERE organization_id = :organizationId`);"),
    ).toEqual([]);
  });

  it("lets an org-scope reason cover only the statement below it", () => {
    const findings = scan(
      [
        "// org-scope: looked up by share token",
        "const a = await sequelize.query(",
        "  `SELECT * FROM projects WHERE share_token = :t`,",
        ");",
        "await ProjectModel.destroy({ where: { id } });",
      ].join("\n"),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toEqual(expect.objectContaining({ kind: "model", line: 5 }));
  });

  it("only counts the where clause of a model call, not its data", () => {
    expect(
      scan("ProjectModel.update({ name, organization_id: orgId }, { where: { id } });"),
    ).toHaveLength(1);
    expect(
      scan("ProjectModel.findAll({ attributes: ['organization_id'], where: { id } });"),
    ).toHaveLength(1);
    expect(scan("ProjectModel.findAll();")).toHaveLength(1);
  });

  it("checks restore, truncate and calls through scope()", () => {
    expect(scan("ProjectModel.restore({ where: { id } });")).toHaveLength(1);
    expect(scan("ProjectModel.truncate();")).toHaveLength(1);
    expect(scan('ProjectModel.scope("active").findAll({ where: { id } });')).toHaveLength(1);
  });

  it("checks queries nested inside a + chain on their own", () => {
    const findings = scan(
      'const q = "SELECT * FROM risks WHERE organization_id = :o AND id IN (" + ids.map((i) => `SELECT risk_id FROM task_assignees WHERE task_id = ${i}`).join() + ")";',
    );
    expect(findings.map((f) => f.table)).toEqual(["task_assignees"]);
  });
});

describe("model map", () => {
  it("reads every @Table class in a file, wherever the file is", () => {
    const map = modelTablesInSource(
      "domain.layer/frameworks/EU-AI-Act/assessmentEU.model.ts",
      [
        '@Table({ tableName: "assessments", timestamps: false })',
        "export class AssessmentEUModel extends Model<AssessmentEUModel> {}",
        '@Table({ tableName: "answers_eu" })',
        "export class AnswerEUModel extends Model<AnswerEUModel> {}",
      ].join("\n"),
    );
    expect([...map.entries()]).toEqual([
      ["AssessmentEUModel", "assessments"],
      ["AnswerEUModel", "answers_eu"],
    ]);
  });
});

describe("python migrations", () => {
  it("finds tables created with, or given, organization_id", () => {
    expect(
      orgTablesInPythonMigrations([
        `op.execute("""
          CREATE TABLE IF NOT EXISTS ai_gateway_spend_limits (
            id SERIAL PRIMARY KEY,
            organization_id INTEGER NOT NULL REFERENCES organizations(id)
          );
          CREATE TABLE verifywise.llm_evals_models (id SERIAL PRIMARY KEY, name TEXT);
        """)`,
        `op.execute("ALTER TABLE llm_evals_runs ADD COLUMN IF NOT EXISTS organization_id INTEGER")`,
      ]),
    ).toEqual(["ai_gateway_spend_limits", "llm_evals_runs"]);
  });
});
