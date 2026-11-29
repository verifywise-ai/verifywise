jest.mock("../../../utils/postMarketMonitoring.utils", () => ({
  getPMMEscalationContactQuery: jest.fn(),
  getPMMQuestionsByIdsQuery: jest.fn(),
}));
jest.mock("../../../utils/organization.utils", () => ({ getOrganizationByIdQuery: jest.fn() }));
jest.mock("../../../utils/user.utils", () => ({ getUserByIdQuery: jest.fn() }));
jest.mock("../../automations/automationProducer", () => ({ enqueueAutomationAction: jest.fn() }));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

import {
  getPMMEscalationContactQuery,
  getPMMQuestionsByIdsQuery,
} from "../../../utils/postMarketMonitoring.utils";
import { getOrganizationByIdQuery } from "../../../utils/organization.utils";
import { getUserByIdQuery } from "../../../utils/user.utils";
import { enqueueAutomationAction } from "../../automations/automationProducer";
import { notifyCycleCompleted, notifyFlaggedConcerns } from "../pmmNotifications";
import {
  buildFlaggedQuestionsHtml,
  findNewlyFlagged,
  formatResponseValue,
} from "../pmmNotificationContent";

const mockContact = getPMMEscalationContactQuery as jest.Mock;
const mockQuestions = getPMMQuestionsByIdsQuery as jest.Mock;
const mockOrg = getOrganizationByIdQuery as jest.Mock;
const mockUser = getUserByIdQuery as jest.Mock;
const mockEnqueue = enqueueAutomationAction as jest.Mock;

const cycle = {
  id: 11,
  config_id: 4,
  cycle_number: 3,
  status: "in_progress",
  project_id: 12,
  project_title: "Credit scoring",
  stakeholder_name: "Sam",
  stakeholder_email: "sam@example.com",
} as any;

describe("findNewlyFlagged", () => {
  it("returns only responses flagged now that were not flagged before", () => {
    const previous = [
      { question_id: 1, is_flagged: true },
      { question_id: 2, is_flagged: false },
    ];
    const incoming = [
      { question_id: 1, response_value: false, is_flagged: true },
      { question_id: 2, response_value: false, is_flagged: true },
      { question_id: 3, response_value: true, is_flagged: false },
      { question_id: 4, response_value: "x" },
    ];
    expect(findNewlyFlagged(previous, incoming).map((r) => r.question_id)).toEqual([2]);
  });

  it("counts a question once when it is sent twice", () => {
    const incoming = [
      { question_id: 5, response_value: true, is_flagged: true },
      { question_id: 5, response_value: false, is_flagged: true },
    ];
    expect(findNewlyFlagged([], incoming)).toHaveLength(1);
  });
});

describe("email content helpers", () => {
  it("formats answers as a reader sees them", () => {
    expect(formatResponseValue(true)).toBe("Yes");
    expect(formatResponseValue(false)).toBe("No");
    expect(formatResponseValue(["A", "B"])).toBe("A, B");
    expect(formatResponseValue(undefined)).toBe("No answer");
    expect(formatResponseValue("")).toBe("No answer");
    expect(formatResponseValue("Drift seen")).toBe("Drift seen");
  });

  it("escapes user-entered question text and answers", () => {
    const html = buildFlaggedQuestionsHtml([
      { question_text: "<script>x</script>", response: "a & b" },
    ]);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("a &amp; b");
  });
});

