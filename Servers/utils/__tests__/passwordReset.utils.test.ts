import { describe, it, expect, jest, beforeAll, beforeEach } from "@jest/globals";

jest.mock("../oneTimeToken.utils", () => ({
  storeOneTimeToken: jest.fn(async () => undefined),
}));
jest.mock("../../services/emailService", () => ({
  sendEmail: jest.fn(async () => ({ id: "msg" })),
}));

import {
  issuePasswordResetLink,
  sendPasswordResetEmail,
  SUPER_ADMIN_RESET_LINK_LIFETIME_MS,
} from "../passwordReset.utils";
import { storeOneTimeToken } from "../oneTimeToken.utils";
import { sendEmail } from "../../services/emailService";
import { getTokenPayload, ONE_HOUR_MS } from "../jwt.utils";
import resetPasswordMiddleware from "../../middleware/resetPassword.middleware";

const mockStore = storeOneTimeToken as jest.MockedFunction<typeof storeOneTimeToken>;
const mockSendEmail = sendEmail as jest.MockedFunction<typeof sendEmail>;
const SEVEN_DAYS_MS = 7 * 24 * 3600 * 1000;

const tokenOf = (link: string) => new URL(link).searchParams.get("token") as string;

describe("passwordReset.utils", () => {
  beforeAll(() => {
    process.env.JWT_SECRET = "test-secret";
    process.env.FRONTEND_URL = "https://vw.example.com/";
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("super-admin links last seven days", () => {
    expect(SUPER_ADMIN_RESET_LINK_LIFETIME_MS).toBe(SEVEN_DAYS_MS);
  });

  it("issues a seven-day link on the self-service route and stores its hash with the same expiry", async () => {
    const before = Date.now();
    const { link, expiresAt } = await issuePasswordResetLink({
      name: "Ada",
      email: "ada@example.com",
      lifetimeMs: SUPER_ADMIN_RESET_LINK_LIFETIME_MS,
    });

    expect(link.startsWith("https://vw.example.com/set-new-password?token=")).toBe(true);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + SEVEN_DAYS_MS);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + SEVEN_DAYS_MS);

    const token = tokenOf(link);
    const payload = getTokenPayload(token);
    expect(payload?.email).toBe("ada@example.com");
    // The token's expire claim and the stored row are one instant.
    expect(payload?.expire).toBe(expiresAt.getTime());
    expect(mockStore).toHaveBeenCalledWith({
      token,
      email: "ada@example.com",
      purpose: "password_reset",
      expiresAt,
    });
  });

  it("keeps the self-service lifetime at one hour", async () => {
    const { expiresAt } = await issuePasswordResetLink({
      name: "Ada",
      email: "ada@example.com",
      lifetimeMs: ONE_HOUR_MS,
    });
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(ONE_HOUR_MS);
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(ONE_HOUR_MS - 5000);
  });

  it("is accepted by the reset middleware six days in, and refused after seven", async () => {
    const { link } = await issuePasswordResetLink({
      name: "Ada",
      email: "ada@example.com",
      lifetimeMs: SUPER_ADMIN_RESET_LINK_LIFETIME_MS,
    });
    const token = tokenOf(link);

    const run = async () => {
      const req: any = {
        headers: { authorization: `Bearer ${token}` },
        body: { email: "ada@example.com" },
        t: (k: string) => k,
      };
      const res: any = { locals: {} };
      res.status = jest.fn().mockReturnValue(res);
      res.json = jest.fn().mockReturnValue(res);
      const next = jest.fn();
      await resetPasswordMiddleware(req, res, next);
      return { res, next };
    };

    const realNow = Date.now;
    const start = realNow();
    try {
      Date.now = () => start + 6 * 24 * 3600 * 1000;
      const accepted = await run();
      expect(accepted.next).toHaveBeenCalled();
      // The controller consumes this token once, after the password is valid.
      expect(accepted.res.locals.oneTimeToken).toBe(token);

      Date.now = () => start + SEVEN_DAYS_MS + 60_000;
      const refused = await run();
      expect(refused.next).not.toHaveBeenCalled();
      expect(refused.res.status).toHaveBeenCalledWith(406);
    } finally {
      Date.now = realNow;
    }
  });

  it("throws instead of handing out an unsigned link", async () => {
    const secret = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    try {
      await expect(
        issuePasswordResetLink({ name: "Ada", email: "ada@example.com", lifetimeMs: 1000 }),
      ).rejects.toThrow("Could not sign the password reset link");
      expect(mockStore).not.toHaveBeenCalled();
    } finally {
      process.env.JWT_SECRET = secret;
    }
  });

  it("emails the link with the reset template", async () => {
    await sendPasswordResetEmail({
      to: "ada@example.com",
      name: "Ada",
      email: "ada@example.com",
      link: "https://vw.example.com/set-new-password?token=x",
      subject: "Password reset request",
    });
    expect(mockSendEmail).toHaveBeenCalledWith(
      "ada@example.com",
      "Password reset request",
      expect.stringContaining("Reset your password"),
      {
        name: "Ada",
        email: "ada@example.com",
        url: "https://vw.example.com/set-new-password?token=x",
      },
    );
  });
});
