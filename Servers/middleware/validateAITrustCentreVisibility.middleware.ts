import { NextFunction, Request, Response } from "express";
import { getIsVisibleQuery } from "../utils/aiTrustCentre.utils";
import { getOrganizationIdFromTenantHash } from "../tools/getTenantHash";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { getTokenPayload } from "../utils/jwt.utils";
import { getUserByIdQuery } from "../utils/user.utils";

/**
 * Whether the request carries a valid, unexpired session token of a current
 * member of the organization. This is how the organization's own people
 * preview a hidden trust centre (Preview opens the public page in a new tab
 * and sends the signed-in user's token) and how Settings loads the logo.
 * API tokens and other typed tokens do not count.
 */
async function isSessionOfMember(req: Request, organizationId: number): Promise<boolean> {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return false;
  const decoded = getTokenPayload(token);
  if (!decoded || decoded.type !== undefined) return false;
  if (typeof decoded.expire !== "number" || decoded.expire < Date.now()) return false;
  if (typeof decoded.id !== "number" || decoded.organizationId !== organizationId) return false;
  try {
    return Boolean(await getUserByIdQuery(decoded.id, null, organizationId));
  } catch {
    return false;
  }
}

/**
 * Serves the public trust centre routes only while the organization has made
 * its trust centre visible. A hidden (or never configured) trust centre is a
 * 404 to everyone except signed-in members of the organization.
 */
export const validateVisibility = async (req: Request, res: Response, next: NextFunction) => {
  const hash = Array.isArray(req.params.hash) ? req.params.hash[0] : req.params.hash;

  if (!hash || hash.replace(/\s+/g, " ").trim().length !== 10) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid hash")));
  }

  // Reverse lookup organization ID from tenant hash
  const organizationId = await getOrganizationIdFromTenantHash(hash);
  if (!organizationId) {
    return res.status(404).json(STATUS_CODE[404](req.t!("Organization not found")));
  }

  if (await getIsVisibleQuery(organizationId)) return next();
  if (await isSessionOfMember(req, organizationId)) return next();

  return res.status(404).json(STATUS_CODE[404](req.t!("AI Trust Centre not found")));
};
