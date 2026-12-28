import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw/http";
import { Route, Routes, useLocation } from "react-router";
import { HOME_QUEUE_QUERY_KEY } from "../../../../../application/hooks/useHomeQueue";
import { AlertHost } from "../../../../../test/AlertHost";
import { server } from "../../../../../test/mocks/server";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type {
  SkillAction,
  SkillDetail as Skill,
} from "../../../../../domain/interfaces/i.agentSkill";
import SkillDetail from "../SkillDetail";
import {
  baseHandlers,
  draftVersion,
  ok,
  publicVersion,
  refused,
  shownDate,
  skillDetail,
  SESSION,
} from "./skillFixtures";

// The page header's help icon reads this context.
vi.mock("../../../../components/UserGuide/UserGuideSidebarContext", () => ({
  useUserGuideSidebarContext: () => ({ open: vi.fn() }),
}));

// The header buttons load approvals and notifications.
vi.mock("../../../../components/Layout/DashboardActionButtons", () => ({
  DashboardActionButtons: () => null,
}));

const SKILL = "*/api/v1/agent-skills/1";
const decidedOn = shownDate("2026-11-06T12:00:00.000Z");

/** The skill the server holds now, and every write it got as "METHOD path?query body". */
let stored: Skill;
let writes: Array<[string, unknown]>;
let historyRequests: number;

function Address() {
  return <div data-testid="address">{useLocation().pathname}</div>;
}
const address = () => screen.getByTestId("address").textContent;

/** Answers a write with the skill it leads to, and serves that from then on. */
const write = (
  method: "post" | "patch" | "put" | "delete",
  path: string,
  after: () => Skill | Response,
) =>
  http[method](SKILL + path, async ({ request }) => {
    const text = await request.text();
    writes.push([
      `${method} ${path}${new URL(request.url).search}`,
      text ? JSON.parse(text) : null,
    ]);
    const result = after();
    if (result instanceof Response) return result;
    stored = result;
    return ok(stored);
  });

function mount(skill: Skill, ...handlers: Parameters<typeof server.use>) {
  stored = skill;
  server.use(
    ...baseHandlers(),
    http.get(SKILL, () => ok(stored)),
    http.get(`${SKILL}/history`, () => {
      historyRequests += 1;
      return ok({
        data: [
          {
            id: 1,
            action: "created",
            field_name: "Name",
            new_value: "Invoice check",
            changed_by_user_id: null,
            changed_at: "2026-11-05T12:00:00.000Z",
          },
        ],
        hasMore: false,
        total: 1,
      });
    }),
    ...handlers,
  );
  return show();
}

function show(route = "/agent-discovery/skills/1") {
  return renderWithProviders(
    <>
      <AlertHost />
      <Address />
      <Routes>
        <Route path="/agent-discovery/skills/:id" element={<SkillDetail />} />
        <Route path="*" element={null} />
      </Routes>
    </>,
    { route, preloadedAuth: { session: SESSION } },
  );
}

const loaded = () => screen.findByRole("heading", { name: "Invoice check" });
const button = (name: string) => screen.findByRole("button", { name });
const card = async (title: string) =>
  (await screen.findByRole("heading", { name: title })).closest("section") as HTMLElement;

/** Every control the page offers, the ones in the menu included. */
async function controls() {
  await loaded();
  const names = screen
    .getAllByRole("button")
    .filter((element) => !element.closest("nav"))
    .map((element) => element.textContent)
    .filter((name) => name && name !== "Copy" && name !== "Show");
  if (!names.includes("More actions")) return names;
  fireEvent.click(await button("More actions"));
  const items = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
  return [...names.filter((name) => name !== "More actions"), ...items];
}

