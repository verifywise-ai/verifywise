import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { getInvitationsByTenantQuery } from "../utils/invitation.utils";
import {
  type InvitationChangeRefusal,
  resendInvitationById,
  revokeInvitationById,
} from "../services/invitation.service";

/**
 * GET /api/invitations
 * Returns all pending invitations for the authenticated user's organization.
 */
export const getInvitations = async (req: Request, res: Response): Promise<Response> => {
  try {
    const organizationId = req.organizationId!;
    const invitations = await getInvitationsByTenantQuery(organizationId);
    return res.status(200).json({ invitations });
  } catch (error) {
    console.error("Error fetching invitations:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to fetch invitations")));
  }
};

/**
 * The answer for a revoke or resend that did not happen. not_found is 404
 * (accepted or revoked meanwhile); changed is 409 (a re-invite or another
 * resend changed it after the caller was checked against it).
 * Shared with the super admin routes, which revoke and resend in any
 * organization.
 */
export const invitationRefusalResponse = (
  req: Request,
  res: Response,
  refusal: InvitationChangeRefusal,
  action: "revoke" | "resend",
): Response => {
  switch (refusal) {
    case "not_found":
      return res.status(404).json(STATUS_CODE[404](req.t!("Invitation not found")));
    case "changed":
      return res
        .status(409)
        .json(STATUS_CODE[409](req.t!("The invitation was changed by someone else. Try again.")));
    case "unknown_role":
      return res.status(400).json(STATUS_CODE[400](req.t!("Unknown role")));
    case "exceeds_access":
      return res
        .status(403)
        .json(
          STATUS_CODE[403](
            action === "revoke"
              ? req.t!("You cannot revoke an invitation for a role with more access than your own")
              : req.t!("You cannot invite a user with more access than your own"),
          ),
        );
  }
};

/**
 * DELETE /api/invitations/:id
 * Revoke a pending invitation. Follows the same ceiling as sending and
 * resending: a role may only withdraw invitations for roles it could grant.
 */
export const revokeInvitation = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid invitation ID")));
    }

    const result = await revokeInvitationById({
      organizationId: req.organizationId!,
      id,
      inviterRole: req.role!,
    });
    if (!result.revoked) {
      return invitationRefusalResponse(req, res, result.refusal, "revoke");
    }
    return res.status(200).json({ message: req.t!("Invitation revoked") });
  } catch (error) {
    console.error("Error revoking invitation:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to revoke invitation")));
  }
};

/**
 * POST /api/invitations/:id/resend
 * Resend an invitation email with a fresh token and updated expiry.
 */
export const resendInvitation = async (req: Request, res: Response): Promise<Response> => {
  try {
    const id = parseInt(req.params.id as string, 10);
    if (isNaN(id)) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid invitation ID")));
    }

    const result = await resendInvitationById({
      organizationId: req.organizationId!,
      id,
      inviterRole: req.role!,
      lang: req.lang,
    });
    if (!result.resent) {
      return invitationRefusalResponse(req, res, result.refusal, "resend");
    }
    if (!result.emailSent) {
      return res.status(206).json(STATUS_CODE[206]({ error: result.error, link: result.link }));
    }
    return res.status(200).json({ message: req.t!("Invitation resent successfully") });
  } catch (error) {
    console.error("Error resending invitation:", error);
    return res.status(500).json(STATUS_CODE[500](req.t!("Failed to resend invitation")));
  }
};
