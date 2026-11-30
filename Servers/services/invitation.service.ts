/**
 * Inviting a user into an organization.
 *
 * Extracted from controllers/vwmailer.ctrl.ts so the MCP tools can invite
 * without an HTTP request. The controller is now a thin wrapper that maps
 * these results and refusals back to the status codes it has always returned.
 *
 * Transport-free by design: refusals are raised as codes, not translated
 * strings, so the caller owns the wording and the status.
 */

import {
  checkedInvitation,
  createInvitationQuery,
  getInvitationByIdQuery,
  revokeInvitationQuery,
  updateInvitationExpiryQuery,
} from "../utils/invitation.utils";
import { sendInviteEmail } from "../utils/inviteEmail.utils";
import { inviteRoleRefusal, pendingInvitationToReplace } from "../utils/inviteRole.utils";
import { inviteeRefusalQuery } from "../utils/organizationMember.utils";
import { INVITATION_LIFETIME_MS } from "../utils/jwt.utils";
import { logProcessing, logSuccess, logFailure } from "../utils/logger/logHelper";
import logger from "../utils/logger/fileLogger";
import {
  activityRoleName,
  recordSuperAdminActivity,
  userLabel,
  type ActivityActor,
} from "./superAdminActivity.service";

export type InviteRefusalCode =
  /** No such role, or not one this organization can use. */
  | "unknown_role"
  /** The inviter's own role does not reach the role being granted. */
  | "exceeds_access"
  /** A pending invitation exists for a role above the inviter's ceiling. */
  | "cannot_replace"
  /** Another writer changed the pending invitation first. */
  | "conflict"
  /** The email's account is already a member of this organization. */
  | "already_member"
  /** The email belongs to a pure super admin, who never joins an organization. */
  | "super_admin";

/** A refusal the caller is expected to report, not an unexpected failure. */
export class InviteRefusalError extends Error {
  constructor(public readonly code: InviteRefusalCode) {
    super(code);
    this.name = "InviteRefusalError";
  }
}

export interface InviteUserInput {
  organizationId: number;
  email: string;
  name: string;
  surname?: string;
  roleId: number;
  /** Recorded as the inviter on the invitation row. */
  invitedBy: number;
  /**
   * The inviter's role name, used as the ceiling on what they may grant.
   * null for a trusted caller (a verified super admin), which lifts the
   * ceiling and allows replacing any pending invitation.
   */
  inviterRole: string | null;
  /** Language for the invitation email. */
  lang?: string;
  /** Set by a super admin caller: the invitation is recorded in the activity log. */
  activity?: ActivityActor;
}

export type InviteUserResult =
  { emailSent: true; link: string } | { emailSent: false; link: string; error: string };

/**
 * Create the invitation and send its email.
 *
 * The row is saved before the email goes out: the link only works while it
 * matches a stored row, so a link for an unsaved invitation would be dead.
 * A send failure therefore still leaves a usable invitation behind, reported
 * as `emailSent: false` with the link so it can be passed on by hand.
 */