async function choose(item: string) {
  fireEvent.click(await button("More actions"));
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

const inReview = () =>
  draftVersion({
    status: "in_review",
    submitted_by: { id: 1, name: "Ada Byron" },
    submitted_at: "2026-11-05T12:00:00.000Z",
  });
const approved = (changes: Partial<Skill> = {}) =>
  skillDetail({ versions: [publicVersion()], current_version_id: 11, allowed: [], ...changes });

beforeEach(() => {
  writes = [];
  historyRequests = 0;
});

describe("the controls", () => {
  it.each<[string, SkillAction[], string[]]>([
    ["none", [], []],
    ["edit", ["edit"], ["Edit"]],
    ["edit and rename", ["edit", "rename"], ["Edit"]],
    ["submit", ["submit"], ["Submit for review"]],
    ["withdraw", ["withdraw"], ["Withdraw from review"]],
    ["discard", ["discard"], ["Discard draft"]],
    ["approve", ["approve"], ["Review"]],
    ["send back only", ["send_back"], ["Review"]],
    ["new version", ["new_version"], ["New version"]],
    ["rename without a draft", ["rename"], ["Rename"]],
    ["change owner", ["change_owner"], ["Change owner"]],
    ["set agents", ["set_agents"], ["Edit agents"]],
    ["retire", ["retire"], ["Retire skill"]],
    ["restore", ["restore"], ["Restore"]],
  ])("follow what the server allows: %s", async (_name, allowed, expected) => {
    mount(skillDetail({ allowed }));
    expect(await controls()).toEqual(expected);
  });

  it("make the state's main step the primary button", async () => {
    mount(skillDetail({ allowed: ["edit", "submit", "discard"] }));
    await loaded();
    expect((await button("Submit for review")).className).toContain("contained");
    expect((await button("Edit")).className).toContain("outlined");
  });
});

describe("what the page shows", () => {
  it("shows the skill, its status and that approval is a record", async () => {
    mount(
      approved({
        versions: [
          publicVersion({ source_url: "https://example.com/skill", tools: ["read_file"] }),
        ],
        agents: [{ id: 5, display_name: "Finance bot" }],
      }),
    );
    await loaded();
    expect(screen.getAllByText("Approved").length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        "Approval is a record. It doesn't stop an agent from loading another skill.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Ada Byron")).toBeInTheDocument();
    expect(screen.getByText("Checks an invoice")).toBeInTheDocument();
    expect(screen.getByText("read_file")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Finance bot" })).toHaveAttribute(
      "href",
      "/agent-discovery/5",
    );
    const source = screen.getByRole("link", { name: "https://example.com/skill" });
    expect(source).toHaveAttribute("href", "https://example.com/skill");
    expect(source).toHaveAttribute("rel", "noopener noreferrer");
    expect(source).toHaveAttribute("target", "_blank");
  });

  it("does not link a source that is not a web address", async () => {
    mount(approved({ versions: [publicVersion({ source_url: "javascript:alert(1)" })] }));
    expect(await screen.findByText("javascript:alert(1)")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "javascript:alert(1)" })).toBeNull();
  });

  it("shows HTML in the name, text, description and tools as text", async () => {
    const html = (id: string) => `<img src=x alt="${id}">`;
    mount(
      approved({
        name: html("name"),
        versions: [
          publicVersion({
            content: html("content"),
            description: html("description"),
            tools: [html("tool")],
          }),
        ],
      }),
    );
    expect(await screen.findByText(html("content"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: html("name") })).toBeInTheDocument();
    expect(screen.getByText(html("description"))).toBeInTheDocument();
    expect(screen.getByText(html("tool"))).toBeInTheDocument();
    for (const id of ["name", "content", "description", "tool"]) {
      expect(screen.queryByAltText(id)).toBeNull();
    }
  });

  it("wraps and scrolls a long text", async () => {
    const line = "x".repeat(100_000);
    mount(approved({ versions: [publicVersion({ content: line })] }));
    expect(await screen.findByText(line)).toHaveStyle({
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
      maxHeight: "480px",
      overflowY: "auto",
    });
  });

  it("copies the text, and says so when it cannot", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    try {
      mount(approved());
      fireEvent.click(await button("Copy"));
      expect(await button("Copied")).toBeInTheDocument();
      expect(writeText).toHaveBeenCalledWith("# Invoice check\nCompare the totals.");
      fireEvent.click(await button("Copied"));
      expect(
        await screen.findByText("Could not copy the text. Select it and copy it."),
      ).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows No owner, Retired and no linked agents", async () => {
    mount(
      approved({
        owner: null,
        retired_at: "2026-11-07T12:00:00.000Z",
        retired_by: { id: 2, name: "Bo Lind" },
      }),
    );
    await loaded();
    expect(screen.getByText("No owner")).toBeInTheDocument();
    expect(screen.getByText("Retired")).toBeInTheDocument();
    expect(
      screen.getByText(`Retired by Bo Lind on ${shownDate("2026-11-07T12:00:00.000Z")}`),
    ).toBeInTheDocument();
    expect(screen.getByText("No agents linked")).toBeInTheDocument();
  });

  it("shows everyone the approved versions with who approved them, and no history", async () => {
    mount(
      approved({
        current_version_id: 12,
        versions: [
          publicVersion({ id: 12, version: 2, decided_by: null }),
          publicVersion({ content: "The first text" }),
        ],
      }),
    );
    const versions = within(await card("Versions"));
    expect(versions.getByText("Version 2")).toBeInTheDocument();
    expect(versions.getByText(`Approved on ${decidedOn}`)).toBeInTheDocument();
    expect(versions.getByText(`Approved by Bo Lind on ${decidedOn}`)).toBeInTheDocument();

    expect(screen.queryByText("The first text")).toBeNull();
    fireEvent.click(versions.getByRole("button", { name: "Show" }));
    expect(versions.getByText("The first text")).toBeInTheDocument();

    expect(screen.queryByRole("heading", { name: "History" })).toBeNull();
    expect(historyRequests).toBe(0);
  });

  it("shows the decision note and the history to those who may see them", async () => {
    mount(
      skillDetail({
        allowed: ["view_history"],
        versions: [
          draftVersion({
            decision_note: "Name the limit",
            decided_by: { id: 2, name: "Bo Lind" },
            decided_at: "2026-11-06T12:00:00.000Z",
          }),
        ],
      }),
    );
    const versions = within(await card("Versions"));
    expect(versions.getByText(`Sent back by Bo Lind on ${decidedOn}`)).toBeInTheDocument();
    expect(versions.getByText("Name the limit")).toBeInTheDocument();
    expect(
      await within(await card("History")).findByText(/created this Skill/),
    ).toBeInTheDocument();
  });
});

