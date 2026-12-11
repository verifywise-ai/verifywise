import express, { Request, Response } from "express";
import cors from "cors";
import { authorizationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/authorize.js";
import { tokenHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/token.js";
import { clientRegistrationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/register.js";
import { revocationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/revoke.js";
import authenticateJWT from "../../middleware/auth.middleware";
import { authorizationServerMetadata, mcpOAuthProvider } from "../../mcp/oauth";
import { acceptBasicClientAuth } from "../../mcp/oauthClientAuth";
import {
  decideAuthorizationRequestHandler,
  getAuthorizationRequestHandler,
  listConnectionsHandler,
  revokeConnectionHandler,
} from "../../controllers/mcpOAuth.ctrl";

const router = express.Router();

// The OAuth endpoints of the MCP server's sign-in (mcp/oauth.ts). The SDK's
// handlers validate the protocol (PKCE, client authentication, redirect URIs)
// and rate-limit per IP. The SDK's mcpAuthRouter is not used because it
// serves these at the site root, which the deployment's proxies do not send
// to the backend; here they sit under the issuer, /api/v1/oauth.
router.use("/authorize", authorizationHandler({ provider: mcpOAuthProvider }));
// acceptBasicClientAuth lets a confidential client authenticate with HTTP
// Basic (client_secret_basic), which the SDK's handlers do not read.
router.use("/token", acceptBasicClientAuth, tokenHandler({ provider: mcpOAuthProvider }));
router.use("/register", clientRegistrationHandler({ clientsStore: mcpOAuthProvider.clientsStore }));
router.use("/revoke", acceptBasicClientAuth, revocationHandler({ provider: mcpOAuthProvider }));

/**
 * The authorization server metadata again, at the issuer-relative locations
 * some clients try instead of the RFC 8414 one at the site root
 * (routes/mcpOAuthMetadata.route.ts): the OpenID Connect discovery path the
 * MCP authorization spec lists last, and the same path for RFC 8414. Both sit
 * under /api, so no proxy needs a rule for them.
 */
function getIssuerRelativeMetadata(_req: Request, res: Response) {
  const metadata = authorizationServerMetadata();
  if (!metadata) return res.status(404).json({ error: "MCP sign-in is not configured" });
  return res.status(200).json(metadata);
}

router.get("/.well-known/oauth-authorization-server", cors(), getIssuerRelativeMetadata);
router.get("/.well-known/openid-configuration", cors(), getIssuerRelativeMetadata);

// The consent page and the MCP tab, for the signed-in user.
router.get("/authorization-requests", authenticateJWT, getAuthorizationRequestHandler);
router.post("/authorization-requests/decision", authenticateJWT, decideAuthorizationRequestHandler);
router.get("/connections", authenticateJWT, listConnectionsHandler);
router.delete("/connections/:id", authenticateJWT, revokeConnectionHandler);

export default router;
