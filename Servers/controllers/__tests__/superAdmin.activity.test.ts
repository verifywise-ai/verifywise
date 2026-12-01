import { describe, it, expect, jest, beforeEach, afterAll } from "@jest/globals";
import { generateKeyPairSync } from "crypto";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../vwmailer.ctrl", () => ({ invite: jest.fn() }));
jest.mock("../../utils/organization.utils", () => ({ createOrganizationQuery: jest.fn() }));
jest.mock("../../domain.layer/models/organization/organization.model", () => ({
  OrganizationModel: { createNewOrganization: jest.fn(async (name: string) => ({ name })) },
}));
jest.mock("../../utils/monitoringConfig.utils", () => ({
  getMonitoringConfig: jest.fn(),
  upsertMonitoringConfig: jest.fn(async (input: any) => input),
}));
jest.mock("../../utils/superAdmin.utils", () => ({
  countSuperAdmins: jest.fn(async () => 2),
  grantSuperAdmin: jest.fn(),
  isUserSuperAdmin: jest.fn(),
  listAllUsersQuery: jest.fn(),
  organizationExists: jest.fn(async () => true),
  listOrganizationUsersQuery: jest.fn(),
  listOrganizationsQuery: jest.fn(),
  listSuperAdmins: jest.fn(),
  revokeSuperAdmin: jest.fn(),
}));
jest.mock("../../utils/organizationMember.utils", () => ({
  getUserOrganizationsQuery: jest.fn(async () => [{ organization_id: 1 }]),
}));
jest.mock("../../services/superAdmin.service", () => ({
  createOrganizationWithUser: jest.fn(async () => ({
    organizationId: 30,
    invitationExpiresAt: new Date(),
    existingAccount: false,
  })),
  createUserInOrganization: jest.fn(async () => ({ id: 41 })),
  deleteOrganization: jest.fn(async () => ({ usersRemoved: 0 })),
  removeUserById: jest.fn(async () => ({ deleted: true, userId: 9 })),
  removeUserFromOrganization: jest.fn(async () => ({ removed: true })),
  updateOrganization: jest.fn(async () => ({ id: 2 })),
  updateUserDetails: jest.fn(async () => ({ id: 9 })),
}));
jest.mock("../../services/superAdminActivity.service", () => {
  const actual = jest.requireActual<typeof import("../../services/superAdminActivity.service")>(
    "../../services/superAdminActivity.service",
  );
  return { ...actual, recordSuperAdminActivity: jest.fn(async () => undefined) };
});

import {
  createOrg,
  createOrgWithUser,
  createUserInOrg,
  deleteOrg,
  generateMonitoringToken,
  grantSuperAdmin,
  inviteUserToOrg,
  removeOrgUser,
  removeUser,
  revokeSuperAdmin,
  updateMonitoring,
  updateOrg,
  updateUser,
} from "../superAdmin.ctrl";
import { sequelize } from "../../database/db";
import { createOrganizationQuery } from "../../utils/organization.utils";
import { getMonitoringConfig } from "../../utils/monitoringConfig.utils";
import { isUserSuperAdmin } from "../../utils/superAdmin.utils";
import * as service from "../../services/superAdmin.service";
import { invite } from "../vwmailer.ctrl";
import { recordSuperAdminActivity } from "../../services/superAdminActivity.service";

const record = recordSuperAdminActivity as jest.MockedFunction<typeof recordSuperAdminActivity>;
const mockQuery = sequelize.query as unknown as jest.Mock<any>;
const transaction = { commit: jest.fn(), rollback: jest.fn() };

const createRes = (): any => {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};
const request = (extra: Record<string, unknown> = {}): any => ({
  userId: 7,
  authMethod: "session",
  params: {},
  body: {},
  t: (k: string) => k,
  ...extra,
});
const CONSOLE = { userId: 7, channel: "console" };

const ORIGINAL_KEY = process.env.OBSERVABILITY_PRIVATE_KEY;
afterAll(() => {
  process.env.OBSERVABILITY_PRIVATE_KEY = ORIGINAL_KEY;
});

