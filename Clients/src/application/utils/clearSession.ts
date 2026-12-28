import type { Dispatch } from "@reduxjs/toolkit";
import { clearAuthState, setSession, type SessionClaims } from "../redux/auth/authSlice";
import { resetQueryCache } from "../config/queryClient";
import { persistor } from "../redux/store";
import { clearNoticeSessionState } from "../../presentation/components/ChangeNotice/viewDecision";
import { clearInflightGets } from "../../infrastructure/api/inflightGet";
import { storageService } from "../../infrastructure/storage";
import { notifyAuthEvent } from "./authBroadcast";

/**
 * Ends the local session: clears the auth state, then every cached server
 * response (in memory and in localStorage), so nothing from this session is
 * shown to whoever signs in next in the same browser. Every logout path
 * (manual or forced) goes through here.
 *
 * Auth is cleared first so that anything refetching after the cache is
 * emptied has no session cookie to send. Clearing also cancels in-flight
 * fetches (React Query destroys each removed query), so their results are
 * dropped; the axios interceptor skips the error toasts those requests would
 * raise once the session is gone.
 */
export const clearSession = (dispatch: Dispatch) => {
  dispatch(clearAuthState());
  resetQueryCache();
  clearInflightGets();
  clearNoticeSessionState();
  storageService.clearSessionData();
};

/**
 * Ends the session and loads /login as a new page: manual logout and every
 * forced logout. The full load (not a client-side navigate) means app-level
 * providers (the Advisor conversation, VerifyWise context) start empty, and
 * no session state is restored from storage. Notifies other open tabs unless
 * this call was triggered by another tab's logout notification.
 */
export const endSessionAndReload = async (
  dispatch: Dispatch,
  options: { notifyTabs?: boolean } = {},
) => {
  clearSession(dispatch);
  if (options.notifyTabs !== false) {
    notifyAuthEvent("logout");
  }
  try {
    await persistor.flush();
  } catch {
    // Best-effort: the reload still goes ahead.
  }
  window.location.assign("/login");
};

/**
 * Loads / as a new page, keeping the session: a tab whose session a login in
 * another tab moved to another organization. The session is re-bootstrapped
 * from the httpOnly cookie after the reload.
 */
export const reloadSession = async () => {
  try {
    await persistor.flush();
  } catch {
    // Best-effort: the reload still goes ahead.
  }
  window.location.assign("/");
};

/**
 * Starts a session with fresh claims from GET /v1/auth/session: empties the
 * query cache and the localStorage session data first, so nothing cached
 * before (an earlier session that was never logged out, another user, or the
 * same user in another organization) is shown to the user signing in. Every
 * sign-in path (password, organization choice, Microsoft, registration) goes
 * through here, and so does a session another tab moved to another user or
 * organization.
 */
export const startSession = (
  dispatch: Dispatch,
  claims: SessionClaims,
  options: { notifyTabs?: boolean } = {},
) => {
  resetQueryCache();
  clearInflightGets();
  clearNoticeSessionState();
  storageService.clearSessionData();
  dispatch(setSession(claims));
  if (options.notifyTabs !== false) {
    notifyAuthEvent("login");
  }
};

/**
 * Drops any session and every cached response without the logout reset of the
 * rest of the auth state (userExists, message, flags). For pages that start
 * from no session, such as the registration pages.
 */
export const discardToken = (dispatch: Dispatch) => {
  resetQueryCache();
  clearInflightGets();
  clearNoticeSessionState();
  storageService.clearSessionData();
  dispatch(setSession(null));
};
