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
interface SsoWriteOptions {
  suppressGlobalErrorToast?: boolean;
}

const ssoPut = (routeUrl: string, body: unknown, options: SsoWriteOptions) =>
  options.suppressGlobalErrorToast
    ? apiServices.put(routeUrl, body, { suppressGlobalErrorToast: true })
    : apiServices.put(routeUrl, body);

export async function UpdateSsoConfig(
  { routeUrl, body }: RequestParams,
  options: SsoWriteOptions = {},
): Promise<any> {
  const response = await ssoPut(routeUrl, body, options);
  return response.data;
}

export async function ToggleSsoStatus(
  { routeUrl, body }: RequestParams,
  options: SsoWriteOptions = {},
): Promise<any> {
  const response = await ssoPut(routeUrl, body, options);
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

export async function GetSsoOrgs(
  provider: string = "AzureAD",
): Promise<Array<{ id: number; name: string; ssoEnabled: boolean }>> {
  const response = await apiServices.get(`ssoConfig/orgs?provider=${provider}`);
  return (response.data as any)?.data ?? response.data;
}

export interface SsoOrgProviders {
  id: number;
  name: string;
  providers: { AzureAD: boolean; OIDC: boolean };
}

/** Every organization with the sign-in methods it has enabled (login page). */
export async function GetSsoOrgProviders(): Promise<SsoOrgProviders[]> {
  const response = await apiServices.get("ssoConfig/orgs");
  return (response.data as any)?.data ?? response.data;
}
