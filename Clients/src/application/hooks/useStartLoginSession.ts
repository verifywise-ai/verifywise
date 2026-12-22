import { useCallback } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router";
import {
  setExpiration,
  setIsOrgCreator,
  setOnboardingStatus,
  type SessionClaims,
} from "../redux/auth/authSlice";
import { startSession } from "../utils/clearSession";
import { getAuthSession } from "../repository/auth.repository";
import { extractUserToken } from "../tools/extractToken";
import { logEngine } from "../tools/log.engine";
import { takeMcpAuthorizationReturn } from "../utils/mcpAuthorizeReturn";
import type { LoginSession } from "../repository/user.repository";

const REMEMBER_ME_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Starts the session a password login ends with (a direct login, an
 * organization chosen after login, an accepted invitation) and opens the
 * landing page. The access token lives in the httpOnly cookie set by the
 * login response; the claims are read from GET /v1/auth/session.
 */
export const useStartLoginSession = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  return useCallback(
    async (session: LoginSession, rememberMe: boolean) => {
      let claims: SessionClaims | null = null;
      try {
        claims = await getAuthSession();
      } catch {
        // Fallback to the login response's claims if the session check is
        // temporarily unreachable; the raw token is never stored in Redux.
        const payload = extractUserToken(session.token);
        if (payload) {
          claims = {
            id: Number(payload.id),
            roleName: payload.roleName,
            organizationId: payload.organizationId ? Number(payload.organizationId) : null,
            tenantId: payload.tenantId ?? null,
            isSuperAdmin: Boolean(session.isSuperAdmin),
          };
        }
      }
      if (!claims) {
        throw new Error("Could not start session");
      }

      const isSuperAdminFlag = claims.isSuperAdmin || session.isSuperAdmin || false;
      claims = { ...claims, isSuperAdmin: isSuperAdminFlag };

      startSession(dispatch, claims);
      dispatch(setExpiration(rememberMe ? Date.now() + REMEMBER_ME_MS : null));
      localStorage.setItem("root_version", __APP_VERSION__);
      // Logging in to answer an MCP client's sign-in goes back to that page.
      const mcpAuthorization = takeMcpAuthorizationReturn();

      // Bootstrap SuperAdmin: no organizationId — take them straight to
      // /super-admin. Elected SuperAdmins have their own org and fall through
      // to the normal tenant landing page; they can jump to /super-admin from
      // the AppSwitcher.
      if (isSuperAdminFlag && !claims.organizationId) {
        logEngine({ type: "info", message: "Super-admin login successful." });
        navigate(mcpAuthorization ?? "/super-admin");
        return;
      }

      dispatch(setOnboardingStatus(session.onboarding_status || "completed"));
      dispatch(setIsOrgCreator(session.is_org_creator || false));
      logEngine({ type: "info", message: "Login successful." });
      navigate(mcpAuthorization ?? "/");
    },
    [dispatch, navigate],
  );
};
