import { apiServices } from "../../infrastructure/api/networkServices";
import { ApiResponse, User } from "../../domain/types/User";

/**
 * User data for creating a new user
 * Note: API expects snake_case (role_id) but we also accept roleId for flexibility
 */
interface CreateUserData {
  name: string;
  surname: string;
  email: string;
  password: string;
  roleId?: number;
  role_id?: number;
  organizationId?: number;
  organization_id?: number;
}

/**
 * User data for updating an existing user
 */
interface UpdateUserData {
  name?: string;
  surname?: string;
  email?: string;
  roleId?: number;
  organizationId?: number;
}

/**
 * Login credentials
 */
interface LoginCredentials {
  email: string;
  password: string;
}

/**
 * Response from password change endpoint
 */
interface PasswordChangeResponse {
  message: string;
}

/**
 * Response from delete endpoint
 */
interface DeleteResponse {
  message: string;
}

/**
 * Response from check user exists endpoint
 */
interface UserExistsResponse {
  exists: boolean;
}

/**
 * Response from profile photo upload/fetch
 */
interface ProfilePhotoResponse {
  photoUrl?: string;
  message?: string;
  photo?: unknown | null;
}

export async function getUserById({
  userId,
}: {
  userId: number | string;
}): Promise<ApiResponse<User>> {
  const response = await apiServices.get(`/users/${userId}`);
  return response.data as ApiResponse<User>;
}

export async function getAllUsers(): Promise<ApiResponse<User[]>> {
  const response = await apiServices.get(`/users`);
  return response.data as ApiResponse<User[]>;
}

export async function createNewUser(
  {
    userData,
  }: {
    userData: CreateUserData;
  },
  headers?: Record<string, string>,
): Promise<ApiResponse<User>> {
  try {
    const response = await apiServices.post(`/users/register`, userData, { headers });
    return response as ApiResponse<User>;
  } catch (error: unknown) {
    // Re-throw the error with the response data intact
    const axiosError = error as { response?: { status: number; data: unknown } };
    if (axiosError.response) {
      const errorObj = error as Record<string, unknown>;
      throw {
        ...errorObj,
        status: axiosError.response.status,
        data: axiosError.response.data,
      };
    }
    throw error;
  }
}

export async function updateUserById({
  userId,
  userData,
}: {
  userId: number | string;
  userData: UpdateUserData;
}): Promise<ApiResponse<User>> {
  const response = await apiServices.patch(`/users/${userId}`, userData);
  return response as ApiResponse<User>;
}

export async function updatePassword({
  userId,
  currentPassword,
  newPassword,
}: {
  userId: number | string;
  currentPassword: string;
  newPassword: string;
}): Promise<ApiResponse<PasswordChangeResponse>> {
  const response = await apiServices.patch(`/users/chng-pass/${userId}`, {
    id: userId,
    currentPassword,
    newPassword,
  });
  return response as ApiResponse<PasswordChangeResponse>;
}

export async function deleteUserById({
  userId,
}: {
  userId: number | string;
}): Promise<ApiResponse<DeleteResponse>> {
  try {
    const response = await apiServices.delete(`/users/${userId}`);
    return response as ApiResponse<DeleteResponse>;
  } catch (error: unknown) {
    // Handle 403 (demo user) and 409 (the organization's last Admin) as a
    // normal response carrying the server's reason, not an exception
    const axiosError = error as { status?: number; data?: { data?: string } };
    if (axiosError.status === 403 || axiosError.status === 409) {
      return {
        data: { message: axiosError.data?.data || "User cannot be deleted" },
        status: axiosError.status,
      };
    }
    throw error;
  }
}

export async function checkUserExists(): Promise<UserExistsResponse> {
  const response = await apiServices.get<UserExistsResponse>(`/users/check/exists`);
  return response.data;
}

/**
 * A session for one organization: the body of a completed login, an
 * organization selection, and an accepted invitation.
 */
export interface LoginSession {
  token: string;
  onboarding_status?: string;
  is_org_creator?: boolean;
  isSuperAdmin?: boolean;
}

/** An organization the user can log in to, offered after login. */
export interface LoginOrganization {
  id: number;
  name: string;
  role_name: string;
}

