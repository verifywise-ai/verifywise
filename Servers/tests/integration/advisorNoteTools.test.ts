jest.setTimeout(60000);

/** The advisor's note tools follow the rules of the notes API. Only Redis is faked. */
jest.mock("../../database/redis", () => ({
  __esModule: true,
  default: {
    publish: jest.fn().mockResolvedValue(1),
    setex: jest.fn().mockResolvedValue("OK"),
  },
}));

import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { availableNotesTools } from "../../advisor/functions/notesFunctions";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";

let users = 0;
const user = (orgId: number, role: number) =>
  createTestUser(orgId, role, `notes-${Date.now()}-${(users += 1)}@test.com`, "Pw1!x");

describe("advisor note tools on stored notes", () => {
  it("a note belongs to its requester, who can change it while another member cannot", async () => {
    await cleanupDatabase();
    const orgId = await createTestOrganization();
    const author = await user(orgId, 3);
    const other = await user(orgId, 3);
    const admin = await user(orgId, 1);
    const run = (name: string, requester: number, params: Record<string, unknown>) =>
      writeToolExecutors.get(name)!(
        { ...params, _userId: admin, _requesterId: requester },
        orgId,
      ) as Promise<any>;

    const { id } = await run("agent_create_note", author, {
      entity_type: "RISK",
      entity_id: "1",
      content: "first",
    });
    await run("agent_update_note", author, { note_id: id, content: "second" });
    await expect(run("agent_delete_note", other, { note_id: id })).rejects.toThrow(
      "Only the note author or admins can delete this note",
    );

    expect(
      await sequelize.query(`SELECT author_id, content FROM notes WHERE id = :id`, {
        replacements: { id },
        type: QueryTypes.SELECT,
      }),
    ).toEqual([{ author_id: author, content: "second" }]);

    await cleanupDatabase();
  });

  it("updates a note stored under an entity type only the create tool uses", async () => {
    await cleanupDatabase();
    const orgId = await createTestOrganization();
    const author = await user(orgId, 3);
    const { id } = (await writeToolExecutors.get("agent_create_note")!(
      { entity_type: "risk", entity_id: "1", content: "first", _userId: author },
      orgId,
    )) as any;
    const change = { note_id: id, content: "second", _userId: author };

    expect(await availableNotesTools.agent_update_note(change, orgId)).toMatchObject({
      confirmation_required: true,
    });
    expect(await writeToolExecutors.get("agent_update_note")!(change, orgId)).toMatchObject({
      updated: true,
    });
    await cleanupDatabase();
  });
});
