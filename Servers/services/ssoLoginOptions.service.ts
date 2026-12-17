/**
 * What the login page needs to offer single sign-on before anyone is signed
 * in: the providers an organization turned on, the organization found from an
 * email domain, and whether the deployment has only one organization.
 *
 * Every answer here is public, so a lookup that finds nothing usable reads the
 * same whatever the reason: unknown domain, SSO off, or no working provider.
 */
import { AzureADConfigData, OidcConfigData } from "../domain.layer/interfaces/i.ssoConfig";
import { SSOConfigurationModel } from "../domain.layer/models/ssoConfig/ssoConfig.model";
import { getSSOConfigQuery } from "../utils/ssoConfig.utils";
import {
  domainFromEmail,
  findVerifiedDomainOrganizationQuery,
  getSoleOrganizationIdQuery,
  organizationsWithoutVerifiedDomainQuery,
} from "../utils/ssoDomain.utils";
import { decryptSecret } from "../utils/secretEncryption.utils";
import { UnsafeOutboundUrlError } from "../utils/safeOutboundUrl";
import { logStructured } from "../utils/logger/fileLogger";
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

/** The organization's enabled providers; a failing OpenID Connect is left out. */
export async function buildSsoProviders(organizationId: number): Promise<SsoProviders> {
  const [azure, oidc] = await Promise.all([
    getSSOConfigQuery(organizationId, "AzureAD"),
    getSSOConfigQuery(organizationId, "OIDC"),
  ]);
  const providers: SsoProviders = {};
  if (azure?.is_enabled) providers.AzureAD = azureAdProvider(azure);
  if (oidc?.is_enabled) {
    const entry = await oidcProvider(oidc);
    if (entry) providers.OIDC = entry;
  }
  return providers;
}

/** The organization that verified the email's domain, when it offers a usable provider. */
export async function discoverSsoOrganization(email: string): Promise<SsoDiscoveryResult> {
  if (typeof email !== "string" || email.length > MAX_EMAIL_LENGTH) return { found: false };
  const domain = domainFromEmail(email);
  if (!domain) return { found: false };
  const organizationId = await findVerifiedDomainOrganizationQuery(domain);
  if (!organizationId) return { found: false };
  const providers = await buildSsoProviders(organizationId);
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
