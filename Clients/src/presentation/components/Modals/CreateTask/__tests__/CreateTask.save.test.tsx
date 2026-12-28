/**
 * What the task form hands to onSuccess: only the changed fields when editing,
 * every field when creating.
 */
import { vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";

const { mocks, capture } = vi.hoisted(() => {
  const mocks = {
    users: [
      { id: 2, name: "Ana", surname: "A", email: "a@test.com" },
      { id: 3, name: "Ben", surname: "B", email: "b@test.com" },
    ] as any[],
    props: {} as Record<string, any>,
    auth: { userId: 9, userRoleName: "Editor" },
    hasTaskEdit: true,
  };
  // A stand-in input that records its latest props under its id.
  const capture = (name: string) => ({
    default: (props: any) => {
      mocks.props[props.id ?? name] = props;
      return null;
    },
  });
  return { mocks, capture };
});

vi.mock("../../StandardModal", () => ({
  default: (props: any) => {
    mocks.props.modal = props;
    return <div>{props.children}</div>;
  },
}));
vi.mock("../../../Inputs/Field", () => capture("field"));
vi.mock("../../../Inputs/Datepicker", () => capture("datepicker"));
vi.mock("../../../Inputs/Select", () => capture("select"));
vi.mock("../../../Inputs/ChipInput", () => capture("chips"));
vi.mock("../../../Inputs/Autocomplete", () => capture("autocomplete"));
vi.mock("../../../CustomSelect", () => ({
  CustomSelect: (props: any) => {
    mocks.props.priority = props;
    return null;
  },
}));
vi.mock("../../../EntityLinkSelector", () => capture("links"));
vi.mock("../../../TabBar", () => ({ default: () => null }));
vi.mock("../../../CustomFieldsSection", () => ({ default: () => null }));
vi.mock("../../../CustomFieldsSection/RequiredCustomFieldsGate", () => ({
  useRequiredCustomFieldsGate: () => ({ blocked: false, onPendingChange: () => {} }),
}));
vi.mock("../../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: mocks.users }),
}));
vi.mock("../../../../../application/hooks/useAuth", () => ({ useAuth: () => mocks.auth }));
vi.mock("../../../../../application/hooks/useCan", () => ({ useCan: () => mocks.hasTaskEdit }));
vi.mock("../../../../../application/hooks/useModalKeyHandling", () => ({
  useModalKeyHandling: () => {},
}));

import dayjs from "dayjs";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import CreateTask from "../index";

const link = { entity_id: 1, entity_type: "policy", entity_name: "Policy One" };
const task: any = {
  id: 5,
  title: "Task 5",
  description: "Text",
  creator_id: 9,
  priority: "High",
  status: "Open",
  due_date: "2026-10-06T00:00:00.000Z",
  // 99 has left the organization, so the form cannot show them.
  assignees: [2, 3, 99],
  categories: ["a"],
  entity_links: [link],
};

const open = (mode: "create" | "edit", initialData = task) => {
  const onSuccess = vi.fn().mockResolvedValue(undefined);
  renderWithProviders(
    <CreateTask
      isOpen
      setIsOpen={vi.fn()}
      onSuccess={onSuccess}
      initialData={initialData}
      mode={mode}
    />,
  );
  return onSuccess;
};

const save = async (onSuccess: ReturnType<typeof vi.fn>) => {
  await act(async () => mocks.props.modal.onSubmit());
  await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  return onSuccess.mock.calls[0][0];
};

const edits: Array<[string, () => unknown, Record<string, unknown>]> = [
  ["title", () => mocks.props.title.onChange({ target: { value: "New" } }), { title: "New" }],
  [
    "description",
    () => mocks.props.description.onChange({ target: { value: "" } }),
    { description: "" },
  ],
  [
    "status",
    () => mocks.props.status.onChange({ target: { value: "Completed" } }),
    { status: "Completed" },
  ],
  ["categories", () => mocks.props["categories-input"].onChange([]), { categories: [] }],
  ["priority", () => mocks.props.priority.onValueChange("Low"), { priority: "Low" }],
  [
    "due date",
    () => mocks.props.datepicker.handleDateChange(dayjs("2026-11-20T12:00:00Z")),
    { due_date: "2026-11-20" },
  ],
  [
    "assignees",
    () => mocks.props["assignees-input"].onChange({}, [mocks.users[0]]),
    { assignees: ["2"] },
  ],
];

