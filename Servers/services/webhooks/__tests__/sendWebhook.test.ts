import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import dns from "node:dns";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net, { type AddressInfo } from "node:net";
import path from "node:path";
import { Webhook } from "standardwebhooks";
import { sendWebhook, type WebhookRequest } from "../sendWebhook";
import { newWebhookSecret } from "../signWebhook";

const ENV_FLAGS = ["OUTBOUND_ALLOW_LOOPBACK", "OUTBOUND_BLOCK_PRIVATE_NETWORKS"] as const;
const savedEnv: Record<string, string | undefined> = {};
const servers: http.Server[] = [];

beforeEach(() => {
  for (const name of ENV_FLAGS) savedEnv[name] = process.env[name];
  process.env.OUTBOUND_ALLOW_LOOPBACK = "true";
  delete process.env.OUTBOUND_BLOCK_PRIVATE_NETWORKS;
});

afterEach(async () => {
  for (const name of ENV_FLAGS) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  jest.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    }),
  );
});

/** Start a server on a free port and return its port. */
async function listen(server: http.Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

/** Start an http server and return the address of its /hook/ path. */
async function serve(handler: http.RequestListener): Promise<string> {
  return `http://127.0.0.1:${await listen(http.createServer(handler))}/hook/`;
}

const secret = newWebhookSecret();
const request = (url: string, extra: Partial<WebhookRequest> = {}): WebhookRequest => ({
  url,
  eventId: "evt_01TEST",
  body: '{"type":"webhook.test"}',
  secrets: [secret],
  ...extra,
});

/** Make every DNS lookup end the given way. */
function mockLookup(err: Error | null, address?: string) {
  return jest
    .spyOn(dns, "lookup")
    .mockImplementation(((
      _host: string,
      _options: unknown,
      callback: (err: Error | null, addresses: dns.LookupAddress[]) => void,
    ) => process.nextTick(() => callback(err, address ? [{ address, family: 4 }] : []))) as any);
}

const errorWithCode = (code: string) => Object.assign(new Error(code), { code });

describe("the request", () => {
  it("posts the exact bytes, signed, to the address as typed", async () => {
    const body = JSON.stringify({ type: "risk.updated", name: "Zoë 株式会社 🚀" });
    let received!: { req: http.IncomingMessage; bytes: Buffer };
    const url = await serve((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        received = { req, bytes: Buffer.concat(chunks) };
        res.writeHead(204).end();
      });
    });

    const result = await sendWebhook(request(`${url}?next=/a/`, { body }));

    expect(result).toEqual({
      ok: true,
      statusCode: 204,
      errorReason: null,
      retryAfterMs: null,
      startedAt: expect.any(Date),
      durationMs: expect.any(Number),
    });
    const { req, bytes } = received;
    expect(req.method).toBe("POST");
    expect(req.url).toBe("/hook/?next=/a/");
    expect(bytes.equals(Buffer.from(body, "utf8"))).toBe(true);
    expect(req.headers["content-type"]).toBe("application/json");
    expect(req.headers["user-agent"]).toBe("VerifyWise-Webhooks/1");
    expect(req.headers["webhook-id"]).toBe("evt_01TEST");
    expect(req.headers["webhook-timestamp"]).toBe(
      String(Math.floor(result.startedAt.getTime() / 1000)),
    );
    expect(new Webhook(secret).verify(bytes, req.headers as Record<string, string>)).toEqual(
      JSON.parse(body),
    );
  });

  it("sends the extra header, which cannot replace ours", async () => {
    const seen: http.IncomingHttpHeaders[] = [];
    const url = await serve((req, res) => {
      seen.push(req.headers);
      res.end();
    });

    await sendWebhook(request(url, { header: { name: "X-Api-Key", value: "k-123" } }));
    await sendWebhook(request(url, { header: { name: "Webhook-ID", value: "evt_forged" } }));
    await sendWebhook(request(url, { header: { name: "Content-Type", value: "text/plain" } }));

    expect(seen[0]["x-api-key"]).toBe("k-123");
    expect(seen[1]["webhook-id"]).toBe("evt_01TEST");
    expect(seen[2]["content-type"]).toBe("application/json");
  });

  it("is never sent unsigned", async () => {
    let hits = 0;
    const url = await serve((_req, res) => {
      hits += 1;
      res.end();
    });
    const result = await sendWebhook(request(url, { secrets: [] }));
    expect(result).toMatchObject({ ok: false, statusCode: null, errorReason: "secret_unreadable" });
    expect(hits).toBe(0);
  });
});

