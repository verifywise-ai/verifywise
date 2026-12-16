/**
 * Who hears about a new Copilot usage finding, and what they are told, against a real database.
 * Only Redis and the mail server are faked.
 */

jest.mock("../../database/redis", () => ({
  __esModule: true,
  default: { publish: jest.fn().mockResolvedValue(1) },
  REDIS_URL: "redis://localhost:6379/0",
}));
const mockEmail = jest.fn();
jest.mock("../../services/notificationService", () => ({
  notificationService: { sendEmailWithTemplate: (...args: unknown[]) => mockEmail(...args) },
}));

import { readFile } from "fs/promises";
import path from "path";
import { sequelize } from "../../database/db";
import * as admins from "../../extensions/copilot-usage/admins.service";
import { notifyNewFindings } from "../../extensions/copilot-usage/findingNotifications.service";
import { createPurpose } from "../../extensions/copilot-usage/purposes.service";
import { saveSettings } from "../../extensions/copilot-usage/settings.service";
import { compileMjmlToHtml } from "../../tools/mjmlCompiler";
import {
  exec,
  G1,
  G2,
  rows,
  seedReadyOrganization,
  setCopilotEnvironment,
  type Row,
} from "./copilotUsage.syncFixtures";
import { removeUserFromOrganizationQuery } from "../../utils/user.utils";
import { cleanupDatabase, createTestUser } from "./helpers";

jest.setTimeout(60_000);

const ADMIN = 1;
const REVIEWER = 2;

