import * as client from "openid-client";
import Provider from "oidc-provider";

describe("OIDC libraries load under Jest", () => {
  it("exposes the openid-client v6 functional API", () => {
    expect(typeof client.discovery).toBe("function");
    expect(typeof client.authorizationCodeGrant).toBe("function");
  });

  it("exposes the oidc-provider constructor", () => {
    expect(typeof Provider).toBe("function");
  });
});