describe("notifyFlaggedConcerns", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.FRONTEND_URL = "https://vw.example.com";
    mockContact.mockResolvedValue({ id: 2, name: "Ada", surname: "Lee", email: "ada@example.com" });
    mockQuestions.mockResolvedValue([{ id: 7, question_text: "Any incidents?" }]);
    mockOrg.mockResolvedValue({ name: "Acme" });
    mockUser.mockResolvedValue({ name: "Sam", surname: "Hill" });
    mockEnqueue.mockResolvedValue(undefined);
  });

  it("queues one flagged email to the escalation contact, scoped to the organization", async () => {
    const outcome = await notifyFlaggedConcerns({
      cycle,
      flagged: [
        { question_id: 7, response_value: true, is_flagged: true, flag_reason: "<b>Drift</b>" },
      ],
      flaggedByUserId: 9,
      organizationId: 3,
    });

    expect(outcome).toBe("queued");
    expect(mockContact).toHaveBeenCalledWith(4, 3);
    expect(mockQuestions).toHaveBeenCalledWith([7], 3);
    expect(mockUser).toHaveBeenCalledWith(9, null, 3);
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    const [action, job] = mockEnqueue.mock.calls[0];
    expect(action).toBe("send_pmm_notification");
    expect(job).toMatchObject({
      type: "flagged",
      organizationId: 3,
      data: {
        recipient_name: "Ada Lee",
        escalation_contact_email: "ada@example.com",
        stakeholder_name: "Sam Hill",
        use_case_title: "Credit scoring",
        cycle_number: 3,
        organization_name: "Acme",
        monitoring_link: "https://vw.example.com/monitoring/cycle/11",
      },
    });
    expect(job.data.flagged_questions_html).toContain("Any incidents?");
    expect(job.data.flagged_questions_html).toContain("Answer: Yes");
    expect(job.data.flagged_questions_html).toContain("Concern: &lt;b&gt;Drift&lt;/b&gt;");
  });

  it("links a submitted cycle's concern to the use case's report archive", async () => {
    await notifyFlaggedConcerns({
      cycle: { ...cycle, status: "completed" },
      flagged: [{ question_id: 7, response_value: true, is_flagged: true }],
      flaggedByUserId: 9,
      organizationId: 3,
    });
    expect(mockEnqueue.mock.calls[0][1].data.monitoring_link).toBe(
      "https://vw.example.com/monitoring/reports?projectId=12",
    );
  });

  it("does nothing when nothing is newly flagged", async () => {
    expect(
      await notifyFlaggedConcerns({ cycle, flagged: [], flaggedByUserId: 9, organizationId: 3 }),
    ).toBe("nothing_new");
    expect(mockContact).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("skips the email when no escalation contact is set", async () => {
    mockContact.mockResolvedValue(null);
    const outcome = await notifyFlaggedConcerns({
      cycle,
      flagged: [{ question_id: 7, response_value: true, is_flagged: true }],
      flaggedByUserId: 9,
      organizationId: 3,
    });
    expect(outcome).toBe("no_contact");
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("never throws when queueing fails", async () => {
    mockEnqueue.mockRejectedValue(new Error("redis down"));
    await expect(
      notifyFlaggedConcerns({
        cycle,
        flagged: [{ question_id: 7, response_value: true, is_flagged: true }],
        flaggedByUserId: 9,
        organizationId: 3,
      }),
    ).resolves.toBe("failed");
  });
});

describe("notifyCycleCompleted", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.FRONTEND_URL = "https://vw.example.com";
    mockOrg.mockResolvedValue({ name: "Acme" });
    mockEnqueue.mockResolvedValue(undefined);
  });

  it("queues the completion email to the assigned stakeholder", async () => {
    await notifyCycleCompleted({
      cycle,
      completedByName: "Ada Lee",
      flaggedCount: 2,
      organizationId: 3,
    });

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue.mock.calls[0]).toEqual([
      "send_pmm_notification",
      expect.objectContaining({
        type: "completed",
        organizationId: 3,
        data: expect.objectContaining({
          stakeholder_name: "Sam",
          stakeholder_email: "sam@example.com",
          completed_by_name: "Ada Lee",
          flagged_count: 2,
          cycle_number: 3,
          report_link: "https://vw.example.com/monitoring/reports?projectId=12",
          organization_name: "Acme",
        }),
      }),
    ]);
  });

  it("skips the email when the cycle has no stakeholder email", async () => {
    await notifyCycleCompleted({
      cycle: { ...cycle, stakeholder_email: undefined },
      completedByName: "Ada Lee",
      flaggedCount: 0,
      organizationId: 3,
    });
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("never throws when queueing fails", async () => {
    mockEnqueue.mockRejectedValue(new Error("redis down"));
    await expect(
      notifyCycleCompleted({ cycle, completedByName: "A", flaggedCount: 0, organizationId: 3 }),
    ).resolves.toBeUndefined();
  });
});