describe("the answer", () => {
  it.each([304, 410, 500])("reports %i as http_status", async (status) => {
    const url = await serve((_req, res) => res.writeHead(status).end());
    expect(await sendWebhook(request(url))).toMatchObject({
      ok: false,
      statusCode: status,
      errorReason: "http_status",
    });
  });

  it("does not follow a redirect", async () => {
    const paths: Array<string | undefined> = [];
    const url = await serve((req, res) => {
      paths.push(req.url);
      res.writeHead(302, { Location: "/elsewhere" }).end();
    });
    expect(await sendWebhook(request(url))).toMatchObject({
      ok: false,
      statusCode: null,
      errorReason: "redirect",
    });
    expect(paths).toEqual(["/hook/"]);
  });

  it.each([
    ["120", 120_000],
    ["0", 0],
    ["Wed, 21 Oct 2015 07:28:00 GMT", 0],
    ["-5", null],
    ["1.5", null],
    ["soon", null],
  ])("reads Retry-After %p as %p", async (value, expected) => {
    const url = await serve((_req, res) => res.writeHead(503, { "Retry-After": value }).end());
    expect((await sendWebhook(request(url))).retryAfterMs).toBe(expected);
  });

  it("reads a Retry-After date as the time left until it", async () => {
    const date = new Date(Date.now() + 3_600_000).toUTCString();
    const url = await serve((_req, res) => res.writeHead(429, { "Retry-After": date }).end());
    const { retryAfterMs } = await sendWebhook(request(url));
    // The date has whole seconds, and the send itself takes a moment.
    expect(retryAfterMs).toBeGreaterThan(3_540_000);
    expect(retryAfterMs).toBeLessThanOrEqual(3_600_000);
  });

  it("does not wait for an endless body, and lets go of the connection", async () => {
    let socketClosed!: Promise<void>;
    const url = await serve((req, res) => {
      socketClosed = new Promise((resolve) => req.socket.once("close", () => resolve()));
      res.writeHead(200);
      const chunk = Buffer.alloc(16_384, "x");
      const write = () => {
        while (!res.destroyed && res.write(chunk));
      };
      res.on("drain", write);
      write();
    });

    const result = await sendWebhook(request(url), 30_000);

    expect(result).toMatchObject({ ok: true, statusCode: 200, errorReason: null });
    expect(result.durationMs).toBeLessThan(5_000);
    await socketClosed;
  });
});

describe("no answer", () => {
  const failed = (errorReason: string) => ({
    ok: false,
    statusCode: null,
    errorReason,
    retryAfterMs: null,
  });

  it("gives up after the timeout", async () => {
    const url = await serve(() => undefined);
    const result = await sendWebhook(request(url), 100);
    expect(result).toMatchObject(failed("timeout"));
    expect(result.durationMs).toBeGreaterThanOrEqual(90);
  });

  it("reports a refused connection", async () => {
    const server = http.createServer();
    const port = await listen(server);
    await new Promise((resolve) => server.close(resolve));
    expect(await sendWebhook(request(`http://127.0.0.1:${port}/`))).toMatchObject(
      failed("connection"),
    );
  });

  it("reports a certificate it cannot trust", async () => {
    const fixtures = path.join(__dirname, "../../../extensions/copilot-usage/__tests__/fixtures");
    const port = await listen(
      https.createServer({
        key: fs.readFileSync(path.join(fixtures, "test-app.key.pem")),
        cert: fs.readFileSync(path.join(fixtures, "test-app.cert.pem")),
      }),
    );
    expect(await sendWebhook(request(`https://127.0.0.1:${port}/`))).toMatchObject(failed("tls"));
  });

  it.each([
    ["ENOTFOUND", "dns"],
    ["EAI_AGAIN", "dns"],
    ["ETIMEDOUT", "timeout"],
    ["UND_ERR_CONNECT_TIMEOUT", "timeout"],
    ["CERT_HAS_EXPIRED", "tls"],
    ["ERR_TLS_CERT_ALTNAME_INVALID", "tls"],
    ["EPROTO", "tls"],
    ["ECONNRESET", "connection"],
  ])("reports %s as %s", async (code, reason) => {
    mockLookup(errorWithCode(code));
    expect(await sendWebhook(request("https://hooks.example.com/"))).toMatchObject(failed(reason));
  });

  it("looks at every address that was tried", async () => {
    // The shape of an AggregateError, which the ES6 target has no type for.
    const errors = [errorWithCode("ENETUNREACH"), errorWithCode("ETIMEDOUT")];
    mockLookup(Object.assign(new Error("all failed"), { errors }));
    expect(await sendWebhook(request("https://hooks.example.com/"))).toMatchObject(
      failed("timeout"),
    );
  });

  it("makes no request to a refused address", async () => {
    const lookup = jest.spyOn(dns, "lookup");
    const connect = jest.spyOn(net.Socket.prototype, "connect");
    for (const url of ["http://example.com", "https://169.254.169.254/", "not a url"]) {
      expect(await sendWebhook(request(url))).toMatchObject(failed("blocked_address"));
    }
    expect(lookup).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();

    // The spy does see a real send.
    await sendWebhook(request(await serve((_req, res) => res.end())));
    expect(connect).toHaveBeenCalled();
  });

  it("refuses a name that resolves to a blocked address", async () => {
    mockLookup(null, "169.254.169.254");
    expect(await sendWebhook(request("https://hooks.example.com/"))).toMatchObject(
      failed("blocked_address"),
    );
  });

  it("does not reject on a header that cannot be sent", async () => {
    const url = await serve((_req, res) => res.end());
    expect(
      await sendWebhook(request(url, { header: { name: "X-Key", value: "a\r\nb" } })),
    ).toMatchObject(failed("connection"));
  });
});
