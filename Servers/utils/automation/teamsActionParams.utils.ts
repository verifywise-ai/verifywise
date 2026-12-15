/**
 * The webhook URL of a "Send Teams message" automation action is a secret:
 * anyone who has it can post to that channel. So it is never stored or
 * returned as typed.
 *
 * - Saved encrypted, as `webhook_url_encrypted`; `webhook_url` is never kept.
 * - Read back without it: `webhook_url_set` says one is saved and
 *   `webhook_url_hint` shows its host.
 * - Saved again with an empty `webhook_url`, the action keeps the URL it had.
 *   An automation holds at most one action of a type (the editor allows no
 *   more), so "the URL it had" is that of the automation's Teams action.
 * - Left out of the execution history (`withoutTeamsSecrets`).
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { decrypt, encrypt } from "../encryption.utils";
import {
  teamsWebhookHint,
  teamsWebhookUrlError,
} from "../../services/teams/teamsNotification.service";

export const TEAMS_ACTION_KEY = "send_teams_message";

/** A Teams action that cannot be saved; the API answers 400 with the message. */
export class AutomationActionParamsException extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AutomationActionParamsException";
  }
}

interface ActionWithParams {
  action_type_id?: number;
  params?: Record<string, any> | null;
}

/** Keys the client may send back from a read; never stored. */
const READ_ONLY_KEYS = ["webhook_url", "webhook_url_set", "webhook_url_hint"];

async function teamsActionTypeIds(transaction?: Transaction): Promise<Set<number>> {
  const rows = await sequelize.query<{ id: number }>(
    `SELECT id FROM automation_actions WHERE key = :key`,
    { replacements: { key: TEAMS_ACTION_KEY }, type: QueryTypes.SELECT, transaction },
  );
  return new Set(rows.map((row) => Number(row.id)));
}

/**
 * The actions as they are to be stored: each Teams action with its URL
 * checked and encrypted, or, when none is given, the one `previous` had.
 * Other actions are returned as they are.
 */
export async function prepareTeamsActions<T extends ActionWithParams>(
  actions: T[],
  previous: ActionWithParams[],
  transaction?: Transaction,
): Promise<T[]> {
  const teamsIds = await teamsActionTypeIds(transaction);
  if (teamsIds.size === 0) return actions;
  const isTeams = (action: ActionWithParams) => teamsIds.has(Number(action.action_type_id));
  // One Teams action per automation (the editor offers one of each kind), so
  // a Teams action saved without a URL keeps the one saved URL, never another's.
  if (actions.filter(isTeams).length > 1) {
    throw new AutomationActionParamsException("An automation can have one Teams message action");
  }
  const saved = previous.find(isTeams)?.params?.webhook_url_encrypted;

  return actions.map((action) => {
    if (!isTeams(action)) return action;
    const params: Record<string, any> = { ...(action.params ?? {}) };
    const typed = typeof params.webhook_url === "string" ? params.webhook_url.trim() : "";
    for (const key of READ_ONLY_KEYS) delete params[key];
    // Only the server writes this; a client value is never trusted.
    delete params.webhook_url_encrypted;

    if (typed) {
      const invalid = teamsWebhookUrlError(typed);
      if (invalid) throw new AutomationActionParamsException(invalid);
      params.webhook_url_encrypted = encrypt(typed);
    } else if (typeof saved === "string" && saved) {
      params.webhook_url_encrypted = saved;
    } else {
      throw new AutomationActionParamsException("Enter the Teams webhook URL");
    }
    return { ...action, params };
  });
}

/** The saved URL of a Teams action's params, or null when it cannot be read. */
export function teamsWebhookUrlOf(params: Record<string, any> | null | undefined): string | null {
  const encrypted = params?.webhook_url_encrypted;
  if (typeof encrypted !== "string" || !encrypted) return null;
  try {
    return decrypt(encrypted);
  } catch {
    return null;
  }
}

/** Params as they may be shown: without the URL, with whether one is saved and its host. */
export function maskTeamsParams(params: Record<string, any> | null | undefined) {
  if (!params || !("webhook_url_encrypted" in params)) return params;
  const { webhook_url_encrypted: _encrypted, webhook_url: _typed, ...rest } = params;
  const url = teamsWebhookUrlOf(params);
  return {
    ...rest,
    webhook_url: "",
    webhook_url_set: Boolean(url),
    webhook_url_hint: url ? teamsWebhookHint(url) : "",
  };
}

/** The actions with every Teams URL hidden (see maskTeamsParams). */
export function maskTeamsActions<T extends ActionWithParams>(actions: T[]): T[] {
  return actions.map((action) =>
    action.params && "webhook_url_encrypted" in action.params
      ? { ...action, params: maskTeamsParams(action.params) }
      : action,
  );
}

/** Job data as it may be kept in the execution history: no webhook URL, encrypted or not. */
export function withoutTeamsSecrets<T extends Record<string, any>>(data: T): T {
  if (!data || !("webhook_url_encrypted" in data || "webhook_url" in data)) return data;
  const { webhook_url_encrypted: _encrypted, webhook_url: _typed, ...rest } = data;
  return rest as T;
}
