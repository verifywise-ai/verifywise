import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CspCollector } from "../helpers/csp.helper";

/**
 * CSP evidence capture spec (issue #4686-a).
 *
 * Loads the main pages of the app with the CspCollector attached and writes
 * every captured violation to `test-results/csp-violations.json`.
 *
 * Enforced mode: Clients/nginx.conf now ships Content-Security-Policy (not
 * Report-Only), so any violation on the crawled pages fails this spec. The
 * artifact is still attached/uploaded for diagnostics.
 *
 * Tagged @canary so the scheduled canary workflow collects CSP evidence
 * from staging/prod on every run.
 */

const PAGES = ["/login", "/", "/overview", "/project-view"];

test.describe("@canary CSP evidence capture", () => {
  test("collect CSP violations across main pages @canary @csp", async ({ page }) => {
    const collector = new CspCollector();
    await collector.attach(page);
    await collector.installReportEndpoint(page);

    let enforcedPolicyHeader = "";
    let reportOnlyPolicyHeader = false;
    page.on("response", (response) => {
      if (response.request().isNavigationRequest()) {
        const headers = response.headers();
        if (headers["content-security-policy"])
          enforcedPolicyHeader = headers["content-security-policy"];
        if (headers["content-security-policy-report-only"]) reportOnlyPolicyHeader = true;
      }
    });

    // Capture violations on every page; some are behind auth, so unauthenticated
    // pages simply render the login redirect — still valid CSP surface.
    for (const path of PAGES) {
      await page.goto(path, { waitUntil: "domcontentloaded" }).catch(() => {
        // A page error (e.g. redirect loop on an unauthenticated route) must
        // not abort evidence collection for the remaining pages.
      });
      await page.waitForLoadState("load").catch(() => {});
      await collector.collect(page);
    }

    const artifact = {
      generatedAt: new Date().toISOString(),
      baseUrl: test.info().project.use.baseURL ?? process.env.E2E_BASE_URL ?? null,
      pages: PAGES,
      // PR E2E serves through Vite dev (no CSP headers); canary/nginx targets
      // serve the enforced production header.
      policyMode: enforcedPolicyHeader ? "enforce" : "unheadered-dev-server",
      violationCount: collector.violations.length,
      violatedDirectives: collector.violatedDirectives(),
      violations: collector.violations,
    };

    const outDir = join(process.cwd(), "test-results");
    mkdirSync(outDir, { recursive: true });
    const outFile = join(outDir, "csp-violations.json");
    writeFileSync(outFile, JSON.stringify(artifact, null, 2), "utf-8");

    await test.info().attach("csp-violations.json", {
      path: outFile,
      contentType: "application/json",
    });
    // nginx targets must be enforced (never Report-Only). Vite dev in PR E2E
    // intentionally has no CSP headers; test-nginx-proxy.sh and the nginx CSP
    // sweep assert the production header itself.
    expect(reportOnlyPolicyHeader, "CSP must not be Report-Only").toBe(false);
    if (enforcedPolicyHeader) {
      expect(enforcedPolicyHeader).toContain("script-src 'self';");
      expect(enforcedPolicyHeader).not.toContain("script-src 'self' 'unsafe-inline'");
      expect(collector.violations, JSON.stringify(collector.violations, null, 2)).toEqual([]);
    }
    test.info().annotations.push({
      type: "csp-artifact",
      description: `${artifact.violationCount} violation(s) written to ${outFile}`,
    });
  });
});
