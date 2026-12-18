/**
 * Review of a vendor assessment (/api/v1/vendor-assessments/:id/decision, /history,
 * /reassess) against the real tables: the acceptance list of the review step.
 *
 * - a Reviewer decides and cannot edit; an Editor cannot decide;
 * - a clarification reopens the portal with round 2 filled from round 1 and the reviewer's
 *   questions on it; who asked never reaches the vendor;
 * - round 1 is unchanged after round 2 is submitted, and its hash still matches;
 * - two decisions at once give one decision and one 409;
 * - approval marks the vendor reviewed, with reviewer and review date; rejection marks it
 *   as requiring follow-up;
 * - a reassessment is a draft linked to the assessment before it, and sending it fills
 *   round 1 from the earlier answers;
 * - another organization's assessment is a 404 on every route.
 *
 * Only the email provider is faked: the emails are where the link token and the code leave
 * the server, so the fake is also how the test learns them.
 */
const mockSendInvitation = jest.fn();
const mockSendCode = jest.fn();
const mockSendClarification = jest.fn();
const mockSendDecision = jest.fn();
const mockSendReminder = jest.fn();
jest.mock("../../../services/vendorAssessments/email.service", () => ({
  ...jest.requireActual("../../../services/vendorAssessments/email.service"),
  sendInvitationEmail: (...args: unknown[]) => mockSendInvitation(...args),
  sendCodeEmail: (...args: unknown[]) => mockSendCode(...args),
  sendClarificationEmail: (...args: unknown[]) => mockSendClarification(...args),
  sendDecisionEmail: (...args: unknown[]) => mockSendDecision(...args),
  sendReminderEmail: (...args: unknown[]) => mockSendReminder(...args),
}));

jest.setTimeout(90000);

import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import { cleanupDatabase } from "../helpers";
import { enableExtension } from "../jira-incidents/fixtures";
import { createTestVendor } from "../../factories";
import { createTestApp, testRequest } from "../setup";
import { hashAnswers } from "../../../services/vendorAssessments/response.service";
import { runVendorAssessmentRemindersAllOrgs } from "../../../services/automations/actions/vendorAssessmentReminders";
import { runVendorAssessmentRetentionAllOrgs } from "../../../services/automations/actions/vendorAssessmentRetention";
import { VENDOR_EVIDENCE_SOURCE } from "../../../utils/files/vendorEvidence";
import { buildTenantContext, seedTwoTenantContexts } from "./tenantIsolation.harness";
import type { TenantContext } from "./tenantIsolation.harness";

const STAFF = "/api/v1/vendor-assessments";
const PORTAL = "/api/v1/vendor-portal";
const KEY = "vendor-assessments";

const SCHEMA = {
  version: "1",
  sections: [],
  fields: [
    {
      id: "q_name",
      type: "text",
      label: "Product name",
      order: 0,
      validation: { required: true },
      evidence: "none",
    },
    { id: "q_region", type: "text", label: "Hosting region", order: 1, evidence: "none" },
  ],
};

const rows = <T = Record<string, any>>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<any>(sql, { replacements, type: QueryTypes.SELECT }) as Promise<T[]>;

const bearer = (session: string) => ({ Authorization: `Bearer ${session}` });

async function visitor() {
  return testRequest(await createTestApp());
}
type Visitor = Awaited<ReturnType<typeof visitor>>;

async function signIn(web: Visitor, token: string): Promise<string> {
  mockSendCode.mockClear();
  expect((await web.post(`${PORTAL}/invitation/code`).send({ token })).status).toBe(200);
  const code = mockSendCode.mock.calls[0][0].code;
  const res = await web.post(`${PORTAL}/invitation/verify`).send({ token, code });
  expect(res.status).toBe(200);
  return res.body.data.session_token;
}

/** Saves `answers` and submits the round the session is on. */
async function answerAndSubmit(web: Visitor, session: string, answers: Record<string, unknown>) {
  const saved = await web
    .put(`${PORTAL}/assessment/answers`)
    .set(bearer(session))
    .send({ answers });
  expect(saved.status).toBe(200);
  const submitted = await web.post(`${PORTAL}/assessment/submit`).set(bearer(session));
  expect(submitted.status).toBe(200);
  return submitted.body.data;
}

interface Submitted {
  assessmentId: number;
  vendorId: number;
  token: string;
}