describe("CreateTask save", () => {
  beforeEach(() => {
    mocks.props = {};
    mocks.auth = { userId: 9, userRoleName: "Editor" };
    mocks.hasTaskEdit = true;
  });

  it.each(edits)("sends only the %s when only that was edited", async (_name, edit, expected) => {
    const onSuccess = open("edit");
    await act(async () => edit());
    expect(await save(onSuccess)).toEqual({ ...expected, entity_links: [link] });
  });

  it("does not send assignees that were only reordered", async () => {
    const onSuccess = open("edit");
    await act(async () => mocks.props["assignees-input"].onChange({}, [...mocks.users].reverse()));
    await act(async () => mocks.props.title.onChange({ target: { value: "New" } }));
    expect(await save(onSuccess)).toEqual({ title: "New", entity_links: [link] });
  });

  it("sends the title with a change of linked items alone", async () => {
    const onSuccess = open("edit");
    await act(async () => mocks.props.links.onChange([]));
    expect(await save(onSuccess)).toEqual({ title: "Task 5", entity_links: [] });
  });

  it("sends every field when creating, prefilled values included", async () => {
    const onSuccess = open("create", { ...task, id: undefined });
    expect(await save(onSuccess)).toEqual({
      title: "Task 5",
      description: "Text",
      priority: "High",
      status: "Open",
      due_date: dayjs(task.due_date).format("YYYY-MM-DD"),
      assignees: ["2", "3"],
      categories: ["a"],
      entity_links: [link],
    });
  });

  const lockedState = () => ({
    dueDate: mocks.props.datepicker.disabled,
    priority: mocks.props.priority.disabled,
    assignees: mocks.props["assignees-input"].disabled,
  });
  const LOCKED_HINT = "The task creator or an admin can change the locked fields.";

  it.each([
    ["the creator without task.edit", 9, "Auditor", false, false, false],
    ["an admin", 2, "Admin", true, false, false],
    ["an assigned task.edit holder", 2, "Editor", true, true, false],
    ["an assigned Auditor", 2, "Auditor", false, true, true],
  ])("locks what %s cannot change", (_who, userId, userRoleName, can, schedule, assignees) => {
    mocks.auth = { userId, userRoleName };
    mocks.hasTaskEdit = can;
    open("edit");
    expect(lockedState()).toEqual({ dueDate: schedule, priority: schedule, assignees });
    expect(Boolean(screen.queryByText(LOCKED_HINT))).toBe(schedule);
  });

  it("locks nothing when creating", () => {
    mocks.auth = { userId: 2, userRoleName: "Editor" };
    open("create");
    expect(lockedState()).toEqual({ dueDate: false, priority: false, assignees: false });
  });

  it("lets an assigned Auditor save a task without due date or listed assignees", async () => {
    mocks.auth = { userId: 2, userRoleName: "Auditor" };
    mocks.hasTaskEdit = false;
    const onSuccess = open("edit", { ...task, due_date: null, assignees: [99] });
    await act(async () => mocks.props.title.onChange({ target: { value: "New" } }));
    expect(await save(onSuccess)).toEqual({ title: "New", entity_links: [link] });
  });

  it("still requires a due date from the creator", async () => {
    const onSuccess = open("edit", { ...task, due_date: null });
    await act(async () => mocks.props.modal.onSubmit());
    expect(onSuccess).not.toHaveBeenCalled();
    expect(mocks.props.datepicker.error).toBe("Due date is required.");
  });

  it("stays open with the edits when the save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const setIsOpen = vi.fn();
    const onSuccess = vi.fn().mockRejectedValue(new Error("refused"));
    renderWithProviders(
      <CreateTask
        isOpen
        setIsOpen={setIsOpen}
        onSuccess={onSuccess}
        initialData={task}
        mode="edit"
      />,
    );
    await act(async () => mocks.props.title.onChange({ target: { value: "New" } }));
    await save(onSuccess);
    expect(setIsOpen).not.toHaveBeenCalled();
    expect(mocks.props.title.value).toBe("New");
    vi.restoreAllMocks();
  });
});
