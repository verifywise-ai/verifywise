import http from "http";
import type { AddressInfo } from "net";
import { EventEmitter } from "events";
import express from "express";
import request from "supertest";
import { createLogger, format } from "winston";

jest.mock("../../../observability/otel", () => ({
  recordRequestMetric: jest.fn(),
  getDeploymentName: () => "test-deployment",
  emitOtlpLog: jest.fn(),
}));

let mockRouteLogger: ReturnType<typeof createLogger> | undefined;
jest.mock("../fileLogger", () => ({
  __esModule: true,
  default: {
    error: (message: unknown, meta?: unknown) => mockRouteLogger?.error(String(message), meta),
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
  },
}));

import {
  createProcessErrorHandlers,
  ErrorEnvelopeSender,
  ErrorTrackingConfig,
  ErrorTrackingWinstonTransport,
  hookWorkerErrorTracking,
  parseDsn,
  resolveErrorTrackingConfig,
} from "../errorTrackingTransport";
import { requestMetricsMiddleware } from "../../../middleware/requestMetrics.middleware";
import { asyncLocalStorage } from "../../context/context";

interface Receiver {
  server: http.Server;
  url: string;
  bodies: string[];
  headers: http.IncomingHttpHeaders[];
}

async function startReceiver(): Promise<Receiver> {
  const bodies: string[] = [];
  const headers: http.IncomingHttpHeaders[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      bodies.push(body);
      headers.push(req.headers);
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.end('{"id":"ok"}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  return { server, url: `http://127.0.0.1:${port}/api/1/envelope/`, bodies, headers };
}

function makeSender(overrides: Partial<ErrorTrackingConfig> = {}) {
  return new ErrorEnvelopeSender({
    enabled: true,
    envelopeUrl: "http://127.0.0.1:1/envelope",
    publicKey: "publickey123",
    environment: "test",
    queueMax: 200,
    batchSize: 20,
    timeoutMs: 2000,
    ...overrides,
  });
}

function makeLogger(sender: ErrorEnvelopeSender) {
  return createLogger({
    level: "error",
    format: format.printf(({ message }) => String(message)),
    transports: [new ErrorTrackingWinstonTransport(sender)],
  });
}

function parseEvents(bodies: string[]) {
  return bodies.map((body) => {
    const lines = body.split("\n");
    return JSON.parse(lines[2]);
  });
}

describe("ErrorTrackingTransport", () => {
  const openServers: http.Server[] = [];
  afterEach(async () => {
    mockRouteLogger = undefined;
    await Promise.all(
      openServers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))),
    );
  });

  it("is disabled by default and parses DSN envelope endpoints", () => {
    expect(resolveErrorTrackingConfig({}).enabled).toBe(false);
    expect(
      resolveErrorTrackingConfig({ ERROR_TRACKING_DSN: "https://key@gt.example.com/7" }).enabled,
    ).toBe(false);
    const enabled = resolveErrorTrackingConfig({
      ERROR_TRACKING_ENABLED: "true",
      ERROR_TRACKING_DSN: "https://key@gt.example.com/prefix/7",
    });
    expect(enabled).toMatchObject({
      enabled: true,
      envelopeUrl: "https://gt.example.com/prefix/api/7/envelope/",
      publicKey: "key",
    });
    expect(parseDsn("not a url")).toBeNull();
  });

  it("sends only error logs with route/org/request context and PII scrubbed", async () => {
    const rx = await startReceiver();
    openServers.push(rx.server);
    const sender = makeSender({ envelopeUrl: rx.url, bearerToken: "jwt-push-token" });
    const logger = makeLogger(sender);

    await asyncLocalStorage.run(
      { organizationId: 42, route: "/api/risks?token=urlsecret", requestId: "req-abc" },
      async () => {
        logger.info("info must not be tracked");
        logger.error("Upload failed for jane@example.com password=supersecretpw", {
          organizationId: 42,
        });
      },
    );
    await sender.flush();

    expect(rx.bodies).toHaveLength(1);
    expect(rx.headers[0].authorization).toBe("Bearer jwt-push-token");
    const event = parseEvents(rx.bodies)[0];
    expect(event.tags.route).toBe("/api/risks");
    expect(event.tags.organization_id).toBe("42");
    expect(event.tags.request_id).toBe("req-abc");
    const raw = JSON.stringify(event);
    expect(raw).not.toContain("jane@example.com");
    expect(raw).not.toContain("supersecretpw");
    expect(raw).not.toContain("urlsecret");
  });

  it("bounds queue, drops oldest safely and never throws on network failure", async () => {
    const failingFetch = jest.fn().mockRejectedValue(new Error("network down"));
    const sender = new ErrorEnvelopeSender(
      {
        enabled: true,
        envelopeUrl: "https://obs.example/envelope",
        queueMax: 2,
        batchSize: 50,
        timeoutMs: 200,
        environment: "test",
      },
      failingFetch,
    );
    const promises = [
      sender.capture({ message: "m1 unique-a" }),
      sender.capture({ message: "m2 unique-b" }),
      sender.capture({ message: "m3 unique-c" }),
      sender.capture({ message: "m4 unique-d" }),
    ];
    await expect(sender.flush()).resolves.toBeUndefined();
    await expect(Promise.all(promises)).resolves.toHaveLength(4);
    expect(sender.droppedCount.value).toBeGreaterThanOrEqual(2);
  });

  it("captures a forced Express route 500 with request-id/route/org context to a real HTTP ingest server", async () => {
    const rx = await startReceiver();
    openServers.push(rx.server);
    const sender = makeSender({ envelopeUrl: rx.url });
    mockRouteLogger = makeLogger(sender);

    const app = express();
    app.use(requestMetricsMiddleware);
    app.get("/api/forced-500", (req, _res, next) => {
      (req as express.Request & { organizationId?: number }).organizationId = 77;
      next(new Error("Forced crash for forced.user@example.com"));
    });
    app.use(
      (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        mockRouteLogger?.error("Forced 500 for forced.user@example.com", {
          error: err,
          organizationId: 77,
        });
        res.status(500).json({ error: "Internal server error" });
      },
    );

    const res = await request(app)
      .get("/api/forced-500?token=querysecret")
      .set("x-request-id", "req-force-1")
      .expect(500);
    expect(JSON.stringify(res.body)).not.toContain("forced.user@example.com");
    await sender.flush();

    const events = parseEvents(rx.bodies);
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events.some((e) => e.tags?.route === "/api/forced-500")).toBe(true);
    expect(events.every((e) => e.tags?.organization_id === "77")).toBe(true);
    expect(events.every((e) => e.tags?.request_id === "req-force-1")).toBe(true);
    expect(JSON.stringify(events)).not.toContain("forced.user@example.com");
    expect(JSON.stringify(events)).not.toContain("querysecret");
  });

  it.each(["automation-actions", "slack-notifications"])(
    "captures thrown BullMQ %s worker errors without serializing job payload PII",
    async (queueName) => {
      const rx = await startReceiver();
      openServers.push(rx.server);
      const sender = makeSender({ envelopeUrl: rx.url });
      const logger = makeLogger(sender);
      const emitter = new EventEmitter();
      hookWorkerErrorTracking(emitter, queueName, logger);

      emitter.emit(
        "failed",
        { name: "send_report", data: { organizationId: 9, email: "payload@example.com" } },
        new Error("worker failed for owner@example.com"),
      );
      await sender.flush();

      expect(rx.bodies).toHaveLength(1);
      const event = parseEvents(rx.bodies)[0];
      expect(event.extra.worker).toBe(queueName);
      expect(event.extra.jobName).toBe("send_report");
      expect(event.tags.organization_id).toBe("9");
      const raw = JSON.stringify(event);
      expect(raw).not.toContain("payload@example.com");
      expect(raw).not.toContain("owner@example.com");
    },
  );

  it("captures and flushes unhandled rejection/exception before exiting with code 1", async () => {
    const fakeSender = {
      capture: jest.fn().mockResolvedValue(undefined),
      flush: jest.fn().mockResolvedValue(undefined),
    };
    const exit = jest.fn();
    const handlers = createProcessErrorHandlers(fakeSender, exit);
    handlers.onUnhandledRejection("jwt-like eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig");
    handlers.onUncaughtException(new Error("fatal"));
    await new Promise((r) => setTimeout(r, 20));
    expect(fakeSender.capture).toHaveBeenCalledTimes(2);
    expect(fakeSender.flush).toHaveBeenCalledTimes(2);
    expect(exit).toHaveBeenNthCalledWith(1, 1);
    expect(exit).toHaveBeenNthCalledWith(2, 1);
  });
});