describe("copilot usage finding notifications", () => {
  let org: number;
  let admin: number;
  let purpose: number;
  let made = 0;

  const addUser = (role: number) => {
    made += 1;
    return createTestUser(org, role, `person-${made}-${Date.now()}@test.com`, "Password1!");
  };
  const addFinding = async (values: Row = {}): Promise<number> => {
    const [{ id }] = await rows(
      `INSERT INTO copilot_usage_findings
         (organization_id, purpose_id, purpose_name, rule, group_id, team_name, first_seen_at,
          last_seen_at, people_count)
       VALUES (:org, :purpose, :use, 'prohibited', :group, :team, now(), now(), 1) RETURNING id`,
      { org, purpose, use: "Emotion reading", group: G1, team: "One", ...values },
    );
    return id;
  };
  const sent = () =>
    rows(
      `SELECT user_id, type, title, message, action_url, metadata FROM notifications
        WHERE organization_id = :org ORDER BY user_id, id`,
      { org },
    );
  const toldInApp = async () => (await sent()).map((row) => row.user_id);
  const addPeople = (count: number, group: string | null = G1) =>
    exec(
      `INSERT INTO copilot_usage_people (organization_id, person_hash, user_id_encrypted, group_id)
       SELECT :org, md5(COALESCE(:group, 'none') || n) || md5(n::text), 'x', :group FROM generate_series(1, :count) n`,
      { org, group, count },
    );

  beforeAll(setCopilotEnvironment);
  afterAll(cleanupDatabase);
  beforeEach(async () => {
    mockEmail.mockReset().mockResolvedValue(undefined);
    ({ org, userId: admin, purpose } = await seedReadyOrganization());
  });

  it("go to every Admin once, in the app and by email, and to no other role", async () => {
    const second = await addUser(ADMIN);
    for (const role of [REVIEWER, 3, 4]) await addUser(role);
    const finding = await addFinding();

    await notifyNewFindings(org);
    await notifyNewFindings(org);

    const notice = {
      type: "copilot_usage_finding",
      title: "New Copilot finding",
      message: 'Prompts in the team "One" matched the sensitive use "Emotion reading".',
      action_url: "/shadow-ai/copilot?tab=findings",
      metadata: { finding_ids: [finding] },
    };
    expect(await sent()).toEqual(
      [admin, second].sort((x, y) => x - y).map((user_id) => ({ user_id, ...notice })),
    );
    expect(mockEmail).toHaveBeenCalledTimes(2);
  });

  it("are sent for one of two checks that end at the same time", async () => {
    await addFinding();
    await Promise.all([notifyNewFindings(org), notifyNewFindings(org)]);
    expect(await toldInApp()).toEqual([admin]);
  });

  it("put the findings of one check in one message, with at most five names", async () => {
    for (let n = 1; n <= 7; n += 1) {
      const { id } = await createPurpose(org, { name: `Use ${n}` });
      await addFinding({ purpose: id, use: `Use ${n}` });
    }
    await notifyNewFindings(org);
    expect(await sent()).toEqual([
      expect.objectContaining({
        title: "7 new Copilot findings",
        message:
          "Prompts matched these sensitive uses: Use 1 (One), Use 2 (One), Use 3 (One), Use 4 (One), Use 5 (One) and 2 more.",
      }),
    ]);
    expect(mockEmail).toHaveBeenCalledTimes(1);
    expect(mockEmail.mock.calls[0][3].findings_html.match(/<tr>/g)).toHaveLength(7);
  });

  it("follow the list, and the owner of the sensitive use only hears about theirs", async () => {
    const [owner, chosen] = [await addUser(ADMIN), await addUser(ADMIN)];
    const { id: owned } = await createPurpose(org, { name: "Owned", owner_id: owner });
    await saveSettings(org, { notify_user_ids: [chosen] });
    const ids = [await addFinding(), await addFinding({ purpose: owned, use: "Owned" })];

    await notifyNewFindings(org);
    const told = Object.fromEntries(
      (await sent()).map((row) => [row.user_id, row.metadata.finding_ids.sort()]),
    );
    expect(told).toEqual({ [owner]: [ids[1]], [chosen]: ids.sort() });

    await exec(`DELETE FROM notifications`);
    await saveSettings(org, { notify_owner: false });
    await addFinding({ purpose: owned, use: "Owned", group: G2 });
    await notifyNewFindings(org);
    expect(await toldInApp()).toEqual([chosen]);
  });

  it("go to nobody when nobody is chosen, and are not made up for later", async () => {
    await saveSettings(org, { notify_owner: false, notify_user_ids: [] });
    await addFinding();
    await notifyNewFindings(org);
    await saveSettings(org, { notify_user_ids: null });
    await notifyNewFindings(org);
    expect(await toldInApp()).toEqual([]);
    expect(mockEmail).not.toHaveBeenCalled();
  });

  it("stop for an owner and a chosen person who became a Reviewer", async () => {
    const demoted = await addUser(ADMIN);
    const { id: owned } = await createPurpose(org, { name: "Owned", owner_id: demoted });
    await saveSettings(org, { notify_user_ids: [demoted] });
    await exec(
      `UPDATE organization_members SET role_id = 2 WHERE organization_id = :org AND user_id = :demoted`,
      { org, demoted },
    );
    await addFinding({ purpose: owned });
    await notifyNewFindings(org);
    expect(await toldInApp()).toEqual([]);
    expect(mockEmail).not.toHaveBeenCalled();
  });

  it.each([
    [4, 'Prompts matched the sensitive use "Emotion reading".'],
    [5, 'Prompts in the team "One" matched the sensitive use "Emotion reading".'],
  ])("with names off, a team of %s people", async (count, message) => {
    await saveSettings(org, { show_employee_names: false });
    await addPeople(count);
    await addFinding();
    await notifyNewFindings(org);
    expect((await sent())[0].message).toBe(message);
    expect(mockEmail.mock.calls[0][3].findings_html.includes("One")).toBe(count === 5);
  });

  it("with names off, name no team while a missing name points to a small one", async () => {
    await saveSettings(org, { show_employee_names: false });
    await exec(
      `INSERT INTO copilot_usage_teams (organization_id, group_id, name, position)
       VALUES (:org, :group, 'Two', 1)`,
      { org, group: G2 },
    );
    await addPeople(6);
    await addPeople(2, G2);
    // In no team any more: they do not make the small ones look bigger.
    await addPeople(3, null);
    await addFinding();
    await notifyNewFindings(org);
    expect((await sent())[0].message).toBe('Prompts matched the sensitive use "Emotion reading".');
    expect(mockEmail.mock.calls[0][3].findings_html).not.toContain("One");
  });

  it("are left for the next check when the Admins cannot be read", async () => {
    await addFinding();
    const failing = jest
      .spyOn(admins, "listAdmins")
      .mockRejectedValueOnce(new Error("connection timeout"));
    await notifyNewFindings(org);
    expect(await sent()).toEqual([]);
    failing.mockRestore();
    await notifyNewFindings(org);
    expect(await toldInApp()).toEqual([admin]);
  });

  it("do not go to somebody who was removed while the list was saved", async () => {
    const leaving = await addUser(ADMIN);
    let saving: Promise<unknown> = Promise.resolve();
    await sequelize.transaction(async (transaction) => {
      await removeUserFromOrganizationQuery(leaving, org, transaction);
      saving = saveSettings(org, { notify_user_ids: [leaving] }).catch((error) => error);
      // Long enough for the save to reach the membership, which this transaction holds.
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(await saving).toMatchObject({ code: "invalid_notify_users" });
  });

  it("wait while the extension is off, and leave out a finding that was closed", async () => {
    const closed = await addFinding({ group: G2 });
    await exec(
      `UPDATE copilot_usage_findings SET status = 'closed', closed_at = now() WHERE id = :closed`,
      { closed },
    );
    const open = await addFinding();
    await exec(`UPDATE extension_enablements SET enabled = FALSE WHERE organization_id = :org`, {
      org,
    });
    await notifyNewFindings(org);
    expect(await sent()).toEqual([]);
    await exec(`UPDATE extension_enablements SET enabled = TRUE WHERE organization_id = :org`, {
      org,
    });
    await notifyNewFindings(org);
    expect((await sent()).map((row) => row.metadata.finding_ids)).toEqual([[open]]);
  });

  it("reach the others when an email fails, and never throw", async () => {
    await addUser(ADMIN);
    mockEmail.mockRejectedValue(new Error("mail server down"));
    await addFinding();
    await expect(notifyNewFindings(org)).resolves.toBeUndefined();
    expect(await toldInApp()).toHaveLength(2);
  });

  it("are in the person's language, with names shown as typed and no markup from them", async () => {
    await exec(
      `INSERT INTO user_preferences (organization_id, user_id, language) VALUES (:org, :admin, 'de')`,
      { org, admin },
    );
    await addFinding({ use: "Pay & <b>perks</b>" });
    await notifyNewFindings(org);
    const [{ title, message }] = await sent();
    expect(title).toBe("Neue Copilot-Feststellung");
    expect(message).toContain("Pay & <b>perks</b>");

    const [, subject, template, variables] = mockEmail.mock.calls[0];
    expect(subject).toBe(title);
    const mjml = await readFile(path.join(__dirname, "../../templates", template), "utf8");
    const html = await compileMjmlToHtml(mjml, variables);
    expect(html).toContain("Pay &amp; &lt;b&gt;perks&lt;/b&gt;");
    expect(html).toContain("Microsoft 365 Copilot öffnen");
    expect(html).not.toContain("{{");
  });
});
