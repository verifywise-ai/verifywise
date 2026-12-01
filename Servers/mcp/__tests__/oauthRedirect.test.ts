import { redirectsToWebsite } from "../oauthRedirect";

describe("redirectsToWebsite", () => {
  it.each([
    "http://localhost:4567/callback",
    "http://127.0.0.1:33418/callback",
    "http://127.10.0.1/callback",
    "http://[::1]:8080/callback",
    "http://app.localhost/callback",
    "cursor://anysphere.cursor-retrieval/oauth/callback",
    "vscode://vscode.github-authentication/did-authenticate",
  ])("treats %s as the user's own device", (uri) => {
    expect(redirectsToWebsite(uri)).toBe(false);
  });

  it.each([
    "https://claude.ai/api/mcp/auth_callback",
    "https://evil.example/callback",
    "http://localhost.evil.example/callback",
    "http://127.0.0.1.evil.example/callback",
    "not a url",
  ])("treats %s as a website", (uri) => {
    expect(redirectsToWebsite(uri)).toBe(true);
  });
});
