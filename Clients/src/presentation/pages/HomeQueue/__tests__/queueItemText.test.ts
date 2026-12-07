import { describe, it, expect } from "vitest";
import { queueItemText } from "../queueItemText";
import type { HomeQueueItem } from "../../../../domain/types/homeQueue.types";

// Identity translator: the English templates are the dictionary keys.
const t = (key: string) => key;
const NOW = new Date("2026-11-14T12:00:00Z");
const opts = { lang: "en", now: NOW };

const item = (overrides: Partial<HomeQueueItem>): HomeQueueItem => ({
  id: "x:1",
  source: "tasks",
  part: "automate",
  entityType: "task",
  entityId: 1,
  name: "Item",
  url: "/",
  dueDate: null,
  waitingSince: null,
  overdue: false,
  meta: {},
  ...overrides,
});

describe("queueItemText", () => {
  it("approvals: step of steps and how long it has waited", () => {
    const text = queueItemText(
      item({
        source: "approvals",
        part: "enforce",
        name: "Deploy CV screener",
        waitingSince: "2026-11-12T09:00:00Z",
        meta: { stepNumber: 2, stepCount: 3 },
      }),
      t,
      opts,
    );
    expect(text).toEqual({
      title: "Approval: Deploy CV screener",
      context: "Approval workflows · Waiting for your decision at step 2 of 3 · waiting 2 days",
      action: "Review request",
    });
  });

  it("approvals: step alone when the step count is unknown, waiting since today", () => {
    const text = queueItemText(
      item({
        source: "approvals",
        name: "Chatbot",
        waitingSince: "2026-11-14T08:00:00Z",
        meta: { stepNumber: 1, stepCount: null },
      }),
      t,
      opts,
    );
    expect(text.context).toBe(
      "Approval workflows · Waiting for your decision at step 1 · waiting since today",
    );
  });

  it("tasks: overdue item keeps the plain title (the chip carries overdue)", () => {
    const text = queueItemText(
      item({ source: "tasks", name: "Update DPIA", dueDate: "2026-11-10", overdue: true }),
      t,
      opts,
    );
    expect(text).toEqual({
      title: "Task: Update DPIA",
      context: "Tasks · Assigned to you · due Nov 10",
      action: "Open task",
    });
  });

  it("tasks: plain title when not overdue, waiting 1 day without a due date", () => {
    const text = queueItemText(
      item({ source: "tasks", name: "Write memo", waitingSince: "2026-11-13T10:00:00Z" }),
      t,
      opts,
    );
    expect(text.title).toBe("Task: Write memo");
    expect(text.context).toBe("Tasks · Assigned to you · waiting 1 day");
  });

  it("intake: second review", () => {
    const text = queueItemText(
      item({
        source: "intake",
        part: "record",
        name: "Legal team",
        waitingSince: "2026-11-11T10:00:00Z",
        meta: { kind: "second-review", formName: "AI use request", lane: "senior" },
      }),
      t,
      opts,
    );
    expect(text.title.startsWith("Second review:")).toBe(true);
    expect(text).toEqual({
      title: "Second review: Legal team",
      context: "Intake · Approved once, second review still open · AI use request · waiting 3 days",
      action: "Review submission",
    });
  });

  it("intake: first review, anonymous submitter", () => {
    const text = queueItemText(
      item({ source: "intake", name: "", meta: { kind: "review", formName: null, lane: null } }),
      t,
      opts,
    );
    expect(text.title).toBe("Intake review: Anonymous");
    expect(text.context).toBe("Intake · Waiting for a reviewer");
  });

  it("risks: not started says so and asks for a plan", () => {
    const text = queueItemText(
      item({
        source: "risks",
        part: "track",
        name: "Bias in hiring",
        dueDate: "2026-11-20",
        meta: { mitigationStatus: "Not Started", riskLevel: "High risk" },
      }),
      t,
      opts,
    );
    expect(text).toEqual({
      title: "Risk: Bias in hiring",
      context: "AI risks · You own this risk and mitigation hasn't started · due Nov 20",
      action: "Plan mitigation",
    });
  });

  it("risks: requires review, a missing status, and a passed deadline", () => {
    const risk = (mitigationStatus: string | null, overdue = true) =>
      queueItemText(
        item({
          source: "risks",
          name: "Drift",
          dueDate: "2026-11-01",
          overdue,
          meta: { mitigationStatus },
        }),
        t,
        opts,
      );
    expect(risk("Requires review")).toMatchObject({
      context: "AI risks · You own this risk and its mitigation requires review · due Nov 1",
      action: "Review mitigation",
    });
    expect(risk(null).action).toBe("Plan mitigation");
    expect(risk("In Progress")).toMatchObject({
      context: "AI risks · You own this risk and its mitigation deadline has passed · due Nov 1",
      action: "Update mitigation",
    });
    // Not overdue: the deadline is not claimed to have passed.
    expect(risk("In Progress", false).context).toBe(
      "AI risks · You own this risk · In progress · due Nov 1",
    );
  });

  it("incidents: an Open status is not repeated after the reason", () => {
    const text = queueItemText(
      item({ source: "incidents", name: "INC-5", meta: { status: "Open", severity: "Minor" } }),
      t,
      opts,
    );
    expect(text.context).toBe("Incidents · Assigned to you and still open · Minor");
  });

  it("intake: first review names the form", () => {
    const text = queueItemText(
      item({ source: "intake", name: "Legal", meta: { kind: "review", formName: "AI request" } }),
      t,
      opts,
    );
    expect(text.context).toBe('Intake · Submitted through "AI request" and waiting for a reviewer');
    expect(text.action).toBe("Review submission");
  });

  it("approvals: no step known", () => {
    const text = queueItemText(item({ source: "approvals", name: "Chatbot" }), t, opts);
    expect(text.context).toBe("Approval workflows · Waiting for your decision");
  });

  it("policy reviews: review due date", () => {
    const text = queueItemText(
      item({
        source: "policyReviews",
        part: "enforce",
        name: "Acceptable use",
        dueDate: "2026-11-25",
        meta: { status: "Published" },
      }),
      t,
      opts,
    );
    expect(text).toEqual({
      title: "Policy review: Acceptable use",
      context: "Policy manager · review due Nov 25",
      action: "Review policy",
    });
  });

  it("vendor reviews: a reviewed vendor is its next review", () => {
    const text = queueItemText(
      item({
        source: "vendorReviews",
        part: "track",
        name: "Acme AI",
        dueDate: "2026-11-21",
        meta: { reviewStatus: "Reviewed" },
      }),
      t,
      opts,
    );
    expect(text).toEqual({
      title: "Next vendor review: Acme AI",
      context: "Vendors · Yours to review · review due Nov 21",
      action: "Review vendor",
    });
  });

  it("vendor reviews: any other status is a vendor review", () => {
    const text = queueItemText(
      item({
        source: "vendorReviews",
        name: "Acme AI",
        dueDate: "2026-11-21",
        meta: { reviewStatus: "In review" },
      }),
      t,
      opts,
    );
    expect(text.title).toBe("Vendor review: Acme AI");
  });

  it("incidents: assigned and open, with severity", () => {
    const text = queueItemText(
      item({
        source: "incidents",
        name: "INC-4",
        waitingSince: "2026-11-04T12:00:00Z",
        meta: { status: "Investigated", severity: "Serious" },
      }),
      t,
      opts,
    );
    expect(text).toEqual({
      title: "Incident: INC-4",
      context:
        "Incidents · Assigned to you and still open · Serious · Investigated · waiting 10 days",
      action: "Open incident",
    });
  });

  it("MRM findings: severity and due date", () => {
    const text = queueItemText(
      item({
        source: "mrmFindings",
        part: "record",
        name: "Drift threshold missing",
        dueDate: "2026-12-01",
        meta: { stage: "open", severity: "high" },
      }),
      t,
      opts,
    );
    expect(text).toEqual({
      title: "Finding: Drift threshold missing",
      context:
        "Model risk management · You own this finding and it isn't resolved · High · due Dec 1",
      action: "Open finding",
    });
  });

  it("translates the templates through t", () => {
    const marked = (key: string) => `«${key}»`;
    const text = queueItemText(
      item({ source: "tasks", name: "Write memo", dueDate: "2026-11-10" }),
      marked,
      opts,
    );
    // The template is translated, the user's data is not.
    expect(text.title).toBe("«Task: Write memo»");
    expect(text.action).toBe("«Open task»");
    expect(text.context).toBe("«Tasks» · «Assigned to you» · «due Nov 10»");
  });
});
