/**
 * @fileoverview Authenticated TOTP MFA management endpoints (verifywise#4647 item 5).
 *
 * Users enroll, verify, disable, and rotate recovery codes for their own
 * account (`req.userId` from the session JWT). All routes use `authLimiter`.
 */

import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { translateError } from "../utils/i18n.utils";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { logEvent } from "../utils/logger/dbLogger";
import { getUserByIdQuery } from "../utils/user.utils";
import {
  confirmTotpEnrollment,
  disableTotp,
  getMfaStatus,
  rotateRecoveryCodes,
  startTotpEnrollment,
} from "../services/mfa.service";

export async function getMfaStatusHandler(req: Request, res: Response): Promise<Response> {
  try {
    const status = await getMfaStatus(req.userId!);
    return res.status(200).json(STATUS_CODE[200](status));
  } catch (error) {
    logger.error("❌ Error in getMfaStatusHandler:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function enrollMfaHandler(req: Request, res: Response): Promise<Response> {
  try {
    const user = await getUserByIdQuery(req.userId!);
    if (!user) {
      return res.status(404).json(STATUS_CODE[404](req.t!("User not found")));
    }
    const result = await startTotpEnrollment(user.id!, user.email);
    if (!result) {
      return res.status(400).json(STATUS_CODE[400](req.t!("MFA is already enabled")));
    }
    return res.status(200).json(STATUS_CODE[200](result));
  } catch (error) {
    logger.error("❌ Error in enrollMfaHandler:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function confirmMfaEnrollmentHandler(req: Request, res: Response): Promise<Response> {
  try {
    const result = await confirmTotpEnrollment(req.userId!, req.body?.code);
    if (result.status === "already_enabled") {
      return res.status(400).json(STATUS_CODE[400](req.t!("MFA is already enabled")));
    }
    if (result.status === "not_pending") {
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("No pending MFA enrollment. Start setup again.")));
    }
    if (result.status === "invalid_code") {
      return res
        .status(401)
        .json(STATUS_CODE[401](req.t!("Invalid authentication code. Please try again.")));
    }
    logStructured("successful", "TOTP MFA enabled", "confirmMfaEnrollmentHandler", "mfa.ctrl.ts");
    await logEvent(
      "Update",
      "User enabled TOTP multi-factor authentication",
      req.userId!,
      req.organizationId!,
    );
    return res.status(200).json(STATUS_CODE[200]({ recoveryCodes: result.recoveryCodes }));
  } catch (error) {
    logger.error("❌ Error in confirmMfaEnrollmentHandler:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function disableMfaHandler(req: Request, res: Response): Promise<Response> {
  try {
    const { password, code } = req.body ?? {};
    const result = await disableTotp(req.userId!, password, code);
    if (result.status === "invalid_password") {
      return res.status(401).json(STATUS_CODE[401](req.t!("Current password is incorrect")));
    }
    if (result.status === "invalid_code") {
      return res
        .status(401)
        .json(STATUS_CODE[401](req.t!("Invalid authentication code. Please try again.")));
    }
    if (result.status === "not_enabled") {
      return res.status(400).json(STATUS_CODE[400](req.t!("MFA is not enabled")));
    }
    await logEvent(
      "Update",
      "User disabled TOTP multi-factor authentication",
      req.userId!,
      req.organizationId!,
    );
    return res.status(200).json(STATUS_CODE[200]({ message: req.t!("MFA disabled") }));
  } catch (error) {
    logger.error("❌ Error in disableMfaHandler:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function rotateRecoveryCodesHandler(req: Request, res: Response): Promise<Response> {
  try {
    const { password, code } = req.body ?? {};
    const result = await rotateRecoveryCodes(req.userId!, password, code);
    if (result.status === "invalid_password") {
      return res.status(401).json(STATUS_CODE[401](req.t!("Current password is incorrect")));
    }
    if (result.status === "invalid_code") {
      return res
        .status(401)
        .json(STATUS_CODE[401](req.t!("Invalid authentication code. Please try again.")));
    }
    if (result.status === "not_enabled") {
      return res.status(400).json(STATUS_CODE[400](req.t!("MFA is not enabled")));
    }
    await logEvent(
      "Update",
      "User regenerated MFA recovery codes",
      req.userId!,
      req.organizationId!,
    );
    return res.status(200).json(STATUS_CODE[200]({ recoveryCodes: result.recoveryCodes }));
  } catch (error) {
    logger.error("❌ Error in rotateRecoveryCodesHandler:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
