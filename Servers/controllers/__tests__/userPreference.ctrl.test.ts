/**
 * User preferences are personal: a caller reads, creates and changes only
 * their own. Another user's id answers 403 before any query or transaction.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../utils/userPreference.utils", () => ({
  createNewUserPreferencesQuery: jest.fn(),
  getPreferencesByUserQuery: jest.fn(),
  updateUserPreferencesByIdQuery: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logSuccess: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../utils/logger/dbLogger", () => ({
  logEvent: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (d: any) => ({ message: "OK", data: d }),
    201: (d: any) => ({ message: "Created", data: d }),
    202: (d: any) => ({ message: "Accepted", data: d }),
    204: (d: any) => ({ message: "No Content", data: d }),
    400: (d: any) => ({ message: "Bad Request", data: d }),
    403: (d: any) => ({ message: "Forbidden", data: d }),
    404: (d: any) => ({ message: "Not Found", data: d }),
    409: (d: any) => ({ message: "Conflict", data: d }),
    500: (d: any) => ({ message: "Internal Server Error", data: d }),
  },
}));
jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn<any>().mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }),
  },
}));
jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, err: any) => (err as Error).message),
}));

import {
  createUserPreferences,
  getPreferencesByUser,
  updateUserPreferences,
} from "../userPreference.ctrl";
import {
  createNewUserPreferencesQuery,
  getPreferencesByUserQuery,
  updateUserPreferencesByIdQuery,
} from "../../utils/userPreference.utils";
import { sequelize } from "../../database/db";

const mockGet = getPreferencesByUserQuery as unknown as jest.Mock<(...args: any[]) => any>;
const mockCreate = createNewUserPreferencesQuery as unknown as jest.Mock<(...args: any[]) => any>;
const mockUpdate = updateUserPreferencesByIdQuery as unknown as jest.Mock<(...args: any[]) => any>;
const mockTransaction = sequelize.transaction as unknown as jest.Mock<(...args: any[]) => any>;

function createReq(overrides: Record<string, unknown> = {}): any {
  return {
    userId: 1,
    organizationId: 1,
    role: "Auditor",
    t: (k: string) => k,
    body: {},
    params: {},
    ...overrides,
  };
}
function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("userPreference.ctrl", () => {
  it("reads the caller's own preferences", async () => {
    mockGet.mockResolvedValue({ toJSON: () => ({ user_id: 1 }) });
    const res = createRes();
    await getPreferencesByUser(createReq({ params: { userId: "1" } }), res);
    expect(mockGet).toHaveBeenCalledWith(1);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("refuses to read another user's preferences", async () => {
    const res = createRes();
    await getPreferencesByUser(createReq({ params: { userId: "2" } }), res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("refuses to create preferences for another user", async () => {
    const res = createRes();
    await createUserPreferences(
      createReq({ body: { user_id: 2, date_format: "DD/MM/YYYY" } }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("refuses to change another user's preferences", async () => {
    const res = createRes();
    await updateUserPreferences(
      createReq({ params: { userId: "2" }, body: { language: "de" } }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("answers 400 for a missing field without opening a transaction", async () => {
    const res = createRes();
    await createUserPreferences(createReq({ body: { user_id: 1 } }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
