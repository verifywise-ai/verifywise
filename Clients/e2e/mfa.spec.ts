import { test, expect, type Page } from "@playwright/test";

/**
 * End-to-end TOTP MFA journeys (verifywise#4647 item 5).
 *
 * Intercepts the auth API at the network layer so the full browser flow
 * (password → TOTP challenge, and forced enroll → recovery codes → session)
 * runs deterministically without mutating the shared seeded admin account.
 */

const b64url = (obj: object) => Buffer.from(JSON.stringify(obj)).toString("base64url");

const fakeSessionJwt = [
  b64url({ alg: "HS256", typ: "JWT" }),
  b64url({
    id: 1,
    email: "verifywise@email.com",
    roleName: "Admin",
    organizationId: 1,
    expire: Date.now() + 3600_000,
  }),
  "signature",
].join(".");

async function mockPublicConfig(page: Page) {
  await page.route("**/api/organizations/exists", (route) =>
    route.fulfill({ status: 200, json: { data: true } }),
  );
  await page.route("**/api/features/sso", (route) =>
    route.fulfill({ status: 200, json: { data: { enabled: false } } }),
  );
}

test.describe("MFA (TOTP) login journeys", () => {
  test("enrolls with a QR secret, saves recovery codes, then passes the login challenge", async ({
    page,
  }) => {
    await mockPublicConfig(page);
    const recoveryCodes = Array.from(
      { length: 10 },
      (_, i) => `CODE-${String(i + 1).padStart(4, "0")}`,
    );
    let loginCalls = 0;

    await page.route("**/api/users/login", (route) => {
      loginCalls += 1;
      return route.fulfill({
        status: 202,
        json: {
          data:
            loginCalls === 1
              ? { requiresMfaSetup: true, mfaSetupToken: "setup-token" }
              : { requiresMfa: true, mfaToken: "challenge-token" },
        },
      });
    });
    await page.route("**/api/users/login/mfa-setup/enroll", (route) =>
      route.fulfill({
        status: 200,
        json: {
          data: {
            email: "verifywise@email.com",
            secret: "JBSWY3DPEHPK3PXP",
            otpauthUrl: "otpauth://totp/VerifyWise:verifywise@email.com?secret=JBSWY3DPEHPK3PXP",
          },
        },
      }),
    );
    await page.route("**/api/users/login/mfa-setup/verify", (route) =>
      route.fulfill({
        status: 202,
        json: { data: { token: fakeSessionJwt, onboarding_status: "completed", recoveryCodes } },
      }),
    );
    await page.route("**/api/users/login/mfa", (route) =>
      route.fulfill({
        status: 202,
        json: { data: { token: fakeSessionJwt, onboarding_status: "completed" } },
      }),
    );

    // 1. Forced enrollment after password verification.
    await page.goto("/login");
    await page.getByPlaceholder("name.surname@companyname.com").fill("verifywise@email.com");
    await page.getByPlaceholder("Enter your password").fill("Verifywise#1");
    await page.getByRole("button", { name: /sign in/i }).click();

    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByAltText("TOTP QR code")).toBeVisible();
    await expect(page.getByText("JBSWY3DPEHPK3PXP")).toBeVisible();
    await page.getByPlaceholder("123456").fill("123456");
    await page.getByRole("button", { name: /verify & enable/i }).click();

    // 2. One-time recovery codes are displayed before the session opens.
    await expect(page.getByText("CODE-0001")).toBeVisible();
    await expect(page.getByText("CODE-0010")).toBeVisible();
    await page.getByRole("button", { name: /done/i }).click();
    await expect(page).toHaveURL("/", { timeout: 15_000 });
  });

  test("challenges an enrolled user for a TOTP code and completes login", async ({ page }) => {
    await mockPublicConfig(page);
    await page.route("**/api/users/login", (route) =>
      route.fulfill({
        status: 202,
        json: { data: { requiresMfa: true, mfaToken: "challenge-token" } },
      }),
    );
    await page.route("**/api/users/login/mfa", (route) =>
      route.fulfill({
        status: 202,
        json: { data: { token: fakeSessionJwt, onboarding_status: "completed" } },
      }),
    );

    await page.goto("/login");
    await page.getByPlaceholder("name.surname@companyname.com").fill("verifywise@email.com");
    await page.getByPlaceholder("Enter your password").fill("Verifywise#1");
    await page.getByRole("button", { name: /sign in/i }).click();

    await expect(page.getByText("Two-factor authentication")).toBeVisible();
    await page.getByPlaceholder("123456").fill("123456");
    await page.getByRole("button", { name: /^verify$/i }).click();
    await expect(page).toHaveURL("/", { timeout: 15_000 });
  });
});
