import { blockExternalRequests, isAllowedRenderRequest } from "../pdf/blockExternalRequests";

describe("isAllowedRenderRequest", () => {
  it.each(["data:image/png;base64,iVBORw0KGgo=", "data:text/css,body{}", "about:blank"])(
    "allows %s",
    (url) => {
      expect(isAllowedRenderRequest(url)).toBe(true);
    },
  );

  it.each([
    "http://127.0.0.1:3000/health/live",
    "https://example.com/logo.png",
    "http://169.254.169.254/latest/meta-data/",
    "file:///etc/hosts",
    "ftp://example.com/x",
    "blob:https://example.com/0b1c",
    "ws://localhost:6379",
    "not a url",
    "",
  ])("aborts %s", (url) => {
    expect(isAllowedRenderRequest(url)).toBe(false);
  });

  it("allows only the https hosts listed, matched exactly", () => {
    const options = { allowedHttpsHosts: new Set(["fonts.gstatic.com"]) };
    expect(isAllowedRenderRequest("https://fonts.gstatic.com/s/inter.woff2", options)).toBe(true);
    expect(isAllowedRenderRequest("http://fonts.gstatic.com/s/inter.woff2", options)).toBe(false);
    expect(isAllowedRenderRequest("https://fonts.gstatic.com.evil.test/x", options)).toBe(false);
    expect(isAllowedRenderRequest("https://sub.fonts.gstatic.com/x", options)).toBe(false);
    expect(isAllowedRenderRequest("https://example.com/x", options)).toBe(false);
  });
});

describe("blockExternalRequests", () => {
  const routeFor = (url: string) => ({
    request: () => ({ url: () => url }),
    continue: jest.fn(),
    abort: jest.fn(),
  });

  async function installedHandler(options?: Parameters<typeof blockExternalRequests>[1]) {
    const target = { route: jest.fn() };
    await blockExternalRequests(target as never, options);
    expect(target.route).toHaveBeenCalledWith("**/*", expect.any(Function));
    return target.route.mock.calls[0][1] as (route: ReturnType<typeof routeFor>) => unknown;
  }

  it("continues data: and about:blank requests", async () => {
    const handler = await installedHandler();
    for (const url of ["data:image/gif;base64,R0lGODlh", "about:blank"]) {
      const route = routeFor(url);
      handler(route);
      expect(route.continue).toHaveBeenCalled();
      expect(route.abort).not.toHaveBeenCalled();
    }
  });

  it("aborts http, https and file requests", async () => {
    const handler = await installedHandler();
    for (const url of ["http://localhost:8080/x", "https://example.com/x", "file:///etc/passwd"]) {
      const route = routeFor(url);
      handler(route);
      expect(route.abort).toHaveBeenCalled();
      expect(route.continue).not.toHaveBeenCalled();
    }
  });

  it("passes the host allowlist through", async () => {
    const handler = await installedHandler({
      allowedHttpsHosts: new Set(["fonts.googleapis.com"]),
    });
    const allowed = routeFor("https://fonts.googleapis.com/css2?family=Inter");
    handler(allowed);
    expect(allowed.continue).toHaveBeenCalled();
  });
});
