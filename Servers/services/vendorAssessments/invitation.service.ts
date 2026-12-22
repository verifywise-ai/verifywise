/**
 * Invitation links of the vendor portal.
 *
 * The link is `<app address>/vendor-portal#<token>`. The token sits after `#`, which a
 * browser never sends to a server or in a Referer header, so it cannot reach an access
 * log. Only its SHA-256 is stored: a copy of the database gives nobody a working link.
 */
import { createHash, randomBytes } from "node:crypto";
import { frontendBaseUrl } from "../../utils/frontendUrl.utils";

/** How long an invitation link works (approved 2026-12-17). */
export const INVITATION_DAYS = 30;
const TOKEN_BYTES = 32;

export const hashInvitationToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export interface NewInvitation {
  /** Leaves the server once, inside the invitation email. Never stored or logged. */
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

export function createInvitation(now: Date = new Date()): NewInvitation {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return {
    token,
    tokenHash: hashInvitationToken(token),
    expiresAt: new Date(now.getTime() + INVITATION_DAYS * 24 * 60 * 60 * 1000),
  };
}

export const portalLink = (token: string): string => `${frontendBaseUrl()}/vendor-portal#${token}`;

export type InvitationState = "none" | "active" | "expired" | "revoked";

/** What staff see of an invitation: its state, never the token or its hash. */
export function invitationState(
  invitation: { has_token: boolean; token_expires_at: Date | null; token_revoked_at: Date | null },
  now: Date = new Date(),
): InvitationState {
  // The daily cleanup forgets the hash of a link that expired or was revoked a week ago;
  // its dates stay, so the state reads the same afterwards.
  if (!invitation.has_token && !invitation.token_expires_at) return "none";
  if (invitation.token_revoked_at) return "revoked";
  if (!invitation.has_token) return "expired";
  if (invitation.token_expires_at && new Date(invitation.token_expires_at) <= now) {
    return "expired";
  }
  return "active";
}
