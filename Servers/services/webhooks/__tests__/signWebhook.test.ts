import { describe, it, expect } from "@jest/globals";
import { Webhook } from "standardwebhooks";
import { newWebhookSecret, signStandardWebhook } from "../signWebhook";

const body = JSON.stringify({ type: "risk.updated", data: { name: "Müller – 株式会社" } });
// The verifier refuses timestamps more than five minutes from now.
const message = { id: "evt_01TEST", timestamp: Math.floor(Date.now() / 1000), body };

describe("newWebhookSecret", () => {
  it("is whsec_ and 32 random bytes in base64", () => {
    const secret = newWebhookSecret();
    expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);
    expect(Buffer.from(secret.slice("whsec_".length), "base64")).toHaveLength(32);
    expect(newWebhookSecret()).not.toBe(secret);
  });
});

describe("signStandardWebhook", () => {
  it("is accepted by an independent verifier", () => {
    const secret = newWebhookSecret();
    const headers = signStandardWebhook(message, [secret]);
    expect(headers).toEqual({
      "webhook-id": message.id,
      "webhook-timestamp": String(message.timestamp),
      "webhook-signature": expect.stringMatching(/^v1,[A-Za-z0-9+/]{43}=$/),
    });
    expect(new Webhook(secret).verify(body, headers)).toEqual(JSON.parse(body));
  });

  it("signs with every secret, current first, and each verifies alone", () => {
    const current = newWebhookSecret();
    const previous = newWebhookSecret();
    const headers = signStandardWebhook(message, [current, previous]);

    expect(new Webhook(current).verify(body, headers)).toEqual(JSON.parse(body));
    expect(new Webhook(previous).verify(body, headers)).toEqual(JSON.parse(body));
    expect(() => new Webhook(newWebhookSecret()).verify(body, headers)).toThrow();

    const signatures = headers["webhook-signature"].split(" ");
    expect(signatures).toHaveLength(2);
    expect(signatures[0]).toBe(signStandardWebhook(message, [current])["webhook-signature"]);
  });

  it("does not verify once the body, id or timestamp changes", () => {
    const secret = newWebhookSecret();
    const headers = signStandardWebhook(message, [secret]);
    const verifier = new Webhook(secret);
    expect(() => verifier.verify(body.replace("risk", "rizk"), headers)).toThrow();
    expect(() => verifier.verify(body, { ...headers, "webhook-id": "evt_02TEST" })).toThrow();
    expect(() =>
      verifier.verify(body, { ...headers, "webhook-timestamp": String(message.timestamp - 1) }),
    ).toThrow();
  });

  it.each([
    ["no secret", []],
    ["a secret without the prefix", ["c2VjcmV0"]],
    ["a secret of the wrong length", ["whsec_c2VjcmV0"]],
  ])("refuses to sign with %s, without naming it", (_label, secrets) => {
    expect(() => signStandardWebhook(message, secrets)).toThrow(/^(?!.*c2VjcmV0)/);
  });
});
