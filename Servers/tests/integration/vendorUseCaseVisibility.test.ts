jest.setTimeout(60000);

/**
 * The use cases a vendor read names, against real SQL: a reader gets only the
 * use cases they can see, in the vendor list, one vendor, and the rows of
 * every vendor risk. An Admin and a system caller get them all.
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  createTestProject,
  createTestVendor,
  createTestVendorRisk,
  linkVendorToProject,
} from "../factories";
import { getAllVendorsQuery, getVendorByIdQuery } from "../../utils/vendor.utils";
import { getAllVendorRisksAllProjectsQuery } from "../../utils/vendorRisk.utils";
import type { ProjectViewer } from "../../utils/projectVisibility.utils";

const ROLE = { Admin: 1, Editor: 3 } as const;

let orgId: number;
let admin: ProjectViewer;
let memberA: ProjectViewer;
let outsider: ProjectViewer;
let projectA: number;
let projectB: number;
let sharedVendor: number;
let hiddenVendor: number;
let unlinkedVendor: number;
let sharedRisk: number;
let hiddenRisk: number;
let unlinkedRisk: number;
let counter = 0;

async function user(role: keyof typeof ROLE): Promise<ProjectViewer> {
  counter += 1;
  const userId = await createTestUser(
    orgId,
    ROLE[role],
    `vendor-use-case-visibility-${Date.now()}-${counter}@test.com`,
    "Pw123456!",
  );
  return { userId, role };
}

/** The use cases the list names for one vendor. */
async function listedProjects(vendorId: number, viewer?: ProjectViewer): Promise<number[]> {
  const vendors = await getAllVendorsQuery(orgId, viewer);
  return vendors.find((vendor) => vendor.id === vendorId)!.projects!.map(Number);
}

/** The [risk, use case, title] rows of every vendor risk, for the three risks seeded here. */
async function riskRows(viewer?: ProjectViewer) {
  const rows = await getAllVendorRisksAllProjectsQuery(orgId, "active", viewer);
  return rows
    .map((row) => [row.risk_id, row.project_id, row.project_title])
    .sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0));
}

beforeAll(async () => {
  orgId = await createTestOrganization();
  admin = await user("Admin");
  memberA = await user("Editor");
  outsider = await user("Editor");

  projectA = await createTestProject(orgId, admin.userId, { project_title: "Use case A" });
  projectB = await createTestProject(orgId, admin.userId, { project_title: "Use case B" });
  await sequelize.query(
    `INSERT INTO projects_members (organization_id, project_id, user_id)
     VALUES (:orgId, :projectA, :userId)`,
    { replacements: { orgId, projectA, userId: memberA.userId } },
  );

  sharedVendor = await createTestVendor(orgId, { vendor_name: "On A and B" });
  hiddenVendor = await createTestVendor(orgId, { vendor_name: "On B only" });
  unlinkedVendor = await createTestVendor(orgId, { vendor_name: "On no use case" });
  await linkVendorToProject(orgId, sharedVendor, projectA);
  await linkVendorToProject(orgId, sharedVendor, projectB);
  await linkVendorToProject(orgId, hiddenVendor, projectB);

  sharedRisk = await createTestVendorRisk(orgId, { vendor_id: sharedVendor });
  hiddenRisk = await createTestVendorRisk(orgId, { vendor_id: hiddenVendor });
  unlinkedRisk = await createTestVendorRisk(orgId, { vendor_id: unlinkedVendor });
});

afterAll(async () => {
  await cleanupDatabase();
});

describe("the use cases a vendor names", () => {
  it("are all of them for an Admin and for a system caller", async () => {
    expect(await listedProjects(sharedVendor, admin)).toEqual([projectA, projectB]);
    expect(await listedProjects(sharedVendor)).toEqual([projectA, projectB]);
    const vendor = await getVendorByIdQuery(sharedVendor, orgId);
    expect(vendor!.projects).toEqual([projectA, projectB]);
  });

  it("are only the ones the reader can see, and the vendor is listed either way", async () => {
    expect(await listedProjects(sharedVendor, memberA)).toEqual([projectA]);
    expect(await listedProjects(hiddenVendor, memberA)).toEqual([]);
    expect(await listedProjects(sharedVendor, outsider)).toEqual([]);

    const one = await getVendorByIdQuery(sharedVendor, orgId, { viewer: memberA });
    expect(one!.projects).toEqual([projectA]);
    const hidden = await getVendorByIdQuery(hiddenVendor, orgId, { viewer: memberA });
    expect(hidden!.vendor_name).toBe("On B only");
    expect(hidden!.projects).toEqual([]);
  });
});

describe("the rows of every vendor risk", () => {
  it("name each use case of the vendor for an Admin and for a system caller", async () => {
    const all = [
      [sharedRisk, projectA, "Use case A"],
      [sharedRisk, projectB, "Use case B"],
      [hiddenRisk, projectB, "Use case B"],
      [unlinkedRisk, null, null],
    ];
    expect(await riskRows(admin)).toEqual(all);
    expect(await riskRows()).toEqual(all);
  });

  it("leave out the use cases the reader cannot see, and keep every risk", async () => {
    expect(await riskRows(memberA)).toEqual([
      [sharedRisk, projectA, "Use case A"],
      [hiddenRisk, null, null],
      [unlinkedRisk, null, null],
    ]);
    expect(await riskRows(outsider)).toEqual([
      [sharedRisk, null, null],
      [hiddenRisk, null, null],
      [unlinkedRisk, null, null],
    ]);
  });
});
