import { describe, expect, it } from "vitest";
import { translations } from "../../../../i18n/translations";
import { enableBlockedMessage } from "../index";

const refusal = (missing: unknown, code = "enable_blocked", status = 409) => ({
  message: "Vendor assessments cannot be enabled yet",
  status,
  response: { message: "…", data: { code, missing } },
});

describe("enableBlockedMessage", () => {
  it("names what the deployment lacks", () => {
    expect(enableBlockedMessage(refusal(["app_address"]))).toContain("FRONTEND_URL");
    expect(enableBlockedMessage(refusal(["email"]))).toContain("Email is not set up");
    expect(enableBlockedMessage(refusal(["email", "app_address"]))).toContain("set both");
  });

  it("is null for any other failure, so the server's message is shown", () => {
    expect(enableBlockedMessage(refusal(["app_address"], "other"))).toBeNull();
    expect(enableBlockedMessage(refusal(["app_address"], "enable_blocked", 500))).toBeNull();
    expect(enableBlockedMessage(refusal(["something_new"]))).toBeNull();
    expect(enableBlockedMessage(refusal("email"))).toBeNull();
    expect(enableBlockedMessage(new Error("offline"))).toBeNull();
    expect(enableBlockedMessage(null)).toBeNull();
  });

  it.each(["de", "fr", "es"] as const)("is translated into %s", (lang) => {
    const texts = [["app_address"], ["email"], ["app_address", "email"]].map(
      (missing) => enableBlockedMessage(refusal(missing)) as string,
    );
    expect(texts.filter((text) => !translations[lang]?.[text])).toEqual([]);
  });
});