/** An assessment sent by `ctx` and submitted by its contact with round 1 answered. */
async function submittedAssessment(ctx: TenantContext): Promise<Submitted> {
  const vendorId = await createTestVendor(ctx.orgId, { vendor_name: `Acme ${ctx.orgId}` });
  const [template] = await rows<{ id: number }>(
    `INSERT INTO vendor_questionnaire_templates (organization_id, name, schema)
     VALUES (:orgId, :name, CAST(:schema AS JSONB)) RETURNING id`,
    { orgId: ctx.orgId, name: `Review ${vendorId}`, schema: JSON.stringify(SCHEMA) },
  );
  const created = await ctx.request.post(STAFF).send({
    vendor_id: vendorId,
    template_id: template.id,
    contact_name: "Jo Doe",
    contact_email: "jo.doe@acme.test",
    due_date: "2099-01-15",
  });
  expect(created.status).toBe(201);
  const assessmentId: number = created.body.data.id;
  mockSendInvitation.mockClear();
  expect((await ctx.request.post(`${STAFF}/${assessmentId}/send`)).status).toBe(200);
  const token = mockSendInvitation.mock.calls[0][0].portalUrl.split("#")[1];

  const web = await visitor();
  const session = await signIn(web, token);
  await answerAndSubmit(web, session, {
    q_name: { value: "Chatbot" },
    q_region: { value: "EU" },
  });
  return { assessmentId, vendorId, token };
}

const as = async (ctx: TenantContext, role: string) =>
  testRequest(
    await createTestApp({
      bypassAuth: true,
      mockUser: { userId: ctx.userId, organizationId: ctx.orgId, role },
    }),
  );

const CLARIFY = {
  outcome: "clarify",
  clarifications: {
    message: "One point to look at again",
    questions: [{ questionId: "q_region", message: "Which country?" }],
  },
};

beforeEach(() => {
  for (const mock of [
    mockSendInvitation,
    mockSendCode,
    mockSendClarification,
    mockSendDecision,
    mockSendReminder,
  ]) {
    mock.mockReset().mockResolvedValue(undefined);
  }
});

afterEach(async () => {
  await cleanupDatabase();
});

