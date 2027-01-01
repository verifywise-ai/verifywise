jest.setTimeout(120000);

/**
 * What the Admins and the audit ledger hear when a webhook is turned off, from
 * the last failed deliveries to the stored notices. Only the request, the
 * queue, Redis and the sending of email are replaced.
 */

jest.mock("../../database/redis", () => ({
  __esModule: true,
  default: { publish: jest.fn().mockResolvedValue(1), on: jest.fn() },
}));
jest.mock("../../services/webhooks/queue", () => ({ nudgeWebhookDelivery: jest.fn() }));
jest.mock("../../services/webhooks/sendWebhook", () => ({ sendWebhook: jest.fn() }));
jest.mock("../../services/notificationService", () => ({
  notificationService: { sendEmailWithTemplate: jest.fn() },
}));

import { readFileSync } from "node:fs";
import path from "node:path";
import { QueryTypes } from "sequelize";
import redisClient from "../../database/redis";
import { sequelize } from "../../database/db";
import { notificationService } from "../../services/notificationService";
import { deliverWebhooks } from "../../services/webhooks/deliverWebhooks";
import { sendWebhook, type SendResult } from "../../services/webhooks/sendWebhook";
import { onWebhookTurnedOff } from "../../services/webhooks/webhookTurnedOff";
import { newWebhookEventId } from "../../services/webhooks/webhookEvents";
import { compileMjmlToHtml } from "../../tools/mjmlCompiler";
import * as auditLedger from "../../utils/auditLedger.utils";
import { asyncLocalStorage } from "../../utils/context/context";
import { encrypt } from "../../utils/encryption.utils";
import logger from "../../utils/logger/fileLogger";
import { cleanupDatabase, createTestOrganization, createTestUser, turnWebhooksOn } from "./helpers";

const ADMIN = 1;
const EDITOR = 3;
const HIDDEN = ["path-token", "query-token", "user-token", "signing-secret", "header-value"];
const URL_WITH_SECRETS =
  "https://user-token:x@hooks.example.com:8443/in/path-token?key=query-token#path-token";
const FAILING =
  "Ticket sync (hooks.example.com) was turned off because every delivery failed for at least 5 days.";
const GONE =
  "Ticket sync (hooks.example.com) was turned off because the receiver answered that it no longer exists.";

const mockSend = sendWebhook as jest.MockedFunction<typeof sendWebhook>;
const mockEmail = notificationService.sendEmailWithTemplate as jest.Mock;
const mockPublish = redisClient.publish as jest.Mock;

let org: number;
let otherOrg: number;
let admins: number[];
let logLines: string[];

const rows = <T extends object = any>(sql: string, replacements: Record<string, unknown> = {}) =>
  sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });

const inOrg = <T>(organizationId: number, work: () => Promise<T>): Promise<T> =>
  asyncLocalStorage.run({ organizationId } as any, work);

const notices = () =>
  rows(
    `SELECT organization_id, user_id, type, title, message, action_url
       FROM notifications ORDER BY user_id`,
  );
const entries = () =>
  rows(
    `SELECT organization_id, user_id, event_type, entity_type, entity_id, description
       FROM audit_ledger WHERE entry_type = 'event_log'`,
  );

async function addEndpoint(overrides: { name?: string; failingDays?: number } = {}) {
  const [row] = await rows<{ id: number }>(
    `INSERT INTO webhook_endpoints
       (organization_id, name, url, event_types, secret, header_name, header_value, failing_since)
     VALUES (:org, :name, :url, ARRAY['task.created'], :secret, 'X-Key', :header,
             now() - make_interval(days => :failingDays))
     RETURNING id`,
    {
      org,
      name: "Ticket sync",
      failingDays: 6,
      ...overrides,
      url: URL_WITH_SECRETS,
      secret: encrypt("signing-secret"),
      header: encrypt("header-value"),
    },
  );
  return row.id;
}

/** A due delivery with this many attempts behind it. */
async function addDelivery(endpointId: number, attempts: number) {
  const eventId = newWebhookEventId();
  await sequelize.query(
    `WITH event AS (
       INSERT INTO webhook_events
         (id, organization_id, event_type, record_type, record_id, source_tx, actor_type, body,
          occurred_at, fanned_out_at)
       VALUES (:eventId, :org, 'task.created', 'task', 1, :eventId, 'system', '{}', now(), now()))
     INSERT INTO webhook_deliveries
       (organization_id, event_id, endpoint_id, attempt_count, next_attempt_at)
     VALUES (:org, :eventId, :endpointId, :attempts, now() - interval '1 second')`,
    { replacements: { org, eventId, endpointId, attempts } },
  );
}

const failed = (statusCode: number): SendResult => ({
  ok: false,
  statusCode,
  errorReason: "http_status",
  retryAfterMs: null,
  startedAt: new Date(),
  durationMs: 1,
});

