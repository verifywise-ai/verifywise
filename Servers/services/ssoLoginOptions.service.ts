/**
 * What the login page needs to offer single sign-on before anyone is signed
 * in: the providers an organization turned on, the organization found from an
 * email domain, and whether the deployment has only one organization.
 *
 * Every answer here is public, so a lookup that finds nothing usable reads the
 * same whatever the reason: unknown domain, SSO off, or no working provider.
 */
import { createHash } from "crypto";
import path from "path";
import fs from "fs/promises";
import { QueryTypes } from "sequelize";
import { AzureADConfigData, OidcConfigData } from "../domain.layer/interfaces/i.ssoConfig";
import { SSOConfigurationModel } from "../domain.layer/models/ssoConfig/ssoConfig.model";
import { sequelize } from "../database/db";
import redisClient from "../database/redis";
import { frontendBaseUrl } from "../utils/frontendUrl.utils";
import { escapeHtml } from "../utils/sanitization.utils";
import { sendEmail } from "./emailService";
import { getSSOConfigQuery } from "../utils/ssoConfig.utils";
import {
  domainFromEmail,
  findVerifiedDomainOrganizationQuery,
  getSoleOrganizationIdQuery,
  organizationsWithoutVerifiedDomainQuery,
} from "../utils/ssoDomain.utils";
import { decryptSecret } from "../utils/secretEncryption.utils";
import { UnsafeOutboundUrlError } from "../utils/safeOutboundUrl";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { getOidcLoginMetadata, OidcError } from "./oidc.service";

export type SsoProviders = {
  AzureAD?: { tenantId: string; clientId: string };
  OIDC?: { authorizationEndpoint: string; clientId: string; scopes: string; displayName: string };
};

export type SsoDiscoveryResult =
  { found: true; organizationId: number; providers: SsoProviders } | { found: false };

export type SsoLoginMode =
  | { mode: "single"; organizationId: number; providers: SsoProviders }
  | { mode: "discover"; legacyOrganizations: { id: number; name: string }[] };

// The longest address RFC 5321 allows; anything longer is not an email.
const MAX_EMAIL_LENGTH = 320;

/**
 * The Azure AD sign-in values. tenantId and clientId are not secrets: they
 * are public OAuth identifiers that appear in the address bar during the
 * Microsoft authorize redirect, and the browser needs them to build it.
 */
export function azureAdProvider(
  config: SSOConfigurationModel,
): NonNullable<SsoProviders["AzureAD"]> {
  const data = config.config_data as AzureADConfigData;
  return { tenantId: data.tenant_id, clientId: data.client_id };
}

/**
 * The OpenID Connect sign-in values from the provider's discovery document,
 * or undefined (logged) when discovery fails or the secret cannot be read.
 */
export async function oidcProvider(
  config: SSOConfigurationModel,
): Promise<SsoProviders["OIDC"] | undefined> {
  try {
    // Discovery is cached per secret, so use the decrypted one the sign-in
    // uses; the stored one is ciphertext.
    const stored = config.config_data as unknown as OidcConfigData;
    let secret: string;
    try {
      secret = decryptSecret(stored.client_secret);
    } catch {
      throw new OidcError("discovery_failed");
    }
    const metadata = await getOidcLoginMetadata({ ...stored, client_secret: secret });
    return {
      authorizationEndpoint: metadata.authorizationEndpoint,
      clientId: metadata.clientId,
      scopes: metadata.scopes,
      displayName: metadata.displayName,
    };
  } catch (error) {
    if (!(error instanceof OidcError) && !(error instanceof UnsafeOutboundUrlError)) {
      throw error;
    }
    logStructured(
      "error",
      `OpenID Connect discovery failed for organization ${config.organization_id}`,
      "oidcProvider",
      "ssoLoginOptions.service.ts",
    );
    return undefined;
  }
}

async function readAzureAd(organizationId: number): Promise<SsoProviders["AzureAD"]> {
  const config = await getSSOConfigQuery(organizationId, "AzureAD");
  return config?.is_enabled ? azureAdProvider(config) : undefined;
}

async function readOidc(organizationId: number): Promise<SsoProviders["OIDC"]> {
  const config = await getSSOConfigQuery(organizationId, "OIDC");
  return config?.is_enabled ? oidcProvider(config) : undefined;
}

function toProviders(azure: SsoProviders["AzureAD"], oidc: SsoProviders["OIDC"]): SsoProviders {
  const providers: SsoProviders = {};
  if (azure) providers.AzureAD = azure;
  if (oidc) providers.OIDC = oidc;
  return providers;
}

