import express, { Request, Response } from "express";
import cors from "cors";
import { authorizationServerMetadata, protectedResourceMetadata } from "../mcp/oauth";

const router = express.Router();

/**
 * The two discovery documents of the MCP server's sign-in. Their paths are
 * fixed by RFC 9728 and RFC 8414 (the well-known prefix goes at the site
 * root, before the resource or issuer path), so they cannot sit under
 * /api/v1. Mounted at /.well-known; the deployment's proxies send these two
 * prefixes to the backend (see Clients/nginx.conf). Public, like any OAuth metadata, and readable
 * cross-origin for browser-based MCP clients.
 */
function sendMetadata(res: Response, metadata: object | null) {
  if (!metadata) return res.status(404).json({ error: "MCP sign-in is not configured" });
  return res.status(200).json(metadata);
}

function getProtectedResourceMetadata(_req: Request, res: Response) {
  return sendMetadata(res, protectedResourceMetadata());
}

function getAuthorizationServerMetadata(_req: Request, res: Response) {
  return sendMetadata(res, authorizationServerMetadata());
}

router.get("/oauth-protected-resource/api/mcp", cors(), getProtectedResourceMetadata);
router.get("/oauth-authorization-server/api/v1/oauth", cors(), getAuthorizationServerMetadata);

// The same two documents at the bare site root, for clients that skip the
// resource or issuer path: ones that ignore the WWW-Authenticate hint, and
// ones written to the 2025-03-26 MCP spec, which looked only at the root. The
// documents name the full resource and issuer, so a client that follows them
// ends up at the same endpoints. Every proxy already sends these paths here
// (the /.well-known/oauth- prefix).
router.get("/oauth-protected-resource", cors(), getProtectedResourceMetadata);
router.get("/oauth-authorization-server", cors(), getAuthorizationServerMetadata);

export default router;
