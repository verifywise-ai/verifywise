import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));
jest.mock("../../../utils/userPermission.utils", () => ({
  ...(jest.requireActual("../../../utils/userPermission.utils") as object),
  getUserRoleInOrganization: jest.fn(),
}));

import { sequelize } from "../../../database/db";
import { getUserRoleInOrganization } from "../../../utils/userPermission.utils";
import { availableFileManagementTools } from "../../functions/fileManagementFunctions";
import { availableModelInventoryTools } from "../../functions/modelInventoryFunctions";
import { availableVirtualFolderTools } from "../../functions/virtualFolderFunctions";

const mockQuery = sequelize.query as unknown as jest.Mock<any>;
const roleOf = getUserRoleInOrganization as unknown as jest.Mock<any>;
const tools: Record<string, Function> = {
  ...availableFileManagementTools,
  ...availableModelInventoryTools,
  ...availableVirtualFolderTools,
};

const noFiles = { files: [], total: 0 };
const notFound = { message: "File not found.", file_id: 5 };
/** Each tool, its parameters and what it returns when there is nothing to show. */
const READS: [string, Record<string, unknown>, unknown][] = [
  ["fetch_files", {}, noFiles],
  ["fetch_files", { project_id: 3 }, noFiles],
  ["fetch_files", { entity_type: "File Manager" }, noFiles],
  ["get_file_detail", { file_id: 5 }, notFound],
  ["get_file_change_history", { file_id: 5 }, notFound],
  [
    "get_files_by_entity",
    { entity_type: "project", entity_id: 3 },
    { entity_type: "project", entity_id: 3, ...noFiles },
  ],
  [
    "get_file_analytics",
    {},
    {
      totals: { total_files: 0, total_size_bytes: 0 },
      by_project: [],
      by_type: [],
      by_source: [],
      uncategorized_files: 0,
    },
  ],
  [
    "get_file_executive_summary",
    {},
    {
      total_files: 0,
      total_storage_bytes: 0,
      uncategorized_files: 0,
      recent_uploads_7d: 0,
      total_folders: 0,
      top_uploaders: [],
    },
  ],
  ["list_files_for_model", { model_id: 2 }, []],
  ["fetch_virtual_folders", {}, { folders: [], total: 0 }],
  ["get_folder_tree", {}, { tree: [], total_root_folders: 0 }],
  ["get_folder_files", { folder_id: 8 }, { folder_id: 8, ...noFiles }],
  ["get_uncategorized_files", {}, noFiles],
];

beforeEach(() => {
  jest.clearAllMocks();
  roleOf.mockResolvedValue({ id: 3, name: "Editor", organizationId: null });
  // Raw queries answer [rows, metadata]; typed SELECTs answer the rows.
  mockQuery.mockImplementation(async (_sql: string, options: any) =>
    options?.type || options?.mapToModel ? [] : [[], 0],
  );
});

describe("advisor file reads show what the acting user can open", () => {
  it.each(READS)("%s %j filters every query by the file rule", async (tool, params) => {
    await tools[tool]({ ...params, _userId: 9 }, 4);

    expect(roleOf).toHaveBeenCalledWith(4, 9);
    expect(mockQuery).toHaveBeenCalled();
    for (const [sql, options] of mockQuery.mock.calls as [string, any][]) {
      expect(sql).toContain("f.uploaded_by = :fileAccessUserId");
      expect(options.replacements.fileAccessUserId).toBe(9);
    }
  });

  it.each(READS)("%s %j adds no file rule for an Admin", async (tool, params) => {
    roleOf.mockResolvedValue({ id: 1, name: "Admin", organizationId: null });
    await tools[tool]({ ...params, _userId: 9 }, 4);

    expect(mockQuery).toHaveBeenCalled();
    for (const [sql] of mockQuery.mock.calls as [string][]) {
      expect(sql).not.toContain(":fileAccessUserId");
    }
  });

  it.each(READS)("%s %j shows nothing without a user", async (tool, params, nothing) => {
    expect(await tools[tool](params, 4)).toEqual(nothing);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each(READS)(
    "%s %j shows nothing to a user outside the organization",
    async (tool, params, nothing) => {
      roleOf.mockResolvedValue(undefined);
      expect(await tools[tool]({ ...params, _userId: 9 }, 4)).toEqual(nothing);
      expect(mockQuery).not.toHaveBeenCalled();
    },
  );
});
