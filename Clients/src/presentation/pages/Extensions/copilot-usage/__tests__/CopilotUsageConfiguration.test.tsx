import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw/http";
import { server } from "../../../../../test/mocks/server";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { CopilotUsageOverview } from "../../../../../application/repository/copilotUsage.repository";
import type { ExtensionSyncStatus } from "../../../../../application/repository/extensionSync.repository";
import CopilotUsageConfiguration from "../CopilotUsageConfiguration";
import {
  ACTIVE,
  ADMIN_SESSION,
  fakeCopilotUsageApi,
  GROUP_A,
  GROUP_B,
  NOT_CONNECTED,
  overview,
  refusal,
  routesOf,
  TENANT_ID,
} from "./fakeApi";

vi.mock("../../../../../application/hooks/useFormattedDate", () => ({
  default: () => (date: string) => `on-${String(date).slice(0, 10)}`,
}));

const SIGN_IN_URL = "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?x=1";
const NOTICE = "We have told our employees that their Copilot prompts will be checked.";
const TEAMS = [
  { id: 1, group_id: GROUP_A, name: "Sales", position: 0 },
  { id: 2, group_id: GROUP_B, name: "Finance", position: 1 },
];

const original = window.location;
const assign = vi.fn();

let view: ReturnType<typeof renderWithProviders>;

function mount(state: Partial<CopilotUsageOverview> = {}, routes = {}) {
  const current = overview(state);
  const calls = fakeCopilotUsageApi({ "GET /settings": () => current, ...routes });
  view = renderWithProviders(<CopilotUsageConfiguration />, {
    route: "/extensions/copilot-usage/settings",
    preloadedAuth: { session: ADMIN_SESSION },
  });
  return calls;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const connection = () => screen.findByTestId("copilot-connection-status");
const writes = (calls: ReturnType<typeof mount>) =>
  calls.filter(({ route }) => !route.startsWith("GET"));

/** Waits until a house Select can be used: its options are loaded. */
const ready = (testId: string) =>
  waitFor(() =>
    expect(within(screen.getByTestId(testId)).getByRole("combobox")).not.toHaveAttribute(
      "aria-disabled",
      "true",
    ),
  );

/** Opens a house Select (labelled through its hidden input) and picks an option. */
async function choose(testId: string, option: RegExp) {
  await ready(testId);
  fireEvent.mouseDown(within(screen.getByTestId(testId)).getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

const NO_RUNS: ExtensionSyncStatus = {
  schedule: null,
  running: false,
  queued: false,
  latest_run: null,
  last_finished_run: null,
};
const serveSyncStatus = (changes: Partial<ExtensionSyncStatus> = {}) =>
  server.use(
    http.get("*/api/extensions/copilot-usage/runs/status", () =>
      HttpResponse.json({ message: "OK", data: { ...NO_RUNS, ...changes } }),
    ),
  );

beforeEach(() => {
  serveSyncStatus();
  assign.mockReset();
  sessionStorage.clear();
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    value: { ...original, assign },
  });
  server.use(
    http.get("*/api/v1/ai-apps", () =>
      HttpResponse.json({
        message: "OK",
        data: { ai_apps: [{ id: 7, name: "Microsoft 365 Copilot" }], total: 1 },
      }),
    ),
    http.get("*/api/llm-keys", () =>
      HttpResponse.json({ message: "OK", data: [{ id: 3, name: "OpenAI", model: "gpt-4o" }] }),
    ),
  );
});
afterEach(() => {
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    value: original,
  });
});

describe("the report", () => {
  it("is linked once Microsoft 365 is connected, and no prompt is read here", async () => {
    const calls = mount({ connection: ACTIVE, teams: TEAMS, prompt_preview: true });
    await connection();
    expect(button("Open Microsoft 365 Copilot")).toBeInTheDocument();
    expect(writes(calls)).toEqual([]);
    view.unmount();
    mount({ connection: NOT_CONNECTED, prompt_preview: true });
    await connection();
    expect(screen.queryByText("Open Microsoft 365 Copilot")).not.toBeInTheDocument();
  });
});

