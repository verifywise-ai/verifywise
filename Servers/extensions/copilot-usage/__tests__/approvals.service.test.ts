const mockQuery = jest.fn();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...args: unknown[]) => mockQuery(...args),
    transaction: (work: (t: unknown) => unknown) => work({}),
  },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
  logStructuredError: jest.fn(),
}));
const mockLink = jest.fn();
jest.mock("../../../utils/aiAppProject.utils", () => ({
  linkUseCaseToAiAppQuery: (...args: unknown[]) => mockLink(...args),
  unapprovedUseCaseSql: () => "unapproved_use_case",
}));

import { ValidationException } from "../../../domain.layer/exceptions/custom.exception";
import {
  createApproval,
  deleteApproval,
  listApprovals,
  loadApprovalsForCheck,
  updateApproval,
} from "../approvals.service";
import { CopilotUsageError } from "../copilotUsage.errors";

type Values = Record<string, any>;

const G1 = "cccccccc-0000-4000-8000-000000000001";
const G2 = "cccccccc-0000-4000-8000-000000000002";
const GONE = "dddddddd-0000-4000-8000-000000000001";
const VIEWER = { userId: 9, role: "Admin" };
const INPUT = {
  purpose_id: 5,
  project_id: 3,
  group_ids: null,
  starts_on: "2027-01-10",
  ends_on: "2027-01-20",
};
const ROW: Values = {
  id: 7,
  ...INPUT,
  linked: true,
  unapproved: null,
  rule: "needs_approval",
  uc_id: "UC-3",
  title: "Hiring",
};

let row: Values | null;
let appId: number | null;
let rule: string;
let total: number;
let member: boolean;

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers().setSystemTime(new Date("2027-01-15T23:30:00Z"));
  row = { ...ROW };
  appId = 2;
  rule = "needs_approval";
  total = 1;
  member = true;
  mockLink.mockResolvedValue(true);
  mockQuery.mockImplementation(async (sql: string, options: { replacements: Values }) => {
    const { id } = options.replacements;
    if (/^\s*INSERT INTO copilot_usage_approvals/.test(sql)) return [[{ id: 7 }], 1];
    if (/^\s*DELETE/.test(sql)) return [row ? [row] : [], 1];
    if (/^\s*(INSERT|UPDATE)/.test(sql)) return [[], 1];
    if (/count\(\*\)/.test(sql)) return [{ total }];
    if (/AS linked/.test(sql)) return row ? [row] : [];
    if (/AS ai_app_id/.test(sql)) return [{ ai_app_id: appId, ai_app_name: "Copilot" }];
    if (/SELECT rule/.test(sql)) return [{ rule }];
    if (/FROM copilot_usage_teams/.test(sql)) return [{ group_id: G1 }, { group_id: G2 }];
    if (/FROM organization_members/.test(sql)) return member ? [{ user_id: 9 }] : [];
    return [{ id }];
  });
});
afterEach(() => jest.useRealTimers());

async function failure(promise: Promise<unknown>): Promise<CopilotUsageError> {
  const error = await promise.then(
    () => undefined,
    (e) => e,
  );
  expect(error).toBeInstanceOf(CopilotUsageError);
  return error;
}
const written = (): Values | undefined =>
  mockQuery.mock.calls.find(([sql]) =>
    /^\s*(INSERT INTO|UPDATE) copilot_usage_approvals/.test(sql),
  )?.[1].replacements;

const INVALID: Array<[unknown, string]> = [
  [{ starts_on: "2027-02-30" }, "invalid_approval"],
  [{ starts_on: "2027-13-01" }, "invalid_approval"],
  [{ starts_on: "0000-01-01" }, "invalid_approval"],
  [{ starts_on: "2027-01-01T00:00:00Z" }, "invalid_approval"],
  [{ starts_on: "2027-1-1" }, "invalid_approval"],
  [{ starts_on: null }, "invalid_approval"],
  [{ ends_on: "2027-02-29" }, "invalid_approval"],
  [{ ends_on: "" }, "invalid_approval"],
  [{ group_ids: [] }, "invalid_approval"],
  [{ group_ids: "all" }, "invalid_approval"],
  [{ group_ids: ["nope"] }, "invalid_approval"],
  [{ group_ids: [null] }, "invalid_approval"],
  [{ purpose_id: "5" }, "invalid_approval"],
  [{ purpose_id: null }, "invalid_approval"],
  [{ project_id: "3" }, "invalid_use_case"],
  [{ project_id: 2 ** 31 }, "invalid_use_case"],
  [{ created_by: 4 }, "invalid_approval"],
];

