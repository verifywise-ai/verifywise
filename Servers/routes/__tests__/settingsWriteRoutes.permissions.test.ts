import { describe, it, expect, jest } from "@jest/globals";

// Automations, the AI Trust Centre, MRM ingestion tokens and CE marking edits
// needed only a login: each write route below must carry a permission check.

jest.mock("../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: jest.fn((_req: any, _res: any, next: any) => next()),
}));
jest.mock("../../middleware/accessControl.middleware", () => ({
  __esModule: true,
  default: jest.fn((permission: string) => {
    const mw: any = (_req: any, _res: any, next: any) => next();
    mw.permissionKey = permission;
    return mw;
  }),
  authorizeAny: jest.fn((...permissions: string[]) => {
    const mw: any = (_req: any, _res: any, next: any) => next();
    mw.permissionKey = permissions.join(" | ");
    return mw;
  }),
}));

import automationRouter from "../automation.route";
import aiTrustCentreRouter from "../aiTrustCentre.route";
import mrmRouter from "../mrm.route";
import ceMarkingRouter from "../ceMarking.route";

const permissionFor = (router: any, method: string, path: string) => {
  const layer = router.stack.find((l: any) => l.route?.path === path && l.route.methods[method]);
  expect(layer).toBeDefined();
  return layer.route.stack.map((s: any) => s.handle.permissionKey).filter(Boolean);
};

describe("settings write routes require a permission", () => {
  it.each([
    ["automation", automationRouter, "post", "/", "automation.edit"],
    ["automation", automationRouter, "put", "/:id", "automation.edit"],
    ["automation", automationRouter, "delete", "/:id", "automation.edit"],
    ["trust centre", aiTrustCentreRouter, "post", "/resources", "organization.admin"],
    ["trust centre", aiTrustCentreRouter, "post", "/subprocessors", "organization.admin"],
    ["trust centre", aiTrustCentreRouter, "post", "/logo", "organization.admin"],
    ["trust centre", aiTrustCentreRouter, "put", "/overview", "organization.admin"],
    ["trust centre", aiTrustCentreRouter, "put", "/resources/:id", "organization.admin"],
    ["trust centre", aiTrustCentreRouter, "put", "/subprocessors/:id", "organization.admin"],
    ["trust centre", aiTrustCentreRouter, "delete", "/logo", "organization.admin"],
    ["trust centre", aiTrustCentreRouter, "delete", "/resources/:id", "organization.admin"],
    ["trust centre", aiTrustCentreRouter, "delete", "/subprocessors/:id", "organization.admin"],
    ["MRM ingestion token", mrmRouter, "get", "/ingestion-tokens", "organization.admin"],
    ["MRM ingestion token", mrmRouter, "post", "/ingestion-tokens", "organization.admin"],
    [
      "MRM ingestion token",
      mrmRouter,
      "post",
      "/ingestion-tokens/:id/rotate",
      "organization.admin",
    ],
    [
      "MRM ingestion token",
      mrmRouter,
      "post",
      "/ingestion-tokens/:id/revoke",
      "organization.admin",
    ],
    ["CE marking", ceMarkingRouter, "put", "/:projectId", "useCase.edit"],
  ])("%s %s %s needs %s", (_area, router, method, path, key) => {
    expect(permissionFor(router, method as string, path as string)).toEqual([key]);
  });

  it.each([
    ["automation", automationRouter, "get", "/"],
    ["trust centre", aiTrustCentreRouter, "get", "/overview"],
    ["CE marking", ceMarkingRouter, "get", "/:projectId"],
  ])("%s %s %s stays readable without a permission key", (_area, router, method, path) => {
    expect(permissionFor(router, method as string, path as string)).toEqual([]);
  });
});
