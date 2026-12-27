/**
 * The /v1 virtual key proxy must hand the gateway the request the client sent:
 * - the /v1 prefix, which Express strips because the router is mounted at /v1
 * - the JSON body, which the app-wide express.json() parser has already read
 *   from the stream, so it has to be written to the proxied request again
 *
 * http-proxy-middleware is ESM-only and mapped to a stub under Jest, so these
 * tests check the options the route passes to it.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { EventEmitter } from "events";
import express from "express";
import http from "http";
import net from "net";
import request from "supertest";
import { gzipSync } from "zlib";

const proxyOptions: any[] = [];
const fixRequestBody = jest.fn();
jest.mock("http-proxy-middleware", () => ({
  createProxyMiddleware: (options: any) => {
    proxyOptions.push(options);
    return (_req: unknown, _res: unknown, next: () => void) => next();
  },
  fixRequestBody: (...args: unknown[]) => fixRequestBody(...args),
}));

import virtualKeyProxyRoutes from "../virtualKeyProxy.route";

beforeEach(() => {
  proxyOptions.length = 0;
  fixRequestBody.mockClear();
});

describe("/v1 virtual key proxy forwarding", () => {
  it("puts back the /v1 prefix Express strips from the mounted path", () => {
    virtualKeyProxyRoutes();
    const { pathRewrite } = proxyOptions[0];

    expect(pathRewrite("/chat/completions")).toBe("/v1/chat/completions");
    expect(pathRewrite("/models?limit=5")).toBe("/v1/models?limit=5");
    expect(pathRewrite("/")).toBe("/v1/");
  });

  it("re-sends the body the JSON parser already consumed", () => {
    virtualKeyProxyRoutes();
    const proxyReq = { setHeader: jest.fn() };
    const req = { body: { model: "customer-faq-assistant", messages: [] } };

    proxyOptions[0].on.proxyReq(proxyReq, req, {});

    expect(fixRequestBody).toHaveBeenCalledWith(proxyReq, req);
  });
});

describe("/v1 virtual key proxy body handling", () => {
  // The app-wide JSON parser skips /v1, so the route caps the size itself and
  // forwards the exact bytes it received.
  const appWithRoute = () => {
    const app = express();
    app.use("/v1", virtualKeyProxyRoutes());
    return app;
  };

  it("rejects a body over 10 MB with the gateway's error shape", async () => {
    const res = await request(appWithRoute())
      .post("/v1/chat/completions")
      .set("Content-Type", "application/json")
      .send("x".repeat(10 * 1024 * 1024 + 1));

    expect(res.status).toBe(413);
    expect(res.body).toEqual({ detail: "Request body is larger than 10 MB" });
  });

  it("writes a raw body to the proxied request unchanged", () => {
    virtualKeyProxyRoutes();
    const raw = Buffer.from('{"model":"faq","seed":12345678901234567890}');
    const proxyReq = { setHeader: jest.fn(), removeHeader: jest.fn(), write: jest.fn() };

    proxyOptions[0].on.proxyReq(proxyReq, { body: raw }, {});

    expect(proxyReq.setHeader).toHaveBeenCalledWith("Content-Length", raw.length);
    expect(proxyReq.write).toHaveBeenCalledWith(raw);
    expect(fixRequestBody).not.toHaveBeenCalled();
  });

  it("drops the client's framing and encoding headers, which no longer fit the body", () => {
    // Sending Transfer-Encoding: chunked next to Content-Length is rejected by
    // strict HTTP parsers; the body is also decompressed by then
    virtualKeyProxyRoutes();
    const proxyReq = { setHeader: jest.fn(), removeHeader: jest.fn(), write: jest.fn() };

    proxyOptions[0].on.proxyReq(proxyReq, { body: Buffer.from("{}") }, {});

    expect(proxyReq.removeHeader).toHaveBeenCalledWith("Transfer-Encoding");
    expect(proxyReq.removeHeader).toHaveBeenCalledWith("Content-Encoding");
  });

  it("decompresses a gzip body before forwarding it", async () => {
    // The stubbed proxy calls next(), so this handler sees what would be sent
    const app = appWithRoute();
    app.use((req, res) => {
      res.json({ forwarded: (req.body as Buffer).toString("utf8") });
    });
    const json = '{"model":"faq","messages":[]}';

    const res = await request(app)
      .post("/v1/chat/completions")
      // supertest re-serializes a Buffer sent as application/json; the route
      // reads every content type the same way
      .set("Content-Type", "application/octet-stream")
      .set("Content-Encoding", "gzip")
      .send(gzipSync(json));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ forwarded: json });
  });

  it("applies the 10 MB cap to the decompressed size, not the wire size", async () => {
    // ~11 MB of "x" compresses to a few KB; the cap must still trip
    const res = await request(appWithRoute())
      .post("/v1/chat/completions")
      .set("Content-Type", "application/octet-stream")
      .set("Content-Encoding", "gzip")
      .send(gzipSync("x".repeat(11 * 1024 * 1024)));

    expect(res.status).toBe(413);
    expect(res.body).toEqual({ detail: "Request body is larger than 10 MB" });
  });

  it("answers 400 in the gateway's error shape for a body that cannot be decompressed", async () => {
    const res = await request(appWithRoute())
      .post("/v1/chat/completions")
      .set("Content-Type", "application/octet-stream")
      .set("Content-Encoding", "gzip")
      .send(Buffer.from("not gzip at all"));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ detail: "Invalid request body" });
  });

  it("drops Expect once the body is read, so the proxy writes the body", async () => {
    const app = appWithRoute();
    app.use((req, res) => {
      res.json({ expect: req.headers.expect ?? null });
    });

    const res = await request(app)
      .post("/v1/chat/completions")
      .set("Content-Type", "application/octet-stream")
      .set("Expect", "100-continue")
      .send(Buffer.from("{}"));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ expect: null });
  });

  it("names the problem when the body's encoding is not supported", async () => {
    const res = await request(appWithRoute())
      .post("/v1/chat/completions")
      .set("Content-Type", "application/octet-stream")
      .set("Content-Encoding", "compress")
      .send(Buffer.from("x"));

    expect(res.status).toBe(415);
    expect(res.body).toEqual({ detail: "Unsupported Content-Encoding; use gzip, deflate or br" });
  });
});

describe("/v1 virtual key proxy errors", () => {
  const fakeRes = (headersSent: boolean) => ({
    headersSent,
    writeHead: jest.fn(),
    end: jest.fn(),
    destroy: jest.fn(),
  });

  /** What Node reports for a request to this address. */
  const failure = (host: string, port: number, timeout?: number) =>
    new Promise<Error>((resolve) => {
      const req = http.request({ host, port, method: "POST", timeout });
      req.on("timeout", () => req.destroy());
      req.on("error", resolve);
      req.end("{}");
    });

  const answerTo = (err: unknown) => {
    virtualKeyProxyRoutes();
    const res = fakeRes(false);
    proxyOptions[0].on.error(err, { url: "/mcp/hook" }, res);
    expect(JSON.parse(res.end.mock.calls[0][0] as string)).toEqual({
      detail: "AI Gateway proxy error",
    });
    expect(res.writeHead).toHaveBeenCalledWith(expect.any(Number), {
      "Content-Type": "application/json",
    });
    return res.writeHead.mock.calls[0][0];
  };

  it("answers 503 when no connection to the gateway was made", async () => {
    const failed = (code: string, syscall: string) =>
      Object.assign(new Error(`${syscall} ${code}`), { code, syscall });

    // Port 1: nobody listens. "localhost" can be two addresses, and then the
    // error holds one for each of them.
    expect(answerTo(await failure("127.0.0.1", 1))).toBe(503);
    expect(answerTo(await failure("localhost", 1))).toBe(503);
    expect(
      answerTo(
        Object.assign(new Error(), { code: "ETIMEDOUT", errors: [failed("ETIMEDOUT", "connect")] }),
      ),
    ).toBe(503);
    expect(answerTo(failed("ENOTFOUND", "getaddrinfo"))).toBe(503);
    expect(answerTo(failed("ETIMEDOUT", "connect"))).toBe(503);
  });

  const hookCall = { originalUrl: "/v1/mcp/hook", body: {} };

  it("gives up on a gateway host that does not answer before the hook does", async () => {
    virtualKeyProxyRoutes();
    const socket = Object.assign(new EventEmitter(), { connecting: true });
    const destroyed = new Promise<Error>((resolve) => {
      const proxyReq = { socket, setHeader: jest.fn(), destroy: resolve };
      proxyOptions[0].on.proxyReq(proxyReq, hookCall, {});
    });
    const started = Date.now();
    const err = await destroyed;
    expect(Date.now() - started).toBeLessThan(2900); // the hook waits 3 seconds
    expect(answerTo(err)).toBe(503);
  });

  it("does not take a busy process for a gateway that cannot be reached", async () => {
    const server = net.createServer((socket) => socket.on("error", () => undefined));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as net.AddressInfo;
    // Timers come right after this phase of the event loop, before the sockets
    await new Promise((resolve) => setImmediate(resolve));
    const socket = net.connect(port, "127.0.0.1");
    try {
      await new Promise<void>((resolve) => process.nextTick(resolve)); // now it is connecting
      virtualKeyProxyRoutes();
      const destroy = jest.fn();
      proxyOptions[0].on.proxyReq({ socket, setHeader: jest.fn(), destroy }, hookCall, {});
      const until = Date.now() + 2100; // nothing else runs, the connection is made meanwhile
      while (Date.now() < until);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(socket.connecting).toBe(false);
      expect(destroy).not.toHaveBeenCalled();
    } finally {
      socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("lets a model call wait longer for its connection", () => {
    jest.useFakeTimers();
    try {
      virtualKeyProxyRoutes();
      const destroy = jest.fn();
      const socket = Object.assign(new EventEmitter(), { connecting: true });
      const req = { originalUrl: "/v1/chat/completions", body: {} };
      proxyOptions[0].on.proxyReq({ socket, setHeader: jest.fn(), destroy }, req, {});
      jest.advanceTimersByTime(10_000);
      expect(destroy).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("leaves a request alone once it has its connection", () => {
    jest.useFakeTimers();
    try {
      virtualKeyProxyRoutes();
      const destroy = jest.fn();
      const socket = Object.assign(new EventEmitter(), { connecting: true });
      const reused = Object.assign(new EventEmitter(), { connecting: false });
      for (const used of [socket, reused]) {
        proxyOptions[0].on.proxyReq({ socket: used, setHeader: jest.fn(), destroy }, hookCall, {});
      }
      socket.emit("connect");
      jest.advanceTimersByTime(120_000); // a long answer
      expect(destroy).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("answers 504 when the connection was lost or timed out after it was made", async () => {
    let answer = (socket: net.Socket) => void socket.end();
    const server = net.createServer((socket) => {
      socket.on("error", () => undefined);
      socket.once("data", () => answer(socket));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as net.AddressInfo;
    try {
      expect(answerTo(await failure("127.0.0.1", port))).toBe(504);
      answer = (socket) => void socket.resetAndDestroy();
      expect(answerTo(await failure("127.0.0.1", port))).toBe(504);
      answer = () => undefined; // never
      expect(answerTo(await failure("127.0.0.1", port, 100))).toBe(504);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("cuts a response that already started streaming, so the client sees it was not complete", () => {
    virtualKeyProxyRoutes();
    const res = fakeRes(true);

    proxyOptions[0].on.error(new Error("socket hang up"), { url: "/chat/completions" }, res);

    expect(res.writeHead).not.toHaveBeenCalled();
    expect(res.end).not.toHaveBeenCalled();
    expect(res.destroy).toHaveBeenCalled();
  });
});
