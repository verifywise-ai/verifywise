jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../../logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { sequelize } from "../../../database/db";
import { decrypt, encrypt } from "../../encryption.utils";
import {
  maskTeamsActions,
  maskTeamsParams,
  prepareTeamsActions,
  AutomationActionParamsException,
  teamsWebhookUrlOf,
  withoutTeamsSecrets,
} from "../teamsActionParams.utils";

const query = sequelize.query as jest.Mock;
const TEAMS = 7;
const EMAIL = 1;
const URL_A = "https://prod-1.westus.logic.azure.com/workflows/a/invoke?sig=AAA";
const URL_B = "https://prod-2.westus.logic.azure.com/workflows/b/invoke?sig=BBB";

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValue([{ id: TEAMS }]);
});

const email = { action_type_id: EMAIL, params: { to: ["a@b.c"], subject: "S", body: "B" } };

describe("prepareTeamsActions", () => {
  it("encrypts a typed URL and never keeps it in the clear", async () => {
    const [stored] = await prepareTeamsActions(
      [{ action_type_id: TEAMS, params: { webhook_url: ` ${URL_A} `, subject: "S", body: "B" } }],
      [],
    );
    expect(stored.params).not.toHaveProperty("webhook_url");
    expect(JSON.stringify(stored)).not.toContain("sig=AAA");
    expect(decrypt((stored.params as Record<string, any>).webhook_url_encrypted)).toBe(URL_A);
    expect(stored.params).toMatchObject({ subject: "S", body: "B" });
  });

  it("leaves other actions as they are", async () => {
    const result = await prepareTeamsActions([email], []);
    expect(result[0]).toBe(email);
  });

  it("keeps the saved URL when none is typed, and drops what a read added", async () => {
    const saved = encrypt(URL_A);
    const [stored] = await prepareTeamsActions(
      [
        {
          action_type_id: TEAMS,
          params: {
            webhook_url: "",
            webhook_url_set: true,
            webhook_url_hint: "https://prod-1.westus.logic.azure.com/…",
            subject: "New",
          },
        },
      ],
      [email, { action_type_id: TEAMS, params: { webhook_url_encrypted: saved, subject: "Old" } }],
    );
    expect(stored.params).toEqual({ subject: "New", webhook_url_encrypted: saved });
  });

  it("replaces the saved URL with a newly typed one", async () => {
    const [stored] = await prepareTeamsActions(
      [{ action_type_id: TEAMS, params: { webhook_url: URL_B } }],
      [{ action_type_id: TEAMS, params: { webhook_url_encrypted: encrypt(URL_A) } }],
    );
    expect(decrypt((stored.params as Record<string, any>).webhook_url_encrypted)).toBe(URL_B);
  });

  it("never trusts an encrypted URL sent by the client", async () => {
    await expect(
      prepareTeamsActions(
        [
          {
            action_type_id: TEAMS,
            params: { webhook_url_encrypted: encrypt("https://10.0.0.1/x") },
          },
        ],
        [],
      ),
    ).rejects.toThrow("Enter the Teams webhook URL");
  });

  it("refuses a Teams action with no URL typed or saved", async () => {
    await expect(
      prepareTeamsActions([{ action_type_id: TEAMS, params: { subject: "S" } }], [email]),
    ).rejects.toBeInstanceOf(AutomationActionParamsException);
  });

  it("refuses a URL outside the Workflows hosts", async () => {
    await expect(
      prepareTeamsActions(
        [{ action_type_id: TEAMS, params: { webhook_url: "https://169.254.169.254/x" } }],
        [],
      ),
    ).rejects.toThrow(/Teams Workflows app/);
  });

  it("refuses a second Teams action, so no action takes another's saved URL", async () => {
    const teams = { action_type_id: TEAMS, params: { webhook_url: "" } };
    await expect(
      prepareTeamsActions(
        [teams, { ...teams }],
        [{ action_type_id: TEAMS, params: { webhook_url_encrypted: encrypt(URL_A) } }],
      ),
    ).rejects.toThrow("An automation can have one Teams message action");
  });

  it("changes nothing when the Teams action type is not installed", async () => {
    query.mockResolvedValue([]);
    const actions = [{ action_type_id: TEAMS, params: { webhook_url: "anything" } }];
    expect(await prepareTeamsActions(actions, [])).toBe(actions);
  });
});

describe("reading Teams actions back", () => {
  it("hides the URL and says one is saved, with its host", () => {
    const params = { webhook_url_encrypted: encrypt(URL_A), subject: "S" };
    expect(maskTeamsParams(params)).toEqual({
      subject: "S",
      webhook_url: "",
      webhook_url_set: true,
      webhook_url_hint: "https://prod-1.westus.logic.azure.com/…",
    });
  });

  it("says no URL is saved when it cannot be decrypted", () => {
    expect(maskTeamsParams({ webhook_url_encrypted: "garbage" })).toEqual({
      webhook_url: "",
      webhook_url_set: false,
      webhook_url_hint: "",
    });
  });

  it("leaves other actions untouched", () => {
    const actions = [
      email,
      { action_type_id: TEAMS, params: { webhook_url_encrypted: encrypt(URL_A) } },
    ];
    const masked = maskTeamsActions(actions);
    expect(masked[0]).toBe(email);
    expect(JSON.stringify(masked)).not.toContain("sig=AAA");
    expect(JSON.stringify(masked)).not.toContain("webhook_url_encrypted");
  });

  it("decrypts the saved URL for sending", () => {
    expect(teamsWebhookUrlOf({ webhook_url_encrypted: encrypt(URL_A) })).toBe(URL_A);
    expect(teamsWebhookUrlOf({})).toBeNull();
    expect(teamsWebhookUrlOf({ webhook_url_encrypted: "garbage" })).toBeNull();
  });
});

describe("withoutTeamsSecrets", () => {
  it("drops the URL, encrypted or not, from job data kept in the history", () => {
    expect(
      withoutTeamsSecrets({
        webhook_url_encrypted: "x",
        webhook_url: URL_A,
        subject: "S",
        automation_id: 3,
      }),
    ).toEqual({ subject: "S", automation_id: 3 });
    const data = { to: ["a@b.c"], subject: "S" };
    expect(withoutTeamsSecrets(data)).toBe(data);
  });
});
