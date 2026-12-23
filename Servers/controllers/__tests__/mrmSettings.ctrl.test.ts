import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn<any>().mockResolvedValue({
      commit: jest.fn<any>(),
      rollback: jest.fn<any>(),
    }),
  },
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/i18n.utils", () => ({ translateError: jest.fn(() => "err") }));
jest.mock("../../utils/mrmSettings.utils", () => ({
  MIN_RETENTION_MONTHS: 13,
  getMrmOrgSettings: jest.fn<any>(),
  lockMrmOrgSettings: jest.fn<any>(),
  upsertMrmOrgSettings: jest.fn<any>(),
}));
jest.mock("../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: jest.fn<any>(),
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logFailure: jest.fn<any>(),
}));
// Built-in Admin holds organization.admin; "Compliance lead" is a custom role
// granted it, "Risk analyst" a custom role without it. model.edit (alert
// fields) is held by Admin and Editor.
jest.mock("../../utils/rolePermissions.utils", () => {
  const holds = (role: string, key: string) =>
    (key === "organization.admin" && (role === "Admin" || role === "Compliance lead")) ||
    (key === "model.edit" && (role === "Admin" || role === "Editor"));
  return {
    roleHasPermission: jest.fn(async (_orgId: number | null, role: string, key: string) =>
      holds(role, key),
    ),
    requestHasPermission: jest.fn(async (req: any, key: string) => holds(req.role, key)),
  };
});
jest.mock("../../utils/mrmAlerts.utils", () => ({
  getAlertExtraRecipientsQuery: jest.fn<any>().mockResolvedValue([]),
  getOrgMemberIdsQuery: jest.fn<any>(),
  replaceAlertRecipientsQuery: jest.fn<any>(),
}));

import { getMrmSettingsHandler, updateMrmSettingsHandler } from "../mrmSettings.ctrl";
import {
  getMrmOrgSettings,
  lockMrmOrgSettings,
  upsertMrmOrgSettings,
} from "../../utils/mrmSettings.utils";
import { sequelize } from "../../database/db";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { logFailure } from "../../utils/logger/logHelper";
import { getAlertExtraRecipientsQuery, getOrgMemberIdsQuery } from "../../utils/mrmAlerts.utils";

const upsert = upsertMrmOrgSettings as jest.MockedFunction<any>;
const getSettings = lockMrmOrgSettings as jest.MockedFunction<any>;
const readSettings = getMrmOrgSettings as jest.MockedFunction<any>;
const append = appendToAuditLedger as jest.MockedFunction<any>;
const failureLog = logFailure as jest.MockedFunction<any>;
const alertRecipients = getAlertExtraRecipientsQuery as jest.MockedFunction<any>;
const orgMembers = getOrgMemberIdsQuery as jest.MockedFunction<any>;

function createReq(role: string, body: Record<string, any>): any {
  return { userId: 1, organizationId: 1, role, body, t: (k: string) => k };
}
function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  return res;
}

