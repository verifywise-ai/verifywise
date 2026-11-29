/**
 * Password reset links, shared by the self-service "Forgot password" email
 * (vwmailer route, one hour) and the super-admin "Reset password" action
 * (seven days).
 *
 * Both use the same mechanism: a signed JWT carrying the user's email, whose
 * hash is stored in one_time_tokens so `POST /users/reset-password` consumes
 * it once (resetPassword.middleware checks the signature and the `expire`
 * claim, the controller consumes the stored hash). Only the lifetime differs.
 */

import fs from "fs/promises";
import path from "path";
import { generateInviteTokenUntil } from "./jwt.utils";
import { storeOneTimeToken } from "./oneTimeToken.utils";
import { frontendBaseUrl } from "./frontendUrl.utils";
import { sendEmail } from "../services/emailService";

/** How long a link a super admin generates for someone else stays valid. */
export const SUPER_ADMIN_RESET_LINK_LIFETIME_MS = 7 * 24 * 3600 * 1000;

/**
 * Signs a single-use reset token for `email`, stores its hash with the same
 * expiry, and returns the frontend link (`/set-new-password?token=...`).
 * Throws if the token cannot be signed (for example JWT_SECRET is unset), so
 * no unusable link is ever handed out.
 */
export async function issuePasswordResetLink(params: {
  name: string;
  email: string;
  lifetimeMs: number;
}): Promise<{ link: string; expiresAt: Date }> {
  // One instant for the token's expire claim and the stored expires_at.
  const expiresAt = new Date(Date.now() + params.lifetimeMs);
  const token = generateInviteTokenUntil({ name: params.name, email: params.email }, expiresAt);
  if (!token) {
    throw new Error("Could not sign the password reset link");
  }

  await storeOneTimeToken({
    token,
    email: params.email,
    purpose: "password_reset",
    expiresAt,
  });

  const link = `${frontendBaseUrl()}/set-new-password?${new URLSearchParams({ token }).toString()}`;
  return { link, expiresAt };
}

/**
 * Sends the password reset email (templates/password-reset-email.mjml). The
 * template states no validity period, so the same wording serves both the
 * one-hour and the seven-day link. Returns the provider's result; it throws
 * when mail is not configured or the provider fails.
 */
export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  email: string;
  link: string;
  subject: string;
}) {
  const templatePath = path.resolve(__dirname, "../templates/password-reset-email.mjml");
  const template = await fs.readFile(templatePath, "utf8");
  return sendEmail(params.to, params.subject, template, {
    name: params.name,
    email: params.email,
    url: params.link,
  });
}
