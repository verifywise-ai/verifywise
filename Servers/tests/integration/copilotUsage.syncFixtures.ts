/**
 * What the sync tests of Copilot usage share: an organization that is ready to sync, a clock,
 * and stand-ins for Microsoft and the model. A run goes through the sync engine, as in the
 * worker.
 */

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import type { CopilotPrompt, GraphClient } from "../../extensions/copilot-usage/graphClient";
import { GraphError, type GraphErrorCode } from "../../extensions/copilot-usage/graphClient";
import { createPurpose } from "../../extensions/copilot-usage/purposes.service";
import { saveTeams } from "../../extensions/copilot-usage/teams.service";
import { runCopilotUsageSync } from "../../extensions/copilot-usage/sync";
import {
  claimRun,
  createRunContext,
  runClaimed,
  type EngineRunContext,
} from "../../extensions/sync-engine/claim";
import { getSyncProvider } from "../../extensions/sync-engine/registry";
import { decrypt, encrypt } from "../../utils/encryption.utils";
import { cleanupDatabase, seedTwoOrgsAndUsers } from "./helpers";

export const KEY = "copilot-usage";
export const TENANT = "aaaaaaaa-1111-4111-8111-111111111111";
export const G1 = "cccccccc-0000-4000-8000-000000000001";
export const G2 = "cccccccc-0000-4000-8000-000000000002";
export const user = (n: number) => `dddddddd-0000-4000-8000-${String(n).padStart(12, "0")}`;

