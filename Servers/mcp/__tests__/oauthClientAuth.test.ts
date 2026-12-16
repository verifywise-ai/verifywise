import express from "express";
import request from "supertest";
import { authenticateClient } from "@modelcontextprotocol/sdk/server/auth/middleware/clientAuth.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import { acceptBasicClientAuth, parseBasicClientCredentials } from "../oauthClientAuth";

const basic = (id: string, secret: string) =>
  `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64")}`;

describe("parseBasicClientCredentials", () => {
  it("reads the client id and secret", () => {
    expect(parseBasicClientCredentials(basic("client-1", "s3cret"))).toEqual({
      clientId: "client-1",
      clientSecret: "s3cret",
    });
  });

  /** RFC 6749 §2.3.1: both parts are form-encoded before base64. */
  it("form-decodes both parts, and keeps a colon inside the secret", () => {
    expect(parseBasicClientCredentials(basic("a b:c", "x:y/z"))).toEqual({
      clientId: "a b:c",
      clientSecret: "x:y/z",
    });
    const plus = `Basic ${Buffer.from("my+client:pa+ss").toString("base64")}`;
    expect(parseBasicClientCredentials(plus)).toEqual({
      clientId: "my client",
      clientSecret: "pa ss",
    });
  });

  it.each([
    undefined,
    "Bearer abc",
    "Basic",
    `Basic ${Buffer.from("no-colon").toString("base64")}`,
    `Basic ${Buffer.from(":secret-only").toString("base64")}`,
    `Basic ${Buffer.from("%E0%A4%A:secret").toString("base64")}`,
  ])("rejects %p", (header) => {
    expect(parseBasicClientCredentials(header)).toBeNull();
  });
});

describe("acceptBasicClientAuth in front of the SDK's client authentication", () => {
  const clientsStore: OAuthRegisteredClientsStore = {
    getClient: async (clientId) =>
      clientId === "confidential"
        ? { client_id: "confidential", client_secret: "s3cret", redirect_uris: [] }
        : undefined,
  };
  const app = express();
  app.post("/token", acceptBasicClientAuth, authenticateClient({ clientsStore }), (req, res) => {
    res.json({
      client: (req as express.Request & { client: { client_id: string } }).client.client_id,
      body: req.body,
    });
  });

  it("authenticates a confidential client that sends Basic credentials", async () => {
    const res = await request(app)
      .post("/token")
      .set("Authorization", basic("confidential", "s3cret"))
      .type("form")
      .send({ grant_type: "authorization_code", code: "c" });
    expect(res.status).toBe(200);
    expect(res.body.client).toBe("confidential");
    expect(res.body.body.grant_type).toBe("authorization_code");
  });

  it("still lets the SDK refuse a wrong secret", async () => {
    const res = await request(app)
      .post("/token")
      .set("Authorization", basic("confidential", "wrong"))
      .type("form")
      .send({ grant_type: "authorization_code" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid_client");
  });

  it("leaves client_secret_post untouched", async () => {
    const res = await request(app)
      .post("/token")
      .type("form")
      .send({ client_id: "confidential", client_secret: "s3cret" });
    expect(res.status).toBe(200);
  });

  it("refuses two authentication methods in one request", async () => {
    const res = await request(app)
      .post("/token")
      .set("Authorization", basic("confidential", "s3cret"))
      .type("form")
      .send({ client_secret: "s3cret" });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("invalid_client");
  });

  it("refuses a body client_id that differs from the Basic one", async () => {
    const res = await request(app)
      .post("/token")
      .set("Authorization", basic("confidential", "s3cret"))
      .type("form")
      .send({ client_id: "someone-else" });
    expect(res.status).toBe(401);
  });

  it("refuses malformed Basic credentials", async () => {
    const res = await request(app)
      .post("/token")
      .set("Authorization", "Basic !!!")
      .type("form")
      .send({});
    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toMatch(/^Basic/);
  });
});