describe("vendor assessment review", () => {
  let admin: TenantContext;
  let seeded: Submitted;
  let path: string;

  beforeEach(async () => {
    admin = await buildTenantContext(1);
    await enableExtension(admin.orgId, admin.userId, KEY);
    seeded = await submittedAssessment(admin);
    path = `${STAFF}/${seeded.assessmentId}`;
  });

  it("lets a Reviewer decide and not edit, and an Editor edit and not decide", async () => {
    const editor = await as(admin, "Editor");
    const auditor = await as(admin, "Auditor");
    const reviewer = await as(admin, "Reviewer");

    for (const request of [editor, auditor]) {
      expect((await request.post(`${path}/decision`).send({ outcome: "approve" })).status).toBe(
        403,
      );
    }
    expect((await reviewer.post(`${path}/reassess`)).status).toBe(403);
    expect((await reviewer.post(`${path}/cancel`)).status).toBe(403);
    expect(
      (await reviewer.post("/api/v1/vendor-questionnaire-templates").send({ name: "x" })).status,
    ).toBe(403);
    // Everyone reads the history.
    for (const request of [editor, auditor, reviewer]) {
      expect((await request.get(`${path}/history`)).status).toBe(200);
    }

    const decided = await reviewer.post(`${path}/decision`).send({ outcome: "approve" });
    expect(decided.status).toBe(200);
    expect(decided.body.data.status).toBe("approved");
    expect((await editor.post(`${path}/reassess`)).status).toBe(201);
  });

  it("approves: stores the decision and marks the vendor reviewed", async () => {
    const res = await admin.request.post(`${path}/decision`).send({
      outcome: "approve",
      note: "INTERNAL-NOTE",
      sharedNote: "Thank you",
      reviewDate: "2099-06-01",
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "approved",
      decided_by: admin.userId,
      decision_note: "INTERNAL-NOTE",
      shared_note: "Thank you",
      contact_notified: true,
    });

    const [vendor] = await rows(
      `SELECT review_status, reviewer, to_char(review_date, 'YYYY-MM-DD') AS review_date
         FROM vendors WHERE id = :id`,
      { id: seeded.vendorId },
    );
    expect(vendor).toEqual({
      review_status: "Reviewed",
      reviewer: admin.userId,
      review_date: "2099-06-01",
    });
    const history = await rows(
      `SELECT field_name FROM vendor_change_history WHERE vendor_id = :id`,
      { id: seeded.vendorId },
    );
    expect(history.length).toBeGreaterThanOrEqual(3);

    // The contact is told the outcome and the shared note, never the internal one.
    const email = mockSendDecision.mock.calls[0][0];
    expect(email).toMatchObject({ outcome: "approved", sharedNote: "Thank you" });
    expect(JSON.stringify(mockSendDecision.mock.calls)).not.toContain("INTERNAL-NOTE");

    // The portal shows the decision and the shared note; the internal note stays with staff.
    const web = await visitor();
    const session = await signIn(web, seeded.token);
    const shown = await web.get(`${PORTAL}/assessment`).set(bearer(session));
    expect(shown.body.data).toMatchObject({
      status: "approved",
      writable: false,
      shared_note: "Thank you",
    });
    expect(JSON.stringify(shown.body)).not.toContain("INTERNAL-NOTE");
  });

  it("rejects: needs a reason, and the vendor requires follow-up", async () => {
    expect((await admin.request.post(`${path}/decision`).send({ outcome: "reject" })).status).toBe(
      400,
    );
    const res = await admin.request
      .post(`${path}/decision`)
      .send({ outcome: "reject", note: "No audit report" });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("rejected");
    const [vendor] = await rows(`SELECT review_status FROM vendors WHERE id = :id`, {
      id: seeded.vendorId,
    });
    expect(vendor.review_status).toBe("Requires follow-up");
  });

  it("refuses a decision that is none, and one on an assessment that is not submitted", async () => {
    for (const body of [
      {},
      { outcome: "maybe" },
      { outcome: "approve", reviewDate: "2000-01-01" },
      { outcome: "clarify" },
      {
        outcome: "clarify",
        clarifications: { message: "m", questions: [{ questionId: "nope", message: "?" }] },
      },
    ]) {
      expect((await admin.request.post(`${path}/decision`).send(body)).status).toBe(400);
    }
    expect((await admin.request.post(`${path}/decision`).send({ outcome: "approve" })).status).toBe(
      200,
    );
    // Decided once: every further decision is a conflict.
    for (const body of [{ outcome: "approve" }, { outcome: "reject", note: "n" }, CLARIFY]) {
      expect((await admin.request.post(`${path}/decision`).send(body)).status).toBe(409);
    }
  });

  it("gives one decision and one 409 to two reviewers deciding at once", async () => {
    const [first, second] = await Promise.all([
      admin.request.post(`${path}/decision`).send({ outcome: "approve" }),
      admin.request.post(`${path}/decision`).send({ outcome: "reject", note: "No" }),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const [row] = await rows(`SELECT status FROM vendor_assessments WHERE id = :id`, {
      id: seeded.assessmentId,
    });
    expect(row.status).toBe(first.status === 200 ? "approved" : "rejected");
    expect(mockSendDecision).toHaveBeenCalledTimes(1);
  });

  it("clarifies: opens round 2 from round 1 under a new link, and keeps round 1 as submitted", async () => {
    const [before] = await rows(
      `SELECT answers, answers_hash FROM vendor_assessment_responses
        WHERE assessment_id = :id AND round = 1`,
      { id: seeded.assessmentId },
    );

    const res = await admin.request.post(`${path}/decision`).send(CLARIFY);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "clarification_requested",
      current_round: 2,
      contact_notified: true,
    });
    // No decision is recorded, and the vendor's review fields are untouched.
    expect(res.body.data.decided_at).toBeNull();

    // The earlier link stopped working; the email carries the new one.
    const web = await visitor();
    expect((await web.post(`${PORTAL}/invitation`).send({ token: seeded.token })).status).toBe(404);
    const email = mockSendClarification.mock.calls[0][0];
    expect(email).toMatchObject({ message: "One point to look at again", questionCount: 1 });
    const token = email.portalUrl.split("#")[1];

    const session = await signIn(web, token);
    const shown = await web.get(`${PORTAL}/assessment`).set(bearer(session));
    expect(shown.body.data).toMatchObject({
      status: "open",
      writable: true,
      round: 2,
      answers: { q_name: { value: "Chatbot" }, q_region: { value: "EU" } },
      clarifications: {
        message: "One point to look at again",
        questions: [{ questionId: "q_region", message: "Which country?" }],
      },
    });
    expect(shown.body.data.clarifications.requested_by).toBeUndefined();

    const second = await answerAndSubmit(web, session, {
      q_name: { value: "Chatbot" },
      q_region: { value: "Germany" },
    });
    expect(second.round).toBe(2);

    const [after] = await rows(
      `SELECT answers, answers_hash, status FROM vendor_assessment_responses
        WHERE assessment_id = :id AND round = 1`,
      { id: seeded.assessmentId },
    );
    expect(after).toEqual({ ...before, status: "submitted" });
    expect(hashAnswers(after.answers)).toBe(after.answers_hash);

    const history = await admin.request.get(`${path}/history`);
    expect(history.status).toBe(200);
    expect(history.body.data.rounds).toMatchObject([
      { round: 1, status: "submitted", changed_question_ids: [] },
      { round: 2, status: "submitted", changed_question_ids: ["q_region"] },
    ]);

    // Submitted again: it can be decided again.
    expect((await admin.request.post(`${path}/decision`).send({ outcome: "approve" })).status).toBe(
      200,
    );
  });

  it("keeps a clarification when its email cannot be sent, and says so", async () => {
    mockSendClarification.mockRejectedValue(new Error("provider down"));
    const res = await admin.request.post(`${path}/decision`).send(CLARIFY);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "clarification_requested",
      contact_notified: false,
    });
    // An editor sends a new link the usual way.
    expect((await admin.request.post(`${path}/invitation/resend`)).status).toBe(200);
  });

  it("reassesses a decided assessment: a linked draft, filled from the earlier answers when sent", async () => {
    expect((await admin.request.post(`${path}/reassess`)).status).toBe(409);
    await admin.request.post(`${path}/decision`).send({ outcome: "approve" });

    const created = await admin.request.post(`${path}/reassess`);
    expect(created.status).toBe(201);
    const next = created.body.data;
    expect(next).toMatchObject({
      status: "draft",
      vendor_id: seeded.vendorId,
      previous_assessment_id: seeded.assessmentId,
      contact_name: "Jo Doe",
      contact_email: "jo.doe@acme.test",
      due_date: null,
    });

    // A draft without a due date cannot be sent; with one it can.
    expect((await admin.request.post(`${STAFF}/${next.id}/send`)).status).toBe(400);
    expect(
      (await admin.request.patch(`${STAFF}/${next.id}`).send({ due_date: "2099-02-01" })).status,
    ).toBe(200);
    mockSendInvitation.mockClear();
    expect((await admin.request.post(`${STAFF}/${next.id}/send`)).status).toBe(200);
    const token = mockSendInvitation.mock.calls[0][0].portalUrl.split("#")[1];

    const web = await visitor();
    const session = await signIn(web, token);
    const shown = await web.get(`${PORTAL}/assessment`).set(bearer(session));
    expect(shown.body.data).toMatchObject({
      round: 1,
      answers: { q_name: { value: "Chatbot" }, q_region: { value: "EU" } },
    });

    const history = await admin.request.get(`${STAFF}/${next.id}/history`);
    expect(history.body.data.earlier_assessments).toMatchObject([
      { id: seeded.assessmentId, status: "approved" },
    ]);
  });
});

