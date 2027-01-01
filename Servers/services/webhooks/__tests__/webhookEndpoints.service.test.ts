import fs from "fs";
import path from "path";
import { WEBHOOK_API_ERRORS } from "../webhookApiError";
import { listEventTypes, WebhookApiError } from "../webhookEndpoints.service";
import { WEBHOOK_EVENT_TYPES } from "../webhookEvents";

describe("listEventTypes", () => {
  it("names the record and the action of every event, in the order of the catalogue", () => {
    const types = listEventTypes();
    expect(types.map(({ type }) => type)).toEqual(WEBHOOK_EVENT_TYPES);
    for (const { type, record_type, action } of types) {
      expect(`${record_type}.${action}`).toBe(type);
      expect(record_type).toBeTruthy();
      expect(action).toBeTruthy();
    }
  });
});

describe("WebhookApiError", () => {
  it("carries the code and status of its refusal", () => {
    const error = new WebhookApiError("not_found");
    expect(error).toBeInstanceOf(WebhookApiError);
    expect(error).toMatchObject({ code: "not_found", statusCode: 404 });
    expect(new WebhookApiError("address_refused", "credentials").reason).toBe("credentials");
  });

  it.each(["en", "de", "fr"])("has every message in %s", (language) => {
    const file = path.join(__dirname, `../../../locales/${language}.json`);
    const messages = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const [, message] of Object.values(WEBHOOK_API_ERRORS)) {
      expect(messages[message]).toBeTruthy();
      if (language !== "en") expect(messages[message]).not.toBe(message);
    }
  });
});