export async function inviteUserToOrganization(input: InviteUserInput): Promise<InviteUserResult> {
  const { organizationId, email, name, surname, roleId, invitedBy, inviterRole, lang } = input;
  const trusted = inviterRole === null;
  // Recorded once the invitation row is saved, whether or not the email went out.
  let invitationSaved = false;
  const recordInvite = async (emailSent: boolean) => {
    if (!input.activity) return;
    await recordSuperAdminActivity(input.activity, {
      action: "user.invite",
      target: { type: "user", label: userLabel({ name, surname, email }) },
      organization: { id: organizationId },
      details: { role: await activityRoleName(roleId), email_sent: emailSent },
    });
  };

  // Log strings are kept as the controller wrote them, so existing log
  // queries and assertions still match after the move.
  logProcessing({
    description: `starting invite email for user: ${email}`,
    functionName: "invite",
    fileName: "vwmailer.ctrl.ts",
    userId: invitedBy,
    organizationId,
  });
  logger.debug(`📧 Sending invitation email to ${email} for user ${name} ${surname || ""}`);

  try {
    const refusal = await inviteRoleRefusal(organizationId, inviterRole, roleId);
    if (refusal === "unknown_role") {
      throw new InviteRefusalError("unknown_role");
    }
    if (refusal === "exceeds_access") {
      throw new InviteRefusalError("exceeds_access");
    }

    // An existing account may be invited (it joins on accepting), unless it
    // is already a member or is a pure super admin.
    const inviteeRefusal = await inviteeRefusalQuery(organizationId, email);
    if (inviteeRefusal) {
      throw new InviteRefusalError(inviteeRefusal);
    }

    // A trusted caller may replace any pending invitation for this email.
    const replace = trusted
      ? undefined
      : await pendingInvitationToReplace(organizationId, email, roleId, (pendingRoleId) =>
          inviteRoleRefusal(organizationId, inviterRole, pendingRoleId),
        );
    if (replace?.refused) {
      throw new InviteRefusalError("cannot_replace");
    }

    const expiresAt = new Date(Date.now() + INVITATION_LIFETIME_MS);
    const saved = await createInvitationQuery(
      organizationId,
      email,
      name,
      surname || "",
      roleId,
      invitedBy,
      expiresAt,
      { replace: replace?.replace },
    );
    if (!saved) {
      throw new InviteRefusalError("conflict");
    }
    invitationSaved = true;

    const { link, info } = await sendInviteEmail({
      email,
      name,
      surname,
      roleId,
      organizationId,
      lang,
      expiresAt,
    });

    if (info.error) {
      const error = `${info.error.name}: ${info.error.message}`;
      console.error("Error sending email:", info.error);
      await logFailure({
        eventType: "Create",
        description: `Failed to send invitation email to ${email}: ${error}`,
        functionName: "invite",
        fileName: "vwmailer.ctrl.ts",
        error: new Error(error),
        userId: invitedBy,
        organizationId,
      });
      await recordInvite(false);
      return { emailSent: false, link, error };
    }

    await logSuccess({
      eventType: "Create",
      description: `Successfully sent invitation email to ${email} for user ${name}`,
      functionName: "invite",
      fileName: "vwmailer.ctrl.ts",
      userId: invitedBy,
      organizationId,
    });
    await recordInvite(true);
    return { emailSent: true, link };
  } catch (error) {
    // A refusal is an expected outcome the caller reports; only genuine
    // failures are logged here, as the controller did.
    if (error instanceof InviteRefusalError) {
      throw error;
    }
    console.error("Error sending email:", error);
    await logFailure({
      eventType: "Create",
      description: `Failed to send invitation email to ${email}`,
      functionName: "invite",
      fileName: "vwmailer.ctrl.ts",
      error: error as Error,
      userId: invitedBy,
      organizationId,
    });
    if (invitationSaved) await recordInvite(false);
    throw error;
  }
}

/**
 * Why a revoke or resend of an existing invitation did not happen.
 * - not_found: no pending invitation with that id (accepted, revoked or never existed)
 * - changed: a re-invite or another resend changed it after it was checked
 * - unknown_role / exceeds_access: as for inviting
 */
export type InvitationChangeRefusal = "not_found" | "changed" | "unknown_role" | "exceeds_access";

/** After a guarded write matched no row: gone (not_found) or changed meanwhile. */
const goneOrChanged = async (
  organizationId: number,
  id: number,
): Promise<"not_found" | "changed"> =>
  (await getInvitationByIdQuery(organizationId, id)) ? "changed" : "not_found";