describe("vendor assessment review across organizations", () => {
  it("answers 404 for another organization's assessment on every review route", async () => {
    const { owner, attacker } = await seedTwoTenantContexts(1);
    await enableExtension(owner.orgId, owner.userId, KEY);
    await enableExtension(attacker.orgId, attacker.userId, KEY);
    const seeded = await submittedAssessment(owner);
    const path = `${STAFF}/${seeded.assessmentId}`;

    expect((await attacker.request.get(`${path}/history`)).status).toBe(404);
    expect(
      (await attacker.request.post(`${path}/decision`).send({ outcome: "approve" })).status,
    ).toBe(404);
    expect((await attacker.request.post(`${path}/decision`).send(CLARIFY)).status).toBe(404);
    expect((await attacker.request.post(`${path}/reassess`)).status).toBe(404);

    const [row] = await rows(
      `SELECT status, current_round FROM vendor_assessments WHERE id = :id`,
      { id: seeded.assessmentId },
    );
    expect(row).toEqual({ status: "submitted", current_round: 1 });
    expect(mockSendDecision).not.toHaveBeenCalled();
    expect(mockSendClarification).not.toHaveBeenCalled();

    // The owner's history never lists an assessment of the other organization.
    const theirs = await submittedAssessment(attacker);
    await sequelize.query(
      `UPDATE vendor_assessments SET previous_assessment_id = :previous WHERE id = :id`,
      { replacements: { previous: theirs.assessmentId, id: seeded.assessmentId } },
    );
    const history = await owner.request.get(`${path}/history`);
    expect(history.body.data.earlier_assessments).toEqual([]);
  });
});

