jest.setTimeout(60000);

/**
 * The risks of a use case's linked models and vendors, against real SQL:
 * which models and vendors count, which risks, the confirmed parent links
 * named per row, and the narrowing of those child risks to what the viewer
 * can see.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  createTestModelInventory,
  createTestModelRisk,
  createTestProject,
  createTestRisk,
  createTestVendor,
  createTestVendorRisk,
  linkModelToFramework,
  linkModelToProject,
  linkRiskToProject,
  linkVendorToProject,
} from "../factories";
import { getUseCaseLinkedEntityRisksQuery } from "../../utils/useCaseLinkedEntityRisks.utils";
import { SYSTEM_RISK_VIEWER, UserRiskViewer } from "../../utils/riskVisibility.utils";

const ROLE = { Admin: 1, Editor: 3 } as const;

let orgId: number;
let otherOrgId: number;
let admin: UserRiskViewer;
let memberA: UserRiskViewer;
let outsider: UserRiskViewer;
let projectA: number;
let projectB: number;
let emptyProject: number;
let modelA: number;
let vendorA: number;
let modelRiskA: number;
let vendorRiskA: number;
let childOnA: number;
let counter = 0;

async function user(organizationId: number, role: keyof typeof ROLE): Promise<UserRiskViewer> {
  counter += 1;
  const userId = await createTestUser(
    organizationId,
    ROLE[role],
    `linked-entity-risks-${Date.now()}-${counter}@test.com`,
    "Pw123456!",
  );
  return { userId, role };
}

async function parentLink(
  childId: number,
  targetColumn: "target_model_risk_id" | "target_vendor_risk_id",
  parentId: number,
  status: "confirmed" | "suggested",
): Promise<void> {
  await sequelize.query(
    `INSERT INTO risk_links
       (organization_id, source_risk_id, ${targetColumn}, relation_type, status, source)
     VALUES (:orgId, :childId, :parentId, 'inherits_from', :status, 'user')`,
    { replacements: { orgId, childId, parentId, status } },
  );
}

beforeAll(async () => {
  orgId = await createTestOrganization();
  otherOrgId = await createTestOrganization();
  admin = await user(orgId, "Admin");
  memberA = await user(orgId, "Editor");
  outsider = await user(orgId, "Editor");

  projectA = await createTestProject(orgId, admin.userId, { project_title: "Use case A" });
  projectB = await createTestProject(orgId, admin.userId, { project_title: "Use case B" });
  emptyProject = await createTestProject(orgId, admin.userId, { project_title: "Empty" });
  await sequelize.query(
    `INSERT INTO projects_members (organization_id, project_id, user_id)
     VALUES (:orgId, :projectA, :userId)`,
    { replacements: { orgId, projectA, userId: memberA.userId } },
  );

  // Models: one linked to A, one linked only to a framework, one linked to B.
  modelA = await createTestModelInventory(orgId, { model: "Model on A" });
  const frameworkModel = await createTestModelInventory(orgId, { model: "Framework model" });
  const modelB = await createTestModelInventory(orgId, { model: "Model on B" });
  // Twice: the link table's unique constraint does not cover a NULL framework.
  await linkModelToProject(orgId, modelA, projectA);
  await linkModelToProject(orgId, modelA, projectA);
  await linkModelToFramework(orgId, frameworkModel, 1);
  await linkModelToProject(orgId, modelB, projectB);

  modelRiskA = await createTestModelRisk(orgId, {
    model_id: modelA,
    risk_name: "Drift",
    risk_level: "High",
    owner: admin.userId,
  });
  const archivedModelRisk = await createTestModelRisk(orgId, {
    model_id: modelA,
    risk_name: "Archived model risk",
  });
  await sequelize.query(`UPDATE model_risks SET is_deleted = true WHERE id = :id`, {
    replacements: { id: archivedModelRisk },
  });
  await createTestModelRisk(orgId, { model_id: frameworkModel, risk_name: "Framework only" });
  await createTestModelRisk(orgId, { model_id: modelB, risk_name: "On B" });

  // Vendors: one on A, one on B.
  vendorA = await createTestVendor(orgId, { vendor_name: "Vendor on A" });
  const vendorB = await createTestVendor(orgId, { vendor_name: "Vendor on B" });
  await linkVendorToProject(orgId, vendorA, projectA);
  await linkVendorToProject(orgId, vendorB, projectB);
  vendorRiskA = await createTestVendorRisk(orgId, {
    vendor_id: vendorA,
    risk_description: "Sub-processor outside the EU",
    risk_level: "Medium risk",
    action_owner: admin.userId,
  });
  await createTestVendorRisk(orgId, { vendor_id: vendorB, risk_description: "On B" });

  // Use case risks: a confirmed child on A, a confirmed child on B only, and
  // a suggested child on A.
  childOnA = await createTestRisk(orgId, { risk_name: "Child on A" });
  await linkRiskToProject(orgId, childOnA, projectA);
  await parentLink(childOnA, "target_model_risk_id", modelRiskA, "confirmed");

  const childOnB = await createTestRisk(orgId, { risk_name: "Child on B" });
  await linkRiskToProject(orgId, childOnB, projectB);
  await parentLink(childOnB, "target_vendor_risk_id", vendorRiskA, "confirmed");

  const suggestedOnA = await createTestRisk(orgId, { risk_name: "Suggested on A" });
  await linkRiskToProject(orgId, suggestedOnA, projectA);
  await parentLink(suggestedOnA, "target_vendor_risk_id", vendorRiskA, "suggested");
});

afterAll(async () => {
  await cleanupDatabase();
});

describe("getUseCaseLinkedEntityRisksQuery", () => {
  it("lists the active risks of the directly linked models and vendors once each, models first", async () => {
    const rows = await getUseCaseLinkedEntityRisksQuery(projectA, orgId, admin);
    expect(rows).toEqual([
      {
        origin_type: "model",
        origin_id: modelA,
        origin_name: "Model on A",
        risk_id: modelRiskA,
        risk_name: "Drift",
        risk_level: "High",
        owner_id: admin.userId,
        linked_risks: [{ id: childOnA, risk_name: "Child on A" }],
      },
      {
        origin_type: "vendor",
        origin_id: vendorA,
        origin_name: "Vendor on A",
        risk_id: vendorRiskA,
        risk_name: "Sub-processor outside the EU",
        risk_level: "Medium risk",
        owner_id: admin.userId,
        // The confirmed child is on use case B only; the one on A is a suggestion.
        linked_risks: [],
      },
    ]);
  });

  it("gives the system viewer the same rows as an Admin", async () => {
    expect(await getUseCaseLinkedEntityRisksQuery(projectA, orgId, SYSTEM_RISK_VIEWER)).toEqual(
      await getUseCaseLinkedEntityRisksQuery(projectA, orgId, admin),
    );
  });

  it("names the child risk for a member of the use case", async () => {
    const rows = await getUseCaseLinkedEntityRisksQuery(projectA, orgId, memberA);
    expect(rows?.map((row) => row.risk_id)).toEqual([modelRiskA, vendorRiskA]);
    expect(rows?.[0].linked_risks).toEqual([{ id: childOnA, risk_name: "Child on A" }]);
  });

  it("keeps the rows but hides the child risk from a viewer who cannot see it", async () => {
    const rows = await getUseCaseLinkedEntityRisksQuery(projectA, orgId, outsider);
    expect(rows?.map((row) => row.risk_id)).toEqual([modelRiskA, vendorRiskA]);
    expect(rows?.[0].linked_risks).toEqual([]);
  });

  it("returns an empty list for a use case with no linked model or vendor", async () => {
    expect(await getUseCaseLinkedEntityRisksQuery(emptyProject, orgId, admin)).toEqual([]);
  });

  it("returns null for a use case of another organization", async () => {
    expect(await getUseCaseLinkedEntityRisksQuery(projectA, otherOrgId, admin)).toBeNull();
  });
});
