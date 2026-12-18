const mockUtils = {
  claimReminderQuery: jest.fn(),
  deleteExpiredAssessmentsQuery: jest.fn(),
  listExtensionOrganizationsQuery: jest.fn(),
  listReminderCandidatesQuery: jest.fn(),
  releaseReminderQuery: jest.fn(),
};
jest.mock("../../../utils/vendorAssessments/schedule.utils", () => mockUtils);
jest.mock("../../../utils/rlsScope.utils", () => ({
  inOrganizationQueryScope: (_organizationId: number, work: () => unknown) => work(),
}));
const mockEnabled = jest.fn();
jest.mock("../../../middleware/requireExtensionEnabled.middleware", () => ({
  isExtensionEnabledForOrganization: (...args: unknown[]) => mockEnabled(...args),
}));
const mockSendReminder = jest.fn();
class MockCapError extends Error {}
jest.mock("../../vendorAssessments/email.service", () => ({
  sendReminderEmail: (...args: unknown[]) => mockSendReminder(...args),
  VendorEmailCapError: MockCapError,
}));
const mockRecordEvent = jest.fn();
jest.mock("../../vendorAssessments/portalAudit.service", () => ({
  VENDOR_ASSESSMENT_ENTITY: "vendor_assessment",
  recordVendorEvent: (...args: unknown[]) => mockRecordEvent(...args),
}));
const mockLedger = jest.fn();
jest.mock("../../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (...args: unknown[]) => mockLedger(...args),
}));
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock("../../../utils/logger/fileLogger", () => ({ __esModule: true, default: mockLogger }));

import {
  reminderKindFor,
  runVendorAssessmentReminders,
  runVendorAssessmentRemindersAllOrgs,
} from "../actions/vendorAssessmentReminders";
import {
  retentionMonths,
  runVendorAssessmentRetention,
  runVendorAssessmentRetentionAllOrgs,
} from "../actions/vendorAssessmentRetention";

const ORG = 7;
const NOW = new Date("2026-12-18T07:10:00Z");

const candidate = (overrides: Record<string, unknown> = {}) => ({
  id: 21,
  vendor_name: "Acme",
  template_name: "Security review",
  contact_name: "Jo Doe",
  contact_email: "jo@acme.test",
  organization_name: "Globex",
  due_date: "2026-12-18",
  reminders_sent: [],
  ...overrides,
});

beforeEach(() => {
  jest.resetAllMocks();
  mockUtils.claimReminderQuery.mockResolvedValue(true);
  mockEnabled.mockResolvedValue(true);
});

describe("reminderKindFor", () => {
  it.each([
    ["2026-12-22", null],
    ["2026-12-21", "due_soon"],
    ["2026-12-19", "due_soon"],
    ["2026-12-18", "due_today"],
    ["2026-12-17", null],
    ["2026-12-12", null],
    ["2026-12-11", "overdue"],
    ["2026-12-04", "overdue"],
    ["2026-12-03", null],
  ])("a due date of %s on 18 December gives %s", (dueDate, kind) => {
    expect(reminderKindFor(dueDate, NOW)).toBe(kind);
  });

  it("goes by the UTC day at either end of it", () => {
    expect(reminderKindFor("2026-12-18", new Date("2026-12-18T00:00:00Z"))).toBe("due_today");
    expect(reminderKindFor("2026-12-18", new Date("2026-12-18T23:59:59Z"))).toBe("due_today");
    expect(reminderKindFor("2026-12-18", new Date("2026-12-19T00:00:00Z"))).toBeNull();
  });
});

