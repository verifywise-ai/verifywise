import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../utils/risk.utils");
jest.mock("../../../utils/riskVisibility.utils", () => ({
  ...(jest.requireActual("../../../utils/riskVisibility.utils") as object),
  riskViewerForUserQuery: jest.fn(),
}));
jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));
jest.mock("../../../utils/changeHistory.base.utils", () => ({
  ...(jest.requireActual("../../../utils/changeHistory.base.utils") as object),
  recordEntityCreation: jest.fn(),
}));
jest.mock("../../../utils/auditLedger.utils", () => ({ appendToAuditLedger: jest.fn() }));

import * as visibility from "../../../utils/riskVisibility.utils";
import { sequelize } from "../../../database/db";
import { recordEntityCreation } from "../../../utils/changeHistory.base.utils";
import { appendToAuditLedger } from "../../../utils/auditLedger.utils";
import "../../functions/riskFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

const mockQuery = sequelize.query as unknown as jest.Mock<any>;
const mockTransaction = sequelize.transaction as unknown as jest.Mock<any>;
const mockViewer = visibility.riskViewerForUserQuery as jest.Mock<any>;
const mockAppend = appendToAuditLedger as unknown as jest.Mock<any>;
const TX = { id: "tx", afterCommit: jest.fn<(hook: () => void) => void>() };

type QueryCall = [string, { replacements: Record<string, unknown>; transaction: unknown }];
const callWith = (text: string) =>
  mockQuery.mock.calls.find(([sql]) => String(sql).includes(text)) as QueryCall | undefined;
/** The read that picks and locks the risks the update may write. */
const lockCall = () => callWith("FOR UPDATE")!;
const updateCall = () => callWith("UPDATE risks SET")!;
const historyCalls = () =>
  mockQuery.mock.calls.filter(([sql]) =>
    String(sql).includes("INSERT INTO project_risk_change_history"),
  ) as QueryCall[];

/** The locking read and the UPDATE both answer with rows for these ids. */
const returning = (ids: number[]) => {
  mockTransaction.mockImplementation(async (work: any) => work(TX));
  mockQuery.mockImplementation(async (sql: any) => {
    if (String(sql).startsWith("UPDATE risks")) {
      return ids.map((id) => ({ id, risk_owner: 3, mitigation_status: "Completed" }));
    }
    if (String(sql).includes("FOR UPDATE")) {
      return ids.map((id) => ({ id, risk_owner: 1, mitigation_status: "Not Started" }));
    }
    if (String(sql).includes("INSERT INTO")) return [[], 0];
    return [];
  });
};

describe.each([
  ["agent_assign_risk_owner", { risk_id: 7, owner_user_id: 3 }],
  ["agent_change_risk_status", { risk_id: 7, status: "Completed" }],
  ["agent_bulk_update_risk_status", { risk_ids: [7], status: "Completed" }],
])("%s", (toolName, params) => {
  const execute = writeToolExecutors.get(toolName)!;

  beforeEach(() => {
    jest.clearAllMocks();
    returning([7]);
  });

  it("leaves risks the acting user cannot see alone, as missing ones", async () => {
    mockViewer.mockResolvedValue({ userId: 9, role: "Editor" });
    await execute({ ...params, _userId: 9 }, 4);

    expect(mockViewer).toHaveBeenCalledWith(9, 4);
    const [sql, { replacements }] = lockCall();
    expect(sql).toContain("organization_id = :organizationId");
    expect(sql).toContain("prv.risk_id = risks.id");
    expect(sql).toContain("risks.risk_owner = :visibilityUserId");
    expect(replacements).toMatchObject({ organizationId: 4, visibilityUserId: 9 });
  });

  it("runs as the requester after an approval, not as the approver", async () => {
    mockViewer.mockResolvedValue({ userId: 5, role: "Editor" });
    await execute({ ...params, _userId: 9, _requesterId: 5 }, 4);

    expect(mockViewer).toHaveBeenCalledWith(5, 4);
    expect(lockCall()[1].replacements).toMatchObject({ visibilityUserId: 5 });
  });

  it("updates only the risks it locked and records the requester", async () => {
    mockViewer.mockResolvedValue({ userId: 5, role: "Editor" });
    // More ids asked for than the locking read returns.
    const asked = "risk_ids" in params ? { ...params, risk_ids: [7, 8] } : params;
    await execute({ ...asked, _userId: 9, _requesterId: 5 }, 4);

    const [updateSql, updateOptions] = updateCall();
    expect(updateSql).toContain(
      "WHERE id = ANY(ARRAY[:lockedIds]::int[]) AND organization_id = :organizationId RETURNING id",
    );
    expect(updateOptions.replacements).toMatchObject({ lockedIds: [7], organizationId: 4 });
    expect([lockCall()[1].transaction, updateOptions.transaction]).toEqual([TX, TX]);

    expect(historyCalls()).toHaveLength(1);
    const [, historyOptions] = historyCalls()[0];
    expect(historyOptions.transaction).toBe(TX);
    expect(historyOptions.replacements).toMatchObject({
      organization_id_0: 4,
      project_risk_id_0: 7,
      action_0: "updated",
      changed_by_user_id_0: 5,
      ...(toolName === "agent_assign_risk_owner"
        ? { field_name_0: "Risk owner" }
        : { old_value_0: "Not Started", new_value_0: "Completed" }),
    });
  });

  it("does not narrow the risks for an Admin", async () => {
    mockViewer.mockResolvedValue({ userId: 9, role: "Admin" });
    await execute({ ...params, _userId: 9 }, 4);

    const [sql, { replacements }] = lockCall();
    expect(sql).not.toContain("visibilityUserId");
    expect(replacements.organizationId).toBe(4);
  });

  it("fails closed when the gateway sent no user: only unlinked risks match", async () => {
    await execute({ ...params }, 4);

    expect(mockViewer).not.toHaveBeenCalled();
    const [sql, { replacements }] = lockCall();
    expect(sql).toContain("prv.risk_id = risks.id");
    expect(replacements).toMatchObject({ visibilityUserId: 0 });
  });
});

