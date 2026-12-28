import { NextFunction, Request, Response } from "express";
import { getIsVisibleQuery } from "../utils/aiTrustCentre.utils";
import { getOrganizationIdFromTenantHash } from "../tools/getTenantHash";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { getTokenPayload } from "../utils/jwt.utils";
import { getUserByIdQuery } from "../utils/user.utils";
import logger from "../utils/logger/fileLogger";
import { requestTokenOf } from "../utils/requestToken.utils";

type PreviewAccess = "granted" | "expired" | "denied";

/**
 * Whether the request carries a session token of a current member of the
 * organization. This is how the organization's own people preview a hidden
 * trust centre (Preview opens the public page in a new tab and sends the
 * signed-in user's session cookie) and how Settings loads the logo. API tokens and
 * other typed tokens do not count.
 *
 * "expired" is a member's session token past its expiry: the client can
 * refresh it and try again.
 */
async function previewAccess(req: Request, organizationId: number): Promise<PreviewAccess> {
  // The browser session's token is an httpOnly cookie; API clients send a header.
  const token = requestTokenOf(req);
  if (!token) return "denied";
  const decoded = getTokenPayload(token);
  if (!decoded || decoded.type !== undefined) return "denied";
  if (typeof decoded.expire !== "number") return "denied";
  if (typeof decoded.id !== "number" || decoded.organizationId !== organizationId) return "denied";
  try {
    if (!(await getUserByIdQuery(decoded.id, null, organizationId))) return "denied";
  } catch {
    return "denied";
  }
  return decoded.expire < Date.now() ? "expired" : "granted";
}

/**
 * Serves the public trust centre routes only while the organization has made
 * its trust centre visible. A hidden (or never configured) trust centre is a
 * 404 to everyone except signed-in members of the organization. A member whose
 * access token has expired gets the 406 that makes the client refresh it. When
 * visibility cannot be read the answer is a 500, not a 404: the trust centre
 * may well be published.
 */
export const validateVisibility = async (req: Request, res: Response, next: NextFunction) => {
  const hash = Array.isArray(req.params.hash) ? req.params.hash[0] : req.params.hash;

  if (!hash || hash.replace(/\s+/g, " ").trim().length !== 10) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid hash")));
  }

  let access: PreviewAccess;
  try {
    // Reverse lookup organization ID from tenant hash
    const organizationId = await getOrganizationIdFromTenantHash(hash);
    if (!organizationId) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Organization not found")));
    }
    access = (await getIsVisibleQuery(organizationId))
      ? "granted"
      : await previewAccess(req, organizationId);
  } catch (error) {
    logger.error("Error checking AI Trust Centre visibility:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }

  if (access === "granted") return next();
  if (access === "expired") {
    return res.status(406).json(STATUS_CODE[406]({ message: req.t!("Token expired") }));
  }
  return res.status(404).json(STATUS_CODE[404](req.t!("AI Trust Centre not found")));
};
