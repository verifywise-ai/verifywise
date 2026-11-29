/**
 * @fileoverview Real Chromium: rendering a report requests nothing outside
 * the page. A local HTTP server stands in for any address the HTML could
 * reference; it must receive no request. Reported as skipped when Chromium
 * cannot be launched (the backend CI job installs none).
 */

import { spawnSync } from "child_process";
import * as http from "http";
import type { AddressInfo } from "net";
import { chromium, type Browser } from "playwright";
import { closeBrowser, generatePDF, renderReportHtml, screenshotChart } from "../pdfGenerator";
import type { ReportData } from "../../../domain.layer/interfaces/i.reportGeneration";

jest.setTimeout(60000);

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const LAUNCH_OPTIONS = {
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  ...(executablePath ? { executablePath } : {}),
};

/**
 * Jest picks describe or describe.skip while collecting, before any async
 * hook, so whether Chromium launches is checked here in a child process.
 */
function chromiumLaunches(): boolean {
  const script =
    `require(${JSON.stringify(require.resolve("playwright"))}).chromium` +
    `.launch(${JSON.stringify(LAUNCH_OPTIONS)})` +
    `.then((b) => b.close()).then(() => process.exit(0), () => process.exit(1));`;
  return spawnSync(process.execPath, ["-e", script], { timeout: 30000 }).status === 0;
}

const describeWithChromium = chromiumLaunches() ? describe : describe.skip;

describeWithChromium("report rendering in Chromium", () => {
  let server: http.Server;
  let requests: string[];
  let baseUrl: string;
  let controlBrowser: Browser;

  const reportData = (logo: string): ReportData => ({
    metadata: {
      projectId: 1,
      projectTitle: "Render test",
      projectOwner: "Owner",
      frameworkId: 1,
      frameworkName: "EU AI Act",
      projectFrameworkId: 1,
      generatedAt: new Date("2026-01-15T00:00:00Z"),
      generatedBy: "Tester",
      organizationId: 1,
      isOrganizational: false,
    },
    branding: {
      organizationName: "Test Org",
      organizationLogo: logo,
      primaryColor: "#14715B",
      secondaryColor: "#1C2130",
    },
    charts: {},
    renderedCharts: {},
    sections: {},
  });

  beforeAll(async () => {
    controlBrowser = await chromium.launch(LAUNCH_OPTIONS);
    requests = [];
    server = http.createServer((req, res) => {
      requests.push(req.url ?? "");
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await closeBrowser();
    await controlBrowser?.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    requests.length = 0;
  });

  it("the report HTML does reference a URL logo (control, no request filter)", async () => {
    const page = await controlBrowser.newPage();
    try {
      await page.setContent(renderReportHtml(reportData(`${baseUrl}/control-logo.png`)), {
        waitUntil: "networkidle",
      });
    } finally {
      await page.close();
    }
    expect(requests).toContain("/control-logo.png");
  });

  it("generatePDF makes no request for a URL logo", async () => {
    const result = await generatePDF(reportData(`${baseUrl}/report-logo.png`));
    expect(result.error).toBeUndefined();
    expect(result.success).toBe(true);
    expect(result.content.subarray(0, 5).toString()).toBe("%PDF-");
    expect(requests).toEqual([]);
  });

  it("screenshotChart makes no request for a referenced image or stylesheet", async () => {
    const html =
      `<html><head><link rel="stylesheet" href="${baseUrl}/style.css"></head>` +
      `<body><div id="chart" style="width:40px;height:40px">` +
      `<img src="${baseUrl}/chart.png"><img src="file:///etc/hosts"></div></body></html>`;
    const shot = await screenshotChart(html, "#chart");
    expect(shot).toBeInstanceOf(Buffer);
    expect(requests).toEqual([]);
  });
});
