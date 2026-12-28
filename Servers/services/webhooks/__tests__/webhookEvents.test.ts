import { ENTITY_CONFIGS } from "../../../config/changeHistory.config";
import {
  newWebhookEventId,
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_RECORD_TYPES,
  webhookFieldKey,
  webhookSubjectType,
} from "../webhookEvents";

const PREFIXES = [
  "use_case",
  "risk",
  "vendor",
  "vendor_risk",
  "model",
  "model_risk",
  "policy",
  "incident",
  "task",
  "training",
  "dataset",
];

describe("webhook event catalogue", () => {
  it("maps the 11 change history types to their event prefixes", () => {
    expect(Object.values(WEBHOOK_RECORD_TYPES)).toEqual(PREFIXES);
    expect(WEBHOOK_RECORD_TYPES.model_inventory).toBe("model");
    expect(Object.keys(WEBHOOK_RECORD_TYPES)).toEqual(
      PREFIXES.map((prefix) => (prefix === "model" ? "model_inventory" : prefix)),
    );
  });

  it("lists the 37 selectable events in the spec's order", () => {
    expect(WEBHOOK_EVENT_TYPES).toEqual([
      ...PREFIXES.flatMap((p) => [`${p}.created`, `${p}.updated`, `${p}.deleted`]),
      "approval.requested",
      "approval.approved",
      "approval.rejected",
      "approval.withdrawn",
    ]);
    expect(WEBHOOK_EVENT_TYPES).toHaveLength(37);
    expect(new Set(WEBHOOK_EVENT_TYPES).size).toBe(37);
    expect(WEBHOOK_EVENT_TYPES).not.toContain("webhook.test");
  });

  it("names an approval subject with its event prefix where one exists", () => {
    expect(webhookSubjectType("model_inventory")).toBe("model");
    expect(webhookSubjectType("use_case")).toBe("use_case");
    expect(webhookSubjectType("file")).toBe("file");
    expect(webhookSubjectType("constructor")).toBe("constructor");
    expect(webhookSubjectType(null)).toBeNull();
  });

  it("turns a field key or label into the key", () => {
    expect(webhookFieldKey("vendor", "review_status")).toBe("review_status");
    expect(webhookFieldKey("vendor", ENTITY_CONFIGS.vendor.fieldLabels.review_status)).toBe(
      "review_status",
    );
    // Shared with reporter_id and approved_by_id: the first key wins.
    expect(webhookFieldKey("incident", "Reporter")).toBe("reporter");
    expect(webhookFieldKey("incident", "Approved by")).toBe("approved_by");
  });

  it("leaves out names that are neither a key nor a label", () => {
    expect(webhookFieldKey("training", "Assignment: Ada Lovelace")).toBeNull();
    expect(webhookFieldKey("task", "constructor")).toBeNull();
    expect(webhookFieldKey("task", null)).toBeNull();
    expect(webhookFieldKey("task", undefined)).toBeNull();
  });

  it("makes evt_ ULIDs that start with the time and do not repeat", () => {
    // The ULID specification's example time.
    jest.useFakeTimers({ now: 1469918176385 });
    try {
      const first = newWebhookEventId();
      const second = newWebhookEventId();
      expect(first).toMatch(/^evt_[0-9A-HJKMNP-TV-Z]{26}$/);
      expect(first.slice(0, 14)).toBe("evt_01ARYZ6S41");
      expect(second).not.toBe(first);
    } finally {
      jest.useRealTimers();
    }
  });
});
