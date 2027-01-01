/** The webhook event catalogue: what can be subscribed to and how things are named. */

import { randomBytes } from "crypto";
import { ENTITY_CONFIGS, EntityType } from "../../config/changeHistory.config";

/** Change history types that send events, and the prefix of their event names. */
export const WEBHOOK_RECORD_TYPES: Partial<Record<EntityType, string>> = {
  use_case: "use_case",
  risk: "risk",
  vendor: "vendor",
  vendor_risk: "vendor_risk",
  model_inventory: "model",
  model_risk: "model_risk",
  policy: "policy",
  incident: "incident",
  task: "task",
  training: "training",
  dataset: "dataset",
};

export type WebhookAction = "created" | "updated" | "deleted";

const ACTIONS: WebhookAction[] = ["created", "updated", "deleted"];

/** The events an endpoint can pick. webhook.test is not one of them. */
export const WEBHOOK_EVENT_TYPES: readonly string[] = [
  ...Object.values(WEBHOOK_RECORD_TYPES).flatMap((prefix) =>
    ACTIONS.map((action) => `${prefix}.${action}`),
  ),
  "approval.requested",
  "approval.approved",
  "approval.rejected",
  "approval.withdrawn",
];

/** An approval's entity type as an event names it: the prefix where one exists. */
export const webhookSubjectType = (approvalEntityType: string | null): string | null => {
  if (approvalEntityType === null) return null;
  return Object.prototype.hasOwnProperty.call(WEBHOOK_RECORD_TYPES, approvalEntityType)
    ? WEBHOOK_RECORD_TYPES[approvalEntityType as EntityType]!
    : approvalEntityType;
};

/**
 * The field key for a history field name, which callers give as a key or a
 * label. Null for anything else, such as a custom field a customer named.
 */
export const webhookFieldKey = (
  entityType: EntityType,
  fieldName: string | null | undefined,
): string | null => {
  if (!fieldName) return null;
  const labels = ENTITY_CONFIGS[entityType].fieldLabels;
  if (Object.prototype.hasOwnProperty.call(labels, fieldName)) return fieldName;
  return Object.keys(labels).find((key) => labels[key] === fieldName) ?? null;
};

/** What "Send a test" sends. No endpoint picks it, and it is not resent. */
export const WEBHOOK_TEST_EVENT = "webhook.test";
/** No other delivery has so few, so a claim finds a test without reading the events. */
export const WEBHOOK_TEST_ATTEMPTS = 1;

/** Older events are deleted with their deliveries, and until then not sent again. */
export const WEBHOOK_KEEP_DAYS = 30;

// Crockford base32, as ULIDs use it: no I, L, O or U.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** "evt_" and a ULID: 48 bits of time, then 80 random bits. */
export const newWebhookEventId = (): string => {
  let time = Date.now();
  let timePart = "";
  for (let i = 0; i < 10; i++) {
    timePart = ALPHABET[time % 32] + timePart;
    time = Math.floor(time / 32);
  }
  let randomPart = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of randomBytes(10)) {
    buffer = ((buffer << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      randomPart += ALPHABET[(buffer >> bits) & 31];
    }
  }
  return `evt_${timePart}${randomPart}`;
};
