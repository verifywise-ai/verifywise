jest.setTimeout(60000);

import { cleanupDatabase, seedFrameworks } from "../helpers";
import { seedTwoTenantContexts } from "./tenantIsolation.harness";

const BASE = "/api/v1/organization-use-case-templates";
const PICKER = "/api/v1/use-case-templates/organization";

describe("Organization use case templates tenant isolation", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("never lists, reads, updates or deletes another organization's template", async () => {
    await seedFrameworks();
    const { owner, attacker } = await seedTwoTenantContexts();
    const body = {
      name: "Owner template",
      framework_ids: [1],
      risks: [{ risk_name: "Bias", risk_category: [] }],
    };

    const created = await owner.request.post(BASE).send(body);
    expect(created.status).toBe(201);
    const id = created.body.data.id;
    expect((await owner.request.get(`${BASE}/${id}`)).status).toBe(200);
    expect((await owner.request.get(PICKER)).body.data).toHaveLength(1);

    expect((await attacker.request.get(BASE)).body.data).toEqual([]);
    expect((await attacker.request.get(PICKER)).body.data).toEqual([]);
    expect((await attacker.request.get(`${BASE}/${id}`)).status).toBe(404);
    expect((await attacker.request.put(`${BASE}/${id}`).send(body)).status).toBe(404);
    expect((await attacker.request.delete(`${BASE}/${id}`)).status).toBe(404);

    // Same name in the other organization is allowed.
    expect((await attacker.request.post(BASE).send(body)).status).toBe(201);

    const still = await owner.request.get(`${BASE}/${id}`);
    expect(still.status).toBe(200);
    expect(still.body.data.name).toBe("Owner template");
  });
});
