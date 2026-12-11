import { hostedAssistantFor, redirectDisplayHost, redirectsToWebsite } from "../oauthRedirect";

describe("redirectsToWebsite", () => {
  it.each([
    "http://localhost:4567/callback",
    "http://127.0.0.1:33418/callback",
    "http://127.10.0.1/callback",
    "http://[::1]:8080/callback",
    "http://app.localhost/callback",
    "cursor://anysphere.cursor-retrieval/oauth/callback",
    "vscode://vscode.github-authentication/did-authenticate",
    "com.example.app:/oauth2redirect",
  ])("treats %s as the user's own device", (uri) => {
    expect(redirectsToWebsite(uri)).toBe(false);
  });

  it.each([
    "https://claude.ai/api/mcp/auth_callback",
    "https://evil.example/callback",
    "http://localhost.evil.example/callback",
    "http://127.0.0.1.evil.example/callback",
    "microsoft-edge:https://evil.example/callback",
    "com.example.app:/redirect?next=https://evil.example",
    "unknownapp://callback",
    "ftp://evil.example/callback",
    "not a url",
  ])("treats %s as a website", (uri) => {
    expect(redirectsToWebsite(uri)).toBe(true);
  });
});

describe("redirectDisplayHost", () => {
  it("names the host, or the scheme when there is none", () => {
    expect(redirectDisplayHost("https://mcp.example.com:8443/cb")).toBe("mcp.example.com:8443");
    expect(redirectDisplayHost("microsoft-edge:https://evil.example")).toBe("microsoft-edge");
  });
});

describe("hostedAssistantFor", () => {
  it.each([
    ["https://claude.ai/api/mcp/auth_callback", "Claude"],
    ["https://claude.com/api/mcp/auth_callback", "Claude"],
    ["https://chatgpt.com/connector_platform_oauth_redirect", "ChatGPT"],
    ["https://platform.openai.com/apps-manage/oauth", "ChatGPT"],
  ])("names the assistant whose callback %s is", (uri, assistant) => {
    expect(hostedAssistantFor(uri)).toBe(assistant);
  });

  /** Only the exact published callback: anything else on those hosts is an ordinary website. */
  it.each([
    "https://claude.ai/api/mcp/auth_callback/",
    "https://claude.ai/api/mcp/auth_callback?next=https://evil.example",
    "https://claude.ai/somewhere-else",
    "http://claude.ai/api/mcp/auth_callback",
    "https://claude.ai.evil.example/api/mcp/auth_callback",
    "https://chatgpt.com/connector_platform_oauth_redirect#x",
    "http://localhost:4567/callback",
  ])("does not treat %s as a hosted assistant", (uri) => {
    expect(hostedAssistantFor(uri)).toBeNull();
  });
});
