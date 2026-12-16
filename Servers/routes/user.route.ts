/**
 * @fileoverview User Management Routes
 *
 * Defines RESTful API endpoints for user management, authentication, and account operations.
 * All routes except login, registration, and token refresh require JWT authentication.
 *
 * Authentication Endpoints:
 * - POST /login - User authentication with email/password
 * - POST /login/select-organization - Choose the organization when the user has several
 * - POST /refresh-token - Obtain new access token using refresh token
 * - POST /check-user-exists - Check if any user exists (setup flow)
 *
 * User CRUD Endpoints:
 * - GET / - List all users in organization (authenticated)
 * - GET /by-email/:email - Get user by email (authenticated)
 * - GET /:id - Get user by ID (authenticated)
 * - POST / - Create new user (authenticated)
 * - PUT /:id - Update user by ID (authenticated)
 * - DELETE /:id - Delete user by ID (authenticated)
 *
 * Password Management:
 * - POST /reset-password - Reset user password
 * - POST /change-password - Change password (authenticated)
 *
 * User Analytics:
 * - GET /:id/progress - Calculate user's project progress (authenticated)
 *
 * @module routes/user.route
 */

import express from "express";
const router = express.Router();
const multer = require("multer");
import { createUploadErrorHandler, IMAGE_ONLY_UNSUPPORTED_MESSAGE } from "../utils/upload.utils";
// Profile photos: small images only (prevents memory-exhaustion DoS via
// unbounded multipart uploads).
const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024; // 5MB
const handleProfilePhotoError = createUploadErrorHandler(
  PROFILE_PHOTO_MAX_BYTES,
  IMAGE_ONLY_UNSUPPORTED_MESSAGE,
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: PROFILE_PHOTO_MAX_BYTES,
    files: 1,
  },
  fileFilter: (_req: Express.Request, file: Express.Multer.File, cb: any) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("UNSUPPORTED_FILE_TYPE"));
    }
  },
});

import { authLimiter, loginLimiter, tokenRefreshLimiter } from "../middleware/rateLimit.middleware";

import {
  checkUserExists,
  createNewUser,
  acceptInvitationAsExistingUser,
  deleteUserById,
  getAllUsers,
  getUserById,
  getPreferencesForCurrentUser,
  patchPreferencesForCurrentUser,
  loginUser,
  selectLoginOrganization,
  loginUserWithMicrosoft,
  loginUserWithOidc,
  updateUserById,
  calculateProgress,
  ChangePassword,
  refreshAccessToken,
  uploadUserProfilePhoto,
  getUserProfilePhoto,
  deleteUserProfilePhoto,
  resetPassword,
  logoutUser,
  verifyLoginMfa,
  startMfaSetup,
  confirmMfaSetup,
} from "../controllers/user.ctrl";
import {
  getMfaStatusHandler,
  enrollMfaHandler,
  confirmMfaEnrollmentHandler,
  disableMfaHandler,
  rotateRecoveryCodesHandler,
} from "../controllers/mfa.ctrl";
import resetPasswordMiddleware from "../middleware/resetPassword.middleware";
import authenticateJWT from "../middleware/auth.middleware";
import registerJWT from "../middleware/register.middleware";
import { selfOnly } from "../middleware/selfOnly.middleware";
import authorize from "../middleware/accessControl.middleware";

/**
 * GET /users
 *
 * Retrieves a list of all users.
 *
 * @name get/
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.get("/", authenticateJWT, getAllUsers);

/**
 * GET /users/by-email/:email
 *
 * Retrieves a user by their email address.
 *
 * @name get/by-email/:email
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
// router.get("/by-email/:email", getUserByEmail);

/**
 * GET /users/:id
 *
 * Retrieves a user by their ID.
 *
 * @name get/:id
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.get("/preferences", authenticateJWT, getPreferencesForCurrentUser);

/**
 * GET /users/me/preferences
 *
 * Returns the authenticated user's persisted date_format, language, and
 * parallel_agents. Alias of GET /users/preferences; preferred self-scoped path.
 */
router.get("/me/preferences", authenticateJWT, getPreferencesForCurrentUser);

/**
 * PATCH /users/me/preferences
 *
 * Upserts the authenticated user's date_format, language, and/or
 * parallel_agents. Body user_id is ignored; the JWT user is always the target.
 */
router.patch("/me/preferences", authenticateJWT, patchPreferencesForCurrentUser);

router.get("/:id", authenticateJWT, getUserById);