describe("a skill that cannot be shown", () => {
  it.each(["abc", "0", "-1", "1.5"])("says that %s is not found without asking", async (id) => {
    let asked = false;
    server.use(
      ...baseHandlers(),
      http.get("*/api/v1/agent-skills/:id", () => {
        asked = true;
        return refused(400, "Invalid id");
      }),
    );
    show(`/agent-discovery/skills/${id}`);
    expect(await screen.findByText("Skill not found")).toBeInTheDocument();
    expect(asked).toBe(false);
  });

  it("leads back to the list after a 404", async () => {
    server.use(
      ...baseHandlers(),
      http.get(SKILL, () => refused(404, "Skill not found")),
    );
    show();
    fireEvent.click(await button("Back to skills"));
    expect(address()).toBe("/agent-discovery/skills");
  });

  it("offers another try after a failure", async () => {
    let answers = 0;
    server.use(
      ...baseHandlers(),
      http.get(SKILL, () => (answers++ === 0 ? refused(500, null) : ok(skillDetail()))),
    );
    show();
    expect(await screen.findByText("Could not load this skill.")).toBeInTheDocument();
    fireEvent.click(await button("Try again"));
    await loaded();
  });
});

describe("the steps", () => {
  it("submits the version with the revision shown and refreshes the Home count", async () => {
    const { queryClient } = mount(
      skillDetail({ allowed: ["edit", "submit"] }),
      write("post", "/versions/21/submit", () =>
        skillDetail({ versions: [inReview()], allowed: ["withdraw"] }),
      ),
    );
    queryClient.setQueryData(HOME_QUEUE_QUERY_KEY, {});
    fireEvent.click(await button("Submit for review"));
    expect(await screen.findByText("Submitted for review.")).toBeInTheDocument();
    expect(writes).toEqual([["post /versions/21/submit", { revision: 4 }]]);
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
    expect(queryClient.getQueryState(HOME_QUEUE_QUERY_KEY)?.isInvalidated).toBe(true);
  });

  it("shows the server's text and the current state after a refusal", async () => {
    mount(
      skillDetail({ allowed: ["submit"] }),
      write("post", "/versions/21/submit", () => {
        stored = skillDetail({ versions: [inReview()], allowed: ["withdraw"] });
        return refused(409, "Only a draft can be changed, submitted or discarded");
      }),
    );
    fireEvent.click(await button("Submit for review"));
    expect(
      await screen.findByText("Only a draft can be changed, submitted or discarded"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull(),
    );
  });

  it("withdraws a version", async () => {
    mount(
      skillDetail({ versions: [inReview()], allowed: ["withdraw"] }),
      write("post", "/versions/21/withdraw", () => skillDetail({ allowed: ["submit"] })),
    );
    await choose("Withdraw from review");
    expect(await button("Submit for review")).toBeInTheDocument();
    expect(writes).toEqual([["post /versions/21/withdraw", { revision: 4 }]]);
  });

  it("starts a new version", async () => {
    mount(
      approved({ allowed: ["new_version"] }),
      write("post", "/versions", () =>
        approved({ versions: [draftVersion({ version: 2 }), publicVersion()], allowed: ["edit"] }),
      ),
    );
    fireEvent.click(await button("New version"));
    expect(await screen.findByText("Version 2 added as a draft.")).toBeInTheDocument();
    expect(screen.getByText("Version 2 in draft")).toBeInTheDocument();
  });

  it("edits the draft in the form", async () => {
    mount(
      skillDetail(),
      write("patch", "/versions/21", () =>
        skillDetail({ versions: [draftVersion({ description: "New words", revision: 5 })] }),
      ),
    );
    fireEvent.click(await button("Edit"));
    fireEvent.change(await screen.findByRole("textbox", { name: /^Description/ }), {
      target: { value: "New words" },
    });
    fireEvent.click(await button("Save"));
    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    expect(writes).toEqual([["patch /versions/21", { revision: 4, description: "New words" }]]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("New words")).toBeInTheDocument();
  });

  it("asks before it discards the only version, then leaves the page", async () => {
    mount(
      skillDetail({ allowed: ["discard"] }),
      write("delete", "/versions/21", () => ok({ skill_deleted: true })),
    );
    await choose("Discard draft");
    const dialog = within(await screen.findByRole("dialog", { name: "Discard this draft?" }));
    expect(dialog.getByText(/the skill is deleted with it/)).toBeInTheDocument();
    expect(writes).toEqual([]);
    fireEvent.click(dialog.getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(address()).toBe("/agent-discovery/skills"));
    expect(writes).toEqual([["delete /versions/21?revision=4", null]]);
  });

  it("discards the draft that was shown, not one that loaded behind the question", async () => {
    const reason = "This version changed since you opened it. Reload it and try again.";
    const { queryClient } = mount(
      skillDetail({ allowed: ["discard"] }),
      write("delete", "/versions/21", () => {
        stored = skillDetail({
          versions: [draftVersion({ revision: 6, description: "Changed once more" })],
          allowed: ["discard"],
        });
        return refused(409, reason);
      }),
    );
    await choose("Discard draft");
    const dialog = within(await screen.findByRole("dialog", { name: "Discard this draft?" }));
    stored = skillDetail({
      versions: [draftVersion({ revision: 5, description: "Changed behind it" })],
      allowed: ["discard"],
    });
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByText("Changed behind it")).toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", { name: "Discard draft" }));
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(writes).toEqual([["delete /versions/21?revision=4", null]]);
    expect(await screen.findByText("Changed once more")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(address()).toBe("/agent-discovery/skills/1");
  });

  it("stays on the page after it discards a later draft", async () => {
    mount(
      approved({ versions: [draftVersion({ version: 2 }), publicVersion()], allowed: ["discard"] }),
      http.delete(`${SKILL}/versions/21`, () => {
        stored = approved({ allowed: ["new_version"] });
        return ok({ skill_deleted: false });
      }),
    );
    await choose("Discard draft");
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByText(/the skill is deleted with it/)).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Discard draft" }));
    expect(await screen.findByText("Draft discarded.")).toBeInTheDocument();
    expect(await button("New version")).toBeInTheDocument();
    expect(address()).toBe("/agent-discovery/skills/1");
  });

  it("asks before it retires, and restores without asking", async () => {
    mount(
      approved({ allowed: ["retire"] }),
      write("post", "/retire", () =>
        approved({ retired_at: "2026-11-07T12:00:00.000Z", allowed: ["restore"] }),
      ),
      write("post", "/restore", () => approved({ allowed: ["retire"] })),
    );
    await choose("Retire skill");
    const dialog = within(await screen.findByRole("dialog", { name: "Retire this skill?" }));
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writes).toEqual([]);

    await choose("Retire skill");
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Retire skill" }),
    );
    fireEvent.click(await button("Restore"));
    expect(await screen.findByText("Skill restored.")).toBeInTheDocument();
    expect(writes.map(([request]) => request)).toEqual(["post /retire", "post /restore"]);
  });
});

