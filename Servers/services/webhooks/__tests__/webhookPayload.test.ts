import { describe, it, expect } from "@jest/globals";
import { StoredWebhookEvent, webhookBody } from "../webhookPayload";

const event = (overrides: Partial<StoredWebhookEvent> = {}): StoredWebhookEvent => ({
  id: "evt_01JG3V8K2M4N6P8Q0R2S4T6V8W",
  event_type: "vendor.updated",
  record_type: "vendor",
  record_id: 418,
  changed_fields: ["review_status", "reviewer"],
  actor_type: "user",
  actor_id: 77,
  subject_type: null,
  subject_id: null,
  occurred_at: new Date("2026-12-27T14:03:11.482Z"),
  ...overrides,
});

const dataOf = (overrides: Partial<StoredWebhookEvent>) =>
  JSON.parse(webhookBody(event(overrides), 12)).data;

describe("webhookBody", () => {
  it("writes an update with its changed fields", () => {
    expect(JSON.parse(webhookBody(event(), 12))).toEqual({
      id: "evt_01JG3V8K2M4N6P8Q0R2S4T6V8W",
      type: "vendor.updated",
      timestamp: "2026-12-27T14:03:11.482Z",
      version: 1,
      data: {
        organization_id: 12,
        record: { type: "vendor", id: 418 },
        changed_fields: ["review_status", "reviewer"],
        actor: { type: "user", id: 77 },
      },
    });
  });

  it("keeps an empty list of changed fields on an update", () => {
    expect(dataOf({ changed_fields: [] }).changed_fields).toEqual([]);
  });

  it.each(["vendor.created", "vendor.deleted"])("leaves changed fields out of %s", (event_type) => {
    expect(dataOf({ event_type, changed_fields: [] })).toEqual({
      organization_id: 12,
      record: { type: "vendor", id: 418 },
      actor: { type: "user", id: 77 },
    });
  });

  it("gives the system no id, and an unknown user a null one", () => {
    expect(dataOf({ actor_type: "system", actor_id: null }).actor).toEqual({
      type: "system",
      id: null,
    });
    expect(dataOf({ actor_id: null }).actor).toEqual({ type: "user", id: null });
  });

  it("adds the subject to approval events only", () => {
    const approval = {
      event_type: "approval.approved",
      record_type: "approval_request",
      record_id: 5,
      changed_fields: [],
      subject_type: "model",
    };
    expect(dataOf({ ...approval, subject_id: 9 })).toEqual({
      organization_id: 12,
      record: { type: "approval_request", id: 5 },
      subject: { type: "model", id: 9 },
      actor: { type: "user", id: 77 },
    });
    expect(dataOf({ ...approval, subject_id: null }).subject).toEqual({ type: "model", id: null });
  });
});
