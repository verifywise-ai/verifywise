/**
 * The vendor portal (/api/v1/vendor-portal) against the real tables: the acceptance list of
 * the vendor assessments plan for the portal.
 *
 * - a link without a code grants nothing and shows only the masked address;
 * - 5 wrong codes void the code; a sixth code request within the hour is refused;
 * - a vendor can save, leave, return and submit; a required answer or required evidence
 *   blocks the submit;
 * - a revoked invitation stops an open session on its next request;
 * - a portal token is refused by staff routes and a staff token by portal routes;
 * - a portal session reads and writes one assessment, whatever ids a request carries;
 * - an upload over the size limit, of a refused type or with mismatched bytes is refused;
 * - vendor files do not appear in File Manager and cannot be fetched there by id;
 * - with the extension off, portal links answer 404.
 *
 * Only the email provider is faked: the two emails are where the link token and the code
 * leave the server, so the fake is also how the test learns them.
 */
const mockSendInvitation = jest.fn();
const mockSendCode = jest.fn();
jest.mock("../../../services/vendorAssessments/email.service", () => ({
  ...jest.requireActual("../../../services/vendorAssessments/email.service"),
  sendInvitationEmail: (...args: unknown[]) => mockSendInvitation(...args),
  sendCodeEmail: (...args: unknown[]) => mockSendCode(...args),
}));

// The shared setup (../setup) replaces the audit ledger with a stand-in. This suite asserts the
// entries themselves, so it runs the real one: every append here is awaited by the request that
// makes it, so nothing writes after the tables are emptied. The module is also imported first,
// below: the setup registers its stand-in when it is loaded, and a module that is already loaded
// keeps the version it was loaded with.
//
// The in-app notifications stay the setup's stand-in (the real service publishes to Redis, which
// this suite runs without); what staff are told is read from its calls.
jest.mock("../../../utils/auditLedger.utils", () =>
  jest.requireActual("../../../utils/auditLedger.utils"),
);

jest.setTimeout(90000);

import "../../../utils/auditLedger.utils";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../../database/db";
import { cleanupDatabase } from "../helpers";
import { enableExtension } from "../jira-incidents/fixtures";
import { createTestVendor } from "../../factories";
import { createTestApp, testRequest } from "../setup";
import { sendInAppNotification } from "../../../services/inAppNotification.service";
import { generateToken } from "../../../utils/jwt.utils";
import { VENDOR_EVIDENCE_SOURCE } from "../../../utils/files/vendorEvidence";
import { hashAnswers } from "../../../services/vendorAssessments/response.service";
import { runVendorAssessmentCleanup } from "../../../services/automations/actions/vendorAssessmentCleanup";
import { buildTenantContext, seedTwoTenantContexts } from "./tenantIsolation.harness";
import type { TenantContext } from "./tenantIsolation.harness";

const STAFF = "/api/v1/vendor-assessments";
const PORTAL = "/api/v1/vendor-portal";
const KEY = "vendor-assessments";

const SCHEMA = {
  version: "1",
  sections: [{ id: "s1", title: "Company" }],
  fields: [
    {
      id: "q_name",
      type: "text",
      label: "Product name",
      order: 0,
      sectionId: "s1",
      validation: { required: true },
      evidence: "none",
      clauses: ["ISO 42001 A.11.2"],
    },
    {
      id: "q_policy",
      type: "select",
      label: "Do you have an AI policy?",
      order: 1,
      sectionId: "s1",
      validation: { required: true },
      options: [
        { value: "yes", label: "Yes" },
        {
          value: "no",
          label: "No",
          risk: {
            description: "INTERNAL-RISK-TEXT",
            impact: "High",
            actionPlan: "Ask",
            likelihood: "Likely",
            severity: "Major",
          },
        },
      ],
      evidence: "required",
      evidenceRequiredFor: ["yes"],
    },
    { id: "q_notes", type: "textarea", label: "Anything else?", order: 2, evidence: "allowed" },
  ],
};

const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

/** The notices staff were sent about a submitted round, as the notification service was asked. */
const mockNotify = sendInAppNotification as unknown as jest.Mock;
const submissionNotices = (): Array<Record<string, any>> =>
  mockNotify.mock.calls
    .filter(([, notice]) => notice?.type === "vendor_assessment_submitted")
    .map(([organizationId, notice]) => ({ organizationId, ...notice }));

const rows = <T = Record<string, any>>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<any>(sql, { replacements, type: QueryTypes.SELECT }) as Promise<T[]>;

interface Sent {
  assessmentId: number;
  vendorId: number;
  /** The token of the invitation link, as the contact receives it. */
  token: string;
}

