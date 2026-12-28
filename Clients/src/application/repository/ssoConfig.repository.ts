import { GetRequestParams, RequestParams } from "../../domain/interfaces/i.requestParams";
import { apiServices } from "../../infrastructure/api/networkServices";

let ssoFeaturePromise: Promise<boolean> | null = null;

export function GetSsoFeatureEnabled(): Promise<boolean> {
  if (!ssoFeaturePromise) {
    ssoFeaturePromise = apiServices
      .get("ssoConfig/feature")
      .then((response) => {
        const data = (response.data as any)?.data ?? response.data;
        return !!data?.enabled;
      })
      .catch(() => false);
  }
  return ssoFeaturePromise;
}

export async function GetSsoConfig({
  routeUrl,
  signal,
  responseType = "json",
}: GetRequestParams): Promise<any> {
  const response = await apiServices.get(routeUrl, { signal, responseType });
  return response;
}

// A caller that shows the error itself passes suppressGlobalErrorToast, so the
// same message is not also raised as a toast.
type SsoWriteOptions = {
  suppressGlobalErrorToast?: boolean;
};

export async function UpdateSsoConfig(
  { routeUrl, body }: RequestParams,
  options: SsoWriteOptions = {},
): Promise<any> {
  const response = await apiServices.put(routeUrl, body, options);
  return response.data;
}

export async function ToggleSsoStatus(
  { routeUrl, body }: RequestParams,
  options: SsoWriteOptions = {},
): Promise<any> {
  const response = await apiServices.put(routeUrl, body, options);
  return response.data;
}

export async function CheckSsoStatus(
  organizationId?: number,
  provider: string = "AzureAD",
): Promise<{
  isEnabled: boolean;
  hasConfig: boolean;
  organizationId?: number;
  tenantId?: string;
  clientId?: string;
  /** OIDC only. */
  authorizationEndpoint?: string;
  scopes?: string;
  displayName?: string;
  error?: string;
}> {
  const params = new URLSearchParams({ provider });
  if (organizationId) params.set("organizationId", organizationId.toString());
  const response = await apiServices.get(`ssoConfig/check-status?${params.toString()}`);
  return (response.data as any)?.data ?? response.data;
}

/** The sign-in methods an organization has enabled, as the login page receives them. */
export interface SsoProviders {
  AzureAD?: { tenantId: string; clientId: string };
  OIDC?: { authorizationEndpoint: string; clientId: string; scopes: string; displayName: string };
}

export type SsoLoginMode =
  | { mode: "single"; organizationId: number; providers: SsoProviders }
  | { mode: "discover"; legacyOrganizations: { id: number; name: string }[] };

export type SsoDiscoveryResult =
  { found: true; organizationId: number; providers: SsoProviders } | { found: false };

/** The payload of a { message, data } envelope, or the body itself. */
const unwrap = <T>(body: unknown): T => (body as { data?: T })?.data ?? (body as T);

// The login page treats a failure of these calls as "no single sign-on" and
// shows nothing, so the global error toast is suppressed.

/** How the login page offers single sign-on: one organization, or lookup by email. */
export async function GetSsoLoginMode(): Promise<SsoLoginMode> {
  const response = await apiServices.get("ssoConfig/login-mode", {
    suppressGlobalErrorToast: true,
  });
  return unwrap(response.data);
}

/** The organization whose verified domain matches the email, with its sign-in methods. */
export async function DiscoverSso(email: string): Promise<SsoDiscoveryResult> {
  const response = await apiServices.post(
    "ssoConfig/discover",
    { email },
    { suppressGlobalErrorToast: true },
  );
  return unwrap(response.data);
}

/** Asks the server to email the address its sign-in options. Always answers 200. */
export async function SendSsoOptions(email: string): Promise<void> {
  await apiServices.post("ssoConfig/send-options", { email }, { suppressGlobalErrorToast: true });
}

export type SsoDomainCheckError = "not_found" | "dns_error" | "taken";

/** An email domain of the organization, as the Admin settings list it. */
export interface SsoDomain {
  id: number;
  domain: string;
  verified: boolean;
  verifiedAt: string | null;
  lastCheckAt: string | null;
  lastCheckError: SsoDomainCheckError | null;
  /** The DNS TXT record to add; sent only while the domain is pending. */
  recordName?: string;
  recordValue?: string;
}

// The Email domains section shows these errors next to the control that
// caused them, so the global error toast is suppressed.
const SSO_DOMAIN_OPTIONS = { suppressGlobalErrorToast: true };

export async function GetSsoDomains(): Promise<SsoDomain[]> {
  const response = await apiServices.get("ssoConfig/domains", SSO_DOMAIN_OPTIONS);
  return unwrap(response.data);
}

export async function AddSsoDomain(domain: string): Promise<SsoDomain> {
  const response = await apiServices.post("ssoConfig/domains", { domain }, SSO_DOMAIN_OPTIONS);
  return unwrap(response.data);
}

/** Checks the DNS record now. The row comes back with the outcome in `result`. */
export async function VerifySsoDomain(
  id: number,
): Promise<SsoDomain & { result: "verified" | SsoDomainCheckError }> {
  const response = await apiServices.post(`ssoConfig/domains/${id}/verify`, {}, SSO_DOMAIN_OPTIONS);
  return unwrap(response.data);
}

export async function RemoveSsoDomain(id: number): Promise<void> {
  await apiServices.delete(`ssoConfig/domains/${id}`, SSO_DOMAIN_OPTIONS);
}
