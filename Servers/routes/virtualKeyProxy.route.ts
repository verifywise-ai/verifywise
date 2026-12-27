/**
 * Virtual Key Proxy Routes — thin proxy to FastAPI AIGateway service.
 *
 * OpenAI-compatible /v1/* endpoints. No JWT required.
 * Virtual key authentication is handled by the AIGateway Python service.
 */

import { createProxyMiddleware, fixRequestBody } from "http-proxy-middleware";
import type { ClientRequest } from "http";
import express, { NextFunction, Request, Response, Router } from "express";
import { getGatewayUrl } from "../utils/aiGatewayConfig";

const MAX_BODY = "10mb";

// The hook's adapters wait 3 seconds for a check by default. A gateway host that
// drops packets must be reported as unreachable before they give up, or they take
// the outage for a check that was lost and stop the agent.
const CONNECT_TIMEOUT_MS = 2000;

/** Ends a proxied request that gets no connection to the gateway in time. */
function limitConnectTime(proxyReq: ClientRequest) {
  const socket = proxyReq.socket;
  if (!socket?.connecting) return; // a kept connection that is reused
  const giveUp = () => {
    if (!socket.connecting) return;
    const err = new Error("connect ETIMEDOUT (AI Gateway)");
    proxyReq.destroy(Object.assign(err, { code: "ETIMEDOUT", syscall: "connect" }));
  };
  // When this process was too busy to see the connection being made, the timer
  // comes first. That is no outage, so let Node handle its sockets before looking
  const timer = setTimeout(() => setImmediate(giveUp), CONNECT_TIMEOUT_MS);
  const stop = () => clearTimeout(timer);
  socket.once("connect", stop);
  socket.once("close", stop);
}

// app.ts skips its JSON parser for /v1 so the gateway receives the bytes the
// client sent. This keeps the size cap without parsing: the body is read as
// raw bytes and written to the gateway as is. A gzip/deflate/br body is
// decompressed first (the cap then applies to the decompressed size), because
// the gateway does not decompress request bodies.
const rawBody = express.raw({ type: () => true, limit: MAX_BODY });

/** Whether a request failed before it had a connection to the gateway. */
function neverConnected(err: unknown): boolean {
  const { errors, syscall } = (err ?? {}) as { errors?: unknown[]; syscall?: string };
  // Node tries every address of a name, and then gives one error for each
  if (Array.isArray(errors) && errors.length > 0) return errors.every(neverConnected);
  return syscall === "connect" || syscall === "getaddrinfo";
}

function virtualKeyProxyRoutes() {
  const router = Router();

  const proxy = createProxyMiddleware({
    // The startup fallback http-proxy-middleware requires; router below wins.
    target: getGatewayUrl(),
    // Resolve the gateway URL per request, so it follows AI_GATEWAY_URL as
    // read now rather than when the router was built.
    router: () => getGatewayUrl(),
    changeOrigin: true,
    // The router is mounted at /v1, so Express hands it "/chat/completions".
    // The gateway serves these routes under /v1, so put the prefix back.
    pathRewrite: (path: string) => `/v1${path}`,
    on: {
      // The body has been read before the proxy runs, so it must be written to
      // the proxied request again or the gateway waits for a body that never
      // arrives. rawBody leaves a Buffer, sent as is. fixRequestBody covers a
      // parsed object, in case a JSON parser ever runs first.
      proxyReq: (proxyReq, req) => {
        // Other calls may wait for a slow lookup or a lost packet
        if (/^\/v1\/mcp\/hook(?:[/?]|$)/i.test((req as Request).originalUrl ?? "")) {
          limitConnectTime(proxyReq);
        }
        const body = (req as Request).body;
        if (Buffer.isBuffer(body)) {
          // The body is now a complete, decompressed buffer: the client's
          // chunked framing and content encoding no longer describe it
          proxyReq.removeHeader("Transfer-Encoding");
          proxyReq.removeHeader("Content-Encoding");
          proxyReq.setHeader("Content-Length", body.byteLength);
          proxyReq.write(body);
          return;
        }
        fixRequestBody(proxyReq, req as Request);
      },
      error: (err, req, res) => {
        const errAny = err as any;
        console.error(
          `[Virtual Key Proxy] Error for ${req.url}:`,
          errAny.message || errAny.code || errAny,
        );
        if (!res || !("writeHead" in res)) return;
        // A streamed response may fail after headers or chunks went out;
        // writing a status then would throw. Destroy the connection instead
        // of ending it, so the client sees a cut-off stream, not a complete one
        if (res.headersSent) {
          res.destroy();
          return;
        }
        // The hook's adapters let a tool call run when the gateway is down, but
        // not when its check began and was lost: a call can cause that itself
        res.writeHead(neverConnected(err) ? 503 : 504, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ detail: "AI Gateway proxy error" }));
      },
    },
  });

  router.use(rawBody);
  // The body has been read, so "Expect: 100-continue" is already answered.
  // Forwarded, it makes the proxy skip the proxyReq hook above, and the
  // gateway then waits for a body that is never written.
  router.use((req: Request, _res: Response, next: NextFunction) => {
    delete req.headers.expect;
    next();
  });
  router.use("/", proxy);
  // Body errors (too large, aborted upload) answered in the gateway's shape
  router.use(
    (err: { type?: string; status?: number }, _req: Request, res: Response, next: NextFunction) => {
      if (err?.type === "entity.too.large") {
        res.status(413).json({ detail: "Request body is larger than 10 MB" });
        return;
      }
      if (err?.type === "encoding.unsupported") {
        res.status(415).json({ detail: "Unsupported Content-Encoding; use gzip, deflate or br" });
        return;
      }
      if (err?.status && err.status >= 400 && err.status < 500) {
        res.status(err.status).json({ detail: "Invalid request body" });
        return;
      }
      next(err);
    },
  );

  return router;
}

export default virtualKeyProxyRoutes;
