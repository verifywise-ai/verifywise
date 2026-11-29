import { apiServices } from "../../infrastructure/api/networkServices";
import type { LicenseStatus } from "../../domain/types/License";

/** Deployment license API, under /api/v1/license. */
const BASE = "/v1/license";
type Envelope<T> = { data: T };

export async function getLicenseStatus(): Promise<LicenseStatus> {
  const response = await apiServices.get<Envelope<LicenseStatus>>(BASE);
  return response.data.data;
}

/**
 * The License tab shows the server's reason inline, so the writes skip the
 * global error toast that would repeat it.
 */
const INLINE_ERRORS = { suppressGlobalErrorToast: true } as const;

/** Installs a license from the content of a license file (super admin). */
export async function installLicense(license: string): Promise<LicenseStatus> {
  const response = await apiServices.put<Envelope<LicenseStatus>>(BASE, { license }, INLINE_ERRORS);
  return response.data.data;
}

export async function removeLicense(): Promise<LicenseStatus> {
  // Unlike get and put, apiServices.delete already unwraps the { data } envelope.
  const response = await apiServices.delete<LicenseStatus>(BASE, INLINE_ERRORS);
  return response.data;
}
