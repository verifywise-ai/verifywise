import { useDispatch } from "react-redux";
import { endSessionAndReload } from "../utils/clearSession";
import { apiServices } from "../../infrastructure/api/networkServices";

/**
 * Custom hook for handling user logout
 *
 * @returns {Function} A function that handles the logout process
 */
const useLogout = () => {
  const dispatch = useDispatch();

  /**
   * Handles logging out the user
   * Ends the session on the server, then clears the authentication state and
   * query cache and loads the login page
   */
  const logout = async () => {
    // Revoke the refresh token server-side and clear the session cookies. The
    // page cannot delete those httpOnly cookies itself, so when the server was
    // not reached the user is still signed in: stay on the page (the request's
    // error is shown) so they can try again, and do not show a login page that
    // the next visitor of this browser could walk straight past.
    try {
      await apiServices.post("/users/logout", {});
    } catch (error) {
      const status =
        (error as { status?: number; response?: { status?: number } })?.response?.status ??
        (error as { status?: number })?.status;
      if (status === undefined || status >= 500) return;
      // Any other answer (400/401/403/406) means the session is already gone.
    }

    // Clear the auth state and the query cache, then load the login page.
    await endSessionAndReload(dispatch);
  };

  return logout;
};

export default useLogout;
