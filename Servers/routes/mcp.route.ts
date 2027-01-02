import express, { NextFunction, Request, Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { authenticateJWTForMcp } from "../middleware/auth.middleware";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { buildMcpServer } from "../mcp/server";
import { requireMcpAccess } from "../middleware/mcpAccess.middleware";
import { mcpOAuthUrls } from "../mcp/oauth";
import { requestTokenOf } from "../utils/requestToken.utils";
import { mcpCallRecorderOf, recordMcpCalls } from "../mcp/callLog";
import logger from "../utils/logger/fileLogger";

const router = express.Router();

/**
 * How an MCP client learns to sign in (RFC 9728 §5.1, required by the MCP
 * authorization spec): every 401 names the protected resource metadata, which
 * names this deployment's authorization server. A request without a token is
 * answered here with that 401; authenticateJWT would answer 400. The token is
 * a header, or the session cookie when the web app asks for its tool list.
 */
function oauthChallenge(req: Request, res: Response, next: NextFunction) {
  const urls = mcpOAuthUrls();
  if (urls) {
    const challenge = `Bearer resource_metadata="${urls.resourceMetadata}"`;
    const status = res.status.bind(res);
    res.status = (code: number) => {
      if (code === 401) res.set("WWW-Authenticate", challenge);
      return status(code);
    };
  }
  if (!requestTokenOf(req)) {
    return res.status(401).json(STATUS_CODE[401]({ message: req.t!("Token not found") }));
  }
  return next();
}

// recordMcpCalls comes before authentication so that a call the gate refuses
// is logged too; it writes nothing for a request that never authenticated.
router.use(oauthChallenge, recordMcpCalls, authenticateJWTForMcp, requireMcpAccess);

/**
 * One MCP request.
 *
 * Stateless: a fresh server and transport per request, with no session id, so
 * nothing is held between calls and any backend instance can serve any client.
 * `enableJsonResponse` keeps replies as ordinary JSON rather than an SSE
 * stream, which survives the proxy in front of the deployment unchanged.
 */
async function handleMcpRequest(req: Request, res: Response) {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = buildMcpServer({
    userId: req.userId!,
    organizationId: req.organizationId ?? null,
    role: req.role!,
    isSuperAdmin: req.isSuperAdmin === true,
  });

  // Every response passes through send, so the call log sees how each
  // request ended (mcp/callLog.ts).
  const recorder = mcpCallRecorderOf(res);
  if (recorder) {
    const send = transport.send.bind(transport);
    transport.send = (message, options) => {
      recorder.observe(message);
      return send(message, options);
    };
  }

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    // express.json() already consumed the body, so it is passed in rather than
    // re-read from the stream.
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    logger.error(`❌ MCP request failed: ${(error as Error).message}`);
    if (!res.headersSent) {
      res.status(500).json(STATUS_CODE[500]({ message: "MCP request failed" }));
    }
  }
}

// Stateless mode serves no standalone event stream and keeps no session to
// terminate, so the other two verbs the spec allows are answered explicitly
// rather than falling through to the app's 404.
function rejectMcpGet(_req: Request, res: Response) {
  res.status(405).json(STATUS_CODE[405]({ message: "Use POST for MCP requests" }));
}

function rejectMcpDelete(_req: Request, res: Response) {
  res.status(405).json(STATUS_CODE[405]({ message: "This MCP server is stateless" }));
}

// Named handlers give each operation a distinct operationId in swagger.yaml.
router.post("/", handleMcpRequest);
router.get("/", rejectMcpGet);
router.delete("/", rejectMcpDelete);

export default router;
