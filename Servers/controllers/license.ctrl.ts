import { NextFunction, Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { translateError } from "../utils/i18n.utils";
import {
  EMPTY_LICENSE_DETAILS,
  getLicenseStatus,
  installLicense,
  isCloudDeployment,
  removeLicense,
} from "../services/license/deploymentLicense.service";
import { canManageLicense, getLicenseManager } from "../services/license/licenseAccess";

const FILE = "license.ctrl.ts";

/** Who acted, for the log: installing or removing the license changes it for the whole deployment. */
const actor = (req: Request) =>
  `user ${req.userId ?? "unknown"}${req.isSuperAdmin ? " (super admin)" : ""}, organization ${
    req.organizationId ?? "none"
  }`;

/** A license file is a single short token; anything far larger is not one. */
const MAX_LICENSE_BODY_LENGTH = 16384;

/**
 * The license status plus who manages it (`managed_by`, for the deployment),
 * whether the requester may (`can_manage`) and whether this is the hosted
 * service (`cloud`), so the badge can say who to ask and link only for those
 * who can act.
 *
 * On the hosted service, users who cannot manage the license always get status
 * "cloud" and no details: customers never see a license warning, even if the
 * service's own license lapses. Its super admins get the real status, so the
 * badge reminds only them.
 */
const statusFor = async (req: Request) => {
  const managed_by = await getLicenseManager();
  const can_manage = await canManageLicense(req, managed_by);
  const cloud = isCloudDeployment();
  if (cloud && !can_manage) {
    return { status: "cloud" as const, ...EMPTY_LICENSE_DETAILS, managed_by, can_manage, cloud };
  }
  return { ...(await getLicenseStatus()), managed_by, can_manage, cloud };
};

/** Install and remove are for whoever manages the license (see licenseAccess.ts). */
export async function requireLicenseManager(req: Request, res: Response, next: NextFunction) {
  try {
    if (await canManageLicense(req)) return next();
    return res.status(403).json(STATUS_CODE[403](req.t!("Access denied")));
  } catch (error) {
    return next(error);
  }
}

/** The license state of the deployment. Every signed-in user may read it (it drives the badge). */
export async function getLicenseStatusHandler(req: Request, res: Response) {
  const fn = "getLicenseStatusHandler";
  try {
    return res.status(200).json(STATUS_CODE[200](await statusFor(req)));
  } catch (error) {
    logStructured("error", "failed to read license status", fn, FILE);
    logger.error(`❌ Error in ${fn}:`, error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/** Installs a license file (license manager). Body: `{ license: "<token>" }`, the file's content. */
export async function installLicenseHandler(req: Request, res: Response) {
  const fn = "installLicenseHandler";
  logStructured("processing", "installing license", fn, FILE);

  const license = req.body?.license;
  if (typeof license !== "string" || !license.trim()) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Add a license file")));
  }
  if (license.length > MAX_LICENSE_BODY_LENGTH) {
    return res.status(400).json(STATUS_CODE[400](req.t!("This is not a VerifyWise license file")));
  }

  try {
    const result = await installLicense(license, req.userId ?? null);
    if (!result.valid) {
      const message =
        result.reason === "expired"
          ? req.t!("This license has expired")
          : result.reason === "unsupported_version"
            ? req.t!("This license needs a newer version of VerifyWise")
            : req.t!("This is not a VerifyWise license file");
      logStructured("error", `license refused (${result.reason}) for ${actor(req)}`, fn, FILE);
      return res.status(400).json(STATUS_CODE[400]({ message, reason: result.reason }));
    }
    logStructured(
      "successful",
      `license ${result.payload.lid} installed by ${actor(req)}`,
      fn,
      FILE,
    );
    return res.status(200).json(STATUS_CODE[200](await statusFor(req)));
  } catch (error) {
    logStructured("error", "failed to install license", fn, FILE);
    logger.error(`❌ Error in ${fn}:`, error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/** Removes the installed license (license manager); the deployment returns to evaluation use. */
export async function removeLicenseHandler(req: Request, res: Response) {
  const fn = "removeLicenseHandler";
  try {
    await removeLicense();
    logStructured("successful", `license removed by ${actor(req)}`, fn, FILE);
    return res.status(200).json(STATUS_CODE[200](await statusFor(req)));
  } catch (error) {
    logStructured("error", "failed to remove license", fn, FILE);
    logger.error(`❌ Error in ${fn}:`, error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