/**
 * A user in several organizations chooses one before a session exists; the
 * selection token is exchanged at /users/login/select-organization.
 */
export interface OrganizationSelection {
  requiresOrganizationSelection: true;
  organizations: LoginOrganization[];
  selectionToken: string;
}

/**
 * Login response with nested data structure
 */
interface LoginResponse {
  data: LoginSession | OrganizationSelection;
}

export async function loginUser({
  body,
}: {
  body: LoginCredentials;
}): Promise<ApiResponse<LoginResponse>> {
  const response = await apiServices.post<LoginResponse>(`/users/login`, body);
  return response;
}

export async function selectLoginOrganization({
  selectionToken,
  organizationId,
}: {
  selectionToken: string;
  organizationId: number;
}): Promise<ApiResponse<{ data: LoginSession }>> {
  return apiServices.post<{ data: LoginSession }>(`/users/login/select-organization`, {
    selectionToken,
    organizationId,
  });
}

/**
 * Accepts an invitation as an existing account: the password confirms the
 * account, the invite token (from the emailed link) authorizes the join.
 */
export async function acceptInvitation({
  inviteToken,
  body,
}: {
  inviteToken: string;
  body: { email: string; password: string; roleId: number; organizationId: number };
}): Promise<ApiResponse<{ data: LoginSession }>> {
  return apiServices.post<{ data: LoginSession }>(`/users/invitations/accept`, body, {
    headers: { Authorization: `Bearer ${inviteToken}` },
  });
}

export async function uploadUserProfilePhoto(
  userId: number | string,
  photoFile: File,
): Promise<ApiResponse<ProfilePhotoResponse>> {
  const formData = new FormData();
  formData.append("photo", photoFile);

  const response = await apiServices.post<ProfilePhotoResponse>(
    `/users/${userId}/profile-photo`,
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    },
  );
  return response;
}

export async function getUserProfilePhoto(userId: number | string): Promise<ProfilePhotoResponse> {
  try {
    const response = await apiServices.get<ProfilePhotoResponse>(`/users/${userId}/profile-photo`, {
      responseType: "json",
    });
    return response.data;
  } catch (error: unknown) {
    // Handle 404 (no profile photo) as a normal response, not an exception
    const axiosError = error as { status?: number };
    if (axiosError.status === 404) {
      return { photo: null } as ProfilePhotoResponse;
    }
    throw error;
  }
}

/**
 * Deletes a user's profile photo.
 *
 * @param {number | string} userId - The ID of the user.
 * @returns {Promise<ApiResponse<DeleteResponse>>} The response from the API.
 */
export async function deleteUserProfilePhoto(
  userId: number | string,
): Promise<ApiResponse<DeleteResponse>> {
  const response = await apiServices.delete<DeleteResponse>(`/users/${userId}/profile-photo`);
  return response;
}

export async function loginUserWithMicrosoft({
  code,
  organizationId,
  redirectUri,
  codeVerifier,
  nonce,
}: {
  code: string;
  organizationId: number;
  redirectUri: string;
  /** PKCE verifier whose S256 challenge was sent in the authorize request. */
  codeVerifier: string;
  /** Nonce sent in the authorize request; the server checks it in the id token. */
  nonce: string;
}): Promise<any> {
  return apiServices.post(`/users/login-microsoft`, {
    code,
    organizationId,
    redirectUri,
    codeVerifier,
    nonce,
  });
}

export async function loginOidc({
  code,
  state,
  iss,
  organizationId,
  redirectUri,
  codeVerifier,
  nonce,
}: {
  code: string;
  /** The state the callback page checked against the stored attempt. */
  state: string;
  /** The `iss` query parameter of the callback URL, when the provider sent one. */
  iss?: string;
  organizationId: number;
  redirectUri: string;
  /** PKCE verifier whose S256 challenge was sent in the authorize request. */
  codeVerifier: string;
  /** Nonce sent in the authorize request; the server checks it in the id token. */
  nonce: string;
}): Promise<any> {
  return apiServices.post(`/users/login-oidc`, {
    code,
    state,
    ...(iss ? { iss } : {}),
    organizationId,
    redirectUri,
    codeVerifier,
    nonce,
  });
}
