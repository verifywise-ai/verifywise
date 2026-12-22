import { apiServices } from "../../infrastructure/api/networkServices";
import type { SessionClaims } from "../redux/auth/authSlice";

/**
 * Fetch the authenticated browser session's claims from the httpOnly access
 * cookie. Errors are left to the caller (bootstrap/refresh) without a global
 * error toast so anonymous visitors are redirected to /login quietly.
 */
export async function getAuthSession(signal?: AbortSignal): Promise<SessionClaims> {
  const response = await apiServices.get<{ data: SessionClaims }>("/v1/auth/session", {
    signal,
    suppressGlobalErrorToast: true,
  });
  return response.data.data;
}

/**
 * Auth Repository
 * Handles authentication-related API calls
 */

interface PasswordResetEmailData {
  to: string;
  email: string;
  name: string;
}

interface ResetPasswordData {
  email: string;
  newPassword: string;
}

interface ApiResponse<T = unknown> {
  status: number;
  data?: T;
  message?: string;
}

/**
 * Send password reset email
 */
export async function sendPasswordResetEmail(data: PasswordResetEmailData): Promise<ApiResponse> {
  const response = await apiServices.post("/mail/reset-password", data);
  return response;
}

/**
 * Reset password with token
 */
export async function resetPassword(data: ResetPasswordData, token: string): Promise<ApiResponse> {
  const response = await apiServices.post("/users/reset-password", data, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return response;
}
