/**
 * Sign-in to the vendor portal: the invitation link, the emailed code and the portal session.
 *
 * A vendor contact is not a user. The link finds one assessment; a 6-digit code sent to the
 * invited address proves the person holds that mailbox; a correct code is exchanged for a
 * session token that names that one assessment and nothing else.
 *
 * Every way an invitation can fail to work (unknown, expired, revoked, of a cancelled or
 * unsent assessment, of an organization with the extension off) gives the same answer, so a
 * link tells nobody whether it ever existed.
 *
 * The functions here return results and do not throw for a refusal: they run inside an
 * organization scope, whose transaction rolls back on a throw, and a counted wrong code or a
 * counted sent code must stay counted.
 */
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { VENDOR_ASSESSMENTS_EXTENSION_KEY } from "../../domain.layer/interfaces/i.vendorAssessment";
import { isExtensionEnabledForOrganization } from "../../middleware/requireExtensionEnabled.middleware";
import {
  generateVendorPortalToken,
  getTokenPayload,
  VENDOR_PORTAL_SESSION_LIFETIME_MS,
} from "../../utils/jwt.utils";
import { inOrganizationScope } from "../../utils/rlsScope.utils";
import {
  checkCodeQuery,
  findInvitationByTokenHashQuery,
  getInvitationQuery,
  markInvitationOpenedQuery,
  PortalInvitation,
  storeCodeQuery,
} from "../../utils/vendorAssessments/portal.utils";
import { hashInvitationToken } from "./invitation.service";
import { sendCodeEmail } from "./email.service";
import { recordVendorEvent } from "./portalAudit.service";

export const CODE_MINUTES = 10;
export const CODE_MAX_ATTEMPTS = 5;
export const CODES_PER_HOUR = 5;
const CODE_PATTERN = /^\d{6}$/;
/** An invitation token is 32 random bytes in base64url: 43 characters. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** How much of the token hash a session carries to name the link it came from. */
const INVITATION_MARK_LENGTH = 16;

export interface PortalSession {
  assessmentId: number;
  organizationId: number;
  contactRef: string;
}

/** An invitation that works, with the hash of the link that found it. */
interface LiveInvitation extends PortalInvitation {
  token_hash: string;
  contact_email: string;
}

/** A draft was never sent; a cancelled assessment is closed to the vendor. */
const CLOSED_TO_VENDOR = new Set(["draft", "cancelled"]);

function isLive(invitation: PortalInvitation | null, now: Date): invitation is LiveInvitation {
  return (
    !!invitation?.token_hash &&
    !!invitation.contact_email &&
    !invitation.token_revoked_at &&
    !!invitation.token_expires_at &&
    new Date(invitation.token_expires_at) > now &&
    !CLOSED_TO_VENDOR.has(invitation.status)
  );
}

/** The invitation a link token opens, or null. Null never says why. */
async function findLiveInvitation(token: unknown, now: Date): Promise<LiveInvitation | null> {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
  const invitation = await findInvitationByTokenHashQuery(hashInvitationToken(token));
  if (!isLive(invitation, now)) return null;
  const enabled = await isExtensionEnabledForOrganization(
    VENDOR_ASSESSMENTS_EXTENSION_KEY,
    invitation.organization_id,
  );
  return enabled ? invitation : null;
}

/** `j***@acme.com`: enough for the contact to know which mailbox to open. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

/**
 * The stored form of a code: an HMAC under the server secret, bound to the assessment and
 * to the link. A plain hash of six digits is reversed at once from a copy of the database.
 */
export function hashCode(code: string, assessmentId: number, tokenHash: string): string {
  return createHmac("sha256", process.env.JWT_SECRET as string)
    .update(`vendor-portal-code:${assessmentId}:${tokenHash}:${code}`)
    .digest("hex");
}

const sameHash = (a: string, b: string): boolean => {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
};

/** What the landing page shows before a code is verified: the masked address only. */
export async function openInvitation(
  token: unknown,
  now: Date = new Date(),
): Promise<{ masked_email: string; code_minutes: number } | null> {
  const invitation = await findLiveInvitation(token, now);
  if (!invitation) return null;
  const first = await inOrganizationScope(invitation.organization_id, () =>
    markInvitationOpenedQuery(invitation.organization_id, invitation.id, invitation.token_hash),
  );
  if (first) {
    await recordVendorEvent(
      invitation.organization_id,
      invitation.id,
      "The invitation link was opened",
    );
  }
  return { masked_email: maskEmail(invitation.contact_email), code_minutes: CODE_MINUTES };
}

export type CodeRequestResult =
  | { status: "sent"; masked_email: string; code_minutes: number }
  | { status: "not_found" }
  /** Five codes were sent in the last hour. */
  | { status: "too_many" };