/** A vendor, a template and an assessment sent through the staff API by `ctx`. */
async function sendAssessment(ctx: TenantContext, email = "jo.doe@acme.test"): Promise<Sent> {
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
    contact_email: email,
    due_date: "2099-01-15",
  });
  expect(created.status).toBe(201);
  const assessmentId: number = created.body.data.id;
  mockSendInvitation.mockClear();
  expect((await ctx.request.post(`${STAFF}/${assessmentId}/send`)).status).toBe(200);
  const token = mockSendInvitation.mock.calls[0][0].portalUrl.split("#")[1];
  return { assessmentId, vendorId, token };
}

/** A client with no staff session at all: what a vendor contact's browser is. */
async function visitor() {
  return testRequest(await createTestApp());
}
type Visitor = Awaited<ReturnType<typeof visitor>>;

/** Asks for a code and answers the one the email carried. */
async function codeFor(web: Visitor, token: string): Promise<string> {
  mockSendCode.mockClear();
  const res = await web.post(`${PORTAL}/invitation/code`).send({ token });
  expect(res.status).toBe(200);
  return mockSendCode.mock.calls[0][0].code;
}

async function signIn(web: Visitor, token: string): Promise<string> {
  const code = await codeFor(web, token);
  const res = await web.post(`${PORTAL}/invitation/verify`).send({ token, code });
  expect(res.status).toBe(200);
  return res.body.data.session_token;
}

const bearer = (session: string) => ({ Authorization: `Bearer ${session}` });

const upload = (web: Visitor, session: string, questionId: string, name: string, content: Buffer) =>
  web
    .post(`${PORTAL}/assessment/files`)
    .set(bearer(session))
    .field("question_id", questionId)
    .attach("file", content, name);

beforeEach(() => {
  mockNotify.mockClear();
  mockSendInvitation.mockReset().mockResolvedValue(undefined);
  mockSendCode.mockReset().mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanupDatabase();
});

