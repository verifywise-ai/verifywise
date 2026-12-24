/**
 * The nightly scheduled_report run: which day a weekly or monthly report goes
 * out, and that one unusable automation does not stop the other organizations.
 */

jest.mock("bullmq", () => ({
  Worker: jest.fn().mockImplementation(() => ({ on: jest.fn() })),
  Queue: jest.fn(),
}));

jest.mock("../automationProducer", () => ({
  automationQueue: { add: jest.fn(), obliterate: jest.fn() },
  enqueueAutomationAction: jest.fn(),
  enqueueRiskLinkRecompute: jest.fn(),
  enqueueVendorRiskLinkRecompute: jest.fn(),
  FAILED_JOB_RETENTION: { age: 7 * 24 * 60 * 60, count: 5000 },
}));

jest.mock("../../../utils/rlsScope.utils", () => ({
  inOrganizationScope: (_org: number, work: () => Promise<unknown>) => work(),
}));
jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));

jest.mock("../../../utils/organization.utils", () => ({
  getAllOrganizationsQuery: jest.fn(),
}));

jest.mock("../../reporting", () => ({ generateReport: jest.fn() }));

jest.mock("../../../utils/automation/reporting.automation.utils", () => ({
  buildReportingReplacements: jest.fn().mockResolvedValue({}),
}));

jest.mock("../../../utils/logger/fileLogger", () => ({
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
  __esModule: true,
}));

import { Worker } from "bullmq";
import { createAutomationWorker } from "../automationWorker";
import { enqueueAutomationAction } from "../automationProducer";
import { sequelize } from "../../../database/db";
import { getAllOrganizationsQuery } from "../../../utils/organization.utils";
import { buildReportingReplacements } from "../../../utils/automation/reporting.automation.utils";
import logger from "../../../utils/logger/fileLogger";

const mockEnqueue = enqueueAutomationAction as jest.Mock;
const mockQuery = sequelize.query as unknown as jest.Mock;

const USABLE = { projectId: "5", reportType: ["x"] };

/** One scheduled_report automation per organization; project 5 exists, no other does. */
function seed(...paramsPerOrg: Record<string, unknown>[]) {
  (getAllOrganizationsQuery as jest.Mock).mockResolvedValue(
    paramsPerOrg.map((_, i) => ({ id: i + 1, name: `Org ${i + 1}` })),
  );
  mockQuery.mockImplementation(async (sql: string, options: any) => {
    const { organizationId, projectId } = options.replacements;
    if (sql.includes("FROM automation_triggers")) {
      const automation_params = paramsPerOrg[organizationId - 1];
      return [[{ id: 41, automation_id: 40, automation_params, user_id: 3 }], 1];
    }
    if (sql.includes("FROM projects AS p")) {
      if (Number.isNaN(projectId)) throw new Error('column "nan" does not exist');
      return [
        projectId === 5 ? [{ framework_id: 1, project_framework_id: 2, owner: null }] : [],
        1,
      ];
    }
    // The send path: answering "no such action" ends it before any report is built.
    if (sql.includes("SELECT EXISTS")) return [[{ exists: false }], 1];
    return [[], 0];
  });
}

async function run(name = "send_report_notification", data: unknown = {}) {
  createAutomationWorker();
  const calls = (Worker as unknown as jest.Mock).mock.calls;
  await calls[calls.length - 1][1]({ name, data });
}

const sentFor = () =>
  mockQuery.mock.calls
    .filter(([sql]) => sql.includes("SELECT EXISTS"))
    .map(([, options]) => options.replacements.organizationId);

// Local-time constructor: the worker reads getDate() and getDay().
const at = (year: number, month: number, day: number) =>
  jest.useFakeTimers({ now: new Date(year, month - 1, day, 12) });

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.mockReset();
  jest.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
});

describe("send_report_notification: the day a report goes out", () => {
  it.each([
    ["day 15, on the 15th", 15, [2027, 3, 15], true],
    ["day 15, on the 14th", 15, [2027, 3, 14], false],
    ["day 30, on Feb 28", 30, [2027, 2, 28], true],
    ["day 30, on Feb 29 of a leap year", 30, [2028, 2, 29], true],
    ["day 30, on Feb 28 of a leap year", 30, [2028, 2, 28], false],
    ["day 30, on Apr 30", 30, [2027, 4, 30], true],
    ["day 30, on Mar 28", 30, [2027, 3, 28], false],
    ["day 3, on Mar 10", 3, [2027, 3, 10], false],
    ['day "15" (string), on the 15th', "15", [2027, 3, 15], true],
    ["no day, on the 1st", undefined, [2027, 3, 1], true],
    ["no day, on the 2nd", undefined, [2027, 3, 2], false],
  ])("monthly, %s", async (_label, dayOfMonth, [y, m, d], sends) => {
    at(y, m, d);
    seed({ ...USABLE, frequency: "monthly", dayOfMonth });

    await run();

    expect(sentFor()).toEqual(sends ? [1] : []);
  });

  // 2027-03-15 is a Monday.
  it.each([
    ['day "1" (string), on Monday', "1", 15, true],
    ["day 1, on Tuesday", 1, 16, false],
    ["day 0, on Sunday", 0, 14, true],
    ["no day, on Monday", undefined, 15, true],
  ])("weekly, %s", async (_label, dayOfWeek, day, sends) => {
    at(2027, 3, day);
    seed({ ...USABLE, frequency: "weekly", dayOfWeek });

    await run();

    expect(sentFor()).toEqual(sends ? [1] : []);
  });
});

describe("send_report_notification: an automation with nothing to report on", () => {
  it.each([
    ["empty params", {}],
    ["no report type", { projectId: "5" }],
    ["no project", { projectId: "", reportType: ["x"] }],
    ["a deleted project", { projectId: "99", reportType: ["x"] }],
  ])("skips %s with a warning and sends the next organization's report", async (_l, params) => {
    seed(params, USABLE);

    await run();

    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("40"));
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue.mock.calls[0][1].organizationId).toBe(2);
  });
});

describe("send_report_notification: the report's data", () => {
  it("carries the organization's name", async () => {
    seed(USABLE);

    await run();

    expect(mockEnqueue.mock.calls[0][1].organization_name).toBe("Org 1");
  });

  // One that throws would end the nightly run for the organizations after it.
  it("does not fail on an email action saved without params", async () => {
    mockQuery.mockResolvedValue([[{ exists: true }]]);

    await run("send_report_notification_daily", {
      automation: { id: "42", params: null, automation_params: { reportType: [] } },
      organizationId: 1,
      projectDetails: {},
    });

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });

  it("words a report with no saved frequency as daily", async () => {
    mockQuery.mockResolvedValue([[{ exists: true }]]);

    await run("send_report_notification_daily", {
      automation: {
        id: "42",
        params: {},
        automation_params: { projectId: "5", reportType: [] },
      },
      organizationId: 1,
      projectDetails: {},
    });

    expect(buildReportingReplacements).toHaveBeenCalledWith(
      expect.objectContaining({ frequency: "daily" }),
    );
  });
});
