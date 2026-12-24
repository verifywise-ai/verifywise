import { updateScanProgressQuery } from "../../../utils/aiDetection.utils";
import { cancelScan } from "../../aiDetection.service";
import { sequelize } from "../../../database/db";

jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const query = sequelize.query as unknown as jest.Mock;
const sql = () => query.mock.calls[query.mock.calls.length - 1][0] as string;

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValue([[], 0]);
});

describe("a scan's final status", () => {
  it.each(["cloning", "scanning", "completed", "failed"] as const)(
    "'%s' never replaces 'cancelled'",
    async (status) => {
      expect(await updateScanProgressQuery(1, { status }, 4)).toBeNull();
      expect(sql()).toContain("AND status <> 'cancelled'");
    },
  );

  it("'cancelled' never replaces a finished scan", async () => {
    await updateScanProgressQuery(1, { status: "cancelled" }, 4);
    expect(sql()).toContain("AND status NOT IN ('completed', 'failed')");
  });

  it("leaves progress-only updates unguarded", async () => {
    await updateScanProgressQuery(1, { files_scanned: 3 }, 4);
    expect(sql()).not.toMatch(/AND status/);
  });

  it("refuses a cancel when the scan finished between the check and the write", async () => {
    query.mockResolvedValueOnce([{ id: 1, status: "scanning", triggered_by: 5 }]);
    await expect(cancelScan(1, { userId: 5, role: "Editor", organizationId: 4 })).rejects.toThrow(
      "This scan has already finished and cannot be cancelled",
    );
  });
});
