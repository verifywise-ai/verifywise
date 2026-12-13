import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { Request, RequestHandler, Response } from "express";

jest.mock("../../utils/rolePermissions.utils", () => ({ requestHasPermission: jest.fn() }));
jest.mock("../../utils/fileLinkTarget.utils", () => ({
  getFileLinkTypeQuery: jest.fn(),
  isFrameworkLinkType: (type: string) => type === "eu_ai_act",
  useCaseOfFileLinkTarget: jest.fn(),
}));
jest.mock("../projectAccess.middleware", () => ({
  requireUseCaseAccessVia: jest.fn(() => jest.fn()),
}));

import { requireFileAttachAccess, requireFileDetachAccess } from "../fileLinkAccess.middleware";
import { requestHasPermission } from "../../utils/rolePermissions.utils";
import { getFileLinkTypeQuery } from "../../utils/fileLinkTarget.utils";

type AsyncMock = jest.Mock<(...args: any[]) => Promise<any>>;
const hasPermission = requestHasPermission as unknown as AsyncMock;
const linkType = getFileLinkTypeQuery as unknown as AsyncMock;

const run = async (handler: RequestHandler, body: Record<string, unknown>) => {
  const req = {
    organizationId: 3,
    role: "Auditor",
    t: (key: string) => key,
    body: {
      file_id: "8",
      framework_type: "eu_ai_act",
      entity_type: "subcontrol",
      entity_id: 5,
      ...body,
    },
  } as unknown as Request;
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res) as unknown as Response["status"];
  res.json = jest.fn().mockReturnValue(res) as unknown as Response["json"];
  const next = jest.fn();
  await handler(req, res as Response, next);
  return { res, next };
};

describe("fileLinkAccess middleware", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    hasPermission.mockResolvedValue(true);
  });

  const askedFor = () => hasPermission.mock.calls.map((call) => call[1]);

  it("attach asks for the permission of the link type in the body", async () => {
    await run(requireFileAttachAccess[0], {});
    await run(requireFileAttachAccess[0], { link_type: "evidence" });
    await run(requireFileAttachAccess[0], { link_type: "feedback" });
    expect(askedFor()).toEqual(["framework.edit", "framework.edit", "framework.audit"]);
  });

  it("only EU AI Act subcontrols have feedback files", async () => {
    const iso = { framework_type: "iso_42001", entity_type: "subclause", link_type: "feedback" };
    linkType.mockResolvedValue("feedback");
    await run(requireFileAttachAccess[0], iso);
    await run(requireFileDetachAccess[0], iso);
    expect(askedFor()).toEqual(["framework.edit", "framework.edit"]);
  });

  it("detach asks for the permission of the stored link type", async () => {
    linkType.mockResolvedValueOnce("feedback").mockResolvedValueOnce(null);
    await run(requireFileDetachAccess[0], {});
    await run(requireFileDetachAccess[0], { link_type: "feedback" });
    // An id that cannot name a link is not looked up.
    await run(requireFileDetachAccess[0], { file_id: "8abc" });
    expect(askedFor()).toEqual(["framework.audit", "framework.edit", "framework.edit"]);
    expect(linkType).toHaveBeenCalledTimes(2);
    expect(linkType).toHaveBeenCalledWith(
      { fileId: 8, frameworkType: "eu_ai_act", entityType: "subcontrol", entityId: 5 },
      3,
    );
  });

  it("detach answers 404 for a link that is not framework evidence", async () => {
    const fria = await run(requireFileDetachAccess[1], { framework_type: "fria" });
    expect(fria.res.status).toHaveBeenCalledWith(404);
    expect(fria.next).not.toHaveBeenCalled();
    const framework = await run(requireFileDetachAccess[1], {});
    expect(framework.next).toHaveBeenCalledWith();
  });

  it("answers 403 without the permission", async () => {
    hasPermission.mockResolvedValue(false);
    const { res, next } = await run(requireFileAttachAccess[0], {});
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("passes a failed check to the error handler", async () => {
    const error = new Error("db down");
    linkType.mockRejectedValue(error);
    const { next } = await run(requireFileDetachAccess[0], {});
    expect(next).toHaveBeenCalledWith(error);
  });
});