/** Record a super admin's revoke or resend of an invitation; no-op without an actor. */
async function recordInvitationChange(
  activity: ActivityActor | undefined,
  action: "user.invite_revoke" | "user.invite_resend",
  organizationId: number,
  invitation: { email: string; name: string | null; surname: string | null; role_id: number },
  details: Record<string, unknown> = {},
): Promise<void> {
  if (!activity) return;
  await recordSuperAdminActivity(activity, {
    action,
    target: { type: "user", label: userLabel(invitation) },
    organization: { id: organizationId },
    details: { role: await activityRoleName(invitation.role_id), ...details },
  });
}

/**
 * Revoke a pending invitation. inviterRole is the ceiling, as when inviting:
 * a role may only withdraw invitations for roles it could grant. null (a
 * verified super admin) lifts it. An invitation whose role no longer exists
 * stays revocable.
 */
export async function revokeInvitationById(input: {
  organizationId: number;
  id: number;
  inviterRole: string | null;
  /** Set by a super admin caller: the revoke is recorded in the activity log. */
  activity?: ActivityActor;
}): Promise<{ revoked: true } | { revoked: false; refusal: InvitationChangeRefusal }> {
  const { organizationId, id, inviterRole } = input;
  const invitation = await getInvitationByIdQuery(organizationId, id);
  if (!invitation) return { revoked: false, refusal: "not_found" };
  if (inviterRole !== null) {
    const refusal = await inviteRoleRefusal(organizationId, inviterRole, invitation.role_id);
    if (refusal === "exceeds_access") return { revoked: false, refusal };
  }
  const deleted = await revokeInvitationQuery(organizationId, checkedInvitation(invitation));
  if (!deleted) return { revoked: false, refusal: await goneOrChanged(organizationId, id) };
  await recordInvitationChange(input.activity, "user.invite_revoke", organizationId, invitation);
  return { revoked: true };
}

export type ResendInvitationResult =
  | { resent: true; emailSent: true; link: string; expiresAt: Date }
  | { resent: true; emailSent: false; link: string; expiresAt: Date; error: string }
  | { resent: false; refusal: InvitationChangeRefusal };

/**
 * Re-issue an invitation's link with a fresh expiry and email it. The new
 * expiry is saved first, then the link is signed for it: a link only
 * registers while it matches the row, so if the save fails nothing is sent
 * and the invitee's current link keeps working. A send failure still returns
 * the working link so it can be passed on by hand. inviterRole as for
 * revokeInvitationById.
 */
export async function resendInvitationById(input: {
  organizationId: number;
  id: number;
  inviterRole: string | null;
  lang?: string;
  /** Set by a super admin caller: the resend is recorded in the activity log. */
  activity?: ActivityActor;
}): Promise<ResendInvitationResult> {
  const { organizationId, id, inviterRole, lang } = input;
  const invitation = await getInvitationByIdQuery(organizationId, id);
  if (!invitation) return { resent: false, refusal: "not_found" };

  // A resend re-issues a working link, so the caller must be allowed to
  // grant the invitation's role, as when inviting.
  const refusal = await inviteRoleRefusal(organizationId, inviterRole, invitation.role_id);
  if (refusal === "unknown_role" || refusal === "exceeds_access") {
    return { resent: false, refusal };
  }

  const expiresAt = new Date(Date.now() + INVITATION_LIFETIME_MS);
  const updated = await updateInvitationExpiryQuery(
    organizationId,
    checkedInvitation(invitation),
    expiresAt,
  );
  if (!updated) return { resent: false, refusal: await goneOrChanged(organizationId, id) };

  const { link, info } = await sendInviteEmail({
    email: updated.email,
    name: updated.name,
    surname: updated.surname,
    roleId: updated.role_id,
    organizationId,
    lang,
    expiresAt,
  });
  await recordInvitationChange(input.activity, "user.invite_resend", organizationId, updated, {
    email_sent: !info.error,
  });
  if (info.error) {
    return {
      resent: true,
      emailSent: false,
      link,
      expiresAt,
      error: `${info.error.name}: ${info.error.message}`,
    };
  }
  return { resent: true, emailSent: true, link, expiresAt };
}