describe("runVendorAssessmentReminders", () => {
  it("claims, emails and records a reminder, without the address in the ledger", async () => {
    mockUtils.listReminderCandidatesQuery.mockResolvedValue([candidate()]);
    expect(await runVendorAssessmentReminders(ORG, NOW)).toBe(1);

    expect(mockUtils.listReminderCandidatesQuery).toHaveBeenCalledWith(
      ORG,
      "2026-12-04",
      "2026-12-21",
      NOW,
    );
    expect(mockUtils.claimReminderQuery).toHaveBeenCalledWith(ORG, 21, "due_today");
    expect(mockSendReminder).toHaveBeenCalledWith(
      expect.objectContaining({ to: "jo@acme.test", kind: "due_today", dueDate: "2026-12-18" }),
    );
    const entry = JSON.stringify(mockRecordEvent.mock.calls);
    expect(entry).toContain("due today");
    expect(entry).not.toContain("jo@acme.test");
    expect(entry).not.toContain("Jo Doe");
  });

  it("sends each reminder once: not when it is marked, and not when another run claimed it", async () => {
    mockUtils.listReminderCandidatesQuery.mockResolvedValue([
      candidate({ id: 1, reminders_sent: ["due_today"] }),
      candidate({ id: 2 }),
      candidate({ id: 3, due_date: "2026-12-30" }),
    ]);
    mockUtils.claimReminderQuery.mockResolvedValue(false);
    expect(await runVendorAssessmentReminders(ORG, NOW)).toBe(0);
    expect(mockUtils.claimReminderQuery).toHaveBeenCalledTimes(1);
    expect(mockSendReminder).not.toHaveBeenCalled();
  });

  it("takes the mark back when the email fails, and goes on with the next", async () => {
    mockUtils.listReminderCandidatesQuery.mockResolvedValue([
      candidate({ id: 1 }),
      candidate({ id: 2 }),
    ]);
    mockSendReminder.mockRejectedValueOnce(new Error("provider down for jo@acme.test"));
    expect(await runVendorAssessmentReminders(ORG, NOW)).toBe(1);
    expect(mockUtils.releaseReminderQuery).toHaveBeenCalledWith(ORG, 1, "due_today");
    expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain("jo@acme.test");
  });

  it("stops for the day at the organization's email cap", async () => {
    mockUtils.listReminderCandidatesQuery.mockResolvedValue([
      candidate({ id: 1 }),
      candidate({ id: 2 }),
    ]);
    mockSendReminder.mockRejectedValue(new MockCapError());
    expect(await runVendorAssessmentReminders(ORG, NOW)).toBe(0);
    expect(mockSendReminder).toHaveBeenCalledTimes(1);
    expect(mockUtils.releaseReminderQuery).toHaveBeenCalledWith(ORG, 1, "due_today");
  });
});

describe("runVendorAssessmentRemindersAllOrgs", () => {
  it("skips organizations with the extension off and survives one that fails", async () => {
    mockUtils.listExtensionOrganizationsQuery.mockResolvedValue([
      { organization_id: 1 },
      { organization_id: 2 },
      { organization_id: 3 },
    ]);
    mockEnabled.mockImplementation(
      async (_key: string, organizationId: number) => organizationId !== 1,
    );
    mockUtils.listReminderCandidatesQuery
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce([candidate()]);

    await runVendorAssessmentRemindersAllOrgs(NOW);

    expect(mockUtils.listReminderCandidatesQuery.mock.calls.map((call) => call[0])).toEqual([2, 3]);
    expect(mockSendReminder).toHaveBeenCalledTimes(1);
  });
});

describe("retentionMonths", () => {
  it("reads an offered period and treats everything else as keep indefinitely", () => {
    expect(retentionMonths({ retention_months: "24" })).toBe(24);
    expect(retentionMonths({ retention_months: 120 })).toBe(120);
    for (const value of ["0", 0, "1", "-12", "abc", "", null, undefined, "24.5"]) {
      expect(retentionMonths({ retention_months: value })).toBeNull();
    }
    expect(retentionMonths(null)).toBeNull();
    expect(retentionMonths({})).toBeNull();
  });
});

describe("vendor assessment retention", () => {
  it("deletes in batches until one comes back short, and records each deletion by id", async () => {
    const full = Array.from({ length: 100 }, (_, index) => index + 1);
    mockUtils.deleteExpiredAssessmentsQuery
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce([500]);

    expect(await runVendorAssessmentRetention(ORG, 24, NOW)).toBe(101);

    expect(mockUtils.deleteExpiredAssessmentsQuery).toHaveBeenCalledTimes(2);
    expect(mockUtils.deleteExpiredAssessmentsQuery).toHaveBeenCalledWith(ORG, 24, NOW, 100);
    expect(mockLedger).toHaveBeenCalledTimes(101);
    expect(mockLedger.mock.calls[100][0]).toMatchObject({
      organizationId: ORG,
      eventType: "Delete",
      entityType: "vendor_assessment",
      entityId: 500,
      userId: null,
    });
  });

  it("touches only organizations that chose a period, also while the extension is off", async () => {
    mockUtils.listExtensionOrganizationsQuery.mockResolvedValue([
      { organization_id: 1, enabled: true, configuration: {} },
      { organization_id: 2, enabled: true, configuration: { retention_months: "0" } },
      { organization_id: 3, enabled: false, configuration: { retention_months: "12" } },
      { organization_id: 4, enabled: true, configuration: { retention_months: "36" } },
    ]);
    mockUtils.deleteExpiredAssessmentsQuery
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce([]);

    await runVendorAssessmentRetentionAllOrgs(NOW);

    expect(
      mockUtils.deleteExpiredAssessmentsQuery.mock.calls.map((call) => [call[0], call[1]]),
    ).toEqual([
      [3, 12],
      [4, 36],
    ]);
    expect(mockEnabled).not.toHaveBeenCalled();
  });
});