describe.each([
  ["agent_assign_risk_owner", { risk_id: 7, owner_user_id: 3 }],
  ["agent_change_risk_status", { risk_id: 7, status: "Completed" }],
])("%s when nothing was written", (toolName, params) => {
  const execute = writeToolExecutors.get(toolName)!;

  beforeEach(() => {
    jest.clearAllMocks();
    mockViewer.mockResolvedValue({ userId: 9, role: "Editor" });
  });

  it("reports the risk as not found, hidden or missing alike", async () => {
    returning([]);
    await expect(execute({ ...params, _userId: 9 }, 4)).rejects.toThrow("Risk not found");
    expect(updateCall()).toBeUndefined();
  });
});

describe("agent_bulk_update_risk_status results", () => {
  const execute = writeToolExecutors.get("agent_bulk_update_risk_status")!;

  beforeEach(() => {
    jest.clearAllMocks();
    mockViewer.mockResolvedValue({ userId: 9, role: "Editor" });
  });

  it("reports only the ids it updated and names the rest as not found", async () => {
    returning([7]);
    const result = await execute({ risk_ids: [7, 8], status: "Completed", _userId: 9 }, 4);

    expect(result).toEqual({
      updated_ids: [7],
      not_found_ids: [8],
      mitigation_status: "Completed",
      message: "1 risk(s) updated successfully. Not found: #8",
    });
  });

  it("reports every id as not found, and updates nothing, when none matched", async () => {
    returning([]);
    const result = await execute({ risk_ids: [7, 8], status: "Completed", _userId: 9 }, 4);

    expect(result).toMatchObject({ updated_ids: [], not_found_ids: [7, 8] });
    expect(updateCall()).toBeUndefined();
  });

  it("reports every id when all were updated", async () => {
    returning([7, 8]);
    const result = (await execute({ risk_ids: [7, 8], status: "Completed", _userId: 9 }, 4)) as {
      updated_ids: number[];
      not_found_ids: number[];
      message: string;
    };

    expect(result.updated_ids).toEqual([7, 8]);
    expect(result.not_found_ids).toEqual([]);
    expect(result.message).toBe("2 risk(s) updated successfully");
  });
});

describe("agent_bulk_update_risk_status audit ledger", () => {
  it("appends one entry at a time after the commit", async () => {
    jest.clearAllMocks();
    mockViewer.mockResolvedValue({ userId: 9, role: "Editor" });
    returning([7, 8]);
    const settle: Array<() => void> = [];
    mockAppend.mockImplementation(() => new Promise<void>((resolve) => settle.push(resolve)));
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    await writeToolExecutors.get("agent_bulk_update_risk_status")!(
      { risk_ids: [7, 8], status: "Completed", _userId: 9 },
      4,
    );
    expect(mockAppend).not.toHaveBeenCalled();

    TX.afterCommit.mock.calls.forEach(([hook]) => hook());
    await flush();
    expect(mockAppend.mock.calls.map(([entry]: any) => entry.entityId)).toEqual([7]);

    settle[0]();
    await flush();
    expect(mockAppend.mock.calls.map(([entry]: any) => entry.entityId)).toEqual([7, 8]);
    settle[1]();
  });
});

describe("agent_create_risk", () => {
  it("stores Not required, a valid approval status, with no approver", async () => {
    const riskUtils = jest.requireMock("../../../utils/risk.utils") as {
      createRiskQuery: jest.Mock<any>;
    };
    const stored = { id: 1, risk_name: "R" };
    riskUtils.createRiskQuery.mockResolvedValue({ ...stored, dataValues: stored });
    const tx = { commit: jest.fn(), rollback: jest.fn() };
    mockTransaction.mockResolvedValue(tx);
    mockViewer.mockResolvedValue({ userId: 9, role: "Editor" });

    await writeToolExecutors.get("agent_create_risk")!(
      { risk_name: "R", project_id: 3, _userId: 9 },
      4,
    );

    expect(riskUtils.createRiskQuery.mock.calls[0][0]).toMatchObject({
      risk_approval: null,
      approval_status: "Not required",
    });
    expect(recordEntityCreation).toHaveBeenCalledWith("risk", 1, 9, 4, stored, tx, false);
  });
});