describe("vendor portal sign-in", () => {
  let admin: TenantContext;
  let sent: Sent;
  let web: Visitor;

  beforeEach(async () => {
    admin = await buildTenantContext(1);
    await enableExtension(admin.orgId, admin.userId, KEY);
    sent = await sendAssessment(admin);
    web = await visitor();
  });

  it("shows only the masked address for a link, and nothing without a code", async () => {
    const landing = await web.post(`${PORTAL}/invitation`).send({ token: sent.token });
    expect(landing.status).toBe(200);
    expect(landing.body.data).toEqual({ masked_email: "j***@acme.test", code_minutes: 10 });
    const text = JSON.stringify(landing.body);
    for (const secret of ["Acme", "Jo Doe", "jo.doe", "vendor_name", "organization"]) {
      expect(text).not.toContain(secret);
    }

    // The link token is not a session.
    for (const header of [{}, bearer(sent.token), { Authorization: sent.token }]) {
      expect((await web.get(`${PORTAL}/assessment`).set(header)).status).toBe(401);
    }
    expect(mockSendCode).not.toHaveBeenCalled();
    const [row] = await rows(`SELECT last_opened_at FROM vendor_assessments WHERE id = :id`, {
      id: sent.assessmentId,
    });
    expect(row.last_opened_at).not.toBeNull();
  });

  it("answers the same 404 for every link that does not work", async () => {
    const unknown = "A".repeat(43);
    const answers = [
      await web.post(`${PORTAL}/invitation`).send({ token: unknown }),
      await web.post(`${PORTAL}/invitation`).send({}),
      await web.post(`${PORTAL}/invitation/code`).send({ token: unknown }),
      await web.post(`${PORTAL}/invitation/verify`).send({ token: unknown, code: "123456" }),
    ];
    await admin.request.post(`${STAFF}/${sent.assessmentId}/invitation/revoke`);
    answers.push(await web.post(`${PORTAL}/invitation`).send({ token: sent.token }));
    answers.push(await web.post(`${PORTAL}/invitation/code`).send({ token: sent.token }));

    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(answer.body).toEqual(answers[0].body);
    }
    expect(mockSendCode).not.toHaveBeenCalled();
  });

  it("answers 404 for an expired link and for an organization with the extension off", async () => {
    await sequelize.query(
      `UPDATE vendor_assessments SET token_expires_at = now() - INTERVAL '1 minute' WHERE id = :id`,
      { replacements: { id: sent.assessmentId } },
    );
    expect((await web.post(`${PORTAL}/invitation`).send({ token: sent.token })).status).toBe(404);

    await sequelize.query(
      `UPDATE vendor_assessments SET token_expires_at = now() + INTERVAL '1 day' WHERE id = :id`,
      { replacements: { id: sent.assessmentId } },
    );
    const session = await signIn(web, sent.token);
    await sequelize.query(
      `UPDATE extension_enablements SET enabled = FALSE WHERE organization_id = :orgId`,
      { replacements: { orgId: admin.orgId } },
    );
    expect((await web.post(`${PORTAL}/invitation`).send({ token: sent.token })).status).toBe(404);
    expect((await web.post(`${PORTAL}/invitation/code`).send({ token: sent.token })).status).toBe(
      404,
    );
    expect((await web.get(`${PORTAL}/assessment`).set(bearer(session))).status).toBe(401);
  });

  it("stores the code as an HMAC and accepts it once", async () => {
    const code = await codeFor(web, sent.token);
    expect(code).toMatch(/^\d{6}$/);
    expect(mockSendCode.mock.calls[0][0].to).toBe("jo.doe@acme.test");
    const [stored] = await rows(`SELECT * FROM vendor_assessments WHERE id = :id`, {
      id: sent.assessmentId,
    });
    expect(stored.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(code);
    expect(JSON.stringify(stored)).not.toContain(sent.token);

    const first = await web.post(`${PORTAL}/invitation/verify`).send({ token: sent.token, code });
    expect(first.status).toBe(200);
    expect(first.body.data.expires_in_seconds).toBe(7200);
    const again = await web.post(`${PORTAL}/invitation/verify`).send({ token: sent.token, code });
    expect(again.status).toBe(400);
    expect(again.body.data.code).toBe("code_expired");
  });

  it("voids the code after 5 wrong attempts, the right code included", async () => {
    const code = await codeFor(web, sent.token);
    const wrong = code === "000000" ? "000001" : "000000";
    for (let attempt = 1; attempt <= 4; attempt++) {
      const res = await web
        .post(`${PORTAL}/invitation/verify`)
        .send({ token: sent.token, code: wrong });
      expect(res.status).toBe(400);
      expect(res.body.data).toMatchObject({ code: "code_wrong", remaining: 5 - attempt });
    }
    const fifth = await web
      .post(`${PORTAL}/invitation/verify`)
      .send({ token: sent.token, code: wrong });
    expect(fifth.body.data.code).toBe("code_locked");

    const late = await web.post(`${PORTAL}/invitation/verify`).send({ token: sent.token, code });
    expect(late.status).toBe(400);
    expect(late.body.data.code).toBe("code_expired");

    // A new code works, with a fresh count.
    await signIn(web, sent.token);
  });

  it("spends one try per request when wrong codes arrive together", async () => {
    await codeFor(web, sent.token);
    const guesses = [
      "111111",
      "222222",
      "333333",
      "444444",
      "555555",
      "666666",
      "777777",
      "888888",
    ];
    const results = await Promise.all(
      guesses.map((code) =>
        web.post(`${PORTAL}/invitation/verify`).send({ token: sent.token, code }),
      ),
    );
    const codes = results.map((res) => res.body.data.code);
    expect(codes.filter((code) => code === "code_wrong")).toHaveLength(4);
    expect(codes.filter((code) => code === "code_locked")).toHaveLength(1);
    expect(codes.filter((code) => code === "code_expired")).toHaveLength(3);
  });

  it("refuses an expired code", async () => {
    const code = await codeFor(web, sent.token);
    await sequelize.query(
      `UPDATE vendor_assessments SET code_expires_at = now() - INTERVAL '1 second' WHERE id = :id`,
      { replacements: { id: sent.assessmentId } },
    );
    const res = await web.post(`${PORTAL}/invitation/verify`).send({ token: sent.token, code });
    expect(res.body.data.code).toBe("code_expired");
  });

  it("sends at most 5 codes per invitation an hour", async () => {
    for (let n = 1; n <= 5; n++) await codeFor(web, sent.token);
    mockSendCode.mockClear();
    const sixth = await web.post(`${PORTAL}/invitation/code`).send({ token: sent.token });
    expect(sixth.status).toBe(429);
    expect(sixth.body.data.code).toBe("too_many_codes");
    expect(mockSendCode).not.toHaveBeenCalled();

    // The hour passes.
    await sequelize.query(
      `UPDATE vendor_assessments SET codes_sent_window_start = now() - INTERVAL '61 minutes' WHERE id = :id`,
      { replacements: { id: sent.assessmentId } },
    );
    await codeFor(web, sent.token);
    const [row] = await rows(`SELECT codes_sent_count FROM vendor_assessments WHERE id = :id`, {
      id: sent.assessmentId,
    });
    expect(row.codes_sent_count).toBe(1);
  });

  it("a resent link ends the old link, its code and its session", async () => {
    const oldCode = await codeFor(web, sent.token);
    const session = await signIn(web, sent.token);
    await codeFor(web, sent.token);

    mockSendInvitation.mockClear();
    await admin.request.post(`${STAFF}/${sent.assessmentId}/invitation/resend`);
    const newToken = mockSendInvitation.mock.calls[0][0].portalUrl.split("#")[1];
    expect(newToken).not.toBe(sent.token);

    expect((await web.get(`${PORTAL}/assessment`).set(bearer(session))).status).toBe(401);
    expect((await web.post(`${PORTAL}/invitation`).send({ token: sent.token })).status).toBe(404);
    const stale = await web
      .post(`${PORTAL}/invitation/verify`)
      .send({ token: newToken, code: oldCode });
    expect(stale.status).toBe(400);
    const fresh = await signIn(web, newToken);
    expect((await web.get(`${PORTAL}/assessment`).set(bearer(fresh))).status).toBe(200);
  });

  it("writes the vendor's steps to the audit ledger without the contact, token or code", async () => {
    await web.post(`${PORTAL}/invitation`).send({ token: sent.token });
    await web.post(`${PORTAL}/invitation`).send({ token: sent.token });
    const code = await codeFor(web, sent.token);
    await web.post(`${PORTAL}/invitation/verify`).send({ token: sent.token, code });

    const entries = await rows(
      `SELECT user_id, entity_type, entity_id, description FROM audit_ledger
        WHERE organization_id = :orgId AND entity_type = 'vendor_assessment' ORDER BY id`,
      { orgId: admin.orgId },
    );
    expect(entries.map((entry) => entry.description)).toEqual([
      expect.stringContaining("link was opened"),
      expect.stringContaining("code was sent"),
      expect.stringContaining("signed in"),
    ]);
    for (const entry of entries) {
      expect(entry.user_id).toBeNull();
      expect(entry.entity_id).toBe(sent.assessmentId);
    }
    const everything = JSON.stringify(
      await rows(`SELECT * FROM audit_ledger WHERE organization_id = :orgId`, {
        orgId: admin.orgId,
      }),
    );
    for (const secret of ["jo.doe", "Jo Doe", sent.token, `"${code}"`]) {
      expect(everything).not.toContain(secret);
    }
  });
});