describe("superAdmin.ctrl records console-only actions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (sequelize.transaction as jest.Mock<any>).mockResolvedValue(transaction);
  });

  it("create organization: in its transaction, before the commit", async () => {
    (createOrganizationQuery as jest.Mock<any>).mockResolvedValue({ id: 30, name: "Acme" });
    const res = createRes();
    await createOrg(request({ body: { name: "Acme" } }), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(record).toHaveBeenCalledWith(
      CONSOLE,
      {
        action: "organization.create",
        target: { type: "organization", id: 30, label: "Acme" },
        organization: { id: 30, name: "Acme" },
      },
      transaction,
    );
    expect(record.mock.invocationCallOrder[0]).toBeLessThan(
      transaction.commit.mock.invocationCallOrder[0],
    );
  });

  it("a request with an API token is recorded as the api_token channel", async () => {
    (createOrganizationQuery as jest.Mock<any>).mockResolvedValue({ id: 31, name: "Globex" });
    await createOrg(request({ authMethod: "api_token", body: { name: "Globex" } }), createRes());
    expect(record.mock.calls[0][0]).toEqual({ userId: 7, channel: "api_token" });
  });

  it("update monitoring: what changed, without endpoint credentials or the token", async () => {
    (getMonitoringConfig as jest.Mock<any>).mockResolvedValue({
      enabled: false,
      otlp_endpoint: null,
      deployment_name: "prod",
      auth_header: "Authorization: Bearer secret-token",
    });
    const res = createRes();
    await updateMonitoring(
      request({
        body: {
          enabled: true,
          otlp_endpoint: "https://user:pa55@otel.example.com:4318",
          deployment_name: "prod",
        },
      }),
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    const entry = record.mock.calls[0][1];
    expect(entry).toEqual({
      action: "monitoring.update",
      target: { type: "monitoring", label: "prod" },
      details: {
        changes: {
          enabled: { from: false, to: true },
          otlp_endpoint: { from: null, to: "https://otel.example.com:4318/" },
        },
      },
    });
    expect(JSON.stringify(entry)).not.toMatch(/pa55|secret-token|Bearer/);
  });

  it("update monitoring: the endpoint is logged without its query string or fragment", async () => {
    (getMonitoringConfig as jest.Mock<any>).mockResolvedValue({
      enabled: true,
      otlp_endpoint: "https://otel.example.com/v1?token=old-secret#frag-secret",
      deployment_name: "prod",
      auth_header: null,
    });
    await updateMonitoring(
      request({
        body: {
          enabled: true,
          otlp_endpoint: "https://u:p@otel.example.com:4318/v1/metrics?api_key=new-secret#k=v",
          deployment_name: "prod",
        },
      }),
      createRes(),
    );

    const entry = record.mock.calls[0][1];
    expect(entry.details).toEqual({
      changes: {
        otlp_endpoint: {
          from: "https://otel.example.com/v1",
          to: "https://otel.example.com:4318/v1/metrics",
        },
      },
    });
    expect(JSON.stringify(entry)).not.toMatch(/secret|api_key|frag|k=v|u:p/);
  });

  it("update monitoring: a save that changed nothing records nothing", async () => {
    (getMonitoringConfig as jest.Mock<any>).mockResolvedValue({
      enabled: false,
      otlp_endpoint: null,
      deployment_name: null,
      auth_header: null,
    });
    await updateMonitoring(request({ body: { enabled: false } }), createRes());
    expect(record).not.toHaveBeenCalled();
  });

  it("generate monitoring token: recorded, the token never", async () => {
    const { privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    process.env.OBSERVABILITY_PRIVATE_KEY = privateKey;
    (getMonitoringConfig as jest.Mock<any>).mockResolvedValue({
      enabled: true,
      otlp_endpoint: "https://otel.example.com",
      deployment_name: "prod",
      auth_header: null,
    });
    const res = createRes();
    await generateMonitoringToken(request(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    const entry = record.mock.calls[0][1];
    expect(entry).toEqual({
      action: "monitoring.token_generate",
      target: { type: "monitoring", label: "prod" },
      details: { replaced_existing: false },
    });
    expect(JSON.stringify(record.mock.calls[0])).not.toMatch(/eyJ|Bearer/);
  });

  it("grant super admin: with the user's name", async () => {
    mockQuery.mockResolvedValue([{ id: 9, name: "Jane", surname: "Doe", email: "jane@acme.com" }]);
    (isUserSuperAdmin as jest.Mock<any>).mockResolvedValue(false);
    const res = createRes();
    await grantSuperAdmin(request({ body: { user_id: 9 } }), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(record).toHaveBeenCalledWith(CONSOLE, {
      action: "super_admin.grant",
      target: { type: "user", id: 9, label: "Jane Doe <jane@acme.com>" },
    });
  });

  it("revoke super admin: with the user's name", async () => {
    mockQuery.mockResolvedValue([{ name: "Jane", surname: "Doe", email: "jane@acme.com" }]);
    (isUserSuperAdmin as jest.Mock<any>).mockResolvedValue(true);
    const res = createRes();
    await revokeSuperAdmin(request({ params: { user_id: "9" } }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(record).toHaveBeenCalledWith(CONSOLE, {
      action: "super_admin.revoke",
      target: { type: "user", id: 9, label: "Jane Doe <jane@acme.com>" },
    });
  });

  it("a refused action records nothing", async () => {
    (isUserSuperAdmin as jest.Mock<any>).mockResolvedValue(false);
    await revokeSuperAdmin(request({ params: { user_id: "9" } }), createRes());
    await createOrg(request({ body: {} }), createRes());
    expect(record).not.toHaveBeenCalled();
  });
});

describe("superAdmin.ctrl passes the console actor to the shared services", () => {
  beforeEach(() => jest.clearAllMocks());

  it("every service-backed action carries the actor", async () => {
    await createOrgWithUser(
      request({
        body: {
          orgName: "Acme",
          mode: "direct",
          user: { email: "a@x.com", name: "A", surname: "B", roleId: 1, password: "Pw!12345" },
        },
      }),
      createRes(),
    );
    expect((service.createOrganizationWithUser as jest.Mock).mock.calls[0][0]).toMatchObject({
      activity: CONSOLE,
    });

    await deleteOrg(request({ params: { id: "2" } }), createRes());
    expect(service.deleteOrganization).toHaveBeenCalledWith(2, CONSOLE);

    await updateOrg(request({ params: { id: "2" }, body: { name: "N" } }), createRes());
    expect((service.updateOrganization as jest.Mock).mock.calls[0][3]).toEqual(CONSOLE);

    await createUserInOrg(
      request({
        params: { id: "2" },
        body: { email: "c@x.com", name: "C", surname: "D", roleId: 3, password: "Pw!12345" },
      }),
      createRes(),
    );
    expect((service.createUserInOrganization as jest.Mock).mock.calls[0][0]).toMatchObject({
      activity: CONSOLE,
    });

    await updateUser(request({ params: { id: "9" }, body: { name: "J" } }), createRes());
    expect((service.updateUserDetails as jest.Mock).mock.calls[0][3]).toEqual(CONSOLE);

    await removeOrgUser(request({ params: { id: "2", userId: "9" } }), createRes());
    expect((service.removeUserFromOrganization as jest.Mock).mock.calls[0][3]).toEqual(CONSOLE);

    await removeUser(request({ params: { id: "9" } }), createRes());
    expect((service.removeUserById as jest.Mock).mock.calls[0][2]).toEqual(CONSOLE);

    await inviteUserToOrg(
      request({ params: { id: "2" }, body: { email: "e@x.com", name: "E", roleId: 3 } }),
      createRes(),
    );
    expect((invite as jest.Mock).mock.calls[0][3]).toEqual({
      organizationId: 2,
      activity: CONSOLE,
    });
  });
});
