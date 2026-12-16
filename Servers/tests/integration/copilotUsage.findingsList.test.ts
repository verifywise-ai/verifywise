/**
 * What the Findings tab of Copilot usage gets, against a real database: the order, the numbers,
 * who is named, and what stays hidden while employee names are off.
 */

import { sequelize } from "../../database/db";
import {
  getFindingDetails,
  listFindings,
} from "../../extensions/copilot-usage/findingsList.service";
import { deletePurpose } from "../../extensions/copilot-usage/purposes.service";
import { encrypt } from "../../utils/encryption.utils";
import {
  exec,
  G1,
  G2,
  rows,
  seedReadyOrganization,
  setCopilotEnvironment,
  type Row,
} from "./copilotUsage.syncFixtures";
import { cleanupDatabase } from "./helpers";

jest.setTimeout(60_000);

const at = (day: number) => new Date(Date.UTC(2026, 2, day, 10)).toISOString();

describe("copilot usage findings list", () => {
  let org: number;
  let userId: number;
  let purpose: number;
  let made = 0;

  const insert = async (table: string, values: Row): Promise<number> => {
    const names = Object.keys(values);
    const [{ id }] = await rows(
      `INSERT INTO ${table} (${names.join(", ")})
       VALUES (${names.map((name) => `:${name}`).join(", ")}) RETURNING id`,
      values,
    );
    return id;
  };
  const addFinding = (values: Row = {}) =>
    insert("copilot_usage_findings", {
      organization_id: org,
      purpose_id: purpose,
      purpose_name: "Emotion reading",
      rule: "prohibited",
      group_id: G1,
      team_name: "One",
      prompt_count: 3,
      people_count: 2,
      first_seen_at: at(1),
      last_seen_at: at(5),
      ...values,
    });
  const addPerson = (values: Row = {}) => {
    made += 1;
    return insert("copilot_usage_people", {
      organization_id: org,
      person_hash: String(made).padStart(64, "0"),
      user_id_encrypted: "x",
      group_id: G1,
      ...values,
    });
  };
  const addPeople = async (count: number, group: string) => {
    for (let i = 0; i < count; i += 1) await addPerson({ group_id: group });
  };
  const addPrompt = (finding: number | null, person: number, values: Row = {}) =>
    insert("copilot_usage_occurrences", {
      organization_id: org,
      finding_id: finding,
      purpose_id: purpose,
      purpose_name: "Emotion reading",
      rule: "prohibited",
      person_id: person,
      group_id: G1,
      team_name: "One",
      interaction_id_encrypted: "x",
      occurred_at: at(2),
      app_class: "X.Word",
      certainty: "likely",
      reason_code: "states_purpose",
      ...values,
    });
  const hideNames = () =>
    exec(
      `UPDATE copilot_usage_connections SET show_employee_names = false WHERE organization_id = :org`,
      { org },
    );

  beforeAll(setCopilotEnvironment);
  afterAll(cleanupDatabase);
  beforeEach(async () => {
    ({ org, userId, purpose } = await seedReadyOrganization());
  });

  it("has nothing to show at first", async () => {
    expect(await listFindings(org)).toEqual({ findings: [], total: 0 });
  });

  it("shows open findings first, then the latest", async () => {
    const closed = await addFinding({ status: "closed", closed_at: at(9), last_seen_at: at(8) });
    const older = await addFinding({ last_seen_at: at(3) });
    const newer = await addFinding({ group_id: G2, team_name: "Two", last_seen_at: at(6) });
    const { findings, total } = await listFindings(org);
    expect(findings.map(({ id }) => id)).toEqual([newer, older, closed]);
    expect(total).toBe(3);
  });

  it("gives the numbers, the owner and the policy", async () => {
    const policy = await insert("policy_manager", {
      organization_id: org,
      title: "Copilot policy",
      content_html: "",
      status: "Draft",
      author_id: userId,
      last_updated_by: userId,
    });
    await exec(
      `UPDATE copilot_usage_purposes SET owner_id = :userId, policy_id = :policy WHERE id = :purpose`,
      { userId, policy, purpose },
    );
    const id = await addFinding();
    const { findings } = await listFindings(org);
    expect(findings).toEqual([
      {
        id,
        use: "Emotion reading",
        rule: "prohibited",
        team: "One",
        status: "open",
        outcome: null,
        prompts: 3,
        people: 2,
        first_seen_at: at(1),
        last_seen_at: at(5),
        closed_at: null,
        owner: { id: userId, name: expect.any(String), surname: expect.any(String) },
        policy: { id: policy, title: "Copilot policy" },
        version: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    ]);
  });

  it("names no owner who is no longer an Admin", async () => {
    await exec(`UPDATE copilot_usage_purposes SET owner_id = :userId WHERE id = :purpose`, {
      userId,
      purpose,
    });
    await addFinding();
    expect((await listFindings(org)).findings[0].owner).toMatchObject({ id: userId });
    await exec(
      `UPDATE organization_members SET role_id = 3 WHERE organization_id = :org AND user_id = :userId`,
      { org, userId },
    );
    expect((await listFindings(org)).findings[0].owner).toBeNull();
  });

  it("keeps the finding of a deleted sensitive use, closed and without an owner", async () => {
    await addFinding();
    await deletePurpose(org, purpose);
    const { findings } = await listFindings(org);
    expect(findings).toEqual([
      expect.objectContaining({
        use: "Emotion reading",
        status: "closed",
        outcome: "purpose_deleted",
        closed_at: expect.any(String),
        owner: null,
        policy: null,
      }),
    ]);
  });

  it("counts the stored prompts per app and person, the latest person first", async () => {
    const id = await addFinding();
    const ada = await addPerson({
      name_encrypted: encrypt("Ada"),
      email_encrypted: encrypt("ada@contoso.example"),
    });
    const unnamed = await addPerson();
    await addPrompt(id, ada, { occurred_at: at(2) });
    await addPrompt(id, ada, { occurred_at: at(4), app_class: "X.BizChat" });
    await addPrompt(id, unnamed, { occurred_at: at(5) });
    // One that belongs to no finding, and one of another finding.
    await addPrompt(null, ada);
    await addPrompt(await addFinding({ group_id: G2 }), ada);
    expect(await getFindingDetails(org, id)).toEqual({
      id,
      stored_prompts: 3,
      apps: [
        { app_class: "X.Word", prompts: 2 },
        { app_class: "X.BizChat", prompts: 1 },
      ],
      people: [
        { name: null, email: null, prompts: 1, first_seen_at: at(5), last_seen_at: at(5) },
        {
          name: "Ada",
          email: "ada@contoso.example",
          prompts: 2,
          first_seen_at: at(2),
          last_seen_at: at(4),
        },
      ],
    });
  });

  it("has empty details once the prompts are deleted", async () => {
    const id = await addFinding();
    expect(await getFindingDetails(org, id)).toEqual({
      id,
      stored_prompts: 0,
      apps: [],
      people: [],
    });
  });

  it("refuses a finding that does not exist", async () => {
    await expect(getFindingDetails(org, 0)).rejects.toMatchObject({ code: "finding_not_found" });
  });

  describe("with employee names off", () => {
    beforeEach(hideNames);

    it("names nobody, and leaves out a number of people below 5", async () => {
      const few = await addFinding({ people_count: 4 });
      const enough = await addFinding({ group_id: G2, people_count: 5 });
      const person = await addPerson({ name_encrypted: encrypt("Ada") });
      await addPrompt(few, person);
      const { findings } = await listFindings(org);
      const peopleOf = (id: number) => findings.find((finding) => finding.id === id)?.people;
      expect(peopleOf(few)).toBeNull();
      expect(peopleOf(enough)).toBe(5);
      expect(await getFindingDetails(org, few)).toEqual({
        id: few,
        stored_prompts: null,
        apps: null,
        people: null,
      });
    });

    it("gives days and no small number of prompts for fewer than 5 people", async () => {
      await addFinding({ people_count: 4, prompt_count: 4 });
      await addFinding({ group_id: G2, people_count: 4, prompt_count: 5, last_seen_at: at(4) });
      const { findings } = await listFindings(org);
      const noon = (day: number) => new Date(Date.UTC(2026, 2, day, 12)).toISOString();
      expect(findings[0]).toMatchObject({
        prompts: null,
        first_seen_at: noon(1),
        last_seen_at: noon(5),
      });
      expect(findings[1].prompts).toBe(5);
    });

    it("keeps the apps and the times of 5 people", async () => {
      const id = await addFinding({ people_count: 5 });
      await addPrompt(id, await addPerson());
      expect((await listFindings(org)).findings[0]).toMatchObject({
        prompts: 3,
        last_seen_at: at(5),
      });
      expect(await getFindingDetails(org, id)).toEqual({
        id,
        stored_prompts: 1,
        apps: [{ app_class: "X.Word", prompts: 1 }],
        people: null,
      });
    });

    it.each([
      ["a team of 5", 5, "One"],
      ["a smaller team", 4, null],
      ["a team that is no longer covered", 0, null],
    ])("for %s", async (_label, size, team) => {
      await addPeople(size, G1);
      await addFinding();
      const { findings } = await listFindings(org);
      expect(findings[0].team).toBe(team);
    });
  });

  it("names nobody when names are turned off during the request", async () => {
    const id = await addFinding();
    await addPrompt(id, await addPerson({ name_encrypted: encrypt("Ada") }));
    const query = sequelize.query.bind(sequelize) as (...args: unknown[]) => Promise<unknown>;
    const spy = jest.spyOn(sequelize, "query").mockImplementation((async (...args: unknown[]) => {
      const result = await query(...args);
      if (String(args[0]).includes("name_encrypted")) await hideNames();
      return result;
    }) as never);
    try {
      expect(await getFindingDetails(org, id)).toMatchObject({ apps: null, people: null });
    } finally {
      spy.mockRestore();
    }
  });

  it("names no team when the connection row is gone", async () => {
    await addFinding();
    await exec(`DELETE FROM copilot_usage_connections WHERE organization_id = :org`, { org });
    const { findings } = await listFindings(org);
    expect(findings[0]).toMatchObject({ team: null, people: null });
  });
});
