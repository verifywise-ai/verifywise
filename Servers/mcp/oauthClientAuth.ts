/**
 * @fileoverview HTTP Basic client authentication for the MCP OAuth endpoints
 *
 * The SDK's token and revocation handlers read the client's credentials from
 * the form body only (client_secret_post). RFC 6749 §2.3.1 makes HTTP Basic the
 * method every authorization server must support, and RFC 7591 makes it the
 * default for a client that registers without naming a method, so a hosted
 * client (a web assistant's connector) that registered as confidential may
 * send its secret in an `Authorization: Basic` header instead.
 *
 * This middleware runs before those handlers: it parses the form body (the
 * SDK's own parser then leaves it alone) and moves Basic credentials into it,
 * so the SDK authenticates the client the same way either way.
 *
 * @module mcp/oauthClientAuth
 */

import express, { NextFunction, Request, Response } from "express";

const parseForm = express.urlencoded({ extended: false });

/** RFC 6749 §2.3.1: the id and secret are form-encoded before they are base64-encoded. */
function formDecode(value: string): string {
  return decodeURIComponent(value.replace(/\+/g, " "));
}

/** The client id and secret of an `Authorization: Basic` header, or null when there is none or it is malformed. */
export function parseBasicClientCredentials(
  header: string | undefined,
): { clientId: string; clientSecret: string } | null {
  if (!header) return null;
  const match = /^Basic\s+([A-Za-z0-9+/=._~-]+)\s*$/i.exec(header);
  if (!match) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator <= 0) return null;
  try {
    return {
      clientId: formDecode(decoded.slice(0, separator)),
      clientSecret: formDecode(decoded.slice(separator + 1)),
    };
  } catch {
    // A malformed percent-escape.
    return null;
  }
}

function invalidClient(res: Response, description: string) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("WWW-Authenticate", 'Basic realm="VerifyWise MCP"');
  return res.status(401).json({ error: "invalid_client", error_description: description });
}

function applyBasicCredentials(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !/^Basic\s/i.test(header)) return next();

  const credentials = parseBasicClientCredentials(header);
  if (!credentials) return invalidClient(res, "Malformed Basic credentials");

  const body: Record<string, unknown> =
    req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
  // RFC 6749 §2.3: a client uses one authentication method per request.
  if (body.client_secret !== undefined) {
    return invalidClient(res, "Use either Basic credentials or client_secret, not both");
  }
  if (body.client_id !== undefined && body.client_id !== credentials.clientId) {
    return invalidClient(res, "client_id does not match the Basic credentials");
  }
  req.body = { ...body, client_id: credentials.clientId, client_secret: credentials.clientSecret };
  return next();
}

/** Accepts client_secret_basic on the endpoint it is mounted in front of. */
export const acceptBasicClientAuth = [parseForm, applyBasicCredentials];
