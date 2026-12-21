import { expect } from "@playwright/test";
import { test } from "./fixtures/project.fixture";
import { analyzeCriticalAndSeriousViolations, summarizeViolations } from "./helpers/axe";

/**
 * Reporting journey: generate → download (issue #4617, item 7a).
 *
 * Flow:
 *   1. Seed a report run through the real backend API
 *      (POST /api/reporting/v2/generate-report, the same endpoint the
 *      GenerateReport modal calls — Clients/src/application/repository/reporting.repository.ts)
 *      and poll GET /api/reporting/runs/:id until the run completes.
 *   2. In the UI, open /reporting, find the run row, open its row-actions
 *      menu and download the file — asserting a real browser download event.
 *
 * The generation step is API-driven (like global.setup seeds baseline data):
 * the modal's multi-page wizard is already exercised by reporting.spec.ts;
 * this spec covers the generation → artifact → download chain end to end.
 */

const REPORT_POLL_INTERVAL_MS = 2_000;
const REPORT_POLL_TIMEOUT_MS = 90_000;

test.describe("Reporting journey: generate → download", () => {
  test("generated report run appears in the list and downloads as a file", async ({
    projectPage: page,
    projectName,
  }) => {
    // The default 60 s test timeout is shorter than the report poll alone; when
    // generation ran long, the test was killed mid-poll and the retry's setup
    // deleted the org under it (seen as "poll run failed: 401").
    test.setTimeout(REPORT_POLL_TIMEOUT_MS + 60_000);
    const projectsRes = await page.request.get("/api/projects");
    const projectsBody = await projectsRes.json();
    const projects = projectsBody?.data?.projects ?? projectsBody?.data ?? [];
    const project = projects.find(
      (p: { project_title: string }) => p.project_title === projectName,
    );
    if (!project) throw new Error(`Project "${projectName}" not found via API`);
    const projectId = project.id as number;
    const csrfToken = (await page.context().cookies()).find((c) => c.name === "csrfToken")?.value;

    // --- 1. Enqueue generation through the real v2 endpoint ---
    const reportName = `E2E Journey Report ${Date.now()}`;
    const generateRes = await page.request.post("/api/reporting/v2/generate-report", {
      headers: csrfToken ? { "x-csrf-token": csrfToken } : undefined,
      data: {
        projectId,
        reportName,
        reportType: ["all"],
        format: "pdf",
      },
    });
    const generateBody = await generateRes.json().catch(() => ({}));
    if (!generateRes.ok()) {
      throw new Error(
        `generate-report failed: ${generateRes.status()} ${JSON.stringify(generateBody)}`,
      );
    }
    const runId = generateBody?.data?.runId ?? generateBody?.runId;
    expect(runId).toBeGreaterThan(0);

    // --- 2. Poll the run until it reaches a terminal, downloadable state ---
    const deadline = Date.now() + REPORT_POLL_TIMEOUT_MS;
    let run: any;
    do {
      await page.waitForTimeout(REPORT_POLL_INTERVAL_MS);
      const pollRes = await page.request.get(`/api/reporting/runs/${runId}`);
      if (!pollRes.ok()) throw new Error(`poll run failed: ${pollRes.status()}`);
      run = (await pollRes.json()).data;
    } while (
      Date.now() < deadline &&
      run &&
      !["success", "failed", "partial_success"].includes(run.status)
    );

    // partial_success is still downloadable (per the ReportRunStatus docs).
    expect(
      run?.status,
      `report run ${runId} did not finish in time (last status: ${run?.status}, error: ${run?.error_message})`,
    ).toMatch(/success/);
    expect(run?.file_id ?? run?.fileId).toBeTruthy();

    // --- 3. Download the run's file from the /reporting UI ---
    await page.evaluate(() => {
      localStorage.setItem("reporting-tour", "true");
    });
    await page.goto("/reporting");
    await expect(page).toHaveURL(/\/reporting/);

    // The runs table shows the generated file name, where spaces become underscores
    const reportRow = page
      .getByRole("row", { name: new RegExp(reportName.replace(/ /g, "[ _]")) })
      .first();
    await expect(reportRow).toBeVisible({ timeout: 20_000 });

    const rowActions = reportRow.getByRole("button", { name: /actions/i });
    await rowActions.click();
    const downloadItem = page.getByRole("menuitem", { name: /download/i });
    await expect(downloadItem).toBeVisible({ timeout: 5_000 });

    const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
    await downloadItem.click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.pdf$|report/i);
  });

  test("page has no critical or serious accessibility violations", async ({
    projectPage: page,
  }) => {
    await page.evaluate(() => {
      localStorage.setItem("reporting-tour", "true");
    });
    await page.goto("/reporting");
    await page.waitForLoadState("domcontentloaded");

    const violations = await analyzeCriticalAndSeriousViolations(page, {
      reportName: "reporting-journey",
    });
    expect(summarizeViolations(violations)).toEqual([]);
  });
});
