import { fireEvent, screen, waitFor } from "@testing-library/react";
import { http } from "msw/http";
import { server } from "../../../../../test/mocks/server";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type {
  SkillDetail,
  SkillInsiderVersion,
} from "../../../../../domain/interfaces/i.agentSkill";
import { SkillReviewDrawer } from "../SkillReviewDrawer";
import {
  baseHandlers,
  draftVersion,
  ok,
  publicVersion,
  refused,
  skillDetail,
  SESSION,
} from "./skillFixtures";

const inReview = (changes: Partial<SkillInsiderVersion> = {}) =>
  draftVersion({
    status: "in_review",
    submitted_by: { id: 1, name: "Ada Byron" },
    submitted_at: "2026-11-05T12:00:00.000Z",
    ...changes,
  });
const reviewable = (version: SkillInsiderVersion, changes: Partial<SkillDetail> = {}) =>
  skillDetail({ versions: [version], allowed: ["approve", "send_back"], ...changes });

let writes: Array<[string, unknown]>;
const onDecided = vi.fn();
const reload = vi.fn<() => Promise<SkillDetail | undefined>>();

function mount(skill: SkillDetail, answer: () => Response = () => ok(skill)) {
  server.use(
    ...baseHandlers(),
    http.post("*/api/v1/agent-skills/1/versions/21/:step", async ({ request, params }) => {
      writes.push([String(params.step), await request.json()]);
      return answer();
    }),
  );
  renderWithProviders(
    <SkillReviewDrawer
      skill={skill}
      version={skill.versions[0] as SkillInsiderVersion}
      onClose={vi.fn()}
      onDecided={onDecided}
      reload={reload}
    />,
    { preloadedAuth: { session: SESSION } },
  );
}

const approve = () => screen.getByRole("button", { name: "Approve" });
const sendBack = () => screen.getByRole("button", { name: "Send back" });
const note = () => screen.getByRole("textbox", { name: /^What should change/ });
const marked = (tag: "ins" | "del") =>
  Array.from(document.querySelectorAll(tag), (element) => element.textContent);

beforeEach(() => {
  writes = [];
  vi.clearAllMocks();
});

it("shows the submitted fields, without a comparison for version 1", () => {
  mount(reviewable(inReview({ source_url: "https://example.com/skill" })));
  expect(screen.getByRole("dialog", { name: "Review version 1" })).toBeInTheDocument();
  expect(screen.getByText("Invoice check")).toBeInTheDocument();
  expect(screen.getByText("Checks an invoice")).toBeInTheDocument();
  expect(screen.getByText(/Compare the totals\./)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "https://example.com/skill" })).toBeInTheDocument();
  expect(screen.queryByText(/Compared with version/)).toBeNull();
  expect(marked("ins")).toEqual([]);
  expect(marked("del")).toEqual([]);
});

it("marks what differs from the current version from version 2 on", () => {
  const second = inReview({
    version: 2,
    content: "# Invoice check\nCompare the sums.\n<b>Stop</b>",
    tools: ["Read", "Write"],
    source_url: "https://example.com/new",
  });
  mount(
    reviewable(second, {
      current_version_id: 11,
      versions: [second, publicVersion({ source_url: "https://example.com/old" })],
    }),
  );
  expect(screen.getByText(/Compared with version 1/)).toBeInTheDocument();
  expect(marked("del")).toEqual(["https://example.com/old", "Compare the totals."]);
  expect(marked("ins")).toEqual([
    "Write",
    "https://example.com/new",
    "Compare the sums.",
    "<b>Stop</b>",
  ]);
  expect(screen.getByText("Lines added: 2, removed: 1")).toBeInTheDocument();
  // The description did not change.
  expect(screen.getByText("No changes")).toBeInTheDocument();
});

it("marks a very large change as one block, with an edge that tells added from removed", () => {
  // 100,000 characters each, without a line in common.
  const second = inReview({ version: 2, content: "b\n".repeat(50_000) + "end" });
  const first = publicVersion({ content: "a\n".repeat(50_000) + "old end" });
  mount(reviewable(second, { current_version_id: 11, versions: [second, first] }));

  expect(screen.getByText("Lines added: 50001, removed: 50001")).toBeInTheDocument();
  expect(marked("del")).toEqual([first.content]);
  expect(marked("ins")).toEqual([second.content]);
  const edge = (tag: string) =>
    getComputedStyle(document.querySelector(tag) as Element).borderLeftStyle;
  expect(edge("ins")).toBe("solid");
  expect(edge("del")).toBe("dashed");
  expect(
    screen.getByText(
      "Compared with version 1: a solid edge (+) marks added lines, a dashed edge (−) removed lines.",
    ),
  ).toBeInTheDocument();
});

it("needs a note to send the version back", async () => {
  mount(reviewable(inReview()));
  fireEvent.click(sendBack());
  expect(await screen.findByText("Add a note that says what to change")).toBeInTheDocument();
  fireEvent.change(note(), { target: { value: "x".repeat(2001) } });
  fireEvent.click(sendBack());
  expect(await screen.findByText("Note must be 2,000 characters or fewer")).toBeInTheDocument();
  expect(writes).toEqual([]);

  fireEvent.change(note(), { target: { value: " Name the limit " } });
  fireEvent.click(sendBack());
  await waitFor(() => expect(onDecided).toHaveBeenCalledWith("send-back"));
  expect(writes).toEqual([["send-back", { revision: 4, note: "Name the limit" }]]);
});

it("shows the new text after a 409 and then approves that one", async () => {
  const changed = reviewable(inReview({ revision: 6, content: "Another text" }));
  let answers = 0;
  mount(reviewable(inReview()), () =>
    answers++ === 0
      ? refused(409, "This version changed since you opened it. Reload it and try again.")
      : ok(changed),
  );
  reload.mockResolvedValue(changed);
  fireEvent.change(note(), { target: { value: "My note" } });
  fireEvent.click(approve());

  expect(
    await screen.findByText("This version changed since you opened it. Read it again."),
  ).toBeInTheDocument();
  expect(screen.getByText("Another text")).toBeInTheDocument();
  expect(note()).toHaveValue("My note");
  expect(onDecided).not.toHaveBeenCalled();

  fireEvent.click(approve());
  await waitFor(() => expect(onDecided).toHaveBeenCalledWith("approve"));
  expect(writes.map(([, body]) => body)).toEqual([{ revision: 4 }, { revision: 6 }]);
});

it("shows the server's reason for a 409 that is not about a change", async () => {
  const text =
    "Another approved or retired skill already uses this name. Send it back or rename it.";
  const skill = reviewable(inReview());
  mount(skill, () => refused(409, text));
  reload.mockResolvedValue(skill);
  fireEvent.click(approve());
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(approve()).toBeEnabled();
});

it("does not reload after a server failure", async () => {
  mount(reviewable(inReview()), () => refused(500, null));
  fireEvent.click(approve());
  expect(await screen.findByText("Could not save the decision. Try again.")).toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
});

it("disables Approve, but not Send back, when a second person is required", () => {
  mount(
    reviewable(inReview(), { allowed: ["send_back"], approve_blocked_reason: "second_person" }),
  );
  expect(approve()).toBeDisabled();
  expect(approve()).toHaveAccessibleDescription(
    "Your organization requires a second person to approve skills.",
  );
  expect(sendBack()).toBeEnabled();
});
