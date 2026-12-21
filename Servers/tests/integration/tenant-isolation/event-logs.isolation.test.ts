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

    const ownerList = await owner.request.get("/api/logger/events");
    expect(ownerList.status).toBe(200);
    const ownerItems = ownerList.body?.data?.events ?? [];
    expect(ownerItems.length).toBeGreaterThan(0);
    expect(ownerList.body?.data?.total).toBeGreaterThan(0);

    const attackerList = await attacker.request.get("/api/logger/events");
    expect(attackerList.status).toBe(200);
    const attackerItems = attackerList.body?.data?.events ?? [];
    expect(attackerItems.length).toBe(0);
    expect(attackerList.body?.data?.total).toBe(0);
  });
});
