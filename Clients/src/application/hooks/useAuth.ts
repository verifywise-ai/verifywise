import { useSelector } from "react-redux";
import type { RootState } from "../redux/store";

export const useAuth = () => {
  const session = useSelector((state: RootState) => state.auth?.session);
  const isSuperAdmin = useSelector(
    (state: RootState) => state.auth?.session?.isSuperAdmin ?? state.auth?.isSuperAdmin,
  );

  return {
    session,
    userToken: session
      ? ({
          id: String(session.id),
          roleName: session.roleName,
          organizationId: session.organizationId != null ? String(session.organizationId) : "",
          tenantId: session.tenantId ?? "",
        } as {
          id: string;
          roleName: string;
          organizationId: string;
          tenantId: string;
          name?: string;
          surname?: string;
          email?: string;
        })
      : null,
    userRoleName: session?.roleName || "",
    userId: session?.id ?? null,
    organizationId: session?.organizationId ?? null,
    tenantId: session?.tenantId ?? null,
    isAuthenticated: !!session,
    isSuperAdmin: isSuperAdmin ?? false,
  };
};
