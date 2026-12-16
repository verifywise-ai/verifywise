import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

const proxyOptions: any[] = [];
jest.mock("http-proxy-middleware", () => ({
  createProxyMiddleware: (options: any) => {
    proxyOptions.push(options);
    return (_req: unknown, _res: unknown, next: () => void) => next();
  },
  fixRequestBody: jest.fn(),
}));
jest.mock("../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
jest.mock("../../controllers/aiGatewaySettings.ctrl", () => ({
  updateGuardrailSettings: jest.fn(),
}));

import aiGatewayRoutes from "../aiGateway.route";
import virtualKeyProxyRoutes from "../virtualKeyProxy.route";

const savedUrl = process.env.AI_GATEWAY_URL;

beforeEach(() => {
  proxyOptions.length = 0;
});
afterEach(() => {
  if (savedUrl === undefined) delete process.env.AI_GATEWAY_URL;
  else process.env.AI_GATEWAY_URL = savedUrl;
});

describe.each([
  ["/api/ai-gateway proxy", aiGatewayRoutes],
  ["/v1 virtual key proxy", virtualKeyProxyRoutes],
])("%s target", (_name, buildRoutes) => {
  it("resolves the gateway URL per request, not once when the router is built", async () => {
    process.env.AI_GATEWAY_URL = "http://gateway-at-startup:8100";
    buildRoutes();
    const options = proxyOptions[0];
    expect(options.target).toBe("http://gateway-at-startup:8100");

    process.env.AI_GATEWAY_URL = "  http://gateway-now:8100\n";
    expect(await options.router({}, undefined, options)).toBe("http://gateway-now:8100");
  });
});

describe("/api/ai-gateway proxy errors", () => {
  const errorHandler = () => {
    aiGatewayRoutes();
    return proxyOptions[0].on.error as (err: unknown, req: any, res: any) => void;
  };
  const fakeRes = (headersSent = false) => ({
    headersSent,
    writeHead: jest.fn(),
    end: jest.fn(),
    destroy: jest.fn(),
  });
  const refused = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
  let consoleError: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    consoleError.mockRestore();
  });

  it("answers a read with empty data when the gateway is down", () => {
    const res = fakeRes();
    errorHandler()(refused, { method: "GET", url: "/internal/mcp/audit/logs?limit=20" }, res);
    expect(res.writeHead).toHaveBeenCalledWith(200, { "Content-Type": "application/json" });
    expect(res.end).toHaveBeenCalledWith(JSON.stringify({ data: [] }));
  });

  it.each(["/internal/mcp/audit/export?format=csv", "/mcp/audit/export", "/mcp/audit/export/"])(
    "gives a download (%s) the 502 error, not an empty file",
    (url) => {
      const res = fakeRes();
      errorHandler()(refused, { method: "GET", url }, res);
      expect(res.writeHead).toHaveBeenCalledWith(502, { "Content-Type": "application/json" });
      expect(res.end).toHaveBeenCalledWith(expect.stringContaining("AI Gateway proxy error"));
    },
  );

  it("cuts off a response that already started instead of ending it cleanly", () => {
    const res = fakeRes(true);
    const reset = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
    errorHandler()(reset, { method: "GET", url: "/internal/mcp/audit/export?format=json" }, res);
    expect(res.destroy).toHaveBeenCalledWith(reset);
    expect(res.writeHead).not.toHaveBeenCalled();
    expect(res.end).not.toHaveBeenCalled();
  });
});

describe("/api/ai-gateway download timeout", () => {
  it("serves the Agent Control export through a proxy with a 15-minute idle limit", () => {
    const router: any = aiGatewayRoutes();
    expect(proxyOptions.map((o) => o.timeout)).toEqual([30_000, 15 * 60 * 1000]);
    expect(proxyOptions.map((o) => o.proxyTimeout)).toEqual([30_000, 15 * 60 * 1000]);

    const exportLayer = router.stack.find(
      (layer: any) => layer.route?.path === "/mcp/audit/export",
    );
    expect(exportLayer?.route.methods).toEqual({ get: true });
    // The export route is registered before the catch-all proxy, so it wins.
    const catchAllIndex = router.stack.findIndex(
      (layer: any) => !layer.route && layer.name !== "query",
    );
    expect(router.stack.indexOf(exportLayer)).toBeLessThan(catchAllIndex);
  });
});
