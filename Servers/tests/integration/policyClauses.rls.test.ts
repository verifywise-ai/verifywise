/**
 * With RLS enforced, each request's queries run in one org-scoped
 * transaction, and clause writes join it in a savepoint. This runs the clause
 * routes through the real authenticateJWT (where the RLS middleware runs) and
 * checks the writes commit and a refused write leaves nothing behind.
 */

/* eslint-disable @typescript-eslint/no-var-requires */

// The flag must be set before database/db is first imported, so every runtime
// import below is a require().
process.env.RLS_ENFORCEMENT_ENABLED = "true";

import type http from "node:http";

const { createTestApp, testRequest } = require("./setup");
const { cleanupDatabase, createTestOrganization, createTestUser } = require("./helpers");
const { sequelize } = require("../../database/db");
const { isRlsEnforcementEnabled } = require("../../middleware/rls.middleware");

/** Waits for the request transaction's commit, which happens on "finish". */
async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let i = 0; i < 40 && !done(value); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    value = await read();
  }
  return value;
}

describe("policy clauses with RLS enforced", () => {
  jest.setTimeout(60_000);

  let app: http.Server;

  beforeAll(async () => {
    expect(isRlsEnforcementEnabled()).toBe(true);
    app = await createTestApp();
  });

  afterEach(async () => {
    await cleanupDatabase();
  });

  it("commits clause writes and keeps a refused one out", async () => {
    const orgId = await createTestOrganization(`RLS clauses ${Date.now()}`);
    const email = `rls-clauses-${Date.now()}@test.com`;
    await createTestUser(orgId, 1, email, "Password123!");
    const login = await testRequest(app)
      .post("/api/users/login")
      .send({ email, password: "Password123!" })
      .expect(202);
    const auth = { Authorization: `Bearer ${login.body.data.token}` };

    const policy = await testRequest(app)
      .post("/api/policies")
      .set(auth)
      .send({ title: "RLS policy", content_html: "<p>Body</p>", tags: ["Privacy"] })
      .expect(201);
    const policyId = policy.body.data.id;
    const base = `/api/v1/policies/${policyId}/clauses`;

    const created = await testRequest(app)
      .post(base)
      .set(auth)
      .send({ text: "Staff are told." })
      .expect(201);
    expect(created.body.data.status.state).toBe("written_only");

    await testRequest(app).post(base).set(auth).send({ text: "" }).expect(400);

    const texts = async () => {
      const [rows] = await sequelize.query(
        `SELECT text FROM policy_clauses WHERE policy_id = :policyId ORDER BY id`,
        { replacements: { policyId } },
      );
      return (rows as Array<{ text: string }>).map((r) => r.text);
    };
    expect(await eventually(texts, (t) => t.length === 1)).toEqual(["Staff are told."]);

    await testRequest(app)
      .put(`${base}/${created.body.data.id}`)
      .set(auth)
      .send({ text: "Staff are told in writing." })
      .expect(200);
    expect(await eventually(texts, (t) => t[0] === "Staff are told in writing.")).toEqual([
      "Staff are told in writing.",
    ]);

    const list = await testRequest(app).get(base).set(auth).expect(200);
    expect(list.body.data.total).toBe(1);

    await testRequest(app).delete(`${base}/${created.body.data.id}`).set(auth).expect(200);
    expect(await eventually(texts, (t) => t.length === 0)).toEqual([]);
  });
});
