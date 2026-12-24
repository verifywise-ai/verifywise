import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../utils/notes.utils", () => ({
  getNoteByIdQuery: jest.fn(),
  createNewNoteQuery: jest.fn(),
  updateNoteContentQuery: jest.fn(),
  deleteNoteByIdQuery: jest.fn(),
}));
jest.mock("../../../domain.layer/models/notes/notes.model", () => ({
  NotesModel: { build: jest.fn((data: unknown) => data) },
  NotesAttachedToEnum: {},
}));
jest.mock("../../../utils/userPermission.utils", () => ({
  getUserRoleInOrganization: jest.fn(),
}));
jest.mock("../../../utils/logger/logHelper", () => ({
  logFailure: jest.fn(),
  logProcessing: jest.fn(),
  logSuccess: jest.fn(),
}));
jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn(async () => []) } }));

import * as notesUtils from "../../../utils/notes.utils";
import * as userPermission from "../../../utils/userPermission.utils";
import { availableNotesTools } from "../../functions/notesFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

type AnyMock = jest.Mock<any>;
const byId = notesUtils.getNoteByIdQuery as unknown as AnyMock;
const create = notesUtils.createNewNoteQuery as unknown as AnyMock;
const update = notesUtils.updateNoteContentQuery as unknown as AnyMock;
const remove = notesUtils.deleteNoteByIdQuery as unknown as AnyMock;
const roleOf = userPermission.getUserRoleInOrganization as unknown as AnyMock;

const AUTHOR = 5;
const OTHER = 6;
const ADMIN = 9;
const ROLES: Record<number, string> = { [AUTHOR]: "Editor", [OTHER]: "Editor", [ADMIN]: "Admin" };

const note = () => {
  const n: any = {
    id: 1,
    content: "old",
    author_id: AUTHOR,
    isAuthoredBy: (id: number) => id === AUTHOR,
    updateContent: async (content: string) => {
      n.content = content;
    },
    validateNoteData: async () => undefined,
  };
  return n;
};

const run = (name: string, params: Record<string, unknown>) =>
  writeToolExecutors.get(name)!(params, 4) as Promise<any>;

beforeEach(() => {
  jest.clearAllMocks();
  roleOf.mockImplementation(async (_org: number, id: number) =>
    ROLES[id] ? { name: ROLES[id] } : undefined,
  );
  byId.mockImplementation(async () => note());
  update.mockImplementation(async (id: number) => ({ id }));
  remove.mockResolvedValue(1);
  create.mockResolvedValue({ id: 2 });
});

describe.each([
  ["agent_update_note", "update", { note_id: 1, content: "new" }],
  ["agent_delete_note", "delete", { note_id: 1 }],
])("%s runs as the requester", (tool, verb, params) => {
  const written = () => (verb === "update" ? update : remove);

  it("refuses another member's note even when an Admin approved it", async () => {
    await expect(run(tool, { ...params, _userId: ADMIN, _requesterId: OTHER })).rejects.toThrow(
      `Only the note author or admins can ${verb} this note`,
    );
    expect(written()).not.toHaveBeenCalled();
  });

  it.each([AUTHOR, ADMIN])("lets user %d through", async (requester) => {
    await run(tool, { ...params, _userId: ADMIN, _requesterId: requester });
    expect(written()).toHaveBeenCalled();
  });

  it("refuses an author who is no longer a member", async () => {
    roleOf.mockResolvedValue(undefined);
    const result = await run(tool, { ...params, _userId: ADMIN, _requesterId: AUTHOR });
    expect(result).toMatchObject({ success: false });
    expect(written()).not.toHaveBeenCalled();
  });

  it("reports a missing note as not found", async () => {
    byId.mockResolvedValue(null);
    await expect(run(tool, { ...params, _userId: ADMIN })).rejects.toThrow("not found");
    expect(written()).not.toHaveBeenCalled();
  });

  it("is refused before an approval is asked for when it cannot run", async () => {
    const call = (availableNotesTools as any)[tool];
    await expect(call({ ...params, _userId: OTHER }, 4)).resolves.toEqual({
      success: false,
      message: `Only the note author or admins can ${verb} this note`,
    });
    roleOf.mockResolvedValueOnce(undefined);
    await expect(call({ ...params, _userId: AUTHOR }, 4)).resolves.toEqual({
      success: false,
      message: `Only the note author or admins can ${verb} this note`,
    });
    byId.mockResolvedValue(null);
    await expect(call({ ...params, _userId: AUTHOR }, 4)).resolves.toEqual({
      success: false,
      message: "Note with ID 1 not found",
    });
  });
});

describe("agent note content and author", () => {
  it("sanitizes updated content", async () => {
    const stored = note();
    byId.mockResolvedValue(stored);
    await run("agent_update_note", {
      note_id: 1,
      content: "ok<script>x()</script>",
      _userId: AUTHOR,
    });
    expect(stored.content).toBe("ok");
  });

  it("counts the characters sent, as the service does, before an approval is asked for", async () => {
    const content = "a".repeat(4000) + `<script>${"b".repeat(2000)}</script>`;
    await expect(
      (availableNotesTools as any).agent_update_note({ note_id: 1, content, _userId: AUTHOR }, 4),
    ).resolves.toEqual({ success: false, message: "Note content cannot exceed 5000 characters" });
  });

  it("creates a note that belongs to the requester, not the approver", async () => {
    await run("agent_create_note", {
      entity_type: "RISK",
      entity_id: "1",
      content: "c",
      _userId: ADMIN,
      _requesterId: AUTHOR,
    });
    expect(create.mock.calls[0][0]).toMatchObject({ author_id: AUTHOR });
  });
});

describe("updateNoteContentQuery", () => {
  it("fails instead of returning an unsaved note when no row is there", async () => {
    const real = jest.requireActual("../../../utils/notes.utils") as typeof notesUtils;
    await expect(real.updateNoteContentQuery(1, { content: "x" } as any, 4)).rejects.toThrow(
      "Note with ID 1 not found",
    );
  });
});
