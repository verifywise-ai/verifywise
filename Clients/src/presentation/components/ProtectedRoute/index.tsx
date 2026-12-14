import { useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router";
import axios from "axios";
import CustomException from "../../../infrastructure/exceptions/customException";
import { useEffect, useState, useRef } from "react";
import { useDispatch } from "react-redux";
import { setUserExists } from "../../../application/redux/auth/authSlice";
import { endSessionAndReload } from "../../../application/utils/clearSession";
import { isSessionEnding } from "../../../infrastructure/api/customAxios";
import { getAllEntities } from "../../../application/repository/entity.repository";
import { extractUserToken } from "../../../application/tools/extractToken";
import { IProtectedRouteProps } from "../../types/widget.types";

/**
 * Responses that mean the token itself is no good. The auth middleware
 * answers 400 for a missing or malformed token; 406 is a failed refresh.
 * Session-ending 403s (org mismatch, role change) are handled by the axios
 * interceptor; a 403 that reaches here with a status is e.g. the refresh
 * call's CSRF check, which says nothing about the session.
 */
const AUTH_FAILURE_STATUSES = [400, 401, 406];

const ProtectedRoute = ({
  Component,
  requireSuperAdmin = false,
  ...rest
}: IProtectedRouteProps) => {
  const authState = useSelector(
    (state: { auth: { authToken: string; userExists: boolean; isSuperAdmin?: boolean } }) =>
      state.auth,
  );
  const location = useLocation();
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(true);

  // Track if we've already validated the token in this session
  const hasValidatedRef = useRef(false);
  const lastTokenRef = useRef<string | null>(null);

  // List of public routes that don't need authentication
  const publicRoutes = [
    "/login",
    "/user-reg",
    "/join",
    "/forgot-password",
    "/reset-password",
    "/set-new-password",
    "/reset-password-continue",
  ];
  const isPublicRoute = publicRoutes.includes(location.pathname);

  useEffect(() => {
    // Check if user exists in the database and validate token
    const checkUserExistsInDatabase = async () => {
      try {
        const response = await getAllEntities({
          routeUrl: "/users/check/exists",
        });
        const userExists = response ?? false;

        // If we have a token, validate it's still valid
        if (authState.authToken) {
          const user = extractUserToken(authState.authToken);
          try {
            // Test token validity with a simple API call
            await getAllEntities({
              routeUrl: `/users/${user?.id}`,
            });
          } catch (tokenError) {
            // Only an auth failure ends the session. A 5xx or a network error
            // says nothing about the token; the next request will tell.
            // apiServices rethrows failures as CustomException with the status.
            const status =
              tokenError instanceof CustomException
                ? tokenError.status
                : axios.isAxiosError(tokenError)
                  ? tokenError.response?.status
                  : undefined;
            if (status === undefined || !AUTH_FAILURE_STATUSES.includes(status)) {
              throw tokenError;
            }
            console.warn("Token validation failed, clearing auth state:", tokenError);
            // A full reload, like every forced logout: app-level state
            // (Advisor conversation, contexts) must not reach the next user.
            // If the interceptor is already ending the session (a failed
            // refresh), let it: it reloads after showing why.
            if (!isSessionEnding()) void endSessionAndReload(dispatch);
            hasValidatedRef.current = false;
            return; // Exit early since token is invalid
          }
        }

        dispatch(setUserExists(userExists));
        hasValidatedRef.current = true;
        lastTokenRef.current = authState.authToken;
      } catch (error) {
        console.error("Error checking if user exists:", error);
        // If there's a network error but we have a token, don't clear it
        // Only clear on explicit auth failures
      } finally {
        setLoading(false);
      }
    };

    // Only run the check if:
    // 1. We're not on public auth pages
    // 2. We have a valid token
    // 3. We haven't already validated OR the token has changed
    const tokenChanged = lastTokenRef.current !== authState.authToken;
    const needsValidation = !hasValidatedRef.current || tokenChanged;

    if (!isPublicRoute && authState.authToken && needsValidation) {
      checkUserExistsInDatabase();
    } else {
      setLoading(false);
    }
  }, [dispatch, authState.authToken, isPublicRoute]);

  // SuperAdmin-only routes: after auth passes, block non-SuperAdmins.
  // Sends them to `/` (tenant dashboard) so they don't see a broken shell.
  const superAdminOk = !requireSuperAdmin || authState.isSuperAdmin === true;

  // Bootstrap SuperAdmin (isSuperAdmin=true AND no org in token) cannot use
  // org-scoped screens — every org-scoped hook 401s without an organizationId.
  // Pin them to /super-admin so Dashboard never mounts. Elected SuperAdmins
  // (isSuperAdmin=true WITH an org) are unaffected — their token has an
  // organizationId and this check is false.
  const tokenPayload = authState.authToken ? extractUserToken(authState.authToken) : null;
  const isBootstrapSuperAdmin = authState.isSuperAdmin === true && !tokenPayload?.organizationId;
  const isSuperAdminRoute = location.pathname.startsWith("/super-admin");
  const needsSuperAdminRedirect =
    Boolean(authState.authToken) && isBootstrapSuperAdmin && !isSuperAdminRoute && !isPublicRoute;

  if (loading) {
    if (authState.authToken) {
      if (needsSuperAdminRedirect) return <Navigate to="/super-admin" replace />;
      return superAdminOk ? <Component {...rest} /> : <Navigate to="/" replace />;
    }
    return null;
  }

  // Always allow access to login route
  if (location.pathname === "/login") {
    return <Component {...rest} />;
  }

  // If users exist and we have an auth token, allow access to protected routes
  if (authState.authToken) {
    if (needsSuperAdminRedirect) return <Navigate to="/super-admin" replace />;
    return superAdminOk ? <Component {...rest} /> : <Navigate to="/" replace />;
  }

  // If users exist but no auth token, redirect to login
  // return <Navigate to="/login" replace state={{ from: location }} />;

  // Single-tenant authentication logic (only reached if not multi-tenant)
  if (authState.authToken && location.pathname === "/login") {
    return <Navigate to="/" replace />;
  }

  // Check authentication for protected routes (including root '/')
  if (!authState.authToken && !isPublicRoute) {
    // Without the query: on a sign-in return it holds one-time secrets.
    return <Navigate to="/login" replace state={{ from: { ...location, search: "", hash: "" } }} />;
  }

  // Allow access to public routes without authentication
  if (isPublicRoute) {
    return <Component {...rest} />;
  }

  return <Component {...rest} />;
};

export default ProtectedRoute;
