import {
  isMicrosoftSignInUrl,
  openMicrosoftPage,
  readMicrosoftReturn,
  takeConnectStep,
} from "../microsoftConnect";

const CONSENT_URL = "https://login.microsoftonline.com/tenant/v2.0/adminconsent?client_id=x";

describe("isMicrosoftSignInUrl", () => {
  it.each([
    CONSENT_URL,
    "https://LOGIN.microsoftonline.com/x",
    "https://login.microsoftonline.com",
  ])("accepts %s", (url) => expect(isMicrosoftSignInUrl(url)).toBe(true));

  it.each([
    ["http", "http://login.microsoftonline.com/x"],
    ["another host", "https://login.microsoftonline.com.evil.example/x"],
    ["a subdomain", "https://a.login.microsoftonline.com/x"],
    ["the host as a user name", "https://login.microsoftonline.com@evil.example/x"],
    ["credentials in front of the host", "https://user:pw@login.microsoftonline.com/x"],
    ["another port", "https://login.microsoftonline.com:8443/x"],
    ["a script", "javascript:alert(1)//login.microsoftonline.com"],
    ["a relative address", "//login.microsoftonline.com/x"],
    ["no text", ""],
    ["something that is no text", undefined],
  ])("refuses %s", (_name, url) => expect(isMicrosoftSignInUrl(url)).toBe(false));
});

describe("openMicrosoftPage", () => {
  const original = window.location;
  const assign = vi.fn();

  beforeEach(() => {
    assign.mockReset();
    sessionStorage.clear();
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: { ...original, assign },
    });
  });
  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: original,
    });
  });

  it("stores only the step name, then leaves", () => {
    expect(openMicrosoftPage(CONSENT_URL, "consent")).toBe(true);
    expect(assign).toHaveBeenCalledWith(CONSENT_URL);
    expect(Object.values({ ...sessionStorage })).toEqual(["consent"]);
    expect(localStorage).toHaveLength(0);
  });

  it("stays, and stores nothing, for another address", () => {
    expect(openMicrosoftPage("https://evil.example", "sign_in")).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it("gives the step back once", () => {
    openMicrosoftPage(CONSENT_URL, "consent");
    expect(takeConnectStep()).toBe("consent");
    expect(takeConnectStep()).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });
});

describe("readMicrosoftReturn", () => {
  it.each([
    ["?code=c&state=s", null, { kind: "sign_in", code: "c", state: "s" }],
    ["?state=s&admin_consent=True&tenant=t", "consent", { kind: "consent", state: "s" }],
    ["?error=access_denied&state=s", "sign_in", { kind: "sign_in_error", cancelled: true }],
    ["?error=server_error&state=s", "sign_in", { kind: "sign_in_error", cancelled: false }],
    [
      "?error=access_denied&state=s&error_description=long",
      "consent",
      { kind: "consent", state: "s", error: "access_denied" },
    ],
    // The step is lost when the browser blocks session storage.
    [
      "?error=access_denied&state=s&admin_consent=True",
      null,
      { kind: "consent", state: "s", error: "access_denied" },
    ],
    ["?error=access_denied&state=s", null, { kind: "sign_in_error", cancelled: true }],
    ["?error=access_denied", "consent", { kind: "none" }],
    ["?code=c", "sign_in", { kind: "none" }],
    ["?state=s", "consent", { kind: "none" }],
    ["", "consent", { kind: "none" }],
  ] as const)("reads %s after step %s", (search, step, expected) => {
    expect(readMicrosoftReturn(search, step)).toEqual(expected);
  });
});
