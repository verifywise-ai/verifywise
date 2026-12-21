import { useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router";
import { Box, CircularProgress } from "@mui/material";
import { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import type { RootState } from "../../../application/redux/store";
import { clearSession, endSessionAndReload } from "../../../application/utils/clearSession";
import { bootstrapSession } from "../../../application/utils/bootstrapSession";
import { subscribeToAuthEvents } from "../../../application/utils/authBroadcast";
import { IProtectedRouteProps } from "../../types/widget.types";

const PUBLIC_ROUTES = [
  "/login",
  "/user-reg",
  "/join",
  "/forgot-password",
  "/reset-password",
  "/set-new-password",
  "/reset-password-continue",
];

const ProtectedRoute = ({
  Component,
  requireSuperAdmin = false,
  ...rest
}: IProtectedRouteProps) => {
  const { session, isSessionChecked, isSuperAdmin } = useSelector((state: RootState) => state.auth);
  const location = useLocation();
  const dispatch = useDispatch();
  const isPublicRoute = PUBLIC_ROUTES.includes(location.pathname);
  const [isBootstrapping, setIsBootstrapping] = useState(!isPublicRoute && !isSessionChecked);

  // React to logout or sign-in in another open tab of this browser.
  useEffect(() => {
    return subscribeToAuthEvents((event) => {
      if (event === "logout") {
        if (session) void endSessionAndReload(dispatch, { notifyTabs: false });
      } else if (event === "login") {
        // Another tab signed in (possibly as another user or organization):
        // drop this tab's caches and reload into the shared cookie session.
        if (session) {
          clearSession(dispatch);
          window.location.assign("/");
        } else if (location.pathname === "/login") {
          window.location.assign("/");
        }
      }
    });
  }, [dispatch, session, location.pathname]);

  // On reload there is no in-memory session: ask GET /v1/auth/session once.
  useEffect(() => {
    if (isPublicRoute || isSessionChecked) {
      setIsBootstrapping(false);
      return;
    }

    let cancelled = false;
    setIsBootstrapping(true);
    void bootstrapSession(dispatch).finally(() => {
      if (!cancelled) setIsBootstrapping(false);
    });
    return () => {
      cancelled = true;
    };
  }, [dispatch, isPublicRoute, isSessionChecked]);

  const superAdminOk = !requireSuperAdmin || isSuperAdmin === true;

  // Bootstrap SuperAdmin (isSuperAdmin=true AND no organization) cannot use
  // org-scoped screens — every org-scoped hook 401s without an organizationId.
  // Pin them to /super-admin so Dashboard never mounts. Elected SuperAdmins
  // (isSuperAdmin=true WITH an org) are unaffected.
  const isBootstrapSuperAdmin = isSuperAdmin === true && session?.organizationId === null;
  const isSuperAdminRoute = location.pathname.startsWith("/super-admin");
  const needsSuperAdminRedirect =
    Boolean(session) && isBootstrapSuperAdmin && !isSuperAdminRoute && !isPublicRoute;

  if (isBootstrapping || (!isSessionChecked && !isPublicRoute)) {
    return (
      <Box
        data-testid="session-loading"
        sx={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh" }}
      >
        <CircularProgress aria-label="Loading session" />
      </Box>
    );
  }

  // Always allow access to login route
  if (location.pathname === "/login") {
    return <Component {...rest} />;
  }

  if (session) {
    if (needsSuperAdminRedirect) return <Navigate to="/super-admin" replace />;
    return superAdminOk ? <Component {...rest} /> : <Navigate to="/" replace />;
  }

  // Check authentication for protected routes (including root '/')
  if (!isPublicRoute) {
    // Without the query: on a sign-in return it holds one-time secrets.
    return <Navigate to="/login" replace state={{ from: { ...location, search: "", hash: "" } }} />;
  }

  return <Component {...rest} />;
};

export default ProtectedRoute;
