/** Checks what a caller sends to create or edit a webhook endpoint. */

import { assertSafeOutboundUrl, UnsafeOutboundUrlError } from "../../utils/safeOutboundUrl";
import { WebhookApiError } from "./webhookApiError";
import { WEBHOOK_EVENT_TYPES } from "./webhookEvents";

export interface CreateWebhookEndpointInput {
  name: string;
  url: string;
  eventTypes: string[];
  header: { name: string; value: string } | null;
}

/** Only what the caller wants to change. A header without a value keeps the stored value. */
export interface UpdateWebhookEndpointInput {
  name?: string;
  url?: string;
  eventTypes?: string[];
  header?: { name: string; value?: string } | null;
  status?: "enabled" | "paused";
}

const CREATE_FIELDS = ["name", "url", "event_types", "header"];
const UPDATE_FIELDS = [...CREATE_FIELDS, "status"];

const MAX_NAME_LENGTH = 255;
const MAX_URL_LENGTH = 2048;
const MAX_HEADER_NAME_LENGTH = 100;
const MAX_HEADER_VALUE_LENGTH = 4096;

/** A field name as HTTP defines it. */
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
/** Set by us, or by the connection. */
const RESERVED_HEADER_NAME =
  /^(host|content-.*|transfer-encoding|connection|expect|keep-alive|te|trailer|upgrade|proxy-.*|webhook-.*|user-agent)$/i;
/** What undici sends. Headers alone also accepts other control characters. */
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]+$/;

type Fields = Record<string, unknown>;

const readFields = (value: unknown, allowed: string[]): Fields => {
  const isObject = typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isObject || Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new WebhookApiError("invalid_request");
  }
  return value as Fields;
};

const parseName = (value: unknown): string => {
  const name = typeof value === "string" ? value.trim() : "";
  // Counted in code points, like the column. PostgreSQL has no null character.
  if (name === "" || [...name].length > MAX_NAME_LENGTH || name.includes("\0")) {
    throw new WebhookApiError("invalid_name");
  }
  return name;
};

const parseUrl = (value: unknown): string => {
  const raw = typeof value === "string" ? value.trim() : "";
  let url: string;
  try {
    url = assertSafeOutboundUrl(raw, { keepTrailingSlash: true, httpsOnly: true });
  } catch (error) {
    if (!(error instanceof UnsafeOutboundUrlError)) throw error;
    // The error itself can quote the address, so only its code is passed on.
    if (error.code === "invalid-url" && !/^https:\/\//i.test(raw)) {
      throw new WebhookApiError("not_https");
    }
    throw new WebhookApiError("address_refused", error.code);
  }
  if (url.length > MAX_URL_LENGTH) throw new WebhookApiError("address_refused", "invalid-url");
  return url;
};

const parseEventTypes = (value: unknown): string[] => {
  if (value === undefined) throw new WebhookApiError("no_events");
  if (!Array.isArray(value) || !value.every((type) => WEBHOOK_EVENT_TYPES.includes(type))) {
    throw new WebhookApiError("invalid_request");
  }
  if (value.length === 0) throw new WebhookApiError("no_events");
  // In the order of the catalogue, so that the same choice is stored the same way.
  return WEBHOOK_EVENT_TYPES.filter((type) => value.includes(type));
};

const parseHeaderName = (value: unknown): string => {
  if (
    typeof value !== "string" ||
    value.length > MAX_HEADER_NAME_LENGTH ||
    !HEADER_NAME.test(value) ||
    RESERVED_HEADER_NAME.test(value)
  ) {
    throw new WebhookApiError("header_name_refused");
  }
  return value;
};

/** Whether fetch sends the value, and sends it unchanged: it trims spaces around it. */
const isSentAsGiven = (value: string): boolean => {
  if (!HEADER_VALUE.test(value)) return false;
  try {
    return new Headers({ "X-Value": value }).get("X-Value") === value;
  } catch {
    return false;
  }
};

const parseHeaderValue = (value: unknown): string => {
  if (
    typeof value !== "string" ||
    value.length > MAX_HEADER_VALUE_LENGTH ||
    !isSentAsGiven(value)
  ) {
    throw new WebhookApiError("header_value_refused");
  }
  return value;
};

const parseHeader = (value: unknown): { name: string; value?: string } | null => {
  if (value === null) return null;
  const fields = readFields(value, ["name", "value"]);
  const name = parseHeaderName(fields.name);
  return "value" in fields ? { name, value: parseHeaderValue(fields.value) } : { name };
};

const parseStatus = (value: unknown): "enabled" | "paused" => {
  // Only we turn an endpoint off.
  if (value !== "enabled" && value !== "paused") throw new WebhookApiError("invalid_request");
  return value;
};

export const parseCreateInput = (body: unknown): CreateWebhookEndpointInput => {
  const fields = readFields(body, CREATE_FIELDS);
  const input = {
    name: parseName(fields.name),
    url: parseUrl(fields.url),
    eventTypes: parseEventTypes(fields.event_types),
  };
  const header = parseHeader(fields.header ?? null);
  if (!header) return { ...input, header: null };
  if (header.value === undefined) throw new WebhookApiError("header_value_refused");
  return { ...input, header: { name: header.name, value: header.value } };
};

export const parseUpdateInput = (body: unknown): UpdateWebhookEndpointInput => {
  const fields = readFields(body, UPDATE_FIELDS);
  if (Object.keys(fields).length === 0) throw new WebhookApiError("invalid_request");
  return {
    ...("name" in fields && { name: parseName(fields.name) }),
    ...("url" in fields && { url: parseUrl(fields.url) }),
    ...("event_types" in fields && { eventTypes: parseEventTypes(fields.event_types) }),
    ...("header" in fields && { header: parseHeader(fields.header) }),
    ...("status" in fields && { status: parseStatus(fields.status) }),
  };
};
