jest.setTimeout(60000);

import { cleanupDatabase } from "../helpers";
import { seedTwoTenantContexts } from "./tenantIsolation.harness";
import { createTestEventLog } from "../../factories";

describe("Event logs tenant isolation", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("lists only event logs in the caller's organization", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    await createTestEventLog(owner.orgId, owner.userId);

    // The legacy list is a plain array; the v1 list is a page with a total.
    const ownerList = await owner.request.get("/api/logger/events");
    expect(ownerList.status).toBe(200);
    expect(Array.isArray(ownerList.body?.data)).toBe(true);
    expect(ownerList.body.data.length).toBeGreaterThan(0);

    const ownerPage = await owner.request.get("/api/v1/event-logs?sort_by=user&sort_dir=asc");
    expect(ownerPage.status).toBe(200);
    expect(ownerPage.body?.data?.events?.length).toBeGreaterThan(0);
    expect(ownerPage.body?.data?.total).toBeGreaterThan(0);

    const attackerList = await attacker.request.get("/api/logger/events");
    expect(attackerList.status).toBe(200);
    expect(attackerList.body?.data).toEqual([]);

    const attackerPage = await attacker.request.get("/api/v1/event-logs");
    expect(attackerPage.status).toBe(200);
    expect(attackerPage.body?.data?.events).toEqual([]);
    expect(attackerPage.body?.data?.total).toBe(0);
  });
});
