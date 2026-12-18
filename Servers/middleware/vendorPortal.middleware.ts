/**
 * Authentication of the vendor portal. It shares nothing with staff sessions.
 *
 * A request carries the portal session token as `Authorization: Bearer`. There is no
 * cookie, so a browser never sends it on its own and there is nothing to forge across
 * sites. Only a token of `type: "vendor_portal"` is accepted here, and `authenticateJWT`
 * refuses that type, so a portal session reaches no staff route and a staff session no
 * portal route.
 *
 * The session is `res.locals.vendorPortal`: the assessment, its organization and the
 * contact. Handlers take those ids from there and from nowhere else; no portal route has an
 * assessment or organization id in its path or body.
 *
 * Every failure is the same 401. The portal then shows the code page again, whose own
 * request answers 404 when the link itself no longer works.
 */
import { NextFunction, Request, Response } from "express";
import { PortalSession, resolveSession } from "../services/vendorAssessments/portalAccess.service";
import { logStructuredError } from "../utils/logger/fileLogger";
import { STATUS_CODE } from "../utils/statusCode.utils";

export const getPortalSession = (res: Response): PortalSession =>
  res.locals.vendorPortal as PortalSession;

export async function authenticateVendorPortal(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const [scheme, token] = (req.headers.authorization ?? "").split(" ");
  let session: PortalSession | null = null;
  try {
    session = scheme === "Bearer" ? await resolveSession(token) : null;
  } catch (error) {
    logStructuredError(
      "vendor portal session could not be checked",
      error,
      "authenticateVendorPortal",
      "vendorPortal.middleware.ts",
    );
    res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
    return;
  }
  if (!session) {
    res.status(401).json(STATUS_CODE[401]({ message: req.t!("Your session has ended") }));
    return;
  }
  res.locals.vendorPortal = session;
  next();
}