describe("updateMrmSettingsHandler retention permission", () => {
  beforeEach(() => {
    upsert.mockReset();
    upsert.mockResolvedValue({ organization_id: 1, retention_months: 36 });
    getSettings.mockReset();
    getSettings.mockResolvedValue({ organization_id: 1, retention_months: 24 });
    append.mockReset();
    failureLog.mockReset();
  });

  it("rejects an Editor changing retention_months", async () => {
    const res = createRes();
    await updateMrmSettingsHandler(createReq("Editor", { retention_months: 36 }), res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0][0].data).toBe("Only admins can change retention periods");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("still lets an Editor change alert settings", async () => {
    const res = createRes();
    await updateMrmSettingsHandler(createReq("Editor", { alert_email_enabled: true }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(upsert).toHaveBeenCalled();
  });

  it("rejects alert changes from a role without model.edit", async () => {
    const res = createRes();
    await updateMrmSettingsHandler(
      createReq("Compliance lead", { alert_email_enabled: true }),
      res,
    );

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0][0].data).toBe(
      "Only roles that can edit models can change alert settings",
    );
    expect(upsert).not.toHaveBeenCalled();
  });

  it("lets an Admin change retention_months", async () => {
    const res = createRes();
    await updateMrmSettingsHandler(createReq("Admin", { retention_months: 36 }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(upsert).toHaveBeenCalled();
  });

  it("lets a custom role granted organization.admin change retention_months", async () => {
    const res = createRes();
    await updateMrmSettingsHandler(createReq("Compliance lead", { retention_months: 36 }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(upsert).toHaveBeenCalled();
  });

  it("rejects a custom role without organization.admin", async () => {
    const res = createRes();
    await updateMrmSettingsHandler(createReq("Risk analyst", { retention_months: 36 }), res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("refuses an elected SuperAdmin whose org role is Editor", async () => {
    // SuperAdmin is a cross-tenant grant; inside an org the org role decides.
    const res = createRes();
    await updateMrmSettingsHandler(
      { ...createReq("Editor", { retention_months: 36 }), isSuperAdmin: true },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(403);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("keeps letting a SuperAdmin change retention_months", async () => {
    const res = createRes();
    await updateMrmSettingsHandler(createReq("SuperAdmin", { retention_months: 36 }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(upsert).toHaveBeenCalled();
  });
});

describe("updateMrmSettingsHandler retention audit trail", () => {
  beforeEach(() => {
    upsert.mockReset();
    upsert.mockResolvedValue({ organization_id: 1, retention_months: 36 });
    getSettings.mockReset();
    getSettings.mockResolvedValue({ organization_id: 1, retention_months: 24 });
    append.mockReset();
    failureLog.mockReset();
  });

  it("appends a ledger entry when retention_months changes", async () => {
    const res = createRes();
    await updateMrmSettingsHandler(createReq("Admin", { retention_months: 36 }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(append).toHaveBeenCalledWith({
      organizationId: 1,
      entryType: "event_log",
      userId: 1,
      eventType: "Update",
      entityType: "data_retention",
      description: "Model risk metric retention changed from 24 to 36 months",
    });
  });

  it("appends nothing when retention_months is unchanged or absent", async () => {
    getSettings.mockResolvedValue({ organization_id: 1, retention_months: 36 });
    await updateMrmSettingsHandler(createReq("Admin", { retention_months: 36 }), createRes());
    await updateMrmSettingsHandler(createReq("Admin", { alert_email_enabled: true }), createRes());

    expect(append).not.toHaveBeenCalled();
  });

  it("reads the previous period under a lock in the update's transaction", async () => {
    const tx = { commit: jest.fn<any>(), rollback: jest.fn<any>() };
    (sequelize.transaction as jest.MockedFunction<any>).mockResolvedValueOnce(tx);
    const order: string[] = [];
    getSettings.mockImplementation(async () => {
      order.push("lock");
      return { organization_id: 1, retention_months: 24 };
    });
    upsert.mockImplementation(async () => {
      order.push("upsert");
      return { organization_id: 1, retention_months: 36 };
    });

    await updateMrmSettingsHandler(createReq("Admin", { retention_months: 36 }), createRes());

    expect(getSettings).toHaveBeenCalledWith(1, tx);
    expect(upsert).toHaveBeenCalledWith(1, expect.anything(), tx);
    expect(order).toEqual(["lock", "upsert"]);
    expect(tx.commit).toHaveBeenCalled();
  });

  it("does not lock the row when retention_months is absent", async () => {
    await updateMrmSettingsHandler(createReq("Admin", { alert_email_enabled: true }), createRes());

    expect(getSettings).not.toHaveBeenCalled();
  });

  it("logs a failed append and still succeeds", async () => {
    append.mockRejectedValue(new Error("ledger down"));
    const res = createRes();
    await updateMrmSettingsHandler(createReq("Admin", { retention_months: 36 }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(failureLog).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "Update", organizationId: 1 }),
    );
  });
});

describe("getMrmSettingsHandler", () => {
  const settings = { organization_id: 1, retention_months: 24 };

  beforeEach(() => {
    readSettings.mockClear();
    alertRecipients.mockClear();
  });

  it("returns 200 merging settings and alert recipients for organizationId 1", async () => {
    readSettings.mockResolvedValueOnce(settings);
    alertRecipients.mockResolvedValueOnce([2, 3]);
    const res = createRes();

    await getMrmSettingsHandler(createReq("Admin", {}), res);

    expect(readSettings).toHaveBeenCalledWith(1);
    expect(alertRecipients).toHaveBeenCalledWith(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: "OK",
      data: { ...settings, alert_recipients: [2, 3] },
    });
  });

  it("returns 500 when the settings query throws", async () => {
    readSettings.mockRejectedValueOnce(new Error("db down"));
    const res = createRes();

    await getMrmSettingsHandler(createReq("Admin", {}), res);

    expect(alertRecipients).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json.mock.calls[0][0].error).toBe("err");
  });

  it("returns 500 when the recipients query throws", async () => {
    readSettings.mockResolvedValueOnce(settings);
    alertRecipients.mockRejectedValueOnce(new Error("db down"));
    const res = createRes();

    await getMrmSettingsHandler(createReq("Admin", {}), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json.mock.calls[0][0].error).toBe("err");
  });
});

describe("updateMrmSettingsHandler validation", () => {
  beforeEach(() => {
    (sequelize.transaction as jest.MockedFunction<any>).mockClear();
    upsert.mockReset();
    upsert.mockResolvedValue({ organization_id: 1, retention_months: 24 });
    orgMembers.mockClear();
  });

  async function expectBadRequest(body: Record<string, any>, message: string) {
    const res = createRes();
    await updateMrmSettingsHandler(createReq("Admin", body), res);
    expect(sequelize.transaction).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].data).toBe(message);
  }

  it("returns 400 when the body has no recognized key", async () => {
    await expectBadRequest({ theme: "dark" }, "No settings provided");
  });

  it("returns 400 when retention is below 13", async () => {
    await expectBadRequest(
      { retention_months: 12 },
      "Retention must be an integer of at least 13 months",
    );
  });

  it("returns 400 when email alerts are not boolean", async () => {
    await expectBadRequest({ alert_email_enabled: "yes" }, "Email alerts must be true or false");
  });

  it("returns 400 when auto-open finding is not boolean", async () => {
    await expectBadRequest(
      { breach_auto_open_finding: 1 },
      "Auto-open finding must be true or false",
    );
  });

  it("returns 400 when alert recipients are not a list of user ids", async () => {
    await expectBadRequest(
      { alert_recipients: [2.5] },
      "Alert recipients must be a list of user ids",
    );
    expect(orgMembers).not.toHaveBeenCalled();
  });

  it("returns 400 when alert recipients are not members of the organization", async () => {
    orgMembers.mockResolvedValueOnce([2]);
    const res = createRes();

    await updateMrmSettingsHandler(createReq("Admin", { alert_recipients: [2, 3] }), res);

    expect(orgMembers).toHaveBeenCalledWith(1, [2, 3]);
    expect(sequelize.transaction).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].data).toBe(
      "Alert recipients must be users in your organization",
    );
  });

  it("returns 500 and rolls the transaction back when the write throws", async () => {
    const tx = { commit: jest.fn<any>(), rollback: jest.fn<any>() };
    (sequelize.transaction as jest.MockedFunction<any>).mockResolvedValueOnce(tx);
    upsert.mockRejectedValueOnce(new Error("write failed"));
    const res = createRes();

    await updateMrmSettingsHandler(createReq("Admin", { alert_email_enabled: true }), res);

    expect(tx.rollback).toHaveBeenCalled();
    expect(tx.commit).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json.mock.calls[0][0].error).toBe("err");
  });
});
