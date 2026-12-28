import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http } from "msw/http";
import { AlertHost } from "../../../../../test/AlertHost";
import { server } from "../../../../../test/mocks/server";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { SkillFormModal, type SkillFormModalProps } from "../SkillFormModal";
import { baseHandlers, draftVersion, ok, refused, skillDetail, SESSION } from "./skillFixtures";

const SKILL_MD = "---\nname: pdf-forms\ndescription: Fill in PDF forms\n---\n# Forms";
const NAME_TAKEN = "Another approved or retired skill already uses this name";
const CHANGED = "This version changed since you opened it. Reload it and try again.";

type Call = { route: string; body: unknown };
let calls: Call[];

/** Records each write and answers it with `answer`. */
const onWrite = (
  method: "post" | "patch",
  path: string,
  answer: () => Response | Promise<Response>,
) =>
  http[method](`*/api/v1/agent-skills${path}`, async ({ request }) => {
    calls.push({ route: `${method.toUpperCase()} ${path}`, body: await request.json() });
    return answer();
  });

beforeEach(() => {
  calls = [];
  server.use(...baseHandlers());
});

type EditProps = Extract<SkillFormModalProps, { skill: object }>;

function mount(edit?: Pick<EditProps, "skill" | "version">) {
  const onSaved = vi.fn();
  const handlers = { onClose: vi.fn(), onSaved };
  renderWithProviders(
    <>
      <AlertHost />
      {edit ? (
        <SkillFormModal open {...edit} {...handlers} />
      ) : (
        <SkillFormModal open {...handlers} />
      )}
    </>,
    { preloadedAuth: { session: SESSION } },
  );
  return { onSaved };
}

const field = (name: string | RegExp) => screen.getByRole("textbox", { name });
const name = () => field(/^Name/);
const description = () => field(/^Description/);
const content = () => field(/^Skill text/);
const source = () => field(/^Source link/);
const tools = () => field(/^Tools/);
const save = () => screen.getByRole("button", { name: "Save" });
const set = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

const fillIn = () => {
  set(name(), " PDF forms ");
  set(description(), "Fill in PDF forms");
  set(content(), "# Forms\n");
};

async function paste(text: string) {
  const user = userEvent.setup();
  await user.click(content());
  await user.paste(text);
}

describe("pasting a SKILL.md", () => {
  it("fills in the name and description, and keeps the whole text", async () => {
    mount();
    await paste(SKILL_MD);
    expect(name()).toHaveValue("pdf-forms");
    expect(description()).toHaveValue("Fill in PDF forms");
    expect(content()).toHaveValue(SKILL_MD);
  });

  it("fills in only the field that is empty", async () => {
    mount();
    set(name(), "My name");
    await paste(SKILL_MD);
    expect(name()).toHaveValue("My name");
    expect(description()).toHaveValue("Fill in PDF forms");
  });

  it("does not fill in a field again while the text is typed", async () => {
    mount();
    await paste(SKILL_MD);
    set(name(), "");
    await userEvent.type(content(), "!");
    expect(name()).toHaveValue("");
  });
});

describe("adding a skill", () => {
  it("sends the fields and hands over the saved skill", async () => {
    const created = skillDetail({ id: 9 });
    server.use(onWrite("post", "", () => ok(created, 201)));
    const { onSaved } = mount();
    fillIn();
    set(source(), " https://example.com/skills ");
    set(tools(), "Read\n\n Bash \nRead");
    fireEvent.click(save());

    await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith(created));
    expect(calls).toEqual([
      {
        route: "POST ",
        body: {
          name: "PDF forms",
          description: "Fill in PDF forms",
          content: "# Forms\n",
          source_url: "https://example.com/skills",
          tools: ["Read", "Bash"],
        },
      },
    ]);
  });

  it("says what must not go into the text", () => {
    mount();
    expect(content()).toHaveAccessibleDescription(
      "Don't include passwords, keys or other secrets. Once approved, everyone in your organization can read this text.",
    );
  });

  it("submits once on a double click", async () => {
    server.use(onWrite("post", "", () => ok(skillDetail(), 201)));
    const { onSaved } = mount();
    fillIn();
    fireEvent.click(save());
    fireEvent.click(save());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls).toHaveLength(1);
  });

  it("shows the server's reason once, keeps the input and can be sent again", async () => {
    server.use(onWrite("post", "", () => refused(409, NAME_TAKEN)));
    const { onSaved } = mount();
    fillIn();
    fireEvent.click(save());

    expect(await within(screen.getByRole("dialog")).findByText(NAME_TAKEN)).toBeInTheDocument();
    // No toast on top of it.
    expect(screen.getAllByText(NAME_TAKEN)).toHaveLength(1);
    expect(name()).toHaveValue(" PDF forms ");
    expect(content()).toHaveValue("# Forms\n");
    expect(onSaved).not.toHaveBeenCalled();
    expect(save()).toBeEnabled();
  });

  it("shows its own text when the server fails", async () => {
    server.use(onWrite("post", "", () => refused(500, "relation does not exist")));
    mount();
    fillIn();
    fireEvent.click(save());
    expect(await screen.findByText("Could not save the skill. Try again.")).toBeInTheDocument();
    expect(screen.queryByText(/relation/)).not.toBeInTheDocument();
  });

  it("names every empty required field and sends nothing", () => {
    mount();
    fireEvent.click(save());
    expect(name()).toHaveAccessibleDescription("Name is required");
    expect(description()).toHaveAccessibleDescription("Description is required");
    expect(content()).toHaveAccessibleDescription(/Skill text is required/);
    expect(name()).toHaveFocus();
    expect(calls).toEqual([]);
  });

  it.each([
    [name, "n".repeat(256), "Name must be 255 characters or fewer"],
    [description, "d".repeat(1025), "Description must be 1,024 characters or fewer"],
    [content, "c".repeat(100_001), "Skill text must be 100,000 characters or fewer"],
    [
      source,
      `https://example.com/${"s".repeat(2000)}`,
      "Source link must be 2,000 characters or fewer",
    ],
    [
      source,
      "javascript:alert(1)",
      "Source link must start with http:// or https:// and be a valid address",
    ],
    [
      source,
      "https:/example.com",
      "Source link must start with http:// or https:// and be a valid address",
    ],
    [
      tools,
      Array.from({ length: 101 }, (_, i) => `t${i}`).join("\n"),
      "A skill can list up to 100 tools",
    ],
    [tools, "t".repeat(256), "Each tool name must be 255 characters or fewer"],
  ])("refuses a value over its limit (%#)", (input, value, message) => {
    mount();
    fillIn();
    set(input(), value);
    fireEvent.click(save());
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it("accepts values at the limit, counting an emoji as one character", async () => {
    server.use(onWrite("post", "", () => ok(skillDetail(), 201)));
    const { onSaved } = mount();
    fillIn();
    set(name(), "\u{1F600}".repeat(255));
    fireEvent.click(save());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });
});

