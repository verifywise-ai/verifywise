/**
 * The initial email of a monitoring cycle is sent once. The hourly check used
 * to send it on every run of the cycle's start day because nothing recorded
 * it; it is now recorded in initial_notification_sent_at.
 */
jest.mock("../../../database/db", () => ({ sequelize: {} }));
jest.mock("../../../utils/organization.utils", () => ({ getAllOrganizationsQuery: jest.fn() }));

// Passthrough for the per-org RLS scope wrapper used by processPMMHourlyCheck
// (the db mock above has no sequelize.transaction, so the real helper cannot run).
jest.mock("../../../utils/rlsScope.utils", () => ({
  inOrganizationScope: (_org: number, work: () => Promise<unknown>) => work(),
}));
jest.mock("../../../utils/postMarketMonitoring.utils", () => ({
  getActiveConfigsForNotificationHourQuery: jest.fn(),
  getPendingCyclesForProcessingQuery: jest.fn(),
  createPMMCycleQuery: jest.fn(),
  getLatestCycleNumberQuery: jest.fn(),
  markCycleReminderSentQuery: jest.fn(),
  markCycleInitialNotificationSentQuery: jest.fn(),
  markCycleEscalationSentQuery: jest.fn(),
  getAssignedStakeholderQuery: jest.fn(),
  getActiveCycleByConfigIdQuery: jest.fn(),
}));
jest.mock("../../automations/automationProducer", () => ({ enqueueAutomationAction: jest.fn() }));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

import { getAllOrganizationsQuery } from "../../../utils/organization.utils";
import {
  getActiveConfigsForNotificationHourQuery,
  getPendingCyclesForProcessingQuery,
  markCycleInitialNotificationSentQuery,
} from "../../../utils/postMarketMonitoring.utils";
import { enqueueAutomationAction } from "../../automations/automationProducer";
import { processPMMHourlyCheck } from "../pmmScheduler";

const mockOrgs = getAllOrganizationsQuery as jest.Mock;
const mockConfigs = getActiveConfigsForNotificationHourQuery as jest.Mock;
const mockPending = getPendingCyclesForProcessingQuery as jest.Mock;
const mockMarkInitial = markCycleInitialNotificationSentQuery as jest.Mock;
const mockEnqueue = enqueueAutomationAction as jest.Mock;

const DAY = 24 * 60 * 60 * 1000;

const openCycle = (overrides: Record<string, unknown> = {}) => ({
  id: 11,
  config_id: 4,
  project_id: 12,
  cycle_number: 1,
  status: "pending",
  started_at: new Date(),
  due_at: new Date(Date.now() + 30 * DAY),
  reminder_days: 3,
  escalation_days: 7,
  stakeholder_name: "Sam",
  stakeholder_email: "sam@example.com",
  project_title: "Credit scoring",
  ...overrides,
});

const initialEmails = () => mockEnqueue.mock.calls.filter(([, job]) => job.type === "initial");

describe("PMM initial email", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOrgs.mockResolvedValue([{ id: 3, name: "Acme" }]);
    mockConfigs.mockResolvedValue([]);
    mockEnqueue.mockResolvedValue(undefined);
  });

  it("sends the initial email for a new cycle and records it", async () => {
    mockPending.mockResolvedValue([openCycle()]);

    await processPMMHourlyCheck();

    expect(initialEmails()).toHaveLength(1);
    expect(initialEmails()[0][1]).toMatchObject({ organizationId: 3 });
    expect(mockMarkInitial).toHaveBeenCalledWith(11, 3);
  });

  it("does not send it again on a later hourly run", async () => {
    mockPending.mockResolvedValue([openCycle({ initial_notification_sent_at: new Date() })]);

    await processPMMHourlyCheck();

    expect(initialEmails()).toHaveLength(0);
    expect(mockMarkInitial).not.toHaveBeenCalled();
  });

  it("sends once across two runs on the same day", async () => {
    const cycle: Record<string, unknown> = openCycle();
    mockPending.mockImplementation(async () => [cycle]);
    mockMarkInitial.mockImplementation(async () => {
      cycle.initial_notification_sent_at = new Date();
    });

    await processPMMHourlyCheck();
    await processPMMHourlyCheck();

    expect(initialEmails()).toHaveLength(1);
  });

  it("does not record it when the cycle has no stakeholder email", async () => {
    mockPending.mockResolvedValue([openCycle({ stakeholder_email: null })]);

    await processPMMHourlyCheck();

    expect(initialEmails()).toHaveLength(0);
    expect(mockMarkInitial).not.toHaveBeenCalled();
  });

  it("does not send it for a cycle already in progress", async () => {
    mockPending.mockResolvedValue([openCycle({ status: "in_progress" })]);

    await processPMMHourlyCheck();

    expect(initialEmails()).toHaveLength(0);
  });
});
