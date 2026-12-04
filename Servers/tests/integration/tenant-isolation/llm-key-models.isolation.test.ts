jest.setTimeout(60000);

// No provider is called: the listing is stubbed, and the test checks which
// stored key reaches it.
jest.mock("../../../services/llmModelListing", () => ({
  listModelsForKey: jest.fn(async () => ({
    ok: true,
    models: [{ id: "gpt-4o", name: "gpt-4o" }],
    defaultModel: "gpt-4o",
    complete: true,
  })),
}));

import { QueryTypes } from "sequelize";
import { cleanupDatabase } from "../helpers";
import { sequelize } from "../../../database/db";
import { seedTwoTenantContexts } from "./tenantIsolation.harness";
import { listModelsForKey } from "../../../services/llmModelListing";

const mockList = listModelsForKey as jest.Mock;

const modelsOf = (id: number) => `/api/v1/llm-keys/${id}/models`;

const seedKey = async (orgId: number, secret: string): Promise<number> => {
  const rows = (await sequelize.query(
    `INSERT INTO llm_keys (organization_id, key, name, model, url)
     VALUES (:orgId, :secret, 'OpenAI', 'gpt-4o', 'https://api.openai.com/v1') RETURNING id`,
    { replacements: { orgId, secret }, type: QueryTypes.SELECT },
  )) as Array<{ id: number }>;
  return rows[0].id;
};

/**
 * GET /api/v1/llm-keys/:id/models reads the stored key of the caller's
 * organization only: another organization's key id is a 404, and its key is
 * never sent to a provider.
 */
describe("llm_keys model listing tenant isolation", () => {
  beforeEach(() => mockList.mockClear());
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("lists models for the owner's key with the owner's stored secret", async () => {
    const { owner } = await seedTwoTenantContexts(1);
    const keyId = await seedKey(owner.orgId, "sk-OWNER-SENTINEL");

    // Positive control: the route exists and reads the owner's key.
    const res = await owner.request.get(modelsOf(keyId));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      models: [{ id: "gpt-4o", name: "gpt-4o" }],
      defaultModel: "gpt-4o",
      complete: true,
    });
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(mockList.mock.calls[0][0]).toMatchObject({ name: "OpenAI", key: "sk-OWNER-SENTINEL" });
    expect(res.text).not.toContain("sk-OWNER-SENTINEL");
  });

  it("answers another organization's key id with a 404 and never uses that key", async () => {
    const { owner, attacker } = await seedTwoTenantContexts(1);
    const ownerKey = await seedKey(owner.orgId, "sk-OWNER-SENTINEL");
    await seedKey(attacker.orgId, "sk-ATTACKER-SENTINEL");

    const res = await attacker.request.get(modelsOf(ownerKey));
    expect(res.status).toBe(404);
    expect(res.text).not.toContain("sk-OWNER-SENTINEL");
    expect(mockList).not.toHaveBeenCalled();

    // The same id still works for its owner, so the 404 is tenancy, not a missing route.
    expect((await owner.request.get(modelsOf(ownerKey))).status).toBe(200);
    expect(mockList.mock.calls.map((call) => call[0].key)).toEqual(["sk-OWNER-SENTINEL"]);
  });
});