describe("vendor assessment daily jobs", () => {
  const today = () => new Date().toISOString().slice(0, 10);

  it("reminds the contact of the due date once, and only with the extension on", async () => {
    const { owner, attacker } = await seedTwoTenantContexts(1);
    await enableExtension(owner.orgId, owner.userId, KEY);
    await enableExtension(attacker.orgId, attacker.userId, KEY);
    const mine = await submittedAssessment(owner);
    const theirs = await submittedAssessment(attacker);
    // Open again and due today in both organizations; the second then turns the extension off.
    await sequelize.query(
      `UPDATE vendor_assessments SET status = 'in_progress', due_date = :today
        WHERE id IN (:ids)`,
      { replacements: { today: today(), ids: [mine.assessmentId, theirs.assessmentId] } },
    );
    await sequelize.query(
      `UPDATE extension_enablements SET enabled = false WHERE organization_id = :orgId`,
      { replacements: { orgId: attacker.orgId } },
    );

    await runVendorAssessmentRemindersAllOrgs();
    await runVendorAssessmentRemindersAllOrgs();

    expect(mockSendReminder).toHaveBeenCalledTimes(1);
    expect(mockSendReminder.mock.calls[0][0]).toMatchObject({
      organizationId: owner.orgId,
      kind: "due_today",
      dueDate: today(),
    });
    const sent = await rows(
      `SELECT id, reminders_sent FROM vendor_assessments WHERE id IN (:ids) ORDER BY id`,
      { ids: [mine.assessmentId, theirs.assessmentId] },
    );
    expect(sent.find((row) => row.id === mine.assessmentId)?.reminders_sent).toEqual(["due_today"]);
    expect(sent.find((row) => row.id === theirs.assessmentId)?.reminders_sent).toEqual([]);
  });

  it("deletes closed assessments past the chosen period with their files, and nothing else", async () => {
    const admin = await buildTenantContext(1);
    await enableExtension(admin.orgId, admin.userId, KEY);
    const old = await submittedAssessment(admin);
    const recent = await submittedAssessment(admin);
    const open = await submittedAssessment(admin);
    for (const seeded of [old, recent]) {
      const decided = await admin.request
        .post(`${STAFF}/${seeded.assessmentId}/decision`)
        .send({ outcome: "approve" });
      expect(decided.status).toBe(200);
    }
    // An evidence file on the old one, and both "old" and "open" dated three years back.
    const [response] = await rows<{ id: number }>(
      `SELECT id FROM vendor_assessment_responses WHERE assessment_id = :id`,
      { id: old.assessmentId },
    );
    const [file] = await rows<{ id: number }>(
      `INSERT INTO files (organization_id, filename, content, type, source, uploaded_time)
       VALUES (:orgId, 'report.pdf', :content, 'application/pdf', :source, now()) RETURNING id`,
      { orgId: admin.orgId, content: Buffer.from("%PDF-1.7"), source: VENDOR_EVIDENCE_SOURCE },
    );
    await sequelize.query(
      `INSERT INTO vendor_assessment_files
         (organization_id, assessment_id, response_id, question_id, file_id, uploaded_by_contact_ref)
       SELECT organization_id, id, :responseId, 'q_name', :fileId, contact_ref
         FROM vendor_assessments WHERE id = :id`,
      { replacements: { responseId: response.id, fileId: file.id, id: old.assessmentId } },
    );
    await sequelize.query(
      `UPDATE vendor_assessments
          SET decided_at = CASE WHEN decided_at IS NULL THEN NULL ELSE now() - interval '3 years' END,
              updated_at = now() - interval '3 years'
        WHERE id IN (:ids)`,
      { replacements: { ids: [old.assessmentId, open.assessmentId] } },
    );
    const remaining = async () =>
      (
        await rows<{ id: number }>(
          `SELECT id FROM vendor_assessments WHERE organization_id = :orgId ORDER BY id`,
          { orgId: admin.orgId },
        )
      ).map((row) => row.id);

    // No period chosen: nothing is deleted.
    await runVendorAssessmentRetentionAllOrgs();
    expect(await remaining()).toHaveLength(3);

    const saved = await admin.request
      .patch(`/api/extensions/${KEY}/configuration`)
      .send({ configuration: { retention_months: "24" } });
    expect(saved.status).toBe(200);
    await runVendorAssessmentRetentionAllOrgs();

    expect(await remaining()).toEqual(
      [recent.assessmentId, open.assessmentId].sort((a, b) => a - b),
    );
    expect(await rows(`SELECT id FROM files WHERE id = :id`, { id: file.id })).toEqual([]);
    expect(
      await rows(`SELECT id FROM vendor_assessment_responses WHERE assessment_id = :id`, {
        id: old.assessmentId,
      }),
    ).toEqual([]);
    // The vendor stays, and can now be deleted like any vendor without assessments.
    expect(await rows(`SELECT id FROM vendors WHERE id = :id`, { id: old.vendorId })).toHaveLength(
      1,
    );
  });
});
