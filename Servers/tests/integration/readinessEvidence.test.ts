// Integration suites share one Postgres instance; see framework-gap-workflow.
jest.setTimeout(60000);

/**
 * Which evidence counts toward a control's readiness score. The framework
 * drawers link files to per-project rows (a subcontrols_eu or
 * annexcategories_iso id), accepted AI suggestions to the control template, so
 * only real rows show whether a link reaches the right control.
 */
import { sequelize } from "../../database/db";
import {
  type ControlEvidenceMetrics,
  getApplicableControlsWithRequirementsQuery,
  getControlEvidenceMetricsQuery,
} from "../../utils/readiness.utils";
import {
  createTestFile,
  createTestFileEntityLink,
  createTestProject,
  createTestProjectFramework,
} from "../factories";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";

const NO_EVIDENCE = { evidence_count: 0, avg_quality: 0, days_since_latest: null };
type Visibility = "public" | "private";
const EU_AI_ACT = 1;
const ISO_42001 = 2;
const EU_AI_ACT_ORGANIZATION = 29;

const insertId = async (sql: string, replacements: Record<string, unknown>): Promise<number> => {
  const [rows] = await sequelize.query(`${sql} RETURNING id`, { replacements });
  return (rows as { id: number }[])[0].id;
};

/** The first two templates of a struct table. */
const templates = async (table: string, where = "TRUE"): Promise<number[]> => {
  const [rows] = await sequelize.query(
    `SELECT id FROM ${table} WHERE ${where} ORDER BY id LIMIT 2`,
  );
  return (rows as { id: number }[]).map((r) => r.id);
};