/** Answers once this many requests are open, so that their results are saved together. */
const answerTogether = (count: number, statusCode: number) => {
  const waiting: Array<() => void> = [];
  mockSend.mockImplementation(
    () =>
      new Promise((resolve) => {
        waiting.push(() => resolve(failed(statusCode)));
        if (waiting.length === count) waiting.forEach((answer) => answer());
      }),
  );
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockPublish.mockResolvedValue(1);
  mockEmail.mockResolvedValue(undefined);
  org = await createTestOrganization("Organization A");
  otherOrg = await createTestOrganization("Organization B");
  await turnWebhooksOn(org, otherOrg);
  const suffix = Date.now();
  admins = [
    await createTestUser(org, ADMIN, `one-${suffix}@example.com`, "Password123!"),
    await createTestUser(org, ADMIN, `two-${suffix}@example.com`, "Password123!"),
  ];
  await createTestUser(org, EDITOR, `editor-${suffix}@example.com`, "Password123!");
  await createTestUser(otherOrg, ADMIN, `other-${suffix}@example.com`, "Password123!");
  logLines = [];
  for (const level of ["debug", "info", "warn", "error"] as const) {
    jest.spyOn(logger, level).mockImplementation(((...args: unknown[]) => {
      logLines.push(
        args.map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join(" "),
      );
      return logger;
    }) as any);
  }
});

afterEach(async () => {
  const everything = JSON.stringify([
    await rows(`SELECT * FROM notifications`),
    await rows(`SELECT * FROM audit_ledger`),
    mockEmail.mock.calls,
    mockPublish.mock.calls,
    logLines,
  ]);
  for (const hidden of HIDDEN) expect(everything).not.toContain(hidden);
  jest.restoreAllMocks();
  await cleanupDatabase();
});

afterAll(() => sequelize.close());

it.each([
  ["every delivery failed for 5 days", 500, 9, FAILING],
  ["the receiver is gone", 410, 0, GONE],
])(
  "tells each Admin and the audit ledger once when %s",
  async (_name, statusCode, attempts, message) => {
    const endpointId = await addEndpoint();
    await addDelivery(endpointId, attempts);
    await addDelivery(endpointId, attempts);
    answerTogether(2, statusCode);

    await inOrg(org, () => deliverWebhooks(org, () => false));

    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(await notices()).toEqual(
      admins.map((userId) => ({
        organization_id: org,
        user_id: userId,
        type: "system",
        title: "Webhook turned off",
        message,
        action_url: `/settings/webhooks?webhook=${endpointId}`,
      })),
    );
    expect(await entries()).toEqual([
      {
        organization_id: org,
        user_id: null,
        event_type: "Update",
        entity_type: "webhook_endpoint",
        entity_id: endpointId,
        description: message,
      },
    ]);
    expect(mockEmail).toHaveBeenCalledTimes(2);
    const addresses = mockEmail.mock.calls.map(([address]) => address.split("-")[0]);
    expect(addresses.sort()).toEqual(["one", "two"]);
    for (const [, ...email] of mockEmail.mock.calls) {
      expect(email.slice(0, 3)).toEqual([
        "Webhook turned off",
        "webhook-turned-off.mjml",
        {
          message,
          link: expect.stringMatching(new RegExp(`/settings/webhooks\\?webhook=${endpointId}$`)),
        },
      ]);
    }
  },
);

it("writes the notice in the language of its reader", async () => {
  await sequelize.query(
    `INSERT INTO user_preferences (user_id, language) VALUES (:id, 'de')
     ON CONFLICT (user_id) DO UPDATE SET language = 'de'`,
    { replacements: { id: admins[0] } },
  );
  const endpointId = await addEndpoint();
  await inOrg(org, () => onWebhookTurnedOff(org, endpointId, "gone"));

  const [german, english] = await notices();
  expect(german.title).toBe("Webhook deaktiviert");
  expect(german.message).toContain("Ticket sync (hooks.example.com)");
  expect(german.message).not.toBe(GONE);
  expect(english.message).toBe(GONE);
  expect(mockEmail.mock.calls.map((call) => call[1]).sort()).toEqual([
    "Webhook deaktiviert",
    "Webhook turned off",
  ]);
});

it("has an email template that uses every variable, with the name escaped", async () => {
  const endpointId = await addEndpoint({ name: "<b>Sync</b>" });
  await inOrg(org, () => onWebhookTurnedOff(org, endpointId, "gone"));
  const [, , template, variables] = mockEmail.mock.calls[0];
  const html = await compileMjmlToHtml(
    readFileSync(path.join(__dirname, "../../templates", template), "utf-8"),
    variables,
  );
  expect(html).toContain("&lt;b&gt;Sync&lt;/b&gt; (hooks.example.com) was turned off");
  expect(variables.link).toMatch(new RegExp(`/settings/webhooks\\?webhook=${endpointId}$`));
  expect(html).toContain(`href="${variables.link}"`);
  expect(html).not.toContain("{{");
});

it("says nothing about an endpoint that is deleted or of another organization", async () => {
  const endpointId = await addEndpoint();
  await inOrg(otherOrg, () => onWebhookTurnedOff(otherOrg, endpointId, "gone"));
  await inOrg(org, () => onWebhookTurnedOff(org, endpointId + 1000, "gone"));
  expect(await notices()).toEqual([]);
  expect(await entries()).toEqual([]);
});

it("still tells the Admins when the ledger entry cannot be written, and the reverse", async () => {
  const endpointId = await addEndpoint();
  jest
    .spyOn(auditLedger, "appendToAuditLedger")
    .mockRejectedValueOnce(new Error("no database connection"));
  await inOrg(org, () => onWebhookTurnedOff(org, endpointId, "failing"));
  expect(await notices()).toHaveLength(2);
  expect(await entries()).toEqual([]);
  expect(logLines.join("\n")).toContain("no database connection");

  mockPublish.mockRejectedValue(new Error("no Redis"));
  await inOrg(org, () => onWebhookTurnedOff(org, endpointId, "failing"));
  expect(await entries()).toHaveLength(1);
});
