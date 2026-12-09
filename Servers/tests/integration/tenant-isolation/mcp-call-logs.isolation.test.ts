jest.setTimeout(60000);

import { cleanupDatabase } from "../helpers";
import { seedTwoTenantContexts, TenantContext } from "./tenantIsolation.harness";
import { insertMcpCallLogsQuery } from "../../../utils/mcpCallLog.utils";

/**
 * The MCP call log (mcp/callLog.ts). A row belongs to the organization of the
 * token that made the call; rows without one (a pure super admin's, and super
 * admins' calls to the deployment tools) belong to no organization and are
 * read only by super admins, through scope=deployment.
 */

const CALLS = "/api/v1/mcp-calls";

async function seedCall(ctx: TenantContext | null, toolName: string, userId: number) {
  await insertMcpCallLogsQuery([
    {
      organizationId: ctx?.orgId ?? null,
      userId,
      authMethod: "api_token",
      oauthGrantId: null,
      apiTokenId: null,
      method: "tools/call",
      toolName,
      arguments: { note: `secret of ${toolName}` },
      outcome: "success",
      errorMessage: null,
      httpStatus: 200,
      durationMs: 5,
      ipAddress: null,
      userAgent: null,
    },
  ]);
}

describe("MCP call log tenant isolation", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("lists only the caller's organization's calls, and only its tool names", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    await seedCall(owner, "owner_tool", owner.userId);
    await seedCall(attacker, "attacker_tool", attacker.userId);
    await seedCall(null, "list_organizations", owner.userId);

    const res = await attacker.request.get(CALLS);
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(1);
    expect(res.body.data.entries.map((e: { toolName: string }) => e.toolName)).toEqual([
      "attacker_tool",
    ]);
    expect(res.body.data.tools).toEqual(["attacker_tool"]);

    const own = await owner.request.get(CALLS);
    expect(own.body.data.entries.map((e: { toolName: string }) => e.toolName)).toEqual([
      "owner_tool",
    ]);
  });

  it("ignores an organization named in the request", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    await seedCall(owner, "owner_tool", owner.userId);

    const res = await attacker.request.get(
      `${CALLS}?organizationId=${owner.orgId}&organization_id=${owner.orgId}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.data.entries).toEqual([]);
  });

  it("filters by another organization's user without reaching their calls", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    await seedCall(owner, "owner_tool", owner.userId);

    const res = await attacker.request.get(`${CALLS}?userId=${owner.userId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.entries).toEqual([]);
  });

  it("refuses the deployment-wide calls to an organization Admin", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    await seedCall(null, "list_organizations", owner.userId);

    const res = await attacker.request.get(`${CALLS}?scope=deployment`);
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain("list_organizations");
  });

  it("refuses an organization's calls to its non-Admin members", async () => {
    const { owner } = await seedTwoTenantContexts(3); // Editors
    await seedCall(owner, "owner_tool", owner.userId);

    const res = await owner.request.get(CALLS);
    expect(res.status).toBe(403);
  });
});
