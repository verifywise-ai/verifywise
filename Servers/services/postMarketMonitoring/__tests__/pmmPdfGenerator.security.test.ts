/**
 * The PMM PDF is rendered by headless Chromium on the server. The
 * organization logo is a free-text URL, so rendering it would make the server
 * fetch any host an admin names (SSRF). Only an inline image data URI is
 * used, and the page aborts every request that is not data: or about:blank.
 */
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import { chromium } from "playwright";

jest.mock("../../../utils/fileUpload.utils", () => ({ uploadFile: jest.fn() }));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

import {
  blockExternalRequests,
  buildPMMReportData,
  closeBrowser,
  generatePMMPdfBuffer,
  isAllowedPdfRequest,
  safeLogoDataUri,
} from "../pmmPdfGenerator";

const PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const context = {
  use_case_title: "Credit scoring",
  use_case_status: "In progress",
  total_risks: 0,
  high_risks: 0,
  medium_risks: 0,
  low_risks: 0,
  total_models: 0,
  model_risks: 0,
  total_vendors: 0,
  vendor_risks: 0,
  captured_at: new Date("2026-11-28T00:00:00Z"),
};

const build = (logo: string | undefined) =>
  buildPMMReportData("Acme", logo, "Credit scoring", "12", 1, new Date(), "Ada", context, []);

describe("PMM report logo", () => {
  it.each([
    "https://example.com/logo.png",
    "http://169.254.169.254/latest/meta-data/",
    "http://localhost:3000/api/users",
    "//internal.host/logo.png",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    `${PNG_DATA_URI}" onerror="x`,
    "",
  ])("drops %s", (logo) => {
    expect(safeLogoDataUri(logo)).toBeUndefined();
    expect(build(logo).metadata.organization_logo).toBeUndefined();
  });

  it("keeps an inline image data URI", () => {
    expect(safeLogoDataUri(PNG_DATA_URI)).toBe(PNG_DATA_URI);
    expect(build(PNG_DATA_URI).metadata.organization_logo).toBe(PNG_DATA_URI);
  });

  it("drops a missing logo", () => {
    expect(safeLogoDataUri(null)).toBeUndefined();
    expect(build(undefined).metadata.organization_logo).toBeUndefined();
  });
});

describe("PMM PDF request blocking", () => {
  it("allows only data: and about:blank", () => {
    expect(isAllowedPdfRequest(PNG_DATA_URI)).toBe(true);
    expect(isAllowedPdfRequest("about:blank")).toBe(true);
    expect(isAllowedPdfRequest("http://169.254.169.254/")).toBe(false);
    expect(isAllowedPdfRequest("https://fonts.example.com/a.woff2")).toBe(false);
    expect(isAllowedPdfRequest("file:///etc/passwd")).toBe(false);
  });

  it("routes every page request through the check", async () => {
    let handler: ((route: any) => unknown) | undefined;
    const page = {
      route: jest.fn(async (_pattern: string, h: (route: any) => unknown) => {
        handler = h;
      }),
    };
    await blockExternalRequests(page as any);
    expect(page.route).toHaveBeenCalledWith("**/*", expect.any(Function));

    const route = (url: string) => ({
      request: () => ({ url: () => url }),
      continue: jest.fn(),
      abort: jest.fn(),
    });
    const external = route("http://10.0.0.5/admin");
    const inline = route(PNG_DATA_URI);
    await handler!(external);
    await handler!(inline);
    expect(external.abort).toHaveBeenCalled();
    expect(external.continue).not.toHaveBeenCalled();
    expect(inline.continue).toHaveBeenCalled();
  });
});

// Renders a real PDF when Chromium is installed (CI installs it for the
// report tests; locally: npx playwright install chromium-headless-shell).
const hasChromium = (() => {
  try {
    return fs.existsSync(chromium.executablePath());
  } catch {
    return false;
  }
})();

(hasChromium ? describe : describe.skip)("PMM PDF render makes no network request", () => {
  jest.setTimeout(60000);
  let server: http.Server;
  let hits: string[];
  let origin: string;

  beforeAll(async () => {
    hits = [];
    server = http.createServer((req, res) => {
      hits.push(req.url ?? "");
      res.end("x");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await closeBrowser();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("never fetches a URL logo, even when one reaches the template", async () => {
    // Bypass the builder's filter to prove the page-level block on its own.
    const data = build(undefined);
    data.metadata.organization_logo = `${origin}/logo.png`;
    const result = await generatePMMPdfBuffer(data);
    expect(result.success).toBe(true);
    expect(hits).toEqual([]);
  });

  it("renders a data URI logo", async () => {
    const result = await generatePMMPdfBuffer(build(PNG_DATA_URI));
    expect(result.success).toBe(true);
    expect(result.buffer!.length).toBeGreaterThan(1000);
    expect(hits).toEqual([]);
  });
});
