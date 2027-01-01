jest.mock("../../emailService", () => ({ sendAutomationEmail: jest.fn() }));

import { sendAutomationEmail } from "../../emailService";
import { PmmNotificationJob, sendPmmNotificationEmail } from "../pmmEmail";

const mockSend = sendAutomationEmail as jest.Mock;

const common = {
  stakeholder_name: "Sam",
  stakeholder_email: "sam@example.com",
  use_case_title: "Credit <b>scoring</b>",
  use_case_id: 12,
  cycle_number: 3,
  due_date: "5 January 2027",
  days_remaining: 7,
  monitoring_link: "https://app.example.com/monitoring/cycle/11",
  organization_name: "Acme",
};
const escalation = {
  ...common,
  escalation_contact_name: "Eve",
  escalation_contact_email: "eve@example.com",
  days_overdue: 4,
};
const flagged = {
  recipient_name: "Eve",
  escalation_contact_email: "eve@example.com",
  stakeholder_name: "Sam",
  use_case_title: common.use_case_title,
  cycle_number: 3,
  flagged_at: "5 January 2027",
  flagged_questions_html: "<p><strong>Any drift?</strong></p>",
  monitoring_link: common.monitoring_link,
  organization_name: "Acme",
};
const completed = {
  stakeholder_name: "Sam",
  stakeholder_email: "sam@example.com",
  use_case_title: common.use_case_title,
  cycle_number: 3,
  completed_by_name: "Sam",
  completed_at: "5 January 2027",
  flagged_count: 0,
  report_link: "https://app.example.com/monitoring/reports?projectId=12",
  organization_name: "Acme",
};

const jobs: [string, string, string, PmmNotificationJob][] = [
  [
    "initial",
    "sam@example.com",
    "Post-market monitoring due: ",
    { type: "initial", data: common, organizationId: 7 },
  ],
  [
    "reminder",
    "sam@example.com",
    "Reminder: Post-market monitoring due soon - ",
    { type: "reminder", data: common, organizationId: 7 },
  ],
  [
    "escalation",
    "eve@example.com",
    "Escalation: Post-market monitoring overdue - ",
    { type: "escalation", data: escalation, organizationId: 7 },
  ],
  [
    "completed",
    "sam@example.com",
    "Post-market monitoring completed: ",
    { type: "completed", data: completed, organizationId: 7 },
  ],
  [
    "flagged",
    "eve@example.com",
    "Concern flagged: ",
    { type: "flagged", data: flagged, organizationId: 7 },
  ],
];

describe("sendPmmNotificationEmail", () => {
  beforeEach(() => mockSend.mockReset().mockResolvedValue(undefined));

  it.each(jobs)(
    "sends the %s email as HTML, not as escaped source",
    async (_type, to, subject, job) => {
      await sendPmmNotificationEmail(job);

      expect(mockSend).toHaveBeenCalledTimes(1);
      const [recipients, sentSubject, html, , audit] = mockSend.mock.calls[0];
      expect(recipients).toEqual([to]);
      expect(sentSubject).toBe(`${subject}${common.use_case_title}`);
      expect(html).toMatch(/^\s*<!doctype html>/i);
      expect(html).not.toContain("&lt;html");
      // User text inside the template is still escaped.
      expect(html).toContain("Credit &lt;b&gt;scoring&lt;/b&gt;");
      expect(html).not.toMatch(/\{\{\w+\}\}/);
      expect(audit).toEqual({ organizationId: 7 });
    },
  );

  it("keeps the flagged questions' markup", async () => {
    await sendPmmNotificationEmail({ type: "flagged", data: flagged, organizationId: 7 });
    expect(mockSend.mock.calls[0][2]).toContain("<strong>Any drift?</strong>");
  });

  it("sends nothing without a recipient", async () => {
    await sendPmmNotificationEmail({
      type: "initial",
      data: { ...common, stakeholder_email: "" },
      organizationId: 7,
    });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("passes on a thrown send error, so the job is marked failed", async () => {
    mockSend.mockRejectedValue(new Error("SMTP timeout"));
    await expect(sendPmmNotificationEmail(jobs[0][3])).rejects.toThrow("SMTP timeout");
  });
});