/**
 * POST /users/register
 *
 * Creates a new user.
 *
 * @name post/register
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/register", authLimiter, registerJWT, createNewUser);

/**
 * POST /users/invitations/accept
 *
 * Accepts an invitation as an existing user: their own email and password
 * confirm the account, which then joins the inviting organization.
 *
 * @name post/invitations/accept
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/invitations/accept", loginLimiter, registerJWT, acceptInvitationAsExistingUser);

/**
 * POST /users/login
 *
 * Authenticates a user and returns a token.
 *
 * @name post/login
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
// loginLimiter (5/min, relaxed in explicit dev/test) lives in
// middleware/rateLimit.middleware.ts with every other limiter, so it shares the
// standard RateLimit-* headers and STATUS_CODE[429] envelope.
router.post("/login", loginLimiter, loginUser);
// Second login step for a user in several organizations: exchanges the
// short-lived selection token from /login for a session in the chosen one.
router.post("/login/select-organization", loginLimiter, selectLoginOrganization);

/**
 * POST /users/login/mfa
 *
 * Second login step for accounts with TOTP enabled: exchanges the short-lived
 * mfa_challenge token from /login plus a 6-digit authenticator code or a
 * single-use recovery code for a session.
 *
 * @name post/login/mfa
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/login/mfa", loginLimiter, verifyLoginMfa);

/**
 * POST /users/login/mfa-setup/enroll and /users/login/mfa-setup/verify
 *
 * Forced TOTP enrollment when an Admin's MFA grace period has expired.
 *
 * @name post/login/mfa-setup/enroll
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/login/mfa-setup/enroll", loginLimiter, startMfaSetup);

/**
 * POST /users/login/mfa-setup/verify
 *
 * Confirms the forced enrollment code, returns one-time recovery codes, and
 * issues the session.
 *
 * @name post/login/mfa-setup/verify
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/login/mfa-setup/verify", loginLimiter, confirmMfaSetup);

/**
 * GET /users/mfa/status
 *
 * Returns the current user's TOTP status and remaining recovery-code count.
 *
 * @name get/mfa/status
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.get("/mfa/status", authLimiter, authenticateJWT, getMfaStatusHandler);

/**
 * POST /users/mfa/enroll
 *
 * Starts TOTP enrollment for the current user and returns the otpauth URI.
 *
 * @name post/mfa/enroll
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/mfa/enroll", authLimiter, authenticateJWT, enrollMfaHandler);

/**
 * POST /users/mfa/verify
 *
 * Confirms TOTP enrollment and returns one-time recovery codes.
 *
 * @name post/mfa/verify
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/mfa/verify", authLimiter, authenticateJWT, confirmMfaEnrollmentHandler);

/**
 * POST /users/mfa/disable
 *
 * Disables TOTP after verifying the current password and an authenticator or recovery code.
 *
 * @name post/mfa/disable
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/mfa/disable", authLimiter, authenticateJWT, disableMfaHandler);

/**
 * POST /users/mfa/recovery-codes
 *
 * Rotates recovery codes after verifying the current password and a code.
 *
 * @name post/mfa/recovery-codes
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/mfa/recovery-codes", authLimiter, authenticateJWT, rotateRecoveryCodesHandler);
router.post("/login-microsoft", loginLimiter, loginUserWithMicrosoft);
router.post("/login-oidc", loginLimiter, loginUserWithOidc);

router.post("/refresh-token", tokenRefreshLimiter, refreshAccessToken);

/**
 * POST /users/logout
 *
 * Revokes the presented refresh token server-side and clears the cookie.
 * No JWT required: the access token may already be expired, and the
 * endpoint only revokes the token presented in the cookie.
 */
router.post("/logout", logoutUser);

/**
 * POST /users/reset-password
 *
 * Resets a user's password.
 *
 * @name post/reset-password
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.post("/reset-password", authLimiter, resetPasswordMiddleware, resetPassword);

/**
 * PATCH /users/chng-pass/:id
 *
 * Changes a user's password.
 *
 * @name patch/chng-pass/:id
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.patch("/chng-pass/:id", authLimiter, authenticateJWT, selfOnly, ChangePassword);

/**
 * PATCH /users/:id
 *
 * Updates a user's information by their ID.
 *
 * @name patch/:id
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.patch("/:id", authenticateJWT, updateUserById);

/**
 * DELETE /users/:id
 *
 * Deletes a user by their ID.
 *
 * @name delete/:id
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.delete("/:id", authenticateJWT, authorize("user.deleteSuper"), deleteUserById);

/**
 * GET /users/check-user-exists
 *
 * Checks if any user exists in the database.
 *
 * @name get/check-user-exists
 * @function
 * @memberof module:routes/user.route
 * @inner
 * @param {express.Request} req - Express request object
 * @param {express.Response} res - Express response object
 */
router.get("/check/exists", authenticateJWT, checkUserExists);

router.get("/:id/calculate-progress", authenticateJWT, calculateProgress);

/**
 * Profile Photo Routes
 *
 * Upload and delete are self-only (selfOnly middleware, same pattern as
 * PATCH /chng-pass/:id) — without it any org member could overwrite or
 * delete any other member's photo (BOLA). See issue #4723.
 *
 * GET stays org-scoped (no selfOnly): member avatars are legitimately
 * rendered across the app for other users in the same organization.
 */
router.post(
  "/:id/profile-photo",
  authenticateJWT,
  selfOnly,
  upload.single("photo"),
  handleProfilePhotoError,
  uploadUserProfilePhoto,
);
router.get("/:id/profile-photo", authenticateJWT, getUserProfilePhoto);
router.delete("/:id/profile-photo", authenticateJWT, selfOnly, deleteUserProfilePhoto);

export default router;

/** 
Code snippet for using emailService to send emails here

import express from 'express';
import { sendWelcomeEmail } from '../services/emailService';

const router = express.Router();

router.post('/register', async (req, res) => {
  const { email, name } = req.body;

  try {
    await sendWelcomeEmail(email, name);
    res.status(200).send('Registration successful and welcome email sent.');
  } catch (error) {
    res.status(500).send('Error sending welcome email.');
  }
});

export default router; 
*/
