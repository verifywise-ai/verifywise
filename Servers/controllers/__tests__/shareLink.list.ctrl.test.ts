import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: new Proxy({}, { get: () => (data: unknown) => data }),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/logger/dbLogger", () => ({ logEvent: jest.fn() }));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(),
}));
jest.mock("../../utils/i18n.utils", () => ({ translateError: jest.fn() }));
jest.mock("../../utils/rolePermissions.utils", () => ({
  requestHasPermission: jest.fn(),
}));

import { getShareLinksForResource } from "../shareLink.ctrl";
import { sequelize } from "../../database/db";
import { requestHasPermission } from "../../utils/rolePermissions.utils";

const queryMock = sequelize.query as unknown as jest.Mock<any>;
const permissionMock = requestHasPermission as unknown as jest.Mock<any>;

const link = (id: number, created_by: number) => ({
  id,
  share_token: `tok-${id}`,
  resource_type: "model",
  resource_id: 0,
  created_by,
  settings: {},
  is_enabled: true,
  expires_at: null,
});

const list = async () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  await getShareLinksForResource(
    {
      params: { resourceType: "model", resourceId: "0" },
      organizationId: 9,
      userId: 2,
      t: (s: string) => s,
    } as any,
    res,
  );
  return res.json.mock.calls[0][0] as any[];
};

describe("the list of a resource's share links", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    queryMock.mockResolvedValue([link(1, 1), link(2, 2)]);
  });

  it("keeps every row but gives the token and URL of the caller's own links only", async () => {
    permissionMock.mockResolvedValue(false);

    const [theirs, mine] = await list();

    expect(permissionMock).toHaveBeenCalledWith(expect.anything(), "organization.admin");
    expect(mine).toMatchObject({ id: 2, created_by: 2, share_token: "tok-2" });
    expect(mine.shareable_url).toContain("/shared/models/tok-2");
    expect(theirs).toMatchObject({ id: 1, created_by: 1, is_enabled: true, is_valid: true });
    expect(theirs).not.toHaveProperty("share_token");
    expect(theirs).not.toHaveProperty("shareable_url");
  });

  it("gives every token to somebody who manages the organization", async () => {
    permissionMock.mockResolvedValue(true);

    expect((await list()).map((l) => l.share_token)).toEqual(["tok-1", "tok-2"]);
  });
});
