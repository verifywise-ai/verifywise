import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { translateError } from "../utils/i18n.utils";
import {
  getLicenseStatus,
  installLicense,
  isCloudDeployment,
  removeLicense,
} from "../services/license/deploymentLicense.service";

const FILE = "license.ctrl.ts";

/** A license file is a single short token; anything far larger is not one. */
const MAX_LICENSE_BODY_LENGTH = 16384;

/** The license state of the deployment. Every signed-in user may read it (it drives the badge). */
export async function getLicenseStatusHandler(req: Request, res: Response) {
  const fn = "getLicenseStatusHandler";
  try {
    const status = await getLicenseStatus();
    return res.status(200).json(STATUS_CODE[200](status));
  } catch (error) {
    logStructured("error", "failed to read license status", fn, FILE);
    logger.error(`❌ Error in ${fn}:`, error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/** Installs a license file (super admin). Body: `{ license: "<token>" }`, the file's content. */
export async function installLicenseHandler(req: Request, res: Response) {
  const fn = "installLicenseHandler";
  logStructured("processing", "installing license", fn, FILE);

  if (isCloudDeployment()) {
    return res
      .status(409)
      .json(STATUS_CODE[409](req.t!("Licenses apply to self-hosted deployments only")));
  }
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
      logStructured("error", `license refused: ${result.reason}`, fn, FILE);
      return res.status(400).json(STATUS_CODE[400]({ message, reason: result.reason }));
    }
    logStructured("successful", `license ${result.payload.lid} installed`, fn, FILE);
    return res.status(200).json(STATUS_CODE[200](await getLicenseStatus()));
  } catch (error) {
    logStructured("error", "failed to install license", fn, FILE);
    logger.error(`❌ Error in ${fn}:`, error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/** Removes the installed license (super admin); the deployment returns to evaluation use. */
export async function removeLicenseHandler(req: Request, res: Response) {
  const fn = "removeLicenseHandler";
  try {
    await removeLicense();
    logStructured("successful", "license removed", fn, FILE);
    return res.status(200).json(STATUS_CODE[200](await getLicenseStatus()));
  } catch (error) {
    logStructured("error", "failed to remove license", fn, FILE);
    logger.error(`❌ Error in ${fn}:`, error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
