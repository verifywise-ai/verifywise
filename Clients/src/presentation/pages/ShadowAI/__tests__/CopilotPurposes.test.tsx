import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw/http";
import { server } from "../../../../test/mocks/server";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import type {
  CopilotUsageApproval,
  CopilotUsagePurpose,
  CopilotUsagePurposes,
} from "../../../../application/repository/copilotUsage.repository";
import {
  ADMIN_TOKEN,
  fakeCopilotUsageApi,
  GROUP_A,
  GROUP_B,
  refusal,
} from "../../Extensions/copilot-usage/__tests__/fakeApi";
import { CopilotPurposes } from "../CopilotPurposes";

const ADA = { id: 1, name: "Ada", surname: "Byron" };
const BO = { id: 2, name: "Bo", surname: "Lind" };

const purpose = (changes: Partial<CopilotUsagePurpose> = {}): CopilotUsagePurpose => ({
  id: 1,
  name: "Ranking applicants",
  description: "Scoring people who applied",
  examples: ["Rank these applicants"],
  rule: "needs_approval",
  enabled: false,
  owner: ADA,
  owner_needed: false,
  policy: null,
  ...changes,
});
const approval = (changes: Partial<CopilotUsageApproval> = {}): CopilotUsageApproval => ({
  id: 11,
  purpose_id: 1,
  use_case: { id: 5, uc_id: "UC-5", title: "Hiring help" },
  group_ids: null,
  starts_on: "2026-01-01",
  ends_on: null,
  state: "active",
  ...changes,
});
const overview = (changes: Partial<CopilotUsagePurposes> = {}): CopilotUsagePurposes => ({
  purposes: [purpose()],
  approvals: [],
  teams: [
    { id: 1, group_id: GROUP_A, name: "Finance", position: 0 },
    { id: 2, group_id: GROUP_B, name: "Legal", position: 1 },
  ],
  ai_app: { id: 7, name: "Microsoft 365 Copilot" },
  owners: [ADA, BO],
  ...changes,
});

const EMPTY =
  "No sensitive uses yet. Add the uses of Copilot that are not allowed or need approval.";

const project = (id: number, title: string, changes = {}) => ({
  id,
  uc_id: `UC-${id}`,
  project_title: title,
  ...changes,
});