describe("the small forms", () => {
  it("renames a skill that has no draft", async () => {
    let taken = true;
    mount(
      approved({ allowed: ["rename"] }),
      write("patch", "", () => {
        if (!taken) return approved({ name: "Totals check", allowed: ["rename"] });
        taken = false;
        return refused(409, "Another approved or retired skill already uses this name");
      }),
    );
    await choose("Rename");
    const name = await screen.findByRole("textbox", { name: /^Name/ });
    expect(name).toHaveValue("Invoice check");
    const save = await button("Save");
    expect(save).toBeDisabled();

    fireEvent.change(name, { target: { value: " " } });
    fireEvent.click(save);
    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    fireEvent.change(name, { target: { value: "x".repeat(256) } });
    fireEvent.click(save);
    expect(await screen.findByText("Name must be 255 characters or fewer")).toBeInTheDocument();
    expect(writes).toEqual([]);

    fireEvent.change(name, { target: { value: " Totals check " } });
    fireEvent.click(save);
    expect(
      await screen.findByText("Another approved or retired skill already uses this name"),
    ).toBeInTheDocument();
    expect(name).toHaveValue(" Totals check ");
    fireEvent.click(save);
    expect(await screen.findByRole("heading", { name: "Totals check" })).toBeInTheDocument();
    expect(writes).toEqual([
      ["patch ", { name: "Totals check" }],
      ["patch ", { name: "Totals check" }],
    ]);
  });

  it("changes the owner", async () => {
    mount(
      approved({ owner: null, allowed: ["change_owner"] }),
      write("patch", "", () => approved({ owner: { id: 2, name: "Bo Lind" } })),
    );
    await choose("Change owner");
    fireEvent.mouseDown(await screen.findByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: "Bo Lind" }));
    fireEvent.click(await button("Save"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writes).toEqual([["patch ", { owner_id: 2 }]]);
    expect(screen.queryByText("No owner")).toBeNull();
  });

  it("sends the full list of agents", async () => {
    const other = { id: 9, display_name: "Mail bot" };
    mount(
      approved({ agents: [other], allowed: ["set_agents"] }),
      write("put", "/agents", () =>
        approved({ agents: [{ id: 5, display_name: "Finance bot" }, other] }),
      ),
    );
    fireEvent.click(await button("Edit agents"));
    fireEvent.mouseDown(await screen.findByRole("combobox"));
    fireEvent.click(await screen.findByRole("option", { name: "Finance bot" }));
    fireEvent.click(await button("Save"));
    expect(await screen.findByRole("link", { name: "Finance bot" })).toBeInTheDocument();
    expect(writes).toEqual([["put /agents", { agent_ids: [9, 5] }]]);
  });

  it("says that the agents are loading before it says that there are none", async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    mount(approved({ allowed: ["set_agents"] }));
    // After mount: the handler added last is asked first.
    server.use(
      http.get("*/api/agent-primitives", async () => {
        await answered;
        return ok([]);
      }),
    );
    fireEvent.click(await button("Edit agents"));
    fireEvent.mouseDown(await screen.findByRole("combobox"));
    expect(await screen.findByText("Loading...")).toBeInTheDocument();
    expect(screen.queryByText("No agents to add")).toBeNull();

    answer();
    expect(await screen.findByText("No agents to add")).toBeInTheDocument();
    expect(screen.queryByText("Loading...")).toBeNull();
  });
});

