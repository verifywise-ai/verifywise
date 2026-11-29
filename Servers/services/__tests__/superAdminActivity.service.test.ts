import { describe, it, expect, jest, beforeEach } from "@jest/globals";

const savepoint = { id: "savepoint" };
jest.mock("../../database/db", () => ({
  sequelize: {
    // Managed nested transaction: run the callback with the savepoint.
    transaction: jest.fn(async (_options: unknown, run: (t: unknown) => Promise<unknown>) =>
      run(savepoint),
    ),
  },
}));
jest.mock("../../utils/superAdminActivity.utils", () => ({
  insertSuperAdminActivityQuery: jest.fn(async () => undefined),
  getActivityActorSnapshotQuery: jest.fn(async () => ({
    email: "root@acme.com",
    name: "Root User",
  })),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  logStructured: jest.fn(),
  logStructuredError: jest.fn(),
}));
jest.mock("../../utils/roleMap", () => ({
  getRoleNameById: jest.fn(async (id: number) => (id === 1 ? "Admin" : undefined)),
}));

import {
  activityActorFromRequest,
  activityRoleName,
  recordSuperAdminActivity,
  sanitizeActivityDetails,
  snapshotActivityActor,
  userLabel,
} from "../superAdminActivity.service";
import {
  getActivityActorSnapshotQuery,
  insertSuperAdminActivityQuery,
} from "../../utils/superAdminActivity.utils";
import { logStructured, logStructuredError } from "../../utils/logger/fileLogger";
import { getRoleNameById } from "../../utils/roleMap";
import { sequelize } from "../../database/db";

const insert = insertSuperAdminActivityQuery as jest.MockedFunction<
  typeof insertSuperAdminActivityQuery
>;
const actor = { userId: 7, channel: "console" as const };

describe("recordSuperAdminActivity", () => {
  beforeEach(() => jest.clearAllMocks());

  it("writes one row with the actor, target, organization, details and channel", async () => {
    await recordSuperAdminActivity(
      { userId: 7, channel: "mcp" },
      {
        action: "organization.delete",
        target: { type: "organization", id: 3, label: "Acme" },
        organization: { id: 3, name: "Acme" },
        details: { users_removed: 2 },
      },
    );

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0]).toEqual({
      actorUserId: 7,
      actorEmail: null,
      actorName: null,
      action: "organization.delete",
      targetType: "organization",
      targetId: 3,
      targetLabel: "Acme",
      organizationId: 3,
      organizationName: "Acme",
      details: { users_removed: 2 },
      channel: "mcp",
    });
    expect(insert.mock.calls[0][1]).toBeUndefined();
  });

  it("leaves the organization name for the query to look up when only the id is known", async () => {
    await recordSuperAdminActivity(actor, {
      action: "user.invite",
      target: { type: "user", label: "Jane" },
      organization: { id: 4 },
    });
    expect(insert.mock.calls[0][0]).toMatchObject({ organizationId: 4, organizationName: null });
  });

  it("writes inside the caller's transaction in a savepoint and logs after commit", async () => {
    let afterCommit: (() => void) | undefined;
    const transaction: any = { afterCommit: jest.fn((fn: () => void) => (afterCommit = fn)) };

    await recordSuperAdminActivity(
      actor,
      { action: "user.delete", target: { type: "user", id: 9 } },
      transaction,
    );

    expect(sequelize.transaction).toHaveBeenCalledWith({ transaction }, expect.any(Function));
    expect(insert.mock.calls[0][1]).toBe(savepoint);
    // Nothing is logged until the change commits.
    expect(logStructured).not.toHaveBeenCalled();
    afterCommit!();
    expect(logStructured).toHaveBeenCalledWith(
      "successful",
      "super admin activity: user.delete by user:7 via console on user:9",
      "recordSuperAdminActivity",
      "superAdminActivity.service.ts",
    );
  });

  it("emits one structured line per action, with ids only", async () => {
    await recordSuperAdminActivity(actor, {
      action: "user.update",
      target: { type: "user", id: 5, label: "Jane Doe <jane@acme.com>" },
      organization: { id: 2, name: "Acme" },
    });
    expect(logStructured).toHaveBeenCalledTimes(1);
    const line = (logStructured as jest.Mock).mock.calls[0][1] as string;
    expect(line).toBe(
      "super admin activity: user.update by user:7 via console on user:5 organization:2",
    );
    expect(line).not.toContain("jane@acme.com");
  });

  it("never throws when the insert fails: logs the error instead", async () => {
    insert.mockRejectedValueOnce(new Error("relation does not exist"));
    await expect(
      recordSuperAdminActivity(actor, {
        action: "monitoring.update",
        target: { type: "monitoring" },
      }),
    ).resolves.toBeUndefined();
    expect(logStructuredError).toHaveBeenCalledWith(
      "Failed to record super admin activity monitoring.update by user:7",
      expect.any(Error),
      "recordSuperAdminActivity",
      "superAdminActivity.service.ts",
    );
    expect(logStructured).not.toHaveBeenCalled();
  });

  it("never throws when the savepoint fails inside a transaction", async () => {
    (sequelize.transaction as jest.Mock<any>).mockRejectedValueOnce(new Error("savepoint failed"));
    const transaction: any = { afterCommit: jest.fn() };
    await expect(
      recordSuperAdminActivity(
        actor,
        { action: "user.create", target: { type: "user", id: 1 } },
        transaction,
      ),
    ).resolves.toBeUndefined();
    expect(transaction.afterCommit).not.toHaveBeenCalled();
    expect(logStructuredError).toHaveBeenCalled();
  });

  it("drops secrets from details before writing", async () => {
    await recordSuperAdminActivity(actor, {
      action: "user.create",
      target: { type: "user", id: 1 },
      details: {
        role: "Admin",
        password: "hunter2",
        nested: { auth_header: "Bearer abc", token: "t", apiKey: "k", keep: 1 },
        list: [{ password_hash: "h", name: "x" }],
      },
    });
    const written = insert.mock.calls[0][0].details;
    expect(written).toEqual({ role: "Admin", nested: { keep: 1 }, list: [{ name: "x" }] });
    expect(JSON.stringify(written)).not.toMatch(/hunter2|Bearer|password/);
  });

  it("writes the actor's email and name when the actor carries them, cut to 255", async () => {
    await recordSuperAdminActivity(
      { ...actor, email: "root@acme.com", name: "R".repeat(400) },
      { action: "user.delete", target: { type: "user", id: 7 } },
    );
    const row = insert.mock.calls[0][0];
    expect(row.actorEmail).toBe("root@acme.com");
    expect(row.actorName).toHaveLength(255);
  });

  it("cuts labels to the column widths rather than losing the entry", async () => {
    await recordSuperAdminActivity(actor, {
      action: "organization.create",
      target: { type: "organization", id: 1, label: "x".repeat(600) },
      organization: { id: 1, name: "y".repeat(300) },
    });
    const row = insert.mock.calls[0][0];
    expect(row.targetLabel).toHaveLength(512);
    expect(row.organizationName).toHaveLength(255);
  });
});

