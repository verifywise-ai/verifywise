import express, { Request, Response } from "express";
import { ONE_HOUR_MS } from "../utils/jwt.utils";
import { issuePasswordResetLink, sendPasswordResetEmail } from "../utils/passwordReset.utils";
import { invite } from "../controllers/vwmailer.ctrl";
import { logProcessing, logSuccess, logFailure } from "../utils/logger/logHelper";
import { getUserByEmailQuery } from "../utils/user.utils";
import authenticateJWT from "../middleware/auth.middleware";
import authorize from "../middleware/accessControl.middleware";
import { inviteEmailLimiter, passwordResetEmailLimiter } from "../middleware/rateLimit.middleware";

const router = express.Router();

// Same permission as listing, revoking and resending invitations.
router.post(
  "/invite",
  authenticateJWT,
  authorize("invitation.super"),
  inviteEmailLimiter,
  async (req, res) => {
    await invite(req, res, req.body);
  },
);

router.post("/reset-password", passwordResetEmailLimiter, async (req: Request, res: Response) => {
  const { to, name, email } = req.body;

  logProcessing({
    description: `starting password reset request for: ${to}`,
    functionName: "reset-password",
    fileName: "vwmailer.route.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    // Check if user exists in the database
    const userData = await getUserByEmailQuery(to);

    // Only send email if user exists
    if (userData) {
      // Password-reset links are short-lived (1h) and single-use: the
      // token hash is stored so the reset middleware can consume it.
      const { link } = await issuePasswordResetLink({
        name,
        email: to,
        lifetimeMs: ONE_HOUR_MS,
      });

      await sendPasswordResetEmail({
        to,
        name,
        email,
        link,
        subject: req.t!("Password reset request"),
        issuedBy: "user",
      });

      console.log("Password reset email sent");

      await logSuccess({
        eventType: "Create",
        description: `Successfully sent password reset email to ${to}`,
        functionName: "reset-password",
        fileName: "vwmailer.route.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
    } else {
      // User doesn't exist, but don't reveal this information
      console.log(`Password reset requested for non-existent user: ${to}`);

      await logSuccess({
        eventType: "Create",
        description: `Password reset requested for non-existent user: ${to}`,
        functionName: "reset-password",
        fileName: "vwmailer.route.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
    }

    // Always return the same response regardless of whether user exists
    return res
      .status(200)
      .json({ message: "If an account exists with this email, we'll send a password reset link" });
  } catch (error) {
    console.error("Error processing password reset:", error);

    await logFailure({
      eventType: "Create",
      description: `Failed to process password reset request for ${to}`,
      functionName: "reset-password",
      fileName: "vwmailer.route.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res
      .status(500)
      .json({ error: "Failed to process request", details: (error as Error).message });
  }
});

export default router;