describe("the panel", () => {
  it("shows its sections in order, the checks below the settings", async () => {
    mount();
    await connection();
    expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
      "Connection",
      "Teams",
      "Settings",
      "Automatic checks",
      "Notifications",
    ]);
    expect(screen.getByTestId("extension-sync-panel-copilot-usage")).toBeInTheDocument();
    expect(screen.queryByText("Prompts are not checked yet.")).not.toBeInTheDocument();
  });

  it("offers to load again after a failure", async () => {
    let fail = true;
    mount(
      {},
      {
        "GET /settings": () =>
          fail ? HttpResponse.json({ message: "Not Found" }, { status: 404 }) : overview(),
      },
    );
    expect(
      await screen.findByText("Could not load the Copilot usage settings."),
    ).toBeInTheDocument();
    fail = false;
    fireEvent.click(button("Try again"));
    expect(await connection()).toBeInTheDocument();
  });
});

describe("connection", () => {
  it.each([
    [NOT_CONNECTED, /Microsoft 365 is not connected/],
    [{ ...NOT_CONNECTED, status_reason: "consent_declined" }, /permission was declined/],
    [
      { ...ACTIVE, status: "pending", status_reason: "consent_not_ready" },
      /permission is not active in Microsoft 365 yet/,
    ],
    [{ ...ACTIVE, status: "pending" }, /has not been checked yet/],
    [ACTIVE, /Microsoft 365 is connected/],
    [
      { ...ACTIVE, status: "needs_attention", status_reason: "consent_withdrawn" },
      /no longer allows/,
    ],
    [{ ...ACTIVE, status: "needs_attention", status_reason: "brand_new" }, /needs attention/],
    [{ ...ACTIVE, status: "brand_new" }, /status is not known/],
    [{ ...NOT_CONNECTED, status_reason: "brand_new" }, /Microsoft 365 is not connected/],
  ])("has a message for %j", async (state, message) => {
    mount({ connection: state as CopilotUsageOverview["connection"] });
    expect(await connection()).toHaveTextContent(message);
    expect(document.body).not.toHaveTextContent(/brand_new|consent_|needs_attention/);
  });

  it("shows the tenant, the administrator and the date of an active connection", async () => {
    mount({ connection: ACTIVE });
    await connection();
    expect(screen.getByText(TENANT_ID)).toBeInTheDocument();
    expect(screen.getByText("admin@contoso.example")).toBeInTheDocument();
    expect(screen.getByText("on-2026-12-10")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Microsoft's permission covers every user in your tenant. VerifyWise will read prompts only from the teams you choose below.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Connect/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check again" })).not.toBeInTheDocument();
  });

  it("needs the notice before Connect, stores it, then leaves for Microsoft", async () => {
    const calls = mount(
      {},
      {
        "POST /connection/notice": () => ({
          ...NOT_CONNECTED,
          notice_confirmed_at: "2026-12-12T09:00:00.000Z",
        }),
        "POST /connection/sign-in": () => ({ url: SIGN_IN_URL }),
      },
    );
    await connection();
    expect(button("Connect Microsoft 365")).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: NOTICE }));
    fireEvent.click(button("Connect Microsoft 365"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(SIGN_IN_URL));
    expect(routesOf(writes(calls))).toEqual([
      "POST /connection/notice",
      "POST /connection/sign-in",
    ]);
    expect(screen.getByText("Confirmed on on-2026-12-12.")).toBeInTheDocument();
    expect(Object.values({ ...sessionStorage })).toEqual(["sign_in"]);
  });

  it("does not leave for Microsoft once the page is closed", async () => {
    let send!: () => void;
    const released = new Promise<void>((resolve) => (send = resolve));
    let answered = false;
    const calls = mount(
      { connection: { ...NOT_CONNECTED, notice_confirmed_at: "2026-12-09T09:00:00.000Z" } },
      {
        "POST /connection/sign-in": async () => {
          await released;
          answered = true;
          return { url: SIGN_IN_URL };
        },
      },
    );
    await connection();
    fireEvent.click(button("Connect Microsoft 365"));
    await waitFor(() => expect(writes(calls)).toHaveLength(1));
    view.unmount();
    send();
    await waitFor(() => expect(answered).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it("does not ask for a notice that is confirmed", async () => {
    const calls = mount(
      { connection: { ...NOT_CONNECTED, notice_confirmed_at: "2026-12-09T09:00:00.000Z" } },
      { "POST /connection/sign-in": () => ({ url: "https://evil.example/" }) },
    );
    await connection();
    expect(screen.queryByRole("checkbox", { name: NOTICE })).not.toBeInTheDocument();
    fireEvent.click(button("Connect Microsoft 365"));
    expect(
      await screen.findByText(
        "The page was not opened because its address is not a Microsoft sign-in address.",
      ),
    ).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    expect(routesOf(writes(calls))).toEqual(["POST /connection/sign-in"]);
    expect(button("Connect Microsoft 365")).toBeEnabled();
  });

  it("checks a pending connection again", async () => {
    const calls = mount(
      { connection: { ...ACTIVE, status: "pending", status_reason: "consent_not_ready" } },
      { "POST /connection/check": () => ACTIVE },
    );
    await connection();
    fireEvent.click(button("Check again"));
    await waitFor(async () =>
      expect(await connection()).toHaveTextContent("Microsoft 365 is connected."),
    );
    expect(routesOf(writes(calls))).toEqual(["POST /connection/check"]);
  });

  it("says so when a check finds no change, and shows a failure of Microsoft", async () => {
    const pending = { ...ACTIVE, status: "pending" as const, status_reason: "consent_not_ready" };
    let answer: () => object = () => pending;
    mount({ connection: pending }, { "POST /connection/check": () => answer() });
    await connection();
    fireEvent.click(button("Check again"));
    expect(await screen.findByText("Checked. Nothing has changed.")).toBeInTheDocument();
    answer = () => refusal(502, "microsoft_error", "Microsoft did not complete the request");
    fireEvent.click(button("Check again"));
    expect(await screen.findByText("Microsoft did not complete the request")).toBeInTheDocument();
  });

  it("offers a check and a new sign-in after the consent was withdrawn", async () => {
    mount({
      connection: { ...ACTIVE, status: "needs_attention", status_reason: "consent_withdrawn" },
    });
    await connection();
    expect(button("Check again")).toBeEnabled();
    expect(button("Connect again")).toBeEnabled();
    expect(button("Disconnect")).toBeEnabled();
  });

  it("asks before it disconnects, then links to Microsoft's page", async () => {
    const calls = mount(
      { connection: ACTIVE, teams: TEAMS },
      {
        "DELETE /connection": () => ({
          ...NOT_CONNECTED,
          notice_confirmed_at: ACTIVE.notice_confirmed_at,
        }),
      },
    );
    await connection();
    fireEvent.click(button("Disconnect"));
    let dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(
      "This removes the connection, the teams and the records of checked and flagged prompts. Settings stay.",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(writes(calls)).toEqual([]);

    fireEvent.click(button("Disconnect"));
    dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    const link = await screen.findByRole("link", {
      name: /^How to remove the permission in Microsoft 365/,
    });
    expect(link).toHaveAttribute("href", expect.stringMatching(/^https:\/\/learn\.microsoft\.com/));
    expect(await connection()).toHaveTextContent("Microsoft 365 is not connected.");
    expect(await connection()).toHaveFocus();
    expect(screen.queryByText("Sales")).not.toBeInTheDocument();
  });

  it("keeps the dialog open with the reason when disconnecting is refused", async () => {
    mount(
      { connection: ACTIVE },
      {
        "DELETE /connection": () =>
          refusal(409, "sync_in_progress", "A sync is running. Try again when it has finished"),
      },
    );
    await connection();
    fireEvent.click(button("Disconnect"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    expect(
      await within(dialog).findByText("A sync is running. Try again when it has finished"),
    ).toBeInTheDocument();
  });
});

describe("teams", () => {
  const names = () =>
    within(screen.getByRole("list", { name: "Teams" }))
      .getAllByRole("listitem")
      .map((item) => item.textContent);
  const type = (id: string, value: string) =>
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  const add = (groupId: string, name: string) => {
    type("copilot-team-group-id", groupId);
    type("copilot-team-name", name);
    fireEvent.click(button("Add team"));
  };

  it("needs a connection", async () => {
    mount();
    expect(
      await screen.findByText("Connect Microsoft 365 to choose the teams."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add team" })).not.toBeInTheDocument();
  });

  it("shows the stored teams read-only while the connection needs attention", async () => {
    mount({ connection: { ...ACTIVE, status: "needs_attention" }, teams: TEAMS });
    await connection();
    expect(names()[0]).toContain("Sales");
    expect(screen.queryByRole("button", { name: "Remove Sales" })).not.toBeInTheDocument();
  });

  it("adds, reorders and removes, then saves the list in that order", async () => {
    const calls = mount(
      { connection: ACTIVE, teams: [TEAMS[0]] },
      {
        "PUT /teams": (body: Array<{ group_id: string; name: string }>) =>
          body.map((team, position) => ({ ...team, id: position + 1, position })),
      },
    );
    await connection();
    expect(button("Save teams")).toBeDisabled();

    add(` {${GROUP_B.toUpperCase()}} `, " Finance ");
    expect(names()).toHaveLength(2);
    expect(document.getElementById("copilot-team-group-id")).toHaveFocus();
    expect(document.getElementById("copilot-team-group-id")).toHaveValue("");

    expect(button("Move Sales up")).toBeDisabled();
    fireEvent.click(button("Move Finance up"));
    expect(names()[0]).toContain("Finance");
    expect(screen.getByText("Finance is now team 1 of 2.")).toBeInTheDocument();
    // "Up" is disabled at the top, so the focus goes to "down".
    expect(button("Move Finance down")).toHaveFocus();

    fireEvent.click(button("Save teams"));
    expect(await screen.findByText("Teams saved.")).toBeInTheDocument();
    expect(writes(calls)).toEqual([
      {
        route: "PUT /teams",
        body: [
          { group_id: GROUP_B, name: "Finance" },
          { group_id: GROUP_A, name: "Sales" },
        ],
      },
    ]);

    fireEvent.click(button("Remove Finance"));
    expect(button("Remove Sales")).toHaveFocus();
    fireEvent.click(button("Remove Sales"));
    expect(document.getElementById("copilot-team-group-id")).toHaveFocus();
    expect(screen.getByText("No teams yet. Nobody is covered.")).toBeInTheDocument();
  });

  it("refuses a wrong id, a double and a missing name before they reach the list", async () => {
    mount({ connection: ACTIVE, teams: [TEAMS[0]] });
    await connection();
    add("sales-team", "Finance");
    expect(
      screen.getByText("Enter the group's object id, a UUID from Microsoft Entra"),
    ).toBeInTheDocument();
    add(GROUP_A.toUpperCase(), "Finance");
    expect(screen.getByText("Each group can be added only once")).toBeInTheDocument();
    add(GROUP_B, "  ");
    expect(screen.getByText("Give each team a name of 1 to 120 characters")).toBeInTheDocument();
    expect(names()).toHaveLength(1);
  });

  it("keeps the list and shows the reason when a save is refused", async () => {
    mount(
      { connection: ACTIVE, teams: [TEAMS[0]] },
      { "PUT /teams": () => refusal(400, "duplicate_group", "Each group can be added only once") },
    );
    await connection();
    add(GROUP_B, "Finance");
    fireEvent.click(button("Save teams"));
    expect(await screen.findByText("Each group can be added only once")).toBeInTheDocument();
    expect(names()).toHaveLength(2);
    expect(button("Save teams")).toBeEnabled();
  });

  it("checks a team and shows its member count, or why it failed", async () => {
    const calls = mount(
      { connection: ACTIVE, teams: TEAMS },
      {
        "POST /teams/check": ({ group_id }: { group_id: string }) =>
          group_id === GROUP_A
            ? { members: 1 }
            : refusal(404, "group_not_found", "Microsoft 365 has no group with this id"),
      },
    );
    await connection();
    fireEvent.click(button("Check members of Sales"));
    expect(await screen.findByText("1 member")).toBeInTheDocument();
    fireEvent.click(button("Check members of Finance"));
    expect(await screen.findByText("Microsoft 365 has no group with this id")).toBeInTheDocument();
    expect(calls[calls.length - 1]).toEqual({
      route: "POST /teams/check",
      body: { group_id: GROUP_B },
    });
  });

  it("checks one team at a time, and says which one", async () => {
    let send!: () => void;
    const released = new Promise<void>((resolve) => (send = resolve));
    const calls = mount(
      { connection: ACTIVE, teams: TEAMS },
      {
        "POST /teams/check": async () => {
          await released;
          return { members: 3 };
        },
      },
    );
    await connection();
    const other = () => button("Check members of Finance");
    expect(other()).toBeEnabled();
    expect(other()).not.toHaveAccessibleDescription();

    fireEvent.click(button("Check members of Sales"));
    expect(button("Check members of Sales")).toBeDisabled();
    expect(other()).toBeDisabled();
    expect(other()).toHaveAccessibleDescription("Checking the members of Sales...");
    expect(screen.getByText("Checking the members of Sales...")).toHaveAttribute("role", "status");
    fireEvent.click(other());

    // The reason stays right when the list changes meanwhile.
    fireEvent.click(button("Remove Sales"));
    expect(other()).toHaveAccessibleDescription("Checking the members of Sales...");

    send();
    await waitFor(() => expect(other()).toBeEnabled());
    expect(other()).not.toHaveAccessibleDescription();
    expect(screen.queryByText("Checking the members of Sales...")).not.toBeInTheDocument();
    expect(routesOf(writes(calls))).toEqual(["POST /teams/check"]);
  });

  it("stops at 20 teams", async () => {
    const teams = Array.from({ length: 20 }, (_, i) => ({
      id: i + 1,
      group_id: GROUP_A.slice(0, -2) + String(i + 10),
      name: `Team ${i + 1}`,
      position: i,
    }));
    mount({ connection: ACTIVE, teams });
    await connection();
    expect(screen.getByText("You can cover up to 20 teams.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add team" })).not.toBeInTheDocument();
  });
});

describe("settings", () => {
  const set = (id: string, value: string) =>
    fireEvent.change(document.getElementById(id)!, { target: { value } });

  it("saves only what changed, without a connection", async () => {
    const calls = mount(
      {},
      {
        "PUT /settings": () => ({
          ai_app: { id: 7, name: "Microsoft 365 Copilot" },
          llm_key: { id: 3, provider: "OpenAI", model: "gpt-4o" },
          daily_limit: 5000,
          retention_days: 60,
          show_employee_names: false,
          earlier_days: 0,
        }),
      },
    );
    await connection();
    expect(button("Save settings")).toBeDisabled();
    expect(
      screen.getByText(
        "Findings show who was involved. Check whether you need to agree this with a works council first.",
      ),
    ).toBeInTheDocument();

    await waitFor(() => expect(screen.queryAllByText("Not selected")).toHaveLength(2));
    expect(screen.queryByText(/Prompt text will be sent/)).not.toBeInTheDocument();
    await choose("select-copilot-ai-app", /Microsoft 365 Copilot/);
    await choose("select-copilot-llm-key", /OpenAI \(gpt-4o\)/);
    expect(screen.getByText("Prompt text will be sent to OpenAI.")).toBeInTheDocument();
    set("copilot-retention-days", "60");
    fireEvent.click(screen.getByRole("switch", { name: "Show employee names" }));
    fireEvent.click(button("Save settings"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete records" }));
    expect(await screen.findByText("Settings saved.")).toBeInTheDocument();
    expect(writes(calls)).toEqual([
      {
        route: "PUT /settings",
        body: { ai_app_id: 7, llm_key_id: 3, retention_days: 60, show_employee_names: false },
      },
    ]);
  });

  const WARNING =
    "Flagged prompts older than 30 days will be deleted permanently at the next daily cleanup. Findings keep their numbers. Deleted records cannot be restored.";

  it("asks before it shortens the retention, and saves nothing on Cancel", async () => {
    const calls = mount(
      {},
      { "PUT /settings": () => ({ ...overview().settings, retention_days: 30 }) },
    );
    await connection();
    set("copilot-retention-days", "30");
    fireEvent.click(button("Save settings"));
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByText(WARNING)).not.toBeInTheDocument());
    expect(writes(calls)).toEqual([]);
    expect(document.getElementById("copilot-retention-days")).toHaveValue(30);

    fireEvent.click(button("Save settings"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete records" }));
    expect(await screen.findByText("Settings saved.")).toBeInTheDocument();
    expect(writes(calls)).toEqual([{ route: "PUT /settings", body: { retention_days: 30 } }]);
  });

  it.each([
    [null, "the provider of your LLM key"],
    [{ id: 3, provider: "OpenAI", model: "gpt-4o" }, "OpenAI"],
  ])("asks before it has earlier prompts checked, with the key %j", async (key, provider) => {
    const settings = { ...overview().settings, llm_key: key };
    const calls = mount(
      { settings },
      { "PUT /settings": () => ({ ...settings, earlier_days: 30 }) },
    );
    await connection();
    expect(
      screen.getByText("Prompts sent before checking began for a person are not checked."),
    ).toBeInTheDocument();
    await choose("select-copilot-earlier-days", /Last 30 days/);
    for (const note of [
      "Starts 24 hours after a person's first check. Earlier prompts use at most half of the daily limit, less what new prompts used that day. If new prompts use half every day, raise the limit.",
      "Earlier prompts count toward the daily limit. Once it is reached, new prompts wait until the next day, so a busy day can need a higher limit.",
      "People who left a team and came back can be left out. For people added after Copilot usage was turned on or connected again, prompts from before that are left out.",
    ]) {
      expect(screen.getByText(note)).toBeInTheDocument();
    }
    fireEvent.click(button("Save settings"));
    const sent = `Prompts that the people in your chosen teams sent in the 30 days before checking began will be sent to ${provider}. This also goes for people who join these teams later.`;
    expect(await screen.findByText(sent)).toBeInTheDocument();
    expect(
      screen.getByText(
        "Continue only if you have told your employees that earlier prompts are checked too.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(button("Cancel"));
    await waitFor(() => expect(screen.queryByText(sent)).not.toBeInTheDocument());
    expect(writes(calls)).toEqual([]);

    fireEvent.click(button("Save settings"));
    fireEvent.click(
      await screen.findByRole("button", { name: "We told them, check earlier prompts" }),
    );
    expect(await screen.findByText("Settings saved.")).toBeInTheDocument();
    expect(writes(calls)).toEqual([
      { route: "PUT /settings", body: { earlier_days: 30, confirm_earlier_prompts: true } },
    ]);
  });

  it("asks twice when the retention gets shorter too, and not at all for None", async () => {
    const settings = { ...overview().settings, earlier_days: 7 as const };
    const calls = mount(
      { settings },
      {
        "PUT /settings": (body: object) => ({
          ...settings,
          ...body,
          confirm_earlier_prompts: undefined,
        }),
      },
    );
    await connection();
    await choose("select-copilot-earlier-days", /Last 30 days/);
    set("copilot-retention-days", "30");
    fireEvent.click(button("Save settings"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete records" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "We told them, check earlier prompts" }),
    );
    expect(await screen.findByText("Settings saved.")).toBeInTheDocument();

    await choose("select-copilot-earlier-days", /None/);
    fireEvent.click(button("Save settings"));
    await waitFor(() => expect(writes(calls)).toHaveLength(2));
    expect(writes(calls).map(({ body }) => body)).toEqual([
      { retention_days: 30, earlier_days: 30, confirm_earlier_prompts: true },
      { earlier_days: 0 },
    ]);
  });

  it("does not ask for a longer retention", async () => {
    const calls = mount(
      {},
      { "PUT /settings": () => ({ ...overview().settings, retention_days: 120 }) },
    );
    await connection();
    set("copilot-retention-days", "120");
    fireEvent.click(button("Save settings"));
    expect(await screen.findByText("Settings saved.")).toBeInTheDocument();
    expect(writes(calls)).toHaveLength(1);
  });

  it("checks the ranges and keeps what was typed after a refusal", async () => {
    const calls = mount(
      {},
      {
        "PUT /settings": () =>
          refusal(400, "invalid_daily_limit", "The daily limit must be a whole number"),
      },
    );
    await connection();
    for (const value of ["99", "50001", "100.5", ""]) {
      set("copilot-daily-limit", value);
      fireEvent.click(button("Save settings"));
      expect(screen.getByText("Enter a whole number from 100 to 50,000")).toBeInTheDocument();
    }
    set("copilot-daily-limit", "700");
    set("copilot-retention-days", "29");
    fireEvent.click(button("Save settings"));
    expect(screen.getByText("Enter a whole number from 30 to 365")).toBeInTheDocument();
    expect(writes(calls)).toEqual([]);

    set("copilot-retention-days", "90");
    fireEvent.click(button("Save settings"));
    expect(await screen.findByText("The daily limit must be a whole number")).toBeInTheDocument();
    expect(document.getElementById("copilot-daily-limit")).toHaveValue(700);
  });

  it("can clear the app, and shows a stored choice that is not in the list", async () => {
    const calls = mount(
      { settings: { ...overview().settings, ai_app: { id: 99, name: "Older app" } } },
      { "PUT /settings": () => overview().settings },
    );
    await connection();
    expect(screen.getByText("Older app")).toBeInTheDocument();
    await choose("select-copilot-ai-app", /Not selected/);
    fireEvent.click(button("Save settings"));
    await screen.findByText("Settings saved.");
    expect(writes(calls)[0].body).toEqual({ ai_app_id: null });
  });
});

describe("notifications", () => {
  const admins = [
    { id: 1, name: "Ada", surname: "Byron", email: "ada@contoso.example" },
    { id: 2, name: "Bo", surname: "Lind", email: "bo@contoso.example" },
  ];
  const { settings } = overview();
  const saved = (changes: Partial<typeof settings>) => ({
    "PUT /settings": () => ({ ...settings, ...changes }),
  });

  it("go to all Admins until people are chosen; then somebody can be taken off", async () => {
    const calls = mount({ admins }, saved({ notify_user_ids: [2] }));
    await connection();
    expect(screen.getByTestId("select-copilot-notify-mode")).toHaveTextContent("All Admins");
    expect(screen.queryByRole("button", { name: /^Remove/ })).not.toBeInTheDocument();
    expect(button("Save notifications")).toBeDisabled();

    await choose("select-copilot-notify-mode", /Only the Admins you choose/);
    fireEvent.click(button("Remove Ada Byron"));
    expect(button("Remove Bo Lind")).toHaveFocus();
    fireEvent.click(button("Save notifications"));
    expect(await screen.findByText("Notifications saved.")).toBeInTheDocument();
    expect(writes(calls)).toEqual([
      { route: "PUT /settings", body: { notify_user_ids: [2], notify_owner: true } },
    ]);
    expect(button("Save notifications")).toBeDisabled();
  });

  it("can have an Admin added and the owners left out", async () => {
    // 9 is no longer an Admin: not shown, and gone with the next save.
    const calls = mount(
      { admins, settings: { ...settings, notify_user_ids: [2, 9] } },
      saved({ notify_user_ids: [2, 1], notify_owner: false }),
    );
    await connection();
    expect(button("Save notifications")).toBeDisabled();
    await choose("select-copilot-notify-add", /Ada Byron/);
    fireEvent.click(
      screen.getByRole("switch", { name: "Also notify the owner of the sensitive use" }),
    );
    fireEvent.click(button("Save notifications"));
    expect(await screen.findByText("Notifications saved.")).toBeInTheDocument();
    expect(writes(calls)[0].body).toEqual({ notify_user_ids: [2, 1], notify_owner: false });
  });

  it("say when nobody is chosen, and keep the change after a refusal", async () => {
    const calls = mount(
      { admins, settings: { ...settings, notify_user_ids: [2] } },
      { "PUT /settings": () => refusal(400, "invalid_notify_users", "Choose from the Admins") },
    );
    await connection();
    fireEvent.click(button("Remove Bo Lind"));
    expect(screen.getByText("Nobody is chosen.")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("select-copilot-notify-add")).getByRole("combobox"),
    ).toHaveFocus();
    fireEvent.click(button("Save notifications"));
    expect(await screen.findByText("Choose from the Admins")).toBeInTheDocument();
    expect(writes(calls)[0].body).toEqual({ notify_user_ids: [], notify_owner: true });
    expect(screen.getByText("Nobody is chosen.")).toBeInTheDocument();
  });

  it("can be saved after somebody in the unsaved list stopped being an Admin", async () => {
    const cy = { id: 3, name: "Cy", surname: "Ray", email: "cy@contoso.example" };
    const base = overview();
    let current = [...admins, cy];
    const calls = mount(
      {},
      {
        "GET /settings": () => ({ ...base, admins: current }),
        "PUT /settings": (body: { notify_user_ids: number[] }) => {
          if (body.notify_user_ids.includes(3)) {
            current = admins;
            return refusal(400, "invalid_notify_users", "Choose from the Admins");
          }
          return { ...settings, notify_user_ids: [2] };
        },
      },
    );
    await connection();
    await choose("select-copilot-notify-mode", /Only the Admins you choose/);
    fireEvent.click(button("Remove Ada Byron"));
    fireEvent.click(button("Save notifications"));
    expect(await screen.findByText("Choose from the Admins")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Remove Cy Ray" })).not.toBeInTheDocument(),
    );
    fireEvent.click(button("Save notifications"));
    expect(await screen.findByText("Notifications saved.")).toBeInTheDocument();
    expect(writes(calls).map(({ body }) => body)).toEqual([
      { notify_user_ids: [2, 3], notify_owner: true },
      { notify_user_ids: [2], notify_owner: true },
    ]);
  });

  it("go to all Admins again", async () => {
    const calls = mount(
      { admins, settings: { ...settings, notify_user_ids: [2] } },
      saved({ notify_user_ids: null }),
    );
    await connection();
    await choose("select-copilot-notify-mode", /All Admins/);
    fireEvent.click(button("Save notifications"));
    expect(await screen.findByText("Notifications saved.")).toBeInTheDocument();
    expect(writes(calls)[0].body).toEqual({ notify_user_ids: null, notify_owner: true });
  });
});

describe("automatic checks", () => {
  const refuse = (message: string, code: string) =>
    server.use(
      http.post("*/api/extensions/copilot-usage/runs", () =>
        HttpResponse.json({ message: "Bad Request", data: { message, code } }, { status: 400 }),
      ),
    );

  it("says that prompts go to the language model", async () => {
    mount();
    await connection();
    expect(
      screen.getByText(/sends them to the provider of your LLM key to check them/),
    ).toBeInTheDocument();
  });

  it("shows what is missing first, and never an unknown text of the server", async () => {
    refuse("Raw server text", "key_missing");
    mount();
    await connection();
    fireEvent.click(button("Sync now"));
    expect(await screen.findByText("Choose an LLM key first")).toBeInTheDocument();
    refuse("Some internal text", "new_step");
    fireEvent.click(button("Sync now"));
    expect(await screen.findByText("The sync did not start. Try again.")).toBeInTheDocument();
    expect(screen.queryByText("Some internal text")).not.toBeInTheDocument();
  });

  it("shows why a schedule was refused", async () => {
    server.use(
      http.patch("*/api/extensions/copilot-usage/schedule", () =>
        HttpResponse.json(
          { message: "Bad Request", data: { message: "Raw server text", code: "team_missing" } },
          { status: 400 },
        ),
      ),
    );
    mount();
    await connection();
    const toggle = screen.getByRole("switch", { name: "Enable automatic sync" });
    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);
    expect(await screen.findByText("Add a team first")).toBeInTheDocument();
    expect(toggle).not.toBeChecked();
  });

  it("says why the last run ended early", async () => {
    serveSyncStatus({
      last_finished_run: {
        id: 1,
        kind: "scheduled",
        status: "completed",
        code: "daily_limit",
        counts: {},
        message: "Raw server text",
        started_at: "2026-12-12T09:00:00Z",
        completed_at: "2026-12-12T09:10:00Z",
        is_live: false,
      },
    });
    mount();
    expect(
      await screen.findByText(
        "The daily limit was reached. The remaining prompts wait for the next day.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Raw server text/)).not.toBeInTheDocument();
  });
});