describe("editing a draft", () => {
  const edit = (allowed = skillDetail().allowed) =>
    mount({ skill: skillDetail({ allowed }), version: draftVersion() });
  const RENAME = "/1";
  const DRAFT = "/1/versions/21";

  it("starts with the stored values and nothing to save", () => {
    edit();
    expect(name()).toHaveValue("Invoice check");
    expect(description()).toHaveValue("Checks an invoice");
    expect(tools()).toHaveValue("Read");
    expect(save()).toBeDisabled();
  });

  it("sends only the changed draft fields, with the revision", async () => {
    const saved = skillDetail({ updated_at: "2026-11-06T12:00:00.000Z" });
    server.use(onWrite("patch", DRAFT, () => ok(saved)));
    const { onSaved } = edit();
    set(description(), "Checks two invoices");
    set(tools(), "");
    fireEvent.click(save());
    await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith(saved));
    expect(calls).toEqual([
      {
        route: `PATCH ${DRAFT}`,
        body: { revision: 4, description: "Checks two invoices", tools: [] },
      },
    ]);
  });

  it("sends only the name when only the name changed", async () => {
    server.use(onWrite("patch", RENAME, () => ok(skillDetail({ name: "Bill check" }))));
    const { onSaved } = edit();
    set(name(), "Bill check");
    fireEvent.click(save());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls).toEqual([{ route: `PATCH ${RENAME}`, body: { name: "Bill check" } }]);
  });

  it("saves the name first, and stops when it is refused", async () => {
    server.use(onWrite("patch", RENAME, () => refused(409, NAME_TAKEN)));
    const { onSaved } = edit();
    set(name(), "Bill check");
    set(content(), "New text");
    fireEvent.click(save());
    expect(await screen.findByText(NAME_TAKEN)).toBeInTheDocument();
    expect(calls.map(({ route }) => route)).toEqual([`PATCH ${RENAME}`]);
    expect(name()).toHaveValue("Bill check");
    expect(content()).toHaveValue("New text");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("says that the name is saved when the draft is refused, and does not send it again", async () => {
    server.use(
      onWrite("patch", RENAME, () => ok(skillDetail({ name: "Bill check" }))),
      onWrite("patch", DRAFT, () => refused(409, CHANGED)),
    );
    edit();
    set(name(), "Bill check");
    set(content(), "New text");
    fireEvent.click(save());
    expect(
      await screen.findByText(`The new name is saved, the other changes are not. ${CHANGED}`),
    ).toBeInTheDocument();
    expect(content()).toHaveValue("New text");

    fireEvent.click(save());
    expect(await screen.findByText(CHANGED)).toBeInTheDocument();
    expect(calls.map(({ route }) => route)).toEqual([
      `PATCH ${RENAME}`,
      `PATCH ${DRAFT}`,
      `PATCH ${DRAFT}`,
    ]);
  });

  it("keeps the name read-only without the right to rename", () => {
    edit(["edit"]);
    expect(name()).toHaveAttribute("readonly");
    expect(name()).toHaveAccessibleDescription("Only an Admin can rename an approved skill.");
  });
});
