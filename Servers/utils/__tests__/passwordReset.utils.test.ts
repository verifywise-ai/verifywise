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
import { compileMjmlToHtml } from "../../tools/mjmlCompiler";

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
      replaceEarlier: false,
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

  const lastEmail = () => {
    const [to, subject, template, data] = mockSendEmail.mock.calls[0] as [
      string,
      string,
      string,
      Record<string, string>,
    ];
    return { to, subject, template, data };
  };

  const send = (issuedBy: "user" | "administrator", lang?: string, email = "ada@example.com") =>
    sendPasswordResetEmail({
      to: email,
      name: "Ada",
      email,
      link: "https://vw.example.com/set-new-password?token=x",
      subject: "Password reset request",
      issuedBy,
      lang,
    });

  it("keeps the self-service email's wording word for word", async () => {
    await send("user");
    const { to, subject, template, data } = lastEmail();

    expect(to).toBe("ada@example.com");
    expect(subject).toBe("Password reset request");
    expect(template).toContain("Reset your password");
    expect(data).toEqual({
      name: "Ada",
      email: "ada@example.com",
      url: "https://vw.example.com/set-new-password?token=x",
      introHtml:
        "You are receiving this email because a password reset request was made for <strong>ada@example.com</strong>.",
      ignore:
        "If you did not request this, please ignore this email. Your password will remain unchanged.",
    });
  });

  it("says an administrator created the link, without 'if you did not request this'", async () => {
    await send("administrator", "en");
    const { data } = lastEmail();

    expect(data.introHtml).toBe(
      "A VerifyWise administrator created a password reset link for <strong>ada@example.com</strong>. It works once and expires in 7 days.",
    );
    expect(data.ignore).toBe(
      "If you weren't expecting this email, you can ignore it. Your password will remain unchanged.",
    );
    expect(JSON.stringify(data)).not.toContain("did not request");
  });

  it("writes the administrator copy in the recipient's language", async () => {
    await send("administrator", "de");
    const { data } = lastEmail();

    expect(data.introHtml).toBe(
      "Ein VerifyWise-Administrator hat einen Link zum Zurücksetzen des Passworts für <strong>ada@example.com</strong> erstellt. Er funktioniert einmal und läuft in 7 Tagen ab.",
    );
    expect(data.ignore).toBe(
      "Wenn Sie diese E-Mail nicht erwartet haben, können Sie sie ignorieren. Ihr Passwort bleibt unverändert.",
    );
  });

  it("escapes the address it puts into the intro", async () => {
    await send("user", undefined, "<b>x</b>@example.com");
    expect(lastEmail().data.introHtml).toContain(
      "<strong>&lt;b&gt;x&lt;/b&gt;@example.com</strong>",
    );
  });

  it("renders each copy into the template, and only that copy", async () => {
    await send("administrator", "en");
    const { template, data } = lastEmail();
    const html = await compileMjmlToHtml(template, data);

    expect(html).toContain("A VerifyWise administrator created a password reset link for");
    expect(html).toContain("<strong>ada@example.com</strong>");
    expect(html).toContain("If you weren&#39;t expecting this email, you can ignore it.");
    expect(html).not.toContain("did not request");
    expect(html).not.toContain("{{");

    mockSendEmail.mockClear();
    await send("user");
    const self = lastEmail();
    const selfHtml = await compileMjmlToHtml(self.template, self.data);
    expect(selfHtml).toContain(
      "You are receiving this email because a password reset request was made for <strong>ada@example.com</strong>.",
    );
    expect(selfHtml).toContain("If you did not request this, please ignore this email.");
    expect(selfHtml).not.toContain("administrator");
  });
});