/** The organization's enabled providers; a failing OpenID Connect is left out. */
export async function buildSsoProviders(organizationId: number): Promise<SsoProviders> {
  const [azure, oidc] = await Promise.all([readAzureAd(organizationId), readOidc(organizationId)]);
  return toProviders(azure, oidc);
}

/**
 * Like buildSsoProviders, but any error while building one provider is logged
 * and that provider left out. Discovery runs only after a domain matched, so a
 * 500 there would tell a caller the domain is known.
 */
async function buildSsoProvidersForDiscovery(organizationId: number): Promise<SsoProviders> {
  const unavailable = (provider: string) => (error: unknown) => {
    logStructured(
      "error",
      `SSO provider ${provider} unavailable for organization ${organizationId}`,
      "buildSsoProvidersForDiscovery",
      "ssoLoginOptions.service.ts",
    );
    logger.error(`Error building SSO provider ${provider}:`, error);
    return undefined;
  };
  const [azure, oidc] = await Promise.all([
    readAzureAd(organizationId).catch(unavailable("AzureAD")),
    readOidc(organizationId).catch(unavailable("OIDC")),
  ]);
  return toProviders(azure, oidc);
}

/** The organization that verified the email's domain, when it offers a usable provider. */
export async function discoverSsoOrganization(email: string): Promise<SsoDiscoveryResult> {
  if (typeof email !== "string" || email.length > MAX_EMAIL_LENGTH) return { found: false };
  const domain = domainFromEmail(email);
  if (!domain) return { found: false };
  const organizationId = await findVerifiedDomainOrganizationQuery(domain);
  if (!organizationId) return { found: false };
  const providers = await buildSsoProvidersForDiscovery(organizationId);
  if (Object.keys(providers).length === 0) return { found: false };
  return { found: true, organizationId, providers };
}

/**
 * With one organization the login page shows its providers straight away;
 * otherwise it asks for the email. legacyOrganizations lists organizations
 * with SSO on and no verified domain yet, kept until v2.9.0.
 */
export async function getSsoLoginMode(): Promise<SsoLoginMode> {
  const organizationId = await getSoleOrganizationIdQuery();
  if (organizationId !== null) {
    return { mode: "single", organizationId, providers: await buildSsoProviders(organizationId) };
  }
  return { mode: "discover", legacyOrganizations: await organizationsWithoutVerifiedDomainQuery() };
}

const OPTIONS_EMAIL_WINDOW_SECONDS = 600;

/**
 * SSO-enabled organizations the address belongs to as a member, or is invited
 * to with an invitation still pending and unexpired.
 */
async function ssoOrganizationsForEmail(email: string): Promise<{ id: number; name: string }[]> {
  // org-scope: looked up by the recipient's own address across organizations, to list only their own
  return sequelize.query<{ id: number; name: string }>(
    `SELECT o.id, o.name FROM organizations o
      WHERE EXISTS (SELECT 1 FROM sso_configurations sc
                     WHERE sc.organization_id = o.id AND sc.is_enabled = true)
        AND (EXISTS (SELECT 1 FROM organization_members om
                       JOIN users u ON u.id = om.user_id
                      WHERE om.organization_id = o.id AND lower(u.email) = :email)
             OR EXISTS (SELECT 1 FROM invitations i
                         WHERE i.organization_id = o.id AND lower(i.email) = :email
                           AND i.status = 'pending' AND i.expires_at > now()))
      ORDER BY o.name ASC`,
    { replacements: { email }, type: QueryTypes.SELECT },
  );
}

/**
 * Emails the address a sign-in link for each SSO organization it belongs to
 * or is invited to. One email per address per 10 minutes; the caller never
 * tells the requester which outcome happened.
 */
export async function sendSsoSignInOptions(email: string): Promise<"sent" | "none" | "capped"> {
  const address = email.trim().toLowerCase();
  if (!address.includes("@") || address.length > MAX_EMAIL_LENGTH) return "none";
  const key = `sso-options:${createHash("sha256").update(address).digest("hex")}`;
  const claimed = await redisClient.set(key, "1", "EX", OPTIONS_EMAIL_WINDOW_SECONDS, "NX");
  if (claimed !== "OK") return "capped";

  const organizations = await ssoOrganizationsForEmail(address);
  if (organizations.length === 0) return "none";

  const base = frontendBaseUrl();
  const optionsHtml = organizations
    .map(
      (org) =>
        `<p class="email-body">${escapeHtml(org.name)}<br /><a href="${base}/login?sso_org=${org.id}" class="btn btn-primary">Sign in with single sign-on</a></p>`,
    )
    .join("");
  const template = await fs.readFile(
    path.resolve(__dirname, "../templates/sso-sign-in-options.mjml"),
    "utf8",
  );
  await sendEmail(address, "Your VerifyWise sign-in options", template, { optionsHtml });
  return "sent";
}
