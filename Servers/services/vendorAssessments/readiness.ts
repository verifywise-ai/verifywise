/**
 * What a deployment needs before vendor assessments can be enabled: invitation links are
 * built from FRONTEND_URL, which falls back to the local frontend when it is not set
 * (utils/frontendUrl.utils.ts), and sign-in codes reach the vendor only by email.
 */
import { EmailProviderFactory } from "../email/providers/EmailProviderFactory";

export type VendorAssessmentsBlocker = "app_address" | "email";

function emailIsConfigured(): boolean {
  if (!process.env.EMAIL_ID?.trim() || !process.env.EMAIL_PROVIDER?.trim()) return false;
  try {
    // Throws when the provider's own settings are incomplete. Nothing is sent.
    EmailProviderFactory.createProvider(EmailProviderFactory.getProviderType());
    return true;
  } catch {
    return false;
  }
}

/** The settings that are missing, in the order the Extensions page explains them. */
export function vendorAssessmentsBlockers(): VendorAssessmentsBlocker[] {
  const blockers: VendorAssessmentsBlocker[] = [];
  if (!process.env.FRONTEND_URL?.trim()) blockers.push("app_address");
  if (!emailIsConfigured()) blockers.push("email");
  return blockers;
}
