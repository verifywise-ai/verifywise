const mockCreateProvider = jest.fn();
jest.mock("../../email/providers/EmailProviderFactory", () => ({
  EmailProviderFactory: {
    getProviderType: () => "smtp",
    createProvider: (...args: unknown[]) => mockCreateProvider(...args),
  },
}));

import { vendorAssessmentsBlockers } from "../readiness";

const KEYS = ["FRONTEND_URL", "EMAIL_ID", "EMAIL_PROVIDER"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of KEYS) saved[key] = process.env[key];
  process.env.FRONTEND_URL = "https://app.example.com";
  process.env.EMAIL_ID = "noreply@example.com";
  process.env.EMAIL_PROVIDER = "smtp";
  mockCreateProvider.mockReset();
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe("vendorAssessmentsBlockers", () => {
  it("is empty when the app address and email are set up", () => {
    expect(vendorAssessmentsBlockers()).toEqual([]);
  });

  it("names a missing app address, since links would point at localhost", () => {
    delete process.env.FRONTEND_URL;
    expect(vendorAssessmentsBlockers()).toEqual(["app_address"]);
    process.env.FRONTEND_URL = "  ";
    expect(vendorAssessmentsBlockers()).toEqual(["app_address"]);
  });

  it("names missing email: no sender, no provider chosen, or incomplete provider settings", () => {
    delete process.env.EMAIL_ID;
    expect(vendorAssessmentsBlockers()).toEqual(["email"]);

    process.env.EMAIL_ID = "noreply@example.com";
    delete process.env.EMAIL_PROVIDER;
    expect(vendorAssessmentsBlockers()).toEqual(["email"]);

    process.env.EMAIL_PROVIDER = "smtp";
    mockCreateProvider.mockImplementation(() => {
      throw new Error("SMTP configuration incomplete");
    });
    expect(vendorAssessmentsBlockers()).toEqual(["email"]);
  });

  it("lists both when both are missing", () => {
    delete process.env.FRONTEND_URL;
    delete process.env.EMAIL_ID;
    expect(vendorAssessmentsBlockers()).toEqual(["app_address", "email"]);
  });
});
