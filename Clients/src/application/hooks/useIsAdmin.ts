/**
 * Hook to check if the current user has Admin role
 *
 * This is used for UI purposes only (disabling buttons, hiding elements).
 * The actual authorization is enforced on the backend.
 */

import { useSelector } from "react-redux";
import type { RootState } from "../redux/store";

/**
 * Returns true if the current user has the Admin role
 *
 * Note: This is for UI display purposes only.
 * Backend enforces actual authorization.
 */
export const useIsAdmin = (): boolean => {
  const roleName = useSelector((state: RootState) => state.auth?.session?.roleName);
  return roleName === "Admin";
};

/**
 * Returns the current user's role name
 *
 * Note: This is for UI display purposes only.
 * Backend enforces actual authorization.
 */
export const useUserRole = (): string | null => {
  const roleName = useSelector((state: RootState) => state.auth?.session?.roleName);
  return roleName || null;
};