describe("getControlEvidenceMetricsQuery", () => {
  let orgId: number;
  let userId: number;

  // evidence_ai_analysis has no foreign key to files, so cleanup leaves it.
  const clean = async () => {
    await sequelize.query(`TRUNCATE TABLE evidence_ai_analysis`);
    await cleanupDatabase();
  };

  beforeEach(async () => {
    await clean();
    orgId = await createTestOrganization("Readiness org");
    userId = await createTestUser(orgId, 1, `readiness-${Date.now()}@test.com`, "Password123!");
  });

  afterAll(async () => {
    await clean();
    await sequelize.close();
  });

  const useCase = async (frameworkId: number) => {
    const projectId = await createTestProject(orgId, userId);
    await sequelize.query(
      `UPDATE projects SET ai_risk_classification = 'High risk', high_risk_roles = ARRAY['Provider']
        WHERE id = :projectId`,
      { replacements: { projectId } },
    );
    const pfId = await createTestProjectFramework(orgId, projectId, frameworkId);
    return { projectId, pfId };
  };

  /** The metrics a readiness calculation reads: its applicable controls, then their evidence. */
  const metricsOf = async (
    frameworkType: string,
    projectId: number | null,
    visibility: Visibility = "public",
    asUser = userId,
  ): Promise<Map<number, ControlEvidenceMetrics>> =>
    getControlEvidenceMetricsQuery(
      await getApplicableControlsWithRequirementsQuery(frameworkType, orgId, projectId),
      frameworkType,
      orgId,
      { userId: asUser, visibility },
    );

  /** A requirement row of a control in a use case, with an id no control template has. */
  const subcontrol = async (pfId: number, controlMetaId: number, id?: number) => {
    const controlId = await insertId(
      `INSERT INTO controls_eu (organization_id, control_meta_id, status, projects_frameworks_id)
       VALUES (:orgId, :controlMetaId, 'Waiting', :pfId)`,
      { orgId, controlMetaId, pfId },
    );
    return insertId(
      `INSERT INTO subcontrols_eu (id, organization_id, control_id, subcontrol_meta_id, status)
       SELECT COALESCE(:id::int, 100000 + :controlId), :orgId, :controlId, MIN(id), 'Waiting'
         FROM subcontrols_struct_eu WHERE control_id = :controlMetaId`,
      { id: id ?? null, orgId, controlId, controlMetaId },
    );
  };

  /** A new file analyzed as grade B, linked to a row. */
  const evidence = async (
    framework_type: string,
    entity_type: string,
    entity_id: number,
    linkType = "evidence",
  ) => {
    const file_id = await createTestFile(orgId, userId);
    const linkId = await createTestFileEntityLink(orgId, {
      file_id,
      framework_type,
      entity_type,
      entity_id,
    });
    await sequelize.query(`UPDATE file_entity_links SET link_type = :linkType WHERE id = :linkId`, {
      replacements: { linkType, linkId },
    });
    await sequelize.query(
      `INSERT INTO evidence_ai_analysis (file_id, organization_id, overall_quality_grade, analyzed_at)
       VALUES (:file_id, :orgId, 'B', NOW())`,
      { replacements: { file_id, orgId } },
    );
    return file_id;
  };

  /** Two controls that apply to a high-risk provider, as every use case here is. */
  const euControls = () =>
    templates(
      "controls_struct_eu",
      `moved_to_framework_id IS NULL
         AND control_category_id IN (
           SELECT cct.control_category_id FROM controlcategories_struct_eu__risk_tiers cct
             JOIN eu_act_risk_tiers rt ON rt.id = cct.risk_tier_id AND rt.name = 'High risk')
         AND control_category_id IN (
           SELECT ccr.control_category_id FROM controlcategories_struct_eu__roles ccr
             JOIN eu_act_roles r ON r.id = ccr.role_id AND r.name = 'Provider')`,
    );

  const annexCategory = async (
    pfId: number,
    templateId: number,
    { id, applicable = null }: { id?: number; applicable?: boolean | null } = {},
  ) =>
    insertId(
      `INSERT INTO annexcategories_iso
         (id, organization_id, annexcategory_meta_id, projects_frameworks_id, status, is_applicable)
       VALUES (COALESCE(:id::int, 100000 + :pfId), :orgId, :templateId, :pfId, 'Not started', :applicable)`,
      { id: id ?? null, orgId, templateId, pfId, applicable },
    );

  it("counts a file attached to a requirement for the requirement's control", async () => {
    const [control, other] = await euControls();
    const { projectId, pfId } = await useCase(EU_AI_ACT);
    await evidence("eu_ai_act", "subcontrol", await subcontrol(pfId, control));
    await subcontrol(pfId, other);

    const metrics = await metricsOf("eu_ai_act", projectId);

    expect(metrics.get(control)).toEqual({
      evidence_count: 1,
      avg_quality: 80,
      days_since_latest: 0,
    });
    expect(metrics.get(other)).toEqual(NO_EVIDENCE);
  });

  it("does not credit the control whose id a requirement or answer happens to have", async () => {
    const [control, other] = await euControls();
    const { projectId, pfId } = await useCase(EU_AI_ACT);
    await evidence("eu_ai_act", "subcontrol", await subcontrol(pfId, control, other));
    await subcontrol(pfId, other);
    await evidence("eu_ai_act", "assessment", other);

    const metrics = await metricsOf("eu_ai_act", projectId);

    expect(metrics.get(control)?.evidence_count).toBe(1);
    expect(metrics.get(other)).toEqual(NO_EVIDENCE);
  });

  it("keeps one use case's requirement evidence out of another's score", async () => {
    const [control] = await euControls();
    const withEvidence = await useCase(EU_AI_ACT);
    const without = await useCase(EU_AI_ACT);
    await evidence("eu_ai_act", "subcontrol", await subcontrol(withEvidence.pfId, control));
    await subcontrol(without.pfId, control);
    const count = async (projectId: number | null) =>
      (await metricsOf("eu_ai_act", projectId)).get(control)?.evidence_count;

    expect(await count(withEvidence.projectId)).toBe(1);
    expect(await count(without.projectId)).toBe(0);
    // Organization-wide counts every use case.
    expect(await count(null)).toBe(1);
  });

  it("counts accepted AI suggestions, a file linked both ways once, and no feedback files", async () => {
    const [control] = await euControls();
    const { projectId, pfId } = await useCase(EU_AI_ACT);
    const requirement = await subcontrol(pfId, control);
    const file_id = await evidence("eu_ai_act", "control", control);
    await createTestFileEntityLink(orgId, {
      file_id,
      framework_type: "eu_ai_act",
      entity_type: "subcontrol",
      entity_id: requirement,
    });
    await evidence("eu_ai_act", "subcontrol", requirement, "feedback");

    const metrics = await metricsOf("eu_ai_act", projectId);

    expect(metrics.get(control)?.evidence_count).toBe(1);
  });

  it("counts a file attached to an ISO 42001 annex category for its template", async () => {
    const [category, other] = await templates("annexcategories_struct_iso");
    const { projectId, pfId } = await useCase(ISO_42001);
    const rowId = await annexCategory(pfId, category, { id: other });
    await annexCategory(pfId, other);
    await evidence("iso_42001", "annex_category", rowId);

    const metrics = await metricsOf("iso_42001", projectId);

    expect(metrics.get(category)?.evidence_count).toBe(1);
    expect(metrics.get(other)).toEqual(NO_EVIDENCE);
  });

  it("leaves out evidence of a use case the control does not apply in, organization-wide", async () => {
    const [category] = await templates("annexcategories_struct_iso");
    const notApplicable = await useCase(ISO_42001);
    const applicable = await useCase(ISO_42001);
    await evidence(
      "iso_42001",
      "annex_category",
      await annexCategory(notApplicable.pfId, category, { applicable: false }),
    );
    await annexCategory(applicable.pfId, category, { applicable: true });

    expect((await metricsOf("iso_42001", null)).get(category)).toEqual(NO_EVIDENCE);
  });

  it("does not show a private analysis through anyone else's score or a public one", async () => {
    const [control] = await euControls();
    const { projectId, pfId } = await useCase(EU_AI_ACT);
    await evidence("eu_ai_act", "subcontrol", await subcontrol(pfId, control));
    await sequelize.query(
      `UPDATE evidence_ai_analysis SET visibility = 'private', analyzed_by = :userId`,
      { replacements: { userId } },
    );
    const colleague = await createTestUser(
      orgId,
      3,
      `colleague-${Date.now()}@test.com`,
      "Password123!",
    );
    const read = async (visibility: Visibility, asUser: number) =>
      (await metricsOf("eu_ai_act", projectId, visibility, asUser)).get(control);

    // The file counts; its private grade and date do not.
    const fileOnly = { evidence_count: 1, avg_quality: 0, days_since_latest: null };
    expect(await read("public", userId)).toEqual(fileOnly);
    expect(await read("public", colleague)).toEqual(fileOnly);
    expect(await read("private", colleague)).toEqual(fileOnly);
    expect((await read("private", userId))?.avg_quality).toBe(80);
  });

  it("counts evidence of EU AI Act (organization) for its own controls only", async () => {
    const [orgControl] = await templates("controls_struct_eu", "moved_to_framework_id = 29");
    const [useCaseControl] = await euControls();
    const organizational = await useCase(EU_AI_ACT_ORGANIZATION);
    const { projectId, pfId } = await useCase(EU_AI_ACT);
    // Both frameworks store their links under framework_type "eu_ai_act".
    await evidence("eu_ai_act", "subcontrol", await subcontrol(organizational.pfId, orgControl));
    await evidence("eu_ai_act", "subcontrol", await subcontrol(pfId, useCaseControl));

    const ofOrganization = await metricsOf("eu_ai_act_organization", organizational.projectId);
    expect([...ofOrganization.keys()]).toEqual([orgControl]);
    expect(ofOrganization.get(orgControl)?.evidence_count).toBe(1);

    const ofUseCase = await metricsOf("eu_ai_act", projectId);
    expect([...ofUseCase.keys()]).toEqual([useCaseControl]);
    expect(ofUseCase.get(useCaseControl)?.evidence_count).toBe(1);
  });
});