describe("vendor portal session", () => {
  let admin: TenantContext;
  let sent: Sent;
  let web: Visitor;
  let session: string;

  beforeEach(async () => {
    admin = await buildTenantContext(1);
    await enableExtension(admin.orgId, admin.userId, KEY);
    sent = await sendAssessment(admin);
    web = await visitor();
    session = await signIn(web, sent.token);
  });

  const read = () => web.get(`${PORTAL}/assessment`).set(bearer(session));
  const save = (answers: unknown) =>
    web.put(`${PORTAL}/assessment/answers`).set(bearer(session)).send({ answers });
  const submit = () => web.post(`${PORTAL}/assessment/submit`).set(bearer(session));

  it("shows the questionnaire in the vendor's shape, with nothing meant for staff", async () => {
    const res = await read();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: "open",
      writable: true,
      organization_name: expect.any(String),
      vendor_name: `Acme ${admin.orgId}`,
      contact_name: "Jo Doe",
      due_date: "2099-01-15",
      round: 1,
      answers: {},
      files: [],
      shared_note: null,
    });
    expect(res.body.data.questions.fields.map((f: any) => f.id)).toEqual([
      "q_name",
      "q_policy",
      "q_notes",
    ]);
    const text = JSON.stringify(res.body);
    for (const internal of [
      "INTERNAL-RISK-TEXT",
      "clauses",
      "ISO 42001",
      "token_hash",
      "code_hash",
      "contact_ref",
      "contact_email",
      "organization_id",
      "decision_note",
      "analysis",
      "created_by",
    ]) {
      expect(text).not.toContain(internal);
    }
  });

  it("saves, lets the vendor leave and return, and marks the assessment in progress", async () => {
    const saved = await save({ q_name: { value: "Chat assistant", note: "v2" } });
    expect(saved.status).toBe(200);
    expect(saved.body.data.saved_at).toEqual(expect.any(String));
    const [row] = await rows(`SELECT status FROM vendor_assessments WHERE id = :id`, {
      id: sent.assessmentId,
    });
    expect(row.status).toBe("in_progress");

    // Another browser, another code, the same link.
    const later = await visitor();
    const second = await signIn(later, sent.token);
    const back = await later.get(`${PORTAL}/assessment`).set(bearer(second));
    expect(back.body.data.answers).toEqual({ q_name: { value: "Chat assistant", note: "v2" } });

    // Staff do not see a draft's answers.
    const staff = await admin.request.get(`${STAFF}/${sent.assessmentId}`);
    expect(JSON.stringify(staff.body)).not.toContain("Chat assistant");
  });

  it("refuses answers that do not fit their question and saves none of them", async () => {
    await save({ q_name: { value: "Kept" } });
    const bad = await save({ q_name: { value: "Changed" }, q_policy: { value: "maybe" } });
    expect(bad.status).toBe(400);
    expect(bad.body.data).toMatchObject({
      code: "answers_invalid",
      problems: [{ questionId: "q_policy", problem: "answer_invalid" }],
    });
    expect((await read()).body.data.answers).toEqual({ q_name: { value: "Kept" } });
    for (const body of [undefined, null, "text", []]) {
      expect((await save(body)).status).toBe(400);
    }
    // Unknown questions and extra keys are dropped, not stored.
    await save({ q_name: { value: "Kept", admin: true }, q_other: { value: "x" } });
    expect((await read()).body.data.answers).toEqual({ q_name: { value: "Kept" } });
  });

  it("blocks a submit until required answers and required evidence are there", async () => {
    const empty = await submit();
    expect(empty.status).toBe(400);
    expect(empty.body.data).toMatchObject({
      code: "incomplete",
      problems: [
        { questionId: "q_name", problem: "answer_required" },
        { questionId: "q_policy", problem: "answer_required" },
      ],
    });

    await save({ q_name: { value: "Chat assistant" }, q_policy: { value: "yes" } });
    const noFile = await submit();
    expect(noFile.body.data.problems).toEqual([
      { questionId: "q_policy", problem: "evidence_required" },
    ]);
    const [still] = await rows(`SELECT status FROM vendor_assessments WHERE id = :id`, {
      id: sent.assessmentId,
    });
    expect(still.status).toBe("in_progress");

    expect((await upload(web, session, "q_policy", "policy.pdf", PDF)).status).toBe(201);
    const done = await submit();
    expect(done.status).toBe(200);
    expect(done.body.data.round).toBe(1);
  });

  it("freezes the round on submit, with the hash of its answers, and tells staff", async () => {
    const answers = {
      q_name: { value: "Chat assistant" },
      q_policy: { value: "no", note: "Planned" },
    };
    await save(answers);
    const done = await submit();
    expect(done.status).toBe(200);
    expect(done.body.data.answers_hash).toBe(hashAnswers(answers));

    const [round] = await rows(
      `SELECT status, answers, answers_hash, submitted_at, submitted_by_contact_ref
         FROM vendor_assessment_responses WHERE assessment_id = :id`,
      { id: sent.assessmentId },
    );
    const [assessment] = await rows(
      `SELECT status, contact_ref, submitted_at FROM vendor_assessments WHERE id = :id`,
      {
        id: sent.assessmentId,
      },
    );
    expect(round).toMatchObject({
      status: "submitted",
      answers,
      answers_hash: hashAnswers(answers),
    });
    expect(round.submitted_by_contact_ref).toBe(assessment.contact_ref);
    expect(assessment.status).toBe("submitted");

    // Nothing can be changed afterwards.
    expect((await save({ q_name: { value: "Changed" } })).status).toBe(409);
    expect((await submit()).status).toBe(409);
    expect((await upload(web, session, "q_notes", "late.pdf", PDF)).status).toBe(409);
    const after = await read();
    expect(after.body.data).toMatchObject({ status: "submitted", writable: false, answers });

    // Staff now read the answers, and were told.
    const staff = await admin.request.get(`${STAFF}/${sent.assessmentId}`);
    expect(staff.body.data.rounds[0]).toMatchObject({ round: 1, status: "submitted", answers });
    expect(submissionNotices()).toEqual([
      expect.objectContaining({
        organizationId: admin.orgId,
        user_id: admin.userId,
        action_url: `/vendors/assessments/${sent.assessmentId}`,
      }),
    ]);
    const [entry] = await rows(
      `SELECT description FROM audit_ledger WHERE organization_id = :orgId
          AND description LIKE '%was submitted%'`,
      { orgId: admin.orgId },
    );
    expect(entry.description).toContain(hashAnswers(answers));
  });

  it("submits once when two submits race", async () => {
    await save({ q_name: { value: "Chat assistant" }, q_policy: { value: "no" } });
    const results = await Promise.all([submit(), submit()]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(submissionNotices()).toHaveLength(1);
  });

  it("stops an open session on its next request once the invitation is revoked or cancelled", async () => {
    expect((await read()).status).toBe(200);
    await admin.request.post(`${STAFF}/${sent.assessmentId}/invitation/revoke`);
    expect((await read()).status).toBe(401);
    expect((await save({ q_name: { value: "Late" } })).status).toBe(401);
    expect((await submit()).status).toBe(401);
    expect((await upload(web, session, "q_notes", "late.pdf", PDF)).status).toBe(401);

    const other = await sendAssessment(admin, "al@other.test");
    const otherSession = await signIn(web, other.token);
    await admin.request.post(`${STAFF}/${other.assessmentId}/cancel`);
    expect((await web.get(`${PORTAL}/assessment`).set(bearer(otherSession))).status).toBe(401);
  });

  it("keeps a portal token out of staff routes and a staff token out of the portal", async () => {
    // `web` has no auth bypass: this is the real authenticateJWT.
    for (const path of [
      STAFF,
      `${STAFF}/${sent.assessmentId}`,
      "/api/v1/vendor-questionnaire-templates",
      "/api/vendors",
      "/api/users/me",
      "/api/file-manager",
    ]) {
      const res = await web.get(path).set(bearer(session));
      expect([400, 401, 403]).toContain(res.status);
    }
    expect(
      (await web.post(`${STAFF}/${sent.assessmentId}/cancel`).set(bearer(session))).status,
    ).not.toBe(200);
    const [row] = await rows(`SELECT status FROM vendor_assessments WHERE id = :id`, {
      id: sent.assessmentId,
    });
    expect(row.status).toBe("sent");

    const staffToken = generateToken({
      id: admin.userId,
      email: "admin@example.test",
      roleName: "Admin",
      organizationId: admin.orgId,
      tenantId: "t",
    }) as string;
    expect((await web.get(`${PORTAL}/assessment`).set(bearer(staffToken))).status).toBe(401);
    expect(
      (await web.put(`${PORTAL}/assessment/answers`).set(bearer(staffToken)).send({ answers: {} }))
        .status,
    ).toBe(401);
    // The staff test client (auth bypass) has no portal session either.
    expect((await admin.request.get(`${PORTAL}/assessment`)).status).toBe(401);
  });
});

