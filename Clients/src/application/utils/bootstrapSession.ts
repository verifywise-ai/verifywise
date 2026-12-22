import type { Dispatch } from "@reduxjs/toolkit";
import { getAuthSession } from "../repository/auth.repository";
import { clearAuthState, setSession } from "../redux/auth/authSlice";
import { clearSession } from "./clearSession";

let inflightBootstrap: Promise<boolean> | null = null;

/** Statuses with which the server says there is no usable session. */
const SIGNED_OUT_STATUSES = new Set([400, 401, 403, 406]);

/**
 * Restore the in-memory session from the httpOnly access cookie on page load.
 * Concurrent calls (e.g. React StrictMode) share one request. Auth failures
 * (400/401/406 after the axios interceptor's single refresh attempt) quietly
 * clear local state so the route guard can redirect to /login.
 *
 * A failure that says nothing about the session (no answer, a 5xx during a
 * restart) also sends the user to /login, but keeps what the session saved in
 * this browser: the cookies may still be valid, and the next load restores it.
 */
export const bootstrapSession = (dispatch: Dispatch): Promise<boolean> => {
  if (!inflightBootstrap) {
    inflightBootstrap = getAuthSession()
      .then((claims) => {
        // Not startSession: a reload continues the same session, so what it
        // saved in localStorage (chosen Evals organization, Advisor key) stays.
        dispatch(setSession(claims));
        return true;
      })
      .catch((error) => {
        if (SIGNED_OUT_STATUSES.has(error?.response?.status ?? error?.status)) {
          clearSession(dispatch);
        } else {
          dispatch(clearAuthState());
        }
        return false;
      })
      .finally(() => {
        inflightBootstrap = null;
      });
  }
  return inflightBootstrap;
};
