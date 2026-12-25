import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../services/aiDetection.service", () => ({
  cancelScan: jest.fn(),
  startScan: jest.fn(),
  updateFindingGovernanceStatus: jest.fn(),
}));
jest.mock("../../../utils/aiDetection.utils", () => ({
  getScanByIdQuery: jest.fn(async () => ({ id: 7, status: "scanning", triggered_by: 5 })),
  updateScanProgressQuery: jest.fn(),
}));
jest.mock("../../../utils/aiDetectionRepository.utils", () => ({
  getRepositoryByIdQuery: jest.fn(),
}));
jest.mock("../../../utils/userPermission.utils", () => ({
  getUserRoleInOrganization: jest.fn(),
}));
jest.mock("../../../utils/rolePermissions.utils", () => ({ roleInfoHasPermission: jest.fn() }));
jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));

import * as service from "../../../services/aiDetection.service";
import * as repositoryUtils from "../../../utils/aiDetectionRepository.utils";
import * as userPermission from "../../../utils/userPermission.utils";
import * as rolePermissions from "../../../utils/rolePermissions.utils";
import "../../functions/aiDetectionFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

type AnyMock = jest.Mock<any>;
const cancel = service.cancelScan as unknown as AnyMock;
const roleOf = userPermission.getUserRoleInOrganization as unknown as AnyMock;
const may = rolePermissions.roleInfoHasPermission as unknown as AnyMock;
const repository = repositoryUtils.getRepositoryByIdQuery as unknown as AnyMock;

describe("agent_cancel_ai_detection_scan executor", () => {
  const execute = writeToolExecutors.get("agent_cancel_ai_detection_scan")!;

  beforeEach(() => {
    jest.clearAllMocks();
    roleOf.mockResolvedValue({ id: 3, name: "Editor" });
    may.mockResolvedValue(true);
    cancel.mockResolvedValue({
      id: 7,
      status: "cancelled",
      message: "Scan cancelled successfully",
    });
  });

  it("cancels through the service as the requester, not the approver", async () => {
    const result = await execute({ scan_id: 7, _userId: 9, _requesterId: 5 }, 4);

    expect(roleOf).toHaveBeenCalledWith(4, 5);
    expect(may).toHaveBeenCalledWith(4, { id: 3, name: "Editor" }, "aiDetection.edit");
    expect(cancel).toHaveBeenCalledWith(7, { userId: 5, role: "Editor", organizationId: 4 });
    expect(result).toMatchObject({ status: "cancelled" });
  });

  it.each([
    ["has no role in the organization", undefined, true],
    ["may not manage AI detection", { id: 4, name: "Auditor" }, false],
  ])("refuses a requester who %s", async (_why, role, allowed) => {
    roleOf.mockResolvedValue(role);
    may.mockResolvedValue(allowed);

    const result = await execute({ scan_id: 7, _userId: 9 }, 4);

    expect(result).toMatchObject({ success: false });
    expect(cancel).not.toHaveBeenCalled();
  });
});

it("starts a scan the advisor asks for under the requester, who can then cancel it", async () => {
  const start = writeToolExecutors.get("agent_start_ai_detection_scan")!;
  roleOf.mockResolvedValue({ id: 3, name: "Editor" });
  may.mockResolvedValue(true);
  repository.mockResolvedValue({ repository_url: "https://github.com/acme/app" });
  (service.startScan as unknown as AnyMock).mockResolvedValue({ id: 7, status: "pending" });

  await start({ repository_id: 3, _userId: 9, _requesterId: 5 }, 4);

  expect(service.startScan).toHaveBeenCalledWith(
    "https://github.com/acme/app",
    { userId: 5, role: "Editor", organizationId: 4 },
    { repositoryId: 3, triggeredByType: "manual" },
  );
});