/**
 * Emails a new code to the invited address. A new code replaces the one before it. Throws
 * the email errors (daily cap, provider failure) after the code is stored and counted: the
 * limit bounds attempts.
 */
export async function requestCode(
  token: unknown,
  now: Date = new Date(),
): Promise<CodeRequestResult> {
  const invitation = await findLiveInvitation(token, now);
  if (!invitation) return { status: "not_found" };
  const { organization_id: organizationId, id, token_hash: tokenHash } = invitation;

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const stored = await inOrganizationScope(organizationId, () =>
    storeCodeQuery(organizationId, id, {
      tokenHash,
      codeHash: hashCode(code, id, tokenHash),
      expiresAt: new Date(now.getTime() + CODE_MINUTES * 60 * 1000),
      maxPerHour: CODES_PER_HOUR,
    }),
  );
  if (!stored) {
    // The invitation was live a moment ago, so this is the hourly limit (or a revoke that
    // just landed, which the next request answers as not found).
    return { status: "too_many" };
  }
  await sendCodeEmail({
    organizationId,
    to: invitation.contact_email,
    code,
    minutes: CODE_MINUTES,
  });
  await recordVendorEvent(organizationId, id, "A sign-in code was sent to the vendor contact");
  return {
    status: "sent",
    masked_email: maskEmail(invitation.contact_email),
    code_minutes: CODE_MINUTES,
  };
}

export type VerifyResult =
  | { status: "ok"; session_token: string; expires_in_seconds: number }
  | { status: "not_found" }
  | { status: "wrong"; remaining: number }
  | { status: "locked" }
  | { status: "no_code" };

/** Exchanges a correct code for a portal session. The code works once. */
export async function verifyCode(
  token: unknown,
  code: unknown,
  now: Date = new Date(),
): Promise<VerifyResult> {
  const invitation = await findLiveInvitation(token, now);
  if (!invitation) return { status: "not_found" };
  const { organization_id: organizationId, id, token_hash: tokenHash } = invitation;

  // A malformed code is a wrong code: it spends a try like any other guess.
  const typed = typeof code === "string" && CODE_PATTERN.test(code.trim()) ? code.trim() : null;
  const typedHash = typed ? hashCode(typed, id, tokenHash) : null;
  const check = await inOrganizationScope(organizationId, () =>
    checkCodeQuery(organizationId, id, tokenHash, CODE_MAX_ATTEMPTS, (storedHash) =>
      typedHash ? sameHash(storedHash, typedHash) : false,
    ),
  );
  if (check.status === "locked") {
    await recordVendorEvent(
      organizationId,
      id,
      `The sign-in code was voided after ${CODE_MAX_ATTEMPTS} wrong attempts`,
    );
  }
  if (check.status !== "ok") return check;

  const sessionToken = generateVendorPortalToken({
    assessmentId: id,
    organizationId,
    contactRef: invitation.contact_ref,
    invitation: tokenHash.slice(0, INVITATION_MARK_LENGTH),
  });
  if (!sessionToken) throw new Error("the portal session token could not be signed");
  await recordVendorEvent(organizationId, id, "The vendor contact signed in with a code");
  return {
    status: "ok",
    session_token: sessionToken,
    expires_in_seconds: VENDOR_PORTAL_SESSION_LIFETIME_MS / 1000,
  };
}

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

/**
 * The session a bearer token stands for, or null. The invitation is read on every request,
 * so a revoke, a resend, an expiry, a cancel or switching the extension off ends the session
 * at once. Expiry is checked here: token verification ignores the standard claim.
 */
export async function resolveSession(
  bearer: unknown,
  now: Date = new Date(),
): Promise<PortalSession | null> {
  if (typeof bearer !== "string" || !bearer) return null;
  const claims = getTokenPayload(bearer);
  if (
    !claims ||
    claims.type !== "vendor_portal" ||
    typeof claims.expire !== "number" ||
    claims.expire <= now.getTime() ||
    !isPositiveInteger(claims.assessmentId) ||
    !isPositiveInteger(claims.organizationId) ||
    typeof claims.contactRef !== "string" ||
    typeof claims.invitation !== "string" ||
    claims.invitation.length !== INVITATION_MARK_LENGTH
  ) {
    return null;
  }
  const organizationId: number = claims.organizationId;
  const invitation = await inOrganizationScope(organizationId, () =>
    getInvitationQuery(organizationId, claims.assessmentId),
  );
  if (
    !isLive(invitation, now) ||
    !invitation.token_hash.startsWith(claims.invitation) ||
    invitation.contact_ref !== claims.contactRef
  ) {
    return null;
  }
  const enabled = await isExtensionEnabledForOrganization(
    VENDOR_ASSESSMENTS_EXTENSION_KEY,
    organizationId,
  );
  if (!enabled) return null;
  return { assessmentId: invitation.id, organizationId, contactRef: invitation.contact_ref };
}
