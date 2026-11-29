/**
 * Password reset links, shared by the self-service "Forgot password" email
 * (vwmailer route, one hour) and the super-admin "Reset password" action
 * (seven days).
 *
 * Both use the same mechanism: a signed JWT carrying the user's email, whose
 * hash is stored in one_time_tokens so `POST /users/reset-password` consumes
 * it once (resetPassword.middleware checks the signature and the `expire`
 * claim, the controller consumes the stored hash). Only the lifetime differs.
 *
 * A super-admin link replaces earlier ones for the same email
 * (storeOneTimeToken cancels them in the same transaction); a self-service
 * request does not, so the public form cannot be used to cancel a link an
 * administrator made. A successful reset cancels every other link still
 * outstanding (resetPassword in user.ctrl).
 */

import fs from "fs/promises";
import path from "path";
import { generateInviteTokenUntil } from "./jwt.utils";
import { storeOneTimeToken } from "./oneTimeToken.utils";
import { frontendBaseUrl } from "./frontendUrl.utils";
import { sendEmail } from "../services/emailService";
import { translate } from "./i18n.utils";
import { escapeHtml } from "./sanitization.utils";

/** How long a link a super admin generates for someone else stays valid. */
export const SUPER_ADMIN_RESET_LINK_LIFETIME_MS = 7 * 24 * 3600 * 1000;

/**
 * Signs a single-use reset token for `email`, stores its hash with the same
 * expiry, and returns the frontend link (`/set-new-password?token=...`).
 * With `replaceEarlier`, every earlier unconsumed reset link for `email`
 * stops working (see storeOneTimeToken for who may set it).
 * Throws if the token cannot be signed (for example JWT_SECRET is unset), so
 * no unusable link is ever handed out.
 */
export async function issuePasswordResetLink(params: {
  name: string;
  email: string;
  lifetimeMs: number;
  replaceEarlier?: boolean;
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
    replaceEarlier: params.replaceEarlier === true,
  });

  const link = `${frontendBaseUrl()}/set-new-password?${new URLSearchParams({ token }).toString()}`;
  return { link, expiresAt };
}

/**
 * The self-service email's own sentences, kept word for word (English, as
 * before): the person asked for the link themselves.
 */
const SELF_SERVICE_COPY = {
  intro: "You are receiving this email because a password reset request was made for {email}.",
  ignore:
    "If you did not request this, please ignore this email. Your password will remain unchanged.",
};

/**
 * Who asked for the link: the user ("Forgot password") or a super admin on
 * their behalf, which the email has to say instead of "if you did not
 * request this".
 */
export type PasswordResetIssuer = "user" | "administrator";

/** The intro and ignore lines of the reset email, for who asked for the link. */
export function passwordResetEmailCopy(
  issuedBy: PasswordResetIssuer,
  lang?: string,
): { intro: string; ignore: string } {
  if (issuedBy === "user") return SELF_SERVICE_COPY;
  return {
    intro: translate(
      lang,
      "A VerifyWise administrator created a password reset link for {email}. It works once and expires in 7 days.",
    ),
    ignore: translate(
      lang,
      "If you weren't expecting this email, you can ignore it. Your password will remain unchanged.",
    ),
  };
}

/**
 * Sends the password reset email (templates/password-reset-email.mjml).
 * `issuedBy` picks the intro and ignore lines; the email address in the intro
 * is escaped and set in bold. Returns the provider's result; it throws when
 * mail is not configured or the provider fails.
 */
export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  email: string;
  link: string;
  subject: string;
  issuedBy: PasswordResetIssuer;
  /** Recipient's language, for the administrator copy. */
  lang?: string;
}) {
  const templatePath = path.resolve(__dirname, "../templates/password-reset-email.mjml");
  const template = await fs.readFile(templatePath, "utf8");
  const copy = passwordResetEmailCopy(params.issuedBy, params.lang);
  // Escape the sentence first, then put the (escaped) address in: the
  // placeholder has no characters escaping would change.
  const introHtml = escapeHtml(copy.intro).replace(
    "{email}",
    `<strong>${escapeHtml(params.email)}</strong>`,
  );
  return sendEmail(params.to, params.subject, template, {
    name: params.name,
    email: params.email,
    url: params.link,
    introHtml,
    ignore: copy.ignore,
  });
}