function mount(state: Partial<CopilotUsagePurposes> = {}, routes = {}, canOpenSettings = true) {
  const current = overview(state);
  const calls = fakeCopilotUsageApi({ "GET /purposes": () => current, ...routes });
  renderWithProviders(<CopilotPurposes canOpenSettings={canOpenSettings} />, {
    route: "/shadow-ai/copilot?tab=purposes",
    preloadedAuth: { authToken: ADMIN_TOKEN },
  });
  return { current, writes: () => calls.filter(({ route }) => !route.startsWith("GET")) };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const dialog = () => within(screen.getByRole("dialog"));
const type = (label: RegExp, value: string) =>
  fireEvent.change(dialog().getByLabelText(label), { target: { value } });
async function choose(testId: string, option: string) {
  fireEvent.mouseDown(within(screen.getByTestId(testId)).getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}
const openApprovals = async () =>
  fireEvent.click(await screen.findByRole("button", { name: "Approvals for Ranking applicants" }));
async function chooseUseCase(name: string) {
  const input = within(dialog().getByRole("group", { name: "Use case" })).getByRole("combobox");
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.mouseDown(input);
  fireEvent.click(await screen.findByRole("option", { name }));
}

beforeEach(() => {
  server.use(
    http.get("*/api/extensions", () => HttpResponse.json({ message: "OK", data: [] })),
    http.get("*/api/policies", () =>
      HttpResponse.json({ message: "OK", data: [{ id: 3, title: "Hiring policy" }] }),
    ),
    http.get("*/api/projects", () =>
      HttpResponse.json({
        message: "OK",
        data: [
          project(5, "Hiring help"),
          project(6, "Contract help"),
          project(7, "Waiting", { has_pending_approval: true, approval_status: "pending" }),
          project(8, "Refused", { approval_status: "rejected" }),
          project(9, "Whole organization", { is_organizational: true }),
        ],
      }),
    ),
  );
});

describe("the list", () => {
  it("offers common examples and an own use when there are none", async () => {
    const { current, writes } = mount(
      { purposes: [] },
      {
        "POST /purposes/starter": () => {
          current.purposes = [purpose({ owner: null, owner_needed: true })];
          return current.purposes;
        },
      },
    );
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(button("Add sensitive use")).toBeInTheDocument();
    press("Add common examples");
    expect(await screen.findByText("Ranking applicants")).toBeInTheDocument();
    expect(writes().map(({ route }) => route)).toEqual(["POST /purposes/starter"]);
  });

  it("says so when every common example was added before", async () => {
    mount({}, { "POST /purposes/starter": () => [] });
    await screen.findByText("Ranking applicants");
    press("Add common examples");
    expect(
      await screen.findByText("All common examples have been added already."),
    ).toBeInTheDocument();
  });

  it("shows the rule, the owner, the active approvals and the switch", async () => {
    mount({
      purposes: [
        purpose({ enabled: true }),
        purpose({ id: 2, name: "Medical advice", rule: "prohibited", owner_needed: true }),
      ],
      approvals: [
        approval(),
        approval({ id: 12, state: "upcoming" }),
        approval({ id: 13, purpose_id: 2, state: "no_effect" }),
      ],
    });
    await screen.findByText("Medical advice");
    const [, first, second] = screen.getAllByRole("row");
    expect(first).toHaveTextContent(/Ranking applicants.*Needs approval.*Ada Byron.*1/);
    expect(within(first).getByRole("switch")).toBeChecked();
    expect(second).toHaveTextContent(/Medical advice.*Not allowed.*No owner.*None/);
    expect(second).not.toHaveTextContent("Ada");
    expect(within(second).getByRole("switch")).not.toBeChecked();
    expect(
      screen.getByText(
        "Choose which uses of Copilot need approval or are not allowed. When a prompt clearly matches one and its team has no approval, VerifyWise opens a finding.",
      ),
    ).toBeInTheDocument();
  });

  it("offers another try when the list cannot be read", async () => {
    let failing = true;
    mount({}, { "GET /purposes": () => (failing ? refusal(403, "x", "No access") : overview()) });
    expect(await screen.findByText("Could not load the sensitive uses.")).toBeInTheDocument();
    failing = false;
    press("Try again");
    expect(await screen.findByText("Ranking applicants")).toBeInTheDocument();
  });

  it("switches a purpose on and off, each with its exact body", async () => {
    const { current, writes } = mount(
      {},
      {
        "PUT /purposes/1": (body: object) => {
          current.purposes = [{ ...current.purposes[0], ...body }];
          return current.purposes[0];
        },
      },
    );
    const toggle = () => screen.getByRole("switch", { name: "Check prompts: Ranking applicants" });
    await screen.findByText("Ranking applicants");
    fireEvent.click(toggle());
    await waitFor(() => expect(toggle()).toBeChecked());
    fireEvent.click(toggle());
    await waitFor(() => expect(toggle()).not.toBeChecked());
    expect(writes()).toEqual([
      { route: "PUT /purposes/1", body: { enabled: true } },
      { route: "PUT /purposes/1", body: { enabled: false } },
    ]);
  });

  it("shows a refusal, and the switch stays on", async () => {
    const { writes } = mount(
      { purposes: [purpose({ enabled: true })] },
      {
        "PUT /purposes/1": () =>
          refusal(404, "purpose_not_found", "This sensitive use does not exist"),
      },
    );
    const toggle = await screen.findByRole("switch", { name: "Check prompts: Ranking applicants" });
    fireEvent.click(toggle);
    expect(await screen.findByText("This sensitive use does not exist")).toBeInTheDocument();
    expect(writes()).toEqual([{ route: "PUT /purposes/1", body: { enabled: false } }]);
    expect(toggle).toBeChecked();
  });

  it("saves the form that the switch opened with the owner and enabled", async () => {
    const { writes } = mount(
      { purposes: [purpose({ owner: null, owner_needed: true })] },
      { "PUT /purposes/1": (body: object) => ({ ...purpose(), ...body }) },
    );
    fireEvent.click(
      await screen.findByRole("switch", { name: "Check prompts: Ranking applicants" }),
    );
    await choose("select-copilot-purpose-owner", "Bo Lind");
    fireEvent.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(writes()).toEqual([{ route: "PUT /purposes/1", body: { owner_id: 2, enabled: true } }]);
  });

  it.each([
    ["owner", { owner: null, owner_needed: true }],
    ["description", { description: "" }],
  ])("opens the form at the missing %s when switched on", async (field, missing) => {
    const { writes } = mount({ purposes: [purpose(missing)] });
    fireEvent.click(
      await screen.findByRole("switch", { name: "Check prompts: Ranking applicants" }),
    );
    const wanted =
      field === "owner"
        ? within(await screen.findByTestId("select-copilot-purpose-owner")).getByRole("combobox")
        : await screen.findByLabelText(/^Description/);
    await waitFor(() => expect(wanted).toHaveFocus());
    expect(dialog().getByRole("switch")).toBeChecked();
    expect(writes()).toEqual([]);
  });
});

describe("the hint on the switch", () => {
  const HINT = "Choose an owner to switch this on";
  const toggle = () => screen.findByRole("switch", { name: "Check prompts: Ranking applicants" });

  const afterTooltipDelay = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));

  it.each([
    ["nobody is chosen", { owner: null, owner_needed: true }],
    ["the owner may no longer be one", { owner_needed: true }],
  ])("shows on hover and on keyboard focus, and is read out, when %s", async (_case, changes) => {
    mount({ purposes: [purpose(changes)] });
    expect(await toggle()).toHaveAccessibleDescription(HINT);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.mouseOver(await toggle());
    expect(await screen.findByRole("tooltip")).toHaveTextContent(HINT);
    fireEvent.mouseLeave(screen.getByTestId("hint-copilot-purpose-1"));
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    while (document.activeElement !== (await toggle())) await userEvent.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(HINT);
  });

  it.each([
    ["there is an owner", {}],
    ["it is on already", { enabled: true, owner_needed: true }],
    ["only the description is missing", { description: "" }],
  ])("is absent when %s", async (_case, changes) => {
    mount({ purposes: [purpose(changes)] });
    expect(await toggle()).not.toHaveAccessibleDescription();
    fireEvent.mouseOver(await toggle());
    await afterTooltipDelay();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("does not open under a resting pointer when the owner changes", async () => {
    const needsOwner = () => purpose({ owner: null, owner_needed: true });
    const { current } = mount({}, { "POST /purposes/starter": () => [] });
    /** Reads the list again, as every write does, without moving the pointer. */
    const reload = async (next: CopilotUsagePurpose, described: boolean) => {
      current.purposes = [next];
      press("Add common examples");
      await waitFor(async () =>
        described
          ? expect(await toggle()).toHaveAccessibleDescription(HINT)
          : expect(await toggle()).not.toHaveAccessibleDescription(),
      );
      await afterTooltipDelay();
    };
    const hint = () => screen.queryByRole("tooltip");
    fireEvent.mouseOver(await toggle());
    await afterTooltipDelay();
    await reload(needsOwner(), true);
    expect(hint()).not.toBeInTheDocument();

    fireEvent.mouseLeave(screen.getByTestId("hint-copilot-purpose-1"));
    fireEvent.mouseOver(await toggle());
    expect(await screen.findByRole("tooltip")).toHaveTextContent(HINT);
    await reload(purpose(), false);
    expect(hint()).not.toBeInTheDocument();
    await reload(needsOwner(), true);
    expect(hint()).not.toBeInTheDocument();
  });

  it("closes when the switch opens the form, which returns the focus to the same switch", async () => {
    const { current } = mount(
      { purposes: [purpose({ owner: null, owner_needed: true })] },
      {
        "PUT /purposes/1": () => {
          current.purposes = [purpose({ enabled: true })];
          return current.purposes[0];
        },
      },
    );
    const before = await toggle();
    act(() => before.focus());
    fireEvent.click(before);
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
    await choose("select-copilot-purpose-owner", "Bo Lind");
    fireEvent.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await toggle()).toBe(before);
    expect(before).toHaveFocus();
    expect(before).not.toHaveAccessibleDescription();
  });
});

it("never says purpose or prohibited, in the list, the panel or a dialog", async () => {
  const words = () =>
    [
      document.body.textContent,
      ...[...document.body.querySelectorAll("*")].flatMap((element) =>
        ["aria-label", "placeholder", "title", "alt"].map((name) => element.getAttribute(name)),
      ),
    ].join("\n");
  const closeDialog = async () => {
    fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  };
  mount({
    purposes: [purpose({ rule: "prohibited", owner_needed: true })],
    approvals: [approval()],
  });
  await openApprovals();
  expect(words()).toContain("Sensitive use");
  expect(words()).not.toMatch(/purpose|prohibited/i);
  for (const [open, title] of [
    ["Add sensitive use", "Add sensitive use"],
    ["Edit Ranking applicants", "Edit sensitive use"],
    ["Delete Ranking applicants", "Delete sensitive use?"],
    ["Edit the approval of UC-5 - Hiring help", "Edit approval"],
  ]) {
    press(open);
    expect(dialog().getByText(title)).toBeInTheDocument();
    expect(words()).not.toMatch(/purpose|prohibited/i);
    await closeDialog();
  }
});

describe("after a deletion", () => {
  const second = () => purpose({ id: 2, name: "Medical advice" });

  it("moves the focus to the next purpose, then to the previous one", async () => {
    const { current } = mount(
      { purposes: [purpose(), second()] },
      {
        "DELETE /purposes/1": () => {
          current.purposes = [second()];
          return purpose();
        },
        "DELETE /purposes/2": () => {
          current.purposes = [];
          return second();
        },
      },
    );
    await screen.findByText("Ranking applicants");
    press("Delete Ranking applicants");
    fireEvent.click(dialog().getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Ranking applicants")).not.toBeInTheDocument());
    await waitFor(() => expect(button("Approvals for Medical advice")).toHaveFocus());
    press("Delete Medical advice");
    fireEvent.click(dialog().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    await waitFor(() => expect(button("Add sensitive use")).toHaveFocus());
  });

  it("moves the focus from a deleted approval to the button of its purpose", async () => {
    const { current } = mount(
      { approvals: [approval()] },
      {
        "DELETE /approvals/11": () => {
          current.approvals = [];
          return { id: 11 };
        },
      },
    );
    await openApprovals();
    press("Delete the approval of UC-5 - Hiring help");
    fireEvent.click(dialog().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("No approvals yet.")).toBeInTheDocument();
    await waitFor(() => expect(button("Approvals for Ranking applicants")).toHaveFocus());
  });
});

describe("the form of a sensitive use", () => {
  it("adds a purpose with everything entered", async () => {
    const { writes } = mount(
      { purposes: [] },
      { "POST /purposes": (body: object) => ({ ...purpose(), ...body, id: 9 }) },
    );
    await screen.findByText(EMPTY);
    press("Add sensitive use");
    expect(dialog().getByRole("button", { name: "Save" })).toBeDisabled();
    type(/^Name/, " Legal advice ");
    type(/^Description/, "About one person");
    type(/^Example prompts/, "One\n\n Two \n");
    await choose("select-copilot-purpose-rule", "Not allowed");
    await choose("select-copilot-purpose-owner", "Bo Lind");
    await choose("select-copilot-purpose-policy", "Hiring policy");
    fireEvent.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(writes()).toEqual([
      {
        route: "POST /purposes",
        body: {
          name: "Legal advice",
          description: "About one person",
          examples: ["One", "Two"],
          rule: "prohibited",
          owner_id: 2,
          policy_id: 3,
          enabled: false,
        },
      },
    ]);
  });

  it("sends only what changed, never an owner who may no longer be one", async () => {
    const { writes } = mount(
      { purposes: [purpose({ enabled: true, owner: { ...ADA, id: 77 }, owner_needed: true })] },
      { "PUT /purposes/1": (body: object) => ({ ...purpose(), ...body }) },
    );
    await screen.findByText("Ranking applicants");
    press("Edit Ranking applicants");
    expect(dialog().getByRole("button", { name: "Save" })).toBeDisabled();
    expect(
      dialog().getByText("Ada Byron is no longer an Admin or a reviewer. Choose another owner."),
    ).toBeInTheDocument();
    type(/^Name/, "Judging applicants");
    fireEvent.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toEqual({ name: "Judging applicants" });
  });

  it("cannot be saved twice or closed while saving, and keeps the input after a refusal", async () => {
    let answer!: (value: object) => void;
    const { writes } = mount(
      {},
      { "PUT /purposes/1": () => new Promise((resolve) => (answer = resolve)) },
    );
    await screen.findByText("Ranking applicants");
    press("Edit Ranking applicants");
    type(/^Name/, "Taken");
    const save = () => dialog().getByRole("button", { name: "Save" });
    fireEvent.click(save());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(save()).toBeDisabled();
    fireEvent.click(save());
    fireEvent.click(dialog().getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    answer(refusal(409, "duplicate_purpose", "Another sensitive use already has this name"));
    expect(
      await dialog().findByText("Another sensitive use already has this name"),
    ).toBeInTheDocument();
    expect(dialog().getByLabelText(/^Name/)).toHaveValue("Taken");
    expect(save()).toBeEnabled();
    expect(writes()).toHaveLength(1);
  });

  it("works without the policies when they cannot be listed", async () => {
    server.use(http.get("*/api/policies", () => HttpResponse.json({}, { status: 403 })));
    mount({ purposes: [purpose({ policy: { id: 4, title: "Old policy" } })] });
    await screen.findByText("Ranking applicants");
    press("Edit Ranking applicants");
    expect(await dialog().findByText("Could not load the policies.")).toBeInTheDocument();
    expect(screen.getByTestId("select-copilot-purpose-policy")).toHaveTextContent("Old policy");
  });

  it("asks before deleting, and says that the approvals go too", async () => {
    let refuse = true;
    const { current, writes } = mount(
      { approvals: [approval()] },
      {
        "DELETE /purposes/1": () => {
          if (refuse) return refusal(409, "x", "Not now");
          current.purposes = [];
          return purpose();
        },
      },
    );
    await screen.findByText("Ranking applicants");
    press("Delete Ranking applicants");
    expect(
      dialog().getByText(/Ranking applicants and all its approvals will be deleted\./),
    ).toBeInTheDocument();
    expect(writes()).toEqual([]);
    fireEvent.click(dialog().getByRole("button", { name: "Delete" }));
    expect(await dialog().findByText("Not now")).toBeInTheDocument();
    refuse = false;
    fireEvent.click(dialog().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the approvals of a purpose", () => {
  it("lists them with teams, plain days and a state", async () => {
    mount({
      approvals: [
        approval({ group_ids: [GROUP_A, "cccccccc-3333-4333-8333-333333333333"] }),
        approval({
          id: 12,
          use_case: { id: 6, uc_id: null, title: null },
          ends_on: "2026-03-01",
          state: "use_case_pending",
        }),
      ],
    });
    await openApprovals();
    const list = within(screen.getByRole("table", { name: "Approvals for Ranking applicants" }));
    const [, first, second] = list.getAllByRole("row");
    expect(first).toHaveTextContent("UC-5 - Hiring help");
    expect(first).toHaveTextContent("Finance, Team no longer covered");
    expect(first).toHaveTextContent("01-01-2026");
    expect(first).toHaveTextContent("No end date");
    expect(first).toHaveTextContent("Active");
    expect(second).toHaveTextContent("Use case you cannot open");
    expect(second).toHaveTextContent("All teams");
    expect(second).toHaveTextContent("01-03-2026");
    expect(second).toHaveTextContent("Use case waiting for approval");
    expect(screen.getByText("Start and end dates use UTC time.")).toBeInTheDocument();
    expect(screen.getByText(/Each approval needs a use case/)).toBeInTheDocument();
  });

  it("are not offered for a prohibited purpose", async () => {
    mount({ purposes: [purpose({ rule: "prohibited" })] });
    await openApprovals();
    expect(
      screen.getByText("This sensitive use is not allowed, so no use case can approve it."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add approval" })).not.toBeInTheDocument();
  });

  it.each([
    [true, "Choose the Copilot app in Copilot settings before you add an approval."],
    [false, "An Admin must choose the Copilot app in Copilot settings before you add an approval."],
  ])("need a Copilot app first (may open the settings: %s)", async (canOpenSettings, text) => {
    mount({ ai_app: null }, {}, canOpenSettings);
    await openApprovals();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add approval" })).not.toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: "Open Copilot settings" })).toHaveLength(
      canOpenSettings ? 1 : 0,
    );
  });
});

describe("the approval form", () => {
  const openNew = async () => {
    await openApprovals();
    press("Add approval");
  };
  const save = () => dialog().getByRole("button", { name: "Save" });
  const team = (name: string) => dialog().getByRole("checkbox", { name });

  it("offers only use cases that can be linked, and says it links the one chosen", async () => {
    const { writes } = mount({}, { "POST /approvals": () => approval() });
    await openNew();
    expect(
      dialog().getByText(
        "Saving links the use case to the Copilot app Microsoft 365 Copilot, unless it is linked already.",
      ),
    ).toBeInTheDocument();
    const input = within(dialog().getByRole("group", { name: "Use case" })).getByRole("combobox");
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.mouseDown(input);
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
      "UC-5 - Hiring help",
      "UC-6 - Contract help",
    ]);
    fireEvent.click(screen.getByRole("option", { name: "UC-6 - Contract help" }));
    // No team is not "all teams".
    expect(save()).toBeDisabled();
    fireEvent.click(team("All teams"));
    fireEvent.change(dialog().getByLabelText(/^Start date/), { target: { value: "2026-03-29" } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(writes()).toEqual([
      {
        route: "POST /approvals",
        body: {
          purpose_id: 1,
          project_id: 6,
          group_ids: null,
          starts_on: "2026-03-29",
          ends_on: null,
        },
      },
    ]);
  });

  it("starts today in UTC, the day the server counts in", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-05-02T01:30:00Z") });
    try {
      mount();
      await openNew();
      expect(dialog().getByLabelText(/^Start date/)).toHaveValue("2026-05-02");
      expect(dialog().getByText("Start and end dates use UTC time.")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps all teams and chosen teams apart", async () => {
    const { writes } = mount({}, { "POST /approvals": () => approval() });
    await openNew();
    await chooseUseCase("UC-5 - Hiring help");
    fireEvent.click(team("All teams"));
    fireEvent.click(team("Legal"));
    expect(team("All teams")).not.toBeChecked();
    fireEvent.click(team("All teams"));
    expect(team("Legal")).not.toBeChecked();
    fireEvent.click(team("Finance"));
    fireEvent.click(team("Finance"));
    expect(team("All teams")).not.toBeChecked();
    expect(save()).toBeDisabled();
    fireEvent.click(team("Finance"));
    fireEvent.click(save());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toMatchObject({ group_ids: [GROUP_A] });
  });

  it("refuses an end before the start", async () => {
    mount({ approvals: [approval()] });
    await openApprovals();
    press("Edit the approval of UC-5 - Hiring help");
    expect(dialog().getByLabelText(/^Start date/)).toHaveValue("2026-01-01");
    fireEvent.change(dialog().getByLabelText(/^End date/), { target: { value: "2025-12-31" } });
    expect(dialog().getByText("The end date is before the start date")).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it("sends only what changed, and can take a team that went off the list", async () => {
    const gone = "cccccccc-3333-4333-8333-333333333333";
    const { writes } = mount(
      { approvals: [approval({ group_ids: [GROUP_A, gone] })] },
      { "PUT /approvals/11": () => approval() },
    );
    await openApprovals();
    press("Edit the approval of UC-5 - Hiring help");
    expect(save()).toBeDisabled();
    fireEvent.click(team("Team no longer covered"));
    fireEvent.click(save());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()).toEqual([{ route: "PUT /approvals/11", body: { group_ids: [GROUP_A] } }]);
  });

  it("says the Copilot app must be chosen first when editing without one", async () => {
    mount({ ai_app: null, approvals: [approval()] });
    await openApprovals();
    press("Edit the approval of UC-5 - Hiring help");
    expect(
      dialog().getByText("The Copilot app must be chosen in Copilot settings before you save."),
    ).toBeInTheDocument();
    expect(dialog().queryByText(/^Saving links the use case/)).not.toBeInTheDocument();
  });

  it("shows a failed use case list as a note", async () => {
    server.use(http.get("*/api/projects", () => HttpResponse.json({}, { status: 500 })));
    mount();
    await openNew();
    expect(await dialog().findByText("Could not load the use cases.")).toBeInTheDocument();
  });

  it("sends no teams when only a date changes on an approval with a removed team", async () => {
    const gone = "cccccccc-3333-4333-8333-333333333333";
    const { writes } = mount(
      { approvals: [approval({ group_ids: [GROUP_A, gone] })] },
      { "PUT /approvals/11": () => approval() },
    );
    await openApprovals();
    press("Edit the approval of UC-5 - Hiring help");
    fireEvent.change(dialog().getByLabelText(/^Start date/), { target: { value: "2026-02-01" } });
    fireEvent.click(save());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()).toEqual([{ route: "PUT /approvals/11", body: { starts_on: "2026-02-01" } }]);
  });

  it("does not read All teams for an approval of teams that are all gone", async () => {
    mount({ teams: [], approvals: [approval({ group_ids: [GROUP_A] })] });
    await openApprovals();
    const row = within(
      screen.getByRole("table", { name: "Approvals for Ranking applicants" }),
    ).getAllByRole("row")[1];
    expect(row).toHaveTextContent("Team no longer covered");
    expect(row).not.toHaveTextContent("All teams");
  });

  it("caps the years at four digits", async () => {
    mount();
    await openNew();
    for (const label of [/^Start date/, /^End date/]) {
      expect(dialog().getByLabelText(label)).toHaveAttribute("max", "9999-12-31");
    }
  });

  it.each([
    [/^Start date/, "202703-03-01", "The start date is not a valid date"],
    [/^End date/, "202703-03-01", "The end date is not a valid date"],
  ])("does not save %s %s, and says which date is wrong", async (label, value, message) => {
    mount({ approvals: [approval()] });
    await openApprovals();
    press("Edit the approval of UC-5 - Hiring help");
    fireEvent.change(dialog().getByLabelText(label), { target: { value } });
    expect(dialog().getByText(message)).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it("links an unlinked use case again, shows a refusal and still offers deletion", async () => {
    const { current, writes } = mount(
      {
        approvals: [
          approval({ state: "not_linked", use_case: { id: 8, uc_id: "UC-8", title: null } }),
        ],
      },
      {
        "PUT /approvals/11": () => refusal(409, "use_case_not_approved", "Cannot be linked"),
        "DELETE /approvals/11": () => {
          current.approvals = [];
          return { id: 11 };
        },
      },
    );
    await openApprovals();
    press("Edit the approval of UC-8 - Use case you cannot open");
    fireEvent.click(save());
    expect(await dialog().findByText("Cannot be linked")).toBeInTheDocument();
    expect(writes()).toEqual([{ route: "PUT /approvals/11", body: { project_id: 8 } }]);
    fireEvent.click(dialog().getByRole("button", { name: "Delete approval" }));
    expect(dialog().getByText(/linked to the Copilot app, it stays linked/)).toBeInTheDocument();
    fireEvent.click(dialog().getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("No approvals yet.")).toBeInTheDocument();
    expect(writes()[1].route).toBe("DELETE /approvals/11");
  });
});
