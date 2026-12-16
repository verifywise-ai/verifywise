/**
 * AI Gateway Routes — thin proxy to FastAPI AIGateway service.
 *
 * All logic (CRUD, chat proxy, guardrails, spend, etc.) lives in the
 * AIGateway Python service. Express only handles JWT authentication and
 * forwards the request with tenant context headers.
 */

import { createProxyMiddleware, fixRequestBody } from "http-proxy-middleware";
import authenticateJWT from "../middleware/auth.middleware";
import express, { Request, Router } from "express";
import { updateGuardrailSettings } from "../controllers/aiGatewaySettings.ctrl";
import { getGatewayInternalKey, getGatewayUrl } from "../utils/aiGatewayConfig";
import { createPermissionFlagMiddleware } from "../utils/proxyPermissionFlag.utils";

const jsonParser = express.json({ limit: "50mb" });

/**
 * Header that tells the AI Gateway the caller holds "llmKeys.admin", so a
 * custom role (which never matches the "Admin" role name the gateway also
 * accepts) can manage provider keys. The proxy always strips a client-supplied
 * value and sets it only from the permission, so the gateway can trust it the
 * same way it trusts x-role.
 */
export const LLM_KEYS_ADMIN_HEADER = "x-can-manage-llm-keys";

/**
 * Marks every request this proxy forwards for a signed-in user. The gateway's
 * scheduled-job routes (budget resets, purges, log sealing) act across
 * organizations and refuse a request carrying it; the backend's jobs call the
 * gateway directly and never send it. Always set here, so a client cannot
 * remove it.
 */
export const GATEWAY_PROXY_HEADER = "x-verifywise-proxy";

/**
 * Gateway routes that answer with a file. They never get the empty-JSON
 * fallback below when the gateway is down; they get the 502 error instead.
 */
const GATEWAY_DOWNLOAD_PATHS = ["/mcp/audit/export"];

/**
 * True for a request URL that downloads a file. The proxy's pathRewrite has
 * already turned req.url into /internal/... by the time its error handler
 * runs, so the prefix is dropped first.
 */
export const isGatewayDownload = (url: string | undefined): boolean => {
  const path = (url ?? "")
    .split("?")[0]
    .replace(/^\/internal(?=\/)/, "")
    .replace(/\/+$/, "");
  return GATEWAY_DOWNLOAD_PATHS.includes(path);
};

type KeysPermissionRequest = Request & { canManageLlmKeys?: boolean };

/**
 * For writes to the provider key routes, resolve whether the caller holds
 * "llmKeys.admin". The gateway already accepts the "Admin" role name, so no
 * lookup is needed for it. Fails closed: on a lookup error the flag stays
 * unset and the gateway checks the role name only.
 */
export const resolveLlmKeysPermission = createPermissionFlagMiddleware({
  pathPrefix: "/keys",
  permission: "llmKeys.admin",
  flag: "canManageLlmKeys",
  skipLookupForRoles: ["Admin"],
  logLabel: "AI Gateway Proxy",
});

/** Idle limit for ordinary gateway calls: abort if the gateway goes quiet. */
const GATEWAY_TIMEOUT_MS = 30_000;

/**
 * Idle limit for file downloads. The gateway streams them in batches, and a
 * batch on a large, tightly filtered log can take longer than 30 s to find
 * its rows. Matches the client's 15-minute export timeout.
 */
const GATEWAY_DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;

