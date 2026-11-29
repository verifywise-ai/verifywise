import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getLicenseStatus, installLicense, removeLicense } from "../repository/license.repository";
import type { LicenseStatus } from "../../domain/types/License";

export const LICENSE_STATUS_QUERY_KEY = ["license-status"] as const;

/**
 * The deployment's license state. It changes only when a super admin uploads
 * or removes a license, and those mutations update the cache, so it is not
 * refetched on focus.
 */
export function useLicenseStatus(enabled = true) {
  return useQuery({
    queryKey: LICENSE_STATUS_QUERY_KEY,
    queryFn: getLicenseStatus,
    enabled,
    staleTime: 10 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** True when the sidebar should show the evaluation badge. */
export const needsLicenseBadge = (status: LicenseStatus | undefined): boolean =>
  !!status && status.status !== "licensed" && status.status !== "cloud";

/**
 * Puts the status a write returned into the cache, then refetches it, so the
 * badge follows the server even if a response comes back without a body.
 */
const useLicenseWrite = <TArg>(mutationFn: (arg: TArg) => Promise<LicenseStatus>) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (status) => {
      if (status) queryClient.setQueryData(LICENSE_STATUS_QUERY_KEY, status);
      return queryClient.invalidateQueries({ queryKey: LICENSE_STATUS_QUERY_KEY });
    },
  });
};

export const useInstallLicense = () => useLicenseWrite(installLicense);
export const useRemoveLicense = () => useLicenseWrite<void>(removeLicense);
