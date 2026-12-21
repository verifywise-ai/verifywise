import type { Dispatch } from "@reduxjs/toolkit";
import { getAuthSession } from "../repository/auth.repository";
import { clearSession, startSession } from "./clearSession";

let inflightBootstrap: Promise<boolean> | null = null;

/**
 * Restore the in-memory session from the httpOnly access cookie on page load.
 * Concurrent calls (e.g. React StrictMode) share one request. Auth failures
 * (400/401/406 after the axios interceptor's single refresh attempt) quietly
 * clear local state so the route guard can redirect to /login.
 */
export const bootstrapSession = (dispatch: Dispatch): Promise<boolean> => {
  if (!inflightBootstrap) {
    inflightBootstrap = getAuthSession()
      .then((claims) => {
        startSession(dispatch, claims, { notifyTabs: false });
        return true;
      })
      .catch(() => {
        clearSession(dispatch);
        return false;
      })
      .finally(() => {
        inflightBootstrap = null;
      });
  }
  return inflightBootstrap;
};