describe("vendor portal isolation between assessments", () => {
  it("reads and writes only the session's assessment, whatever ids a request carries", async () => {
    const { owner, attacker } = await seedTwoTenantContexts(1);
    await enableExtension(owner.orgId, owner.userId, KEY);
    await enableExtension(attacker.orgId, attacker.userId, KEY);
    const victim = await sendAssessment(owner, "victim@acme.test");
    const sibling = await sendAssessment(owner, "sibling@acme.test");
    const foreign = await sendAssessment(attacker, "mallory@evil.test");
    const web = await visitor();

    const victimSession = await signIn(web, victim.token);
    await web
      .put(`${PORTAL}/assessment/answers`)
      .set(bearer(victimSession))
      .send({ answers: { q_name: { value: "VICTIM-ANSWER" } } });
    const victimFile = await upload(web, victimSession, "q_notes", "victim.pdf", PDF);
    expect(victimFile.status).toBe(201);
    const victimFileId: number = victimFile.body.data.id;

    for (const other of [sibling, foreign]) {
      const session = await signIn(web, other.token);
      // Ids in the query and the body are not read.
      const res = await web
        .get(`${PORTAL}/assessment`)
        .query({
          assessmentId: victim.assessmentId,
          id: victim.assessmentId,
          organizationId: owner.orgId,
        })
        .set(bearer(session));
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain("VICTIM-ANSWER");
      expect(res.body.data.files).toEqual([]);

      await web
        .put(`${PORTAL}/assessment/answers`)
        .set(bearer(session))
        .send({
          assessment_id: victim.assessmentId,
          assessmentId: victim.assessmentId,
          organization_id: owner.orgId,
          answers: { q_name: { value: "ATTACKER" } },
        });
      expect(
        (await web.get(`${PORTAL}/assessment/files/${victimFileId}`).set(bearer(session))).status,
      ).toBe(404);
      expect(
        (await web.delete(`${PORTAL}/assessment/files/${victimFileId}`).set(bearer(session)))
          .status,
      ).toBe(404);
      const misfiled = await web
        .post(`${PORTAL}/assessment/files`)
        .set(bearer(session))
        .field("question_id", "q_notes")
        .field("assessment_id", String(victim.assessmentId))
        .attach("file", PDF, "mine.pdf");
      expect(misfiled.status).toBe(201);
    }

    const mine = await web.get(`${PORTAL}/assessment`).set(bearer(victimSession));
    expect(mine.body.data.answers).toEqual({ q_name: { value: "VICTIM-ANSWER" } });
    expect(mine.body.data.files.map((f: any) => f.id)).toEqual([victimFileId]);
    expect(
      (await web.get(`${PORTAL}/assessment/files/${victimFileId}`).set(bearer(victimSession)))
        .status,
    ).toBe(200);

    // A session token whose claims were edited no longer verifies.
    const [head, payload, signature] = victimSession.split(".");
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    const forged = [
      head,
      Buffer.from(
        JSON.stringify({
          ...claims,
          assessmentId: foreign.assessmentId,
          organizationId: attacker.orgId,
        }),
      ).toString("base64url"),
      signature,
    ].join(".");
    expect((await web.get(`${PORTAL}/assessment`).set(bearer(forged))).status).toBe(401);

    // Staff of the other organization cannot download the file either.
    const cross = await attacker.request.get(
      `${STAFF}/${victim.assessmentId}/files/${victimFileId}`,
    );
    expect(cross.status).toBe(404);
  });
});