describe("validation", () => {
  it.each(INVALID)("refuses %j with 400 %s and touches nothing", async (bad, code) => {
    const input = { ...INPUT, ...(bad as object) };
    expect(await failure(createApproval(1, VIEWER, input))).toMatchObject({ status: 400, code });
    expect(await failure(updateApproval(1, VIEWER, 7, bad))).toMatchObject({ status: 400, code });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each([null, undefined, [], "approval", {}])("refuses %j as a whole", async (input) => {
    expect((await failure(createApproval(1, VIEWER, input))).code).toBe("invalid_approval");
    expect((await failure(updateApproval(1, VIEWER, 7, input))).code).toBe("invalid_approval");
  });

  it.each(["purpose_id", "project_id", "group_ids", "starts_on"] as const)(
    "needs %s for a new approval",
    async (name) => {
      const { [name]: _left, ...input } = INPUT;
      expect((await failure(createApproval(1, VIEWER, input))).code).toBe("invalid_approval");
      expect(mockQuery).not.toHaveBeenCalled();
    },
  );

  it("refuses an end before the start, also against the stored date", async () => {
    for (const work of [
      createApproval(1, VIEWER, { ...INPUT, ends_on: "2027-01-09" }),
      updateApproval(1, VIEWER, 7, { ends_on: "2027-01-09" }),
      updateApproval(1, VIEWER, 7, { starts_on: "2027-01-21" }),
    ]) {
      expect((await failure(work)).code).toBe("invalid_approval");
    }
    expect(written()).toBeUndefined();
    await updateApproval(1, VIEWER, 7, { ends_on: "2027-01-10" });
    expect(written()).toMatchObject({ ends_on: "2027-01-10" });
  });

  it("accepts null for every team and for no end", async () => {
    const { ends_on: _none, ...input } = INPUT;
    await createApproval(1, VIEWER, input);
    expect(written()).toMatchObject({ group_ids: null, ends_on: null, createdBy: 9 });
  });

  it("normalizes group ids and drops repeated ones", async () => {
    const sent = [` {${G1.toUpperCase()}} `, G2, G1];
    await createApproval(1, VIEWER, { ...INPUT, group_ids: sent });
    expect(written()?.group_ids).toBe(`{${G1},${G2}}`);
  });

  it("refuses a group that is not a team, unless the approval has it already", async () => {
    const input = { ...INPUT, group_ids: [G1, GONE] };
    expect((await failure(createApproval(1, VIEWER, input))).code).toBe("invalid_approval");
    expect((await failure(updateApproval(1, VIEWER, 7, input))).code).toBe("invalid_approval");
    expect(written()).toBeUndefined();
    row = { ...ROW, group_ids: [GONE] };
    await updateApproval(1, VIEWER, 7, { group_ids: [G1, GONE] });
    expect(written()?.group_ids).toBe(`{${G1},${GONE}}`);
  });

  it.each([0, -1, 1.5, NaN, 2 ** 31])("is 404 for the id %p without asking", async (id) => {
    for (const work of [updateApproval(1, VIEWER, id, INPUT), deleteApproval(1, id)]) {
      expect(await failure(work)).toMatchObject({ status: 404, code: "approval_not_found" });
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe("state", () => {
  // What is wrong, most serious first: each row keeps everything that the later ones have.
  const rejected = { unapproved: "rejected" };
  it.each([
    ["no_effect", { rule: "prohibited", linked: false, ...rejected, starts_on: "2028-01-01" }],
    ["not_linked", { linked: false, ...rejected, starts_on: "2028-01-01" }],
    ["use_case_rejected", { ...rejected, starts_on: "2028-01-01", ends_on: null }],
    ["use_case_pending", { unapproved: "pending", ends_on: "2027-01-11" }],
    ["upcoming", { starts_on: "2027-01-16" }],
    ["ended", { ends_on: "2027-01-14" }],
    ["active", { starts_on: "2027-01-15", ends_on: "2027-01-15" }],
    ["active", { ends_on: null }],
  ])("is %s for %j", async (state, values) => {
    row = { ...ROW, ...values };
    expect((await listApprovals(1, VIEWER))[0].state).toBe(state);
  });

  it("comes with the rest of the approval and nothing else", async () => {
    expect(await listApprovals(1, VIEWER)).toEqual([
      {
        id: 7,
        purpose_id: 5,
        use_case: { id: 3, uc_id: "UC-3", title: "Hiring" },
        group_ids: null,
        starts_on: "2027-01-10",
        ends_on: "2027-01-20",
        state: "active",
      },
    ]);
  });
});

describe("loadApprovalsForCheck", () => {
  it.each([
    [{}, true],
    [{ linked: false }, false],
    [{ unapproved: "pending" }, false],
    [{ unapproved: "rejected" }, false],
  ])("with %j answers usable %p from one query", async (values, usable) => {
    row = { ...ROW, ...values };
    expect(await loadApprovalsForCheck(1)).toEqual([
      {
        id: 7,
        purposeId: 5,
        groupIds: null,
        startsOn: "2027-01-10",
        endsOn: "2027-01-20",
        usable,
      },
    ]);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});

describe("saving", () => {
  it("locks the member first, and refuses a person who is not one any more", async () => {
    for (const work of [
      () => createApproval(1, VIEWER, INPUT),
      () => updateApproval(1, VIEWER, 7, { ends_on: null }),
    ]) {
      mockQuery.mockClear();
      await work();
      expect(mockQuery.mock.calls[0][0]).toMatch(/FROM organization_members[\s\S]*FOR KEY SHARE/);
      expect(mockQuery.mock.calls[0][1].replacements).toEqual({ orgId: 1, userId: 9 });
    }
    member = false;
    for (const work of [
      () => createApproval(1, VIEWER, INPUT),
      () => updateApproval(1, VIEWER, 7, { ends_on: null }),
    ]) {
      mockQuery.mockClear();
      expect(await failure(work())).toMatchObject({ status: 403, code: "not_a_member" });
      expect(mockQuery).toHaveBeenCalledTimes(1);
    }
  });

  it("answers the values before a change and those of a deleted approval", async () => {
    const values = {
      id: 7,
      purpose_id: 5,
      use_case: { id: 3 },
      group_ids: null,
      starts_on: "2027-01-10",
      ends_on: "2027-01-20",
    };
    expect(await updateApproval(1, VIEWER, 7, { ends_on: "2027-01-20" })).toEqual({
      before: values,
      after: { ...values, use_case: { id: 3, uc_id: "UC-3", title: "Hiring" }, state: "active" },
    });
    expect(await deleteApproval(1, 7)).toEqual(values);
  });

  it("needs a Copilot app", async () => {
    appId = null;
    expect(await failure(createApproval(1, VIEWER, INPUT))).toMatchObject({
      status: 409,
      code: "no_ai_app",
    });
    expect(mockLink).not.toHaveBeenCalled();
  });

  it("gives its own refusal when the use case cannot be linked", async () => {
    mockLink.mockRejectedValue(new ValidationException("Not approved"));
    expect(await failure(createApproval(1, VIEWER, INPUT))).toMatchObject({
      status: 409,
      code: "use_case_not_approved",
    });
    mockLink.mockResolvedValue(false);
    expect((await failure(createApproval(1, VIEWER, INPUT))).code).toBe("invalid_use_case");
    mockLink.mockRejectedValue(new Error("connection lost"));
    await expect(createApproval(1, VIEWER, INPUT)).rejects.toThrow("connection lost");
    expect(written()).toBeUndefined();
  });

  it("refuses a prohibited purpose, but keeps an approval that has it", async () => {
    rule = "prohibited";
    row = { ...ROW, rule };
    expect(await failure(createApproval(1, VIEWER, INPUT))).toMatchObject({
      status: 409,
      code: "purpose_prohibited",
    });
    expect((await failure(updateApproval(1, VIEWER, 7, { purpose_id: 6 }))).code).toBe(
      "purpose_prohibited",
    );
    const after = await updateApproval(1, VIEWER, 7, { purpose_id: 5, ends_on: null });
    expect(after.after.state).toBe("no_effect");
  });

  it("has a limit", async () => {
    total = 200;
    await createApproval(1, VIEWER, INPUT);
    total = 201;
    expect(await failure(createApproval(1, VIEWER, INPUT))).toMatchObject({
      status: 400,
      code: "too_many_approvals",
    });
  });

  it("links on a change only a use case that is new or not linked", async () => {
    await updateApproval(1, VIEWER, 7, { project_id: 3, ends_on: null });
    expect(mockLink).not.toHaveBeenCalled();
    await updateApproval(1, VIEWER, 7, { project_id: 4 });
    expect(mockLink).toHaveBeenLastCalledWith(2, 4, VIEWER, 1, expect.anything());
    row = { ...ROW, linked: false };
    await updateApproval(1, VIEWER, 7, { ends_on: null });
    expect(mockLink).toHaveBeenLastCalledWith(2, 3, VIEWER, 1, expect.anything());
  });
});
