/** Webhook secrets and signatures, following Standard Webhooks. */

import { createHmac, randomBytes } from "crypto";

const SECRET_PREFIX = "whsec_";
const KEY_BYTES = 32;

/**
 * Turns a message into the headers that prove it came from us. An interface of
 * its own, so a receiver with another header format can bring its own signer.
 */
export type WebhookSigner = (
  message: { id: string; timestamp: number; body: string },
  secrets: string[],
) => Record<string, string>;

export const newWebhookSecret = (): string =>
  SECRET_PREFIX + randomBytes(KEY_BYTES).toString("base64");

/** The HMAC key: the bytes behind the prefix, not the text itself. */
const keyOf = (secret: string): Buffer => {
  const key = Buffer.from(secret.slice(SECRET_PREFIX.length), "base64");
  if (!secret.startsWith(SECRET_PREFIX) || key.length !== KEY_BYTES) {
    throw new Error("Not a webhook secret");
  }
  return key;
};

/**
 * One signature per secret, current first, so a receiver that still holds the
 * previous secret accepts the message too. Throws rather than return headers
 * without a signature.
 */
export const signStandardWebhook: WebhookSigner = ({ id, timestamp, body }, secrets) => {
  if (secrets.length === 0) throw new Error("No webhook secret to sign with");
  const signatures = secrets.map((secret) => {
    const hmac = createHmac("sha256", keyOf(secret)).update(`${id}.${timestamp}.${body}`);
    return `v1,${hmac.digest("base64")}`;
  });
  return {
    "webhook-id": id,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": signatures.join(" "),
  };
};