describe("vendor portal evidence", () => {
  let admin: TenantContext;
  let sent: Sent;
  let web: Visitor;
  let session: string;

  beforeEach(async () => {
    admin = await buildTenantContext(1);
    await enableExtension(admin.orgId, admin.userId, KEY);
    sent = await sendAssessment(admin);
    web = await visitor();
    session = await signIn(web, sent.token);
  });

  const fileRows = () =>
    rows(
      `SELECT id, filename, type, source, uploaded_by, project_id, expiry_date FROM files WHERE organization_id = :orgId`,
      {
        orgId: admin.orgId,
      },
    );

  it("stores an upload as vendor evidence and serves it back as an attachment", async () => {
    const res = await upload(web, session, "q_policy", "AI policy (final).pdf", PDF);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      question_id: "q_policy",
      round: 1,
      filename: "AI_policy_final_.pdf",
      type: "application/pdf",
      size: PDF.length,
    });
    expect(res.body.data).not.toHaveProperty("file_id");

    const stored = await fileRows();
    expect(stored).toEqual([
      expect.objectContaining({
        source: VENDOR_EVIDENCE_SOURCE,
        uploaded_by: null,
        project_id: null,
        expiry_date: null,
        type: "application/pdf",
      }),
    ]);

    const download = await web
      .get(`${PORTAL}/assessment/files/${res.body.data.id}`)
      .set(bearer(session))
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => done(null, Buffer.concat(chunks)));
      });
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toBe(
      'attachment; filename="AI_policy_final_.pdf"',
    );
    expect(download.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(download.body, PDF)).toBe(0);
  });

  it("refuses a refused type, mismatched bytes, a question without evidence and a file over 10 MB", async () => {
    const refused: Array<[string, string, Buffer, number]> = [
      ["q_notes", "logo.svg", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), 415],
      ["q_notes", "page.html", Buffer.from("<html></html>"), 415],
      ["q_notes", "run.exe", Buffer.from([0x4d, 0x5a]), 415],
      ["q_notes", "report.pdf", PNG, 415],
      ["q_notes", "scan.png", PDF, 415],
      ["q_name", "report.pdf", PDF, 400],
      ["q_unknown", "report.pdf", PDF, 400],
      ["q_notes", "big.pdf", Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]), 413],
    ];
    for (const [questionId, name, content, status] of refused) {
      const res = await upload(web, session, questionId, name, content);
      expect([name, res.status]).toEqual([name, status]);
    }
    expect(await fileRows()).toEqual([]);
    expect(
      (
        await web
          .post(`${PORTAL}/assessment/files`)
          .set(bearer(session))
          .field("question_id", "q_notes")
      ).status,
    ).toBe(400);
  });

  it("refuses an upload that would take the assessment over 100 MB", async () => {
    expect((await upload(web, session, "q_notes", "first.pdf", PDF)).status).toBe(201);
    await sequelize.query(
      `UPDATE files SET size = :size WHERE organization_id = :orgId AND source = :source`,
      {
        replacements: {
          size: 100 * 1024 * 1024 - PDF.length + 1,
          orgId: admin.orgId,
          source: VENDOR_EVIDENCE_SOURCE,
        },
      },
    );
    const res = await upload(web, session, "q_policy", "second.pdf", PDF);
    expect(res.status).toBe(413);
    expect(res.body.data.code).toBe("assessment_too_large");
    expect(await fileRows()).toHaveLength(1);
  });

  it("lets the vendor delete a draft's file, and nothing after the submit", async () => {
    const first = await upload(web, session, "q_notes", "first.pdf", PDF);
    const second = await upload(web, session, "q_notes", "second.pdf", PDF);
    const removed = await web
      .delete(`${PORTAL}/assessment/files/${first.body.data.id}`)
      .set(bearer(session));
    expect(removed.status).toBe(200);
    expect(await fileRows()).toHaveLength(1);
    expect(
      (await web.get(`${PORTAL}/assessment/files/${first.body.data.id}`).set(bearer(session)))
        .status,
    ).toBe(404);

    await web
      .put(`${PORTAL}/assessment/answers`)
      .set(bearer(session))
      .send({ answers: { q_name: { value: "x" }, q_policy: { value: "no" } } });
    expect((await web.post(`${PORTAL}/assessment/submit`).set(bearer(session))).status).toBe(200);
    const late = await web
      .delete(`${PORTAL}/assessment/files/${second.body.data.id}`)
      .set(bearer(session));
    expect(late.status).toBe(409);
    expect(await fileRows()).toHaveLength(1);
    // The vendor can still read what they sent.
    expect(
      (await web.get(`${PORTAL}/assessment/files/${second.body.data.id}`).set(bearer(session)))
        .status,
    ).toBe(200);
  });

  it("gives staff a submitted round's file as an attachment, with a ledger entry, and a draft's never", async () => {
    const file = await upload(web, session, "q_notes", "evidence.pdf", PDF);
    const path = `${STAFF}/${sent.assessmentId}/files/${file.body.data.id}`;
    expect((await admin.request.get(path)).status).toBe(404);
    expect((await admin.request.get(`${STAFF}/${sent.assessmentId}`)).body.data.files).toEqual([]);

    await web
      .put(`${PORTAL}/assessment/answers`)
      .set(bearer(session))
      .send({ answers: { q_name: { value: "x" }, q_policy: { value: "no" } } });
    await web.post(`${PORTAL}/assessment/submit`).set(bearer(session));

    const detail = await admin.request.get(`${STAFF}/${sent.assessmentId}`);
    expect(detail.body.data.files).toEqual([
      expect.objectContaining({ id: file.body.data.id, question_id: "q_notes", round: 1 }),
    ]);
    const download = await admin.request.get(path);
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toContain("attachment");
    expect(download.headers["x-content-type-options"]).toBe("nosniff");

    const reads = await rows(
      `SELECT user_id, event_type, entity_id FROM audit_ledger
        WHERE organization_id = :orgId AND entity_type = 'vendor_assessment' AND event_type = 'Read'`,
      { orgId: admin.orgId },
    );
    expect(reads).toEqual([
      { user_id: admin.userId, event_type: "Read", entity_id: sent.assessmentId },
    ]);
    // A file id of another assessment, or one that does not exist, is a 404.
    const other = await sendAssessment(admin, "al@other.test");
    expect(
      (await admin.request.get(`${STAFF}/${other.assessmentId}/files/${file.body.data.id}`)).status,
    ).toBe(404);
    expect((await admin.request.get(`${STAFF}/${sent.assessmentId}/files/999999`)).status).toBe(
      404,
    );
  });

  it("keeps vendor files out of File Manager, its folders and search, for an Admin too", async () => {
    await upload(web, session, "q_notes", "VENDORSECRET.pdf", PDF);
    const [stored] = await fileRows();

    for (const path of [
      "/api/file-manager",
      "/api/file-manager/with-metadata",
      "/api/virtual-folders/uncategorized",
      "/api/file-manager/search?q=VENDORSECRET",
    ]) {
      const res = await admin.request.get(path);
      // The search answers with the query it was asked; what counts is what it found.
      const { query: _query, ...found } = res.body?.data ?? {};
      const body = path.includes("/search") ? found : res.body;
      expect([path, res.status, JSON.stringify(body).includes("VENDORSECRET")]).toEqual([
        path,
        200,
        false,
      ]);
    }
    for (const path of [
      `/api/file-manager/${stored.id}`,
      `/api/file-manager/${stored.id}/preview`,
      `/api/file-manager/${stored.id}/metadata`,
      `/api/file-manager/${stored.id}/versions`,
      `/api/files/${stored.id}`,
    ]) {
      const res = await admin.request.get(path);
      expect([path, res.status >= 400]).toEqual([path, true]);
    }
    expect(
      (await admin.request.delete(`/api/file-manager/${stored.id}`)).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (await admin.request.patch(`/api/file-manager/${stored.id}/metadata`).send({ tags: ["x"] }))
        .status,
    ).toBeGreaterThanOrEqual(400);
    expect(await fileRows()).toEqual([
      expect.objectContaining({ id: stored.id, filename: "VENDORSECRET.pdf" }),
    ]);
  });
});