export type Row = Record<string, any>;
export const rows = (sql: string, replacements: Row = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as Promise<Row[]>;
export const exec = (sql: string, replacements: Row = {}) => sequelize.query(sql, { replacements });

/** Placeholders: no test signs in, so they only have to be there. */
export function setCopilotEnvironment(): void {
  process.env.COPILOT_USAGE_CLIENT_ID = "placeholder-client";
  process.env.COPILOT_USAGE_CERTIFICATE = "placeholder-certificate";
  process.env.COPILOT_USAGE_PRIVATE_KEY = "placeholder-key";
  process.env.COPILOT_USAGE_HASH_KEY = "placeholder-hash-key";
  process.env.COPILOT_USAGE_ORG_IDS = "*";
}

export interface ReadyOrganization {
  org: number;
  userId: number;
  extensionId: number;
  /** A sensitive use that is prohibited. */
  purpose: number;
}

/** Connected, told, with one team, a key and one sensitive use, and on since January. */
export async function seedReadyOrganization(): Promise<ReadyOrganization> {
  await cleanupDatabase();
  await exec(`DELETE FROM copilot_usage_connections`);
  await exec(`DELETE FROM extension_sync_runs`);
  const seed = await seedTwoOrgsAndUsers();
  const org = seed.orgA;
  const [key] = await rows(
    `INSERT INTO llm_keys (organization_id, key, name, model)
     VALUES (:org, :key, 'OpenAI', 'gpt-4o') RETURNING id`,
    { org, key: encrypt("placeholder-llm-key") },
  );
  await exec(
    `INSERT INTO copilot_usage_connections
       (organization_id, status, tenant_id, connected_at, notice_confirmed_at, llm_key_id)
     VALUES (:org, 'active', :tenant, now(), now(), :key)`,
    { org, tenant: TENANT, key: key.id },
  );
  await saveTeams(org, [{ group_id: G1, name: "One" }]);
  const { id: purpose } = await createPurpose(org, {
    name: "Emotion reading",
    rule: "prohibited",
    description: "About this use",
  });
  await exec(`UPDATE copilot_usage_purposes SET enabled = true WHERE id = :purpose`, { purpose });
  const [extension] = await rows(`SELECT id FROM extensions WHERE key = :key`, { key: KEY });
  await exec(
    `INSERT INTO extension_enablements
       (organization_id, extension_id, enabled, enabled_at, enabled_by)
     VALUES (:org, :extension, TRUE, '2026-01-01 00:00:00', :userId)
     ON CONFLICT (organization_id, extension_id) DO UPDATE
       SET enabled = TRUE, enabled_at = EXCLUDED.enabled_at`,
    { org, extension: extension.id, userId: seed.userA },
  );
  return { org, userId: seed.userA, extensionId: extension.id, purpose };
}

let made = 0;
/** A prompt with an id of its own. */
export function copilotPrompt(
  createdAt: string | Date,
  text: string,
  values: Partial<CopilotPrompt> = {},
): CopilotPrompt {
  made += 1;
  return {
    id: `interaction-${made}`,
    createdAt: new Date(createdAt).toISOString(),
    appClass: "Word",
    sessionId: "session-a",
    text,
    ...values,
  };
}

/** Microsoft. A group or person whose entry is an error cannot be read. */
export class FakeGraph implements GraphClient {
  access: Error | null = null;
  groups: Record<string, string[] | Error> = {};
  prompts: Record<string, CopilotPrompt[] | Error> = {};
  names: Record<string, { name: string | null; email: string | null } | Error> = {};
  reads: Array<{ userId: string; from: string; to: string }> = [];
  namesAsked: string[] = [];
  /** Runs before the prompts of a person are given. */
  beforeRead: (userId: string) => unknown = () => undefined;

  async checkAccess() {
    if (this.access) throw this.access;
  }
  async getGroupMembers(groupId: string) {
    const members = this.groups[groupId] ?? [];
    if (members instanceof Error) throw members;
    return members;
  }
  async getUserPrompts(userId: string, { from, to }: { from: Date; to: Date }) {
    this.reads.push({ userId, from: from.toISOString(), to: to.toISOString() });
    await this.beforeRead(userId);
    const prompts = this.prompts[userId] ?? [];
    if (prompts instanceof Error) throw prompts;
    return prompts.filter(({ createdAt }) => {
      const at = Date.parse(createdAt);
      return at > from.getTime() && at < to.getTime();
    });
  }
  async getPerson(userId: string) {
    this.namesAsked.push(userId);
    const person = this.names[userId] ?? { name: "Sample Person", email: null };
    if (person instanceof Error) throw person;
    return person;
  }
}
export const graphError = (code: GraphErrorCode) => new GraphError(code);

interface Asked {
  context: string[];
  prompts: string[];
}

/** The model. It finds no sensitive use unless `answer` says otherwise. */
export class FakeModel {
  asked: Asked[] = [];
  answer: (text: string) => Row | Error | Promise<Row | Error> = () => ({});
  /** Runs at each call, before it is answered. */
  beforeAnswer: () => unknown = () => undefined;

  /** Every prompt the model was asked about, in order, as often as it was asked. */
  get texts(): string[] {
    return this.asked.flatMap(({ prompts }) => prompts);
  }

  generate: any = async (params: { prompt: string }) => {
    const block = /<prompts-[0-9a-f]+>\n(.*)\n<\/prompts-[0-9a-f]+>/.exec(params.prompt);
    const { context, prompts } = JSON.parse(block![1]) as {
      context: string[];
      prompts: Array<{ position: number; text: string }>;
    };
    this.asked.push({ context, prompts: prompts.map(({ text }) => text) });
    await this.beforeAnswer();
    const answers = [];
    for (const { position, text } of prompts) {
      const answer = await this.answer(text);
      if (answer instanceof Error) throw answer;
      answers.push({
        position,
        purpose_id: null,
        clear: true,
        about_real_people: "no",
        reason: "not_about_purpose",
        ...answer,
      });
    }
    return { object: { answers } };
  };
}

/** The answer for a prompt that clearly serves this sensitive use. */
export const serves = (purpose: number): Row => ({
  purpose_id: purpose,
  about_real_people: "yes",
  reason: "states_purpose",
});

export class Clock {
  time = new Date("2026-03-10T10:00:00Z");
  now = () => new Date(this.time);
  set(time: string | Date) {
    this.time = new Date(time);
  }
}

type SyncDeps = NonNullable<Parameters<typeof runCopilotUsageSync>[1]>;

/** One run from claim to end, and its row. `started` gets the context before the run begins. */
export async function runSync(
  org: number,
  deps: SyncDeps,
  started: (ctx: EngineRunContext) => unknown = () => undefined,
): Promise<Row> {
  const claimed = await claimRun(KEY, org, "scheduled", null);
  const provider = {
    ...getSyncProvider(KEY),
    run: (ctx: Parameters<typeof runCopilotUsageSync>[0]) => runCopilotUsageSync(ctx, deps),
  };
  const ctx = createRunContext(provider, claimed, null);
  await started(ctx);
  await runClaimed(provider, ctx);
  const [row] = await rows(`SELECT * FROM extension_sync_runs WHERE id = :id`, {
    id: claimed.runId,
  });
  return row;
}

/** The stored people by Microsoft id. */
export async function people(org: number): Promise<Record<string, Row>> {
  const stored = await rows(`SELECT * FROM copilot_usage_people WHERE organization_id = :org`, {
    org,
  });
  return Object.fromEntries(stored.map((row) => [decrypt(row.user_id_encrypted), row]));
}

export const stats = (org: number) =>
  rows(
    `SELECT * FROM copilot_usage_daily_stats WHERE organization_id = :org ORDER BY day, group_id`,
    { org },
  );