describe("snapshotActivityActor", () => {
  beforeEach(() => jest.clearAllMocks());

  it("reads the actor's email and name in a savepoint of the caller's transaction", async () => {
    const transaction: any = { id: "t" };
    expect(await snapshotActivityActor(actor, transaction)).toEqual({
      ...actor,
      email: "root@acme.com",
      name: "Root User",
    });
    expect(sequelize.transaction).toHaveBeenCalledWith({ transaction }, expect.any(Function));
    expect(getActivityActorSnapshotQuery).toHaveBeenCalledWith(7, savepoint);
  });

  it("returns the actor as is when the user is missing or the read fails", async () => {
    (getActivityActorSnapshotQuery as jest.Mock<any>).mockResolvedValueOnce(null);
    expect(await snapshotActivityActor(actor)).toEqual(actor);
    (getActivityActorSnapshotQuery as jest.Mock<any>).mockRejectedValueOnce(new Error("db down"));
    expect(await snapshotActivityActor(actor)).toEqual(actor);
    expect(logStructuredError).toHaveBeenCalledTimes(1);
  });
});

describe("helpers", () => {
  it("sanitizeActivityDetails keeps plain values", () => {
    expect(sanitizeActivityDetails({ a: 1, b: "x", c: null, d: [1, 2] })).toEqual({
      a: 1,
      b: "x",
      c: null,
      d: [1, 2],
    });
  });

  it("sanitizeActivityDetails drops secret words, not words that only contain them", () => {
    expect(
      sanitizeActivityDetails({
        author: "Jane",
        hashtag: "#ai",
        passenger_count: 2,
        authorization: "Bearer x",
        Authorization: "Bearer y",
        authToken: "a",
        access_token: "b",
        client_secret: "c",
        "x-api-key": "d",
        API_KEY: "e",
        password: "f",
        privateKey: "g",
        session_cookie: "h",
        credentials: "i",
      }),
    ).toEqual({ author: "Jane", hashtag: "#ai", passenger_count: 2 });
  });

  it("userLabel joins the name and the email", () => {
    expect(userLabel({ name: "Jane", surname: "Doe", email: "jane@acme.com" })).toBe(
      "Jane Doe <jane@acme.com>",
    );
    expect(userLabel({ name: "Jane", surname: "" })).toBe("Jane");
    expect(userLabel({ email: "jane@acme.com" })).toBe("jane@acme.com");
    expect(userLabel({})).toBeNull();
  });

  it("activityActorFromRequest tells an API token from the console", () => {
    expect(activityActorFromRequest({ userId: 3, authMethod: "api_token" } as any)).toEqual({
      userId: 3,
      channel: "api_token",
    });
    expect(activityActorFromRequest({ userId: 3, authMethod: "session" } as any)).toEqual({
      userId: 3,
      channel: "console",
    });
  });

  it("activityRoleName returns null instead of throwing", async () => {
    expect(await activityRoleName(1)).toBe("Admin");
    expect(await activityRoleName(99)).toBeNull();
    (getRoleNameById as jest.Mock<any>).mockRejectedValueOnce(new Error("db down"));
    expect(await activityRoleName(1)).toBeNull();
  });
});