describe("the review", () => {
  it("approves the text that was shown, not one that loaded behind the drawer", async () => {
    const { queryClient } = mount(
      skillDetail({ versions: [inReview()], allowed: ["approve", "send_back"] }),
      write("post", "/versions/21/approve", () => approved()),
    );
    fireEvent.click(await button("Review"));
    await screen.findByRole("dialog", { name: "Review version 1" });
    stored = skillDetail({
      versions: [{ ...inReview(), revision: 5, description: "Changed behind it" }],
      allowed: ["approve", "send_back"],
    });
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByText("Changed behind it")).toBeInTheDocument();
    const drawer = within(screen.getByRole("dialog"));
    expect(drawer.queryByText("Changed behind it")).toBeNull();

    fireEvent.click(drawer.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Version 1 approved.")).toBeInTheDocument();
    expect(writes).toEqual([["post /versions/21/approve", { revision: 4 }]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("stays open and says so when somebody else decided meanwhile", async () => {
    mount(
      skillDetail({ versions: [inReview()], allowed: ["approve", "send_back"] }),
      write("post", "/versions/21/approve", () => {
        stored = approved({
          current_version_id: 21,
          versions: [{ ...inReview(), status: "approved", revision: 5 }],
        });
        return refused(409, "This version is not in review");
      }),
    );
    fireEvent.click(await button("Review"));
    fireEvent.click(await button("Approve"));
    const drawer = within(await screen.findByRole("dialog"));
    expect(await drawer.findByText("This version is no longer in review.")).toBeInTheDocument();
    expect(drawer.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(drawer.queryByRole("button", { name: "Send back" })).toBeNull();
  });
});
