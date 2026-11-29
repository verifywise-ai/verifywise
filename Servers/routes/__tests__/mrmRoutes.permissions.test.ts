import { describe, it, expect, jest } from "@jest/globals";

// MRM writes needed only a login: each one now carries a permission check.
// Changes need model.edit; signing off a validation needs mrm.signoff;
// ingestion tokens need organization.admin.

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

import mrmRouter from "../mrm.route";

const permissionFor = (method: string, path: string) => {
  const layer = (mrmRouter as any).stack.find(
    (l: any) => l.route?.path === path && l.route.methods[method],
  );
  expect(layer).toBeDefined();
  return layer.route.stack.map((s: any) => s.handle.permissionKey).filter(Boolean);
};

describe("MRM write routes require a permission", () => {
  it.each([
    ["put", "/models/:modelId/tier", "model.edit"],
    ["post", "/models/:modelId/validations", "model.edit"],
    ["patch", "/validations/:id", "model.edit"],
    ["post", "/validations/:id/signoff", "mrm.signoff"],
    ["post", "/validations/:validationId/findings", "model.edit"],
    ["patch", "/findings/:id", "model.edit"],
    ["put", "/models/:modelId/roles", "model.edit"],
    ["post", "/models/:modelId/thresholds", "model.edit"],
    ["patch", "/thresholds/:id", "model.edit"],
    ["delete", "/thresholds/:id", "model.edit"],
    ["post", "/metric-keys", "model.edit"],
    ["post", "/models/:modelId/request-revalidation", "model.edit"],
    ["post", "/revalidation/sweep", "model.edit"],
    // Alert fields need model.edit, retention organization.admin (checked
    // per field in the handler).
    ["put", "/settings", "model.edit | organization.admin"],
    ["get", "/ingestion-tokens", "organization.admin"],
    ["post", "/ingestion-tokens", "organization.admin"],
    ["post", "/ingestion-tokens/:id/rotate", "organization.admin"],
    ["post", "/ingestion-tokens/:id/revoke", "organization.admin"],
  ])("%s %s needs %s", (method, path, key) => {
    expect(permissionFor(method, path)).toEqual([key]);
  });

  it("gates every write route", () => {
    const ungated = (mrmRouter as any).stack
      .filter((l: any) => l.route)
      .flatMap((l: any) =>
        Object.keys(l.route.methods)
          .filter((m) => m !== "get")
          .map((m) => ({ m, path: l.route.path, stack: l.route.stack })),
      )
      .filter((r: any) => !r.stack.some((s: any) => s.handle.permissionKey))
      .map((r: any) => `${r.m} ${r.path}`);
    expect(ungated).toEqual([]);
  });

  it.each([
    ["get", "/tiering"],
    ["get", "/validations"],
    ["get", "/findings"],
    ["get", "/models/:modelId/roles"],
    ["get", "/thresholds"],
    ["get", "/metric-keys"],
    ["get", "/models/:modelId/monitoring"],
    ["get", "/attestation/summary"],
    ["get", "/settings"],
  ])("%s %s stays readable without a permission key", (method, path) => {
    expect(permissionFor(method, path)).toEqual([]);
  });
});