describe("vendor assessment cleanup", () => {
  it("forgets expired codes and old link hashes, and no assessment data", async () => {
    const admin = await buildTenantContext(1);
    await enableExtension(admin.orgId, admin.userId, KEY);
    const stale = await sendAssessment(admin, "stale@acme.test");
    const live = await sendAssessment(admin, "live@acme.test");
    const web = await visitor();
    await codeFor(web, stale.token);
    await codeFor(web, live.token);
    await sequelize.query(
      `UPDATE vendor_assessments
          SET code_expires_at = now() - INTERVAL '1 minute', token_expires_at = now() - INTERVAL '8 days'
        WHERE id = :id`,
      { replacements: { id: stale.assessmentId } },
    );

    expect(await runVendorAssessmentCleanup()).toEqual({ codes: 1, tokens: 1 });
    expect(await runVendorAssessmentCleanup()).toEqual({ codes: 0, tokens: 0 });

    const after = await rows(
      `SELECT id, status, token_hash IS NULL AS no_token, code_hash IS NULL AS no_code,
              questions_snapshot IS NOT NULL AS has_questions
         FROM vendor_assessments ORDER BY id`,
    );
    expect(after).toEqual([
      {
        id: stale.assessmentId,
        status: "sent",
        no_token: true,
        no_code: true,
        has_questions: true,
      },
      {
        id: live.assessmentId,
        status: "sent",
        no_token: false,
        no_code: false,
        has_questions: true,
      },
    ]);
    const staff = await admin.request.get(`${STAFF}/${stale.assessmentId}`);
    expect(staff.body.data.invitation.state).toBe("expired");
    const rounds = await rows(`SELECT id FROM vendor_assessment_responses`);
    expect(rounds).toHaveLength(2);
  });
});