function aiGatewayRoutes() {
  const router = Router();

  const makeProxy = (timeoutMs: number) =>
    createProxyMiddleware({
      // The startup fallback http-proxy-middleware requires; router below wins.
      target: getGatewayUrl(),
      // Resolve the gateway URL per request, so it follows AI_GATEWAY_URL as
      // read now rather than when the router was built.
      router: () => getGatewayUrl(),
      changeOrigin: true,
      timeout: timeoutMs, // abort if the client socket stays idle this long
      proxyTimeout: timeoutMs, // abort if the gateway stays silent this long
      // /api/ai-gateway/* → /internal/*
      pathRewrite: { "^/": "/internal/" },
      on: {
        proxyReq: (proxyReq, req) => {
          const expressReq = req as Request;

          // Forward internal API key
          proxyReq.setHeader("x-internal-key", getGatewayInternalKey());
          proxyReq.setHeader(GATEWAY_PROXY_HEADER, "1");

          // Forward the request id so logs thread across services
          if (expressReq.requestId) {
            proxyReq.setHeader("x-request-id", expressReq.requestId);
          }
          // Strip client-supplied tenant headers: the gateway trusts these,
          // so they must only ever come from the authenticated JWT context.
          proxyReq.removeHeader("x-organization-id");
          proxyReq.removeHeader("x-user-id");
          proxyReq.removeHeader("x-role");
          proxyReq.removeHeader(LLM_KEYS_ADMIN_HEADER);

          // Forward tenant context from JWT
          if (expressReq.organizationId) {
            proxyReq.setHeader("x-organization-id", expressReq.organizationId.toString());
          }
          if (expressReq.userId) {
            proxyReq.setHeader("x-user-id", expressReq.userId.toString());
          }
          if (expressReq.role) {
            proxyReq.setHeader("x-role", expressReq.role);
          }
          if ((expressReq as KeysPermissionRequest).canManageLlmKeys) {
            proxyReq.setHeader(LLM_KEYS_ADMIN_HEADER, "true");
          }

          // Re-stream parsed body to proxy target
          fixRequestBody(proxyReq, req as Request);
        },
        error: (err, req, res) => {
          const errAny = err as any;
          const isConnectionRefused =
            errAny.code === "ECONNREFUSED" || errAny.code === "ECONNRESET";

          // A response already under way (a streamed download) cannot become an
          // error response: cut it off, so the client sees a failed transfer
          // rather than a file that ends cleanly but is incomplete.
          if (res && "headersSent" in res && (res as any).headersSent) {
            console.error(
              "[AI Gateway Proxy] Error after the response started for",
              req.url,
              errAny.message || errAny.code || errAny,
            );
            (res as any).destroy(err);
            return;
          }

          // For read-only GET endpoints, return a graceful empty response when the
          // AI Gateway service is not running, so the UI degrades silently.
          // Downloads are excluded: an empty JSON body would be saved as the file.
          if (
            isConnectionRefused &&
            req.method === "GET" &&
            !isGatewayDownload(req.url) &&
            res &&
            "writeHead" in res
          ) {
            (res as any).writeHead(200, { "Content-Type": "application/json" });
            (res as any).end(JSON.stringify({ data: [] }));
            return;
          }

          console.error(
            "[AI Gateway Proxy] Error for",
            req.url,
            errAny.message || errAny.code || errAny,
          );
          if (res && "writeHead" in res) {
            (res as any).writeHead(502, { "Content-Type": "application/json" });
            (res as any).end(
              JSON.stringify({
                error: "AI Gateway proxy error",
                message: errAny.message || errAny.code || "Unknown error",
              }),
            );
          }
        },
      },
    });

  const proxy = makeProxy(GATEWAY_TIMEOUT_MS);
  const downloadProxy = makeProxy(GATEWAY_DOWNLOAD_TIMEOUT_MS);

  // Settings updates go through Express first so retention changes are
  // recorded in the audit ledger; the gateway still enforces admin access.
  router.put("/guardrails/settings", authenticateJWT, jsonParser, updateGuardrailSettings);

  // File downloads stream for longer, so they get the longer idle limit.
  for (const path of GATEWAY_DOWNLOAD_PATHS) {
    router.get(path, authenticateJWT, downloadProxy);
  }

  // All routes: authenticate JWT, parse body, forward to AIGateway
  router.use("/", authenticateJWT, jsonParser, resolveLlmKeysPermission, proxy);

  return router;
}

export default aiGatewayRoutes;
