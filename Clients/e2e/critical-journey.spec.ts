import { expect } from "@playwright/test";
import { test } from "./fixtures/project.fixture";
import { testIds } from "./test-ids";

test.describe("Critical end-to-end journey", () => {
  test("login as isolated admin → create project → add risk → open Tasks → verify Deadline Warning banner", async ({
    projectPage: page,
    projectName,
  }) => {
    const riskTitle = `E2E Critical Risk ${Date.now()}`;
    const taskTitle = `E2E Critical Task ${Date.now()}`;

    // --- Create the project risk via the cookie-authenticated API context ---
    const sessionRes = await page.request.get("/api/v1/auth/session");
    expect(sessionRes.ok()).toBeTruthy();
    const userId = (await sessionRes.json()).data.id as number;
    const csrfToken = (await page.context().cookies()).find((c) => c.name === "csrfToken")?.value;

    const projectsRes = await page.request.get("/api/projects");
    const projectsBody = await projectsRes.json();
    const projects = projectsBody?.data?.projects ?? projectsBody?.data ?? [];
    const project = projects.find(
      (p: { project_title: string }) => p.project_title === projectName,
    );
    if (!project) throw new Error(`Project "${projectName}" not found via API`);

    const riskRes = await page.request.post("/api/projectRisks", {
      headers: csrfToken ? { "x-csrf-token": csrfToken } : undefined,
      data: {
        risk_name: riskTitle,
        risk_owner: userId,
        risk_description: "E2E critical journey risk for deadline testing",
        ai_lifecycle_phase: "Problem definition & planning",
        risk_category: ["Strategic risk"],
        impact: "High potential impact on fairness and transparency",
        projects: [project.id as number],
      },
    });
    if (!riskRes.ok()) throw new Error(`Risk creation failed: ${riskRes.status()}`);
    expect(await riskRes.json()).toHaveProperty("data.id");

    // --- Open Tasks and create a task due soon ---
    await page.goto("/tasks");
    await expect(page).toHaveURL(/\/tasks/);

    await page.evaluate(() => {
      localStorage.setItem("tasks-tour", "true");
    });

    const addTaskBtn = page.getByRole("button", { name: /add new task/i });
    await expect(addTaskBtn).toBeVisible({ timeout: 15_000 });
    await addTaskBtn.click();

    await expect(page.getByRole("heading", { name: /create new task/i })).toBeVisible({
      timeout: 10_000,
    });

    // Title
    const titleInput = page.locator("#title");
    await expect(titleInput).toBeVisible({ timeout: 10_000 });
    await titleInput.fill(taskTitle);

    // Assignees
    const assigneeInput = page.locator("#assignees-input");
    await expect(assigneeInput).toBeVisible({ timeout: 10_000 });
    await assigneeInput.click();
    const assigneeOption = page.getByRole("option").first();
    await expect(assigneeOption).toBeVisible({ timeout: 5_000 });
    await assigneeOption.click();

    // Due date (3 days from today -> triggers the "due soon" banner)
    const today = new Date();
    const dueSoonDate = new Date(today);
    dueSoonDate.setDate(today.getDate() + 3);
    const dayOfMonth = dueSoonDate.getDate();

    const calendarIcon = page
      .locator(".mui-date-picker")
      .getByRole("button", { name: /choose date/i });
    await calendarIcon.click();

    const calendarPopup = page.locator(".MuiPickerPopper-root, .MuiPickersPopper-root").first();
    await expect(calendarPopup).toBeVisible({ timeout: 5_000 });

    // The grid opens on the current month. Three days from now falls into the
    // next month for any run near a month end, and clicking the day number
    // without advancing the grid selects that day in the *current* month — a
    // date in the past, which creates an overdue task and the wrong banner.
    if (dueSoonDate.getMonth() !== today.getMonth()) {
      await calendarPopup.getByRole("button", { name: /next month/i }).click();
    }

    const dayCell = calendarPopup
      .locator('[role="gridcell"]')
      .filter({ hasText: new RegExp(`^${dayOfMonth}$`) })
      .first();
    await expect(dayCell).toBeVisible({ timeout: 5_000 });
    await dayCell.click();

    // Confirm the picker really holds the intended date before relying on it.
    const expectedDate = [
      String(dueSoonDate.getMonth() + 1).padStart(2, "0"),
      String(dayOfMonth).padStart(2, "0"),
      dueSoonDate.getFullYear(),
    ].join("/");
    await expect(page.locator(".mui-date-picker input")).toHaveValue(expectedDate);

    // Submit the task
    const submitTaskBtn = page.getByRole("button", { name: /create task/i });
    await expect(submitTaskBtn).toBeVisible({ timeout: 10_000 });
    await submitTaskBtn.click();

    // Clear any stale deadline snooze and reload to force a fresh summary fetch.
    await page.evaluate(() => {
      Object.keys(localStorage)
        .filter((key) => key.includes("deadline_snooze"))
        .forEach((key) => localStorage.removeItem(key));
    });

    const deadlineResponse = page.waitForResponse(
      (resp) => resp.url().includes("/api/deadlines/summary") && resp.status() === 200,
      { timeout: 15_000 },
    );
    await page.reload();
    await deadlineResponse;

    const banner = page.locator(`[data-testid="${testIds.deadlineBanner.warningBanner}"]`);
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await expect(banner).toContainText(/due in the next \d+ days/i);
  });
});
