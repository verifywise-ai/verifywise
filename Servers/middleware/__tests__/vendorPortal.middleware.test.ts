const mockResolve = jest.fn();
jest.mock("../../services/vendorAssessments/portalAccess.service", () => ({
  resolveSession: (...args: unknown[]) => mockResolve(...args),
}));

import { authenticateVendorPortal, getPortalSession } from "../vendorPortal.middleware";

const SESSION = { assessmentId: 41, organizationId: 7, contactRef: "ref" };

function call(authorization?: string) {
  const req = { headers: { authorization }, t: (key: string) => key };
  const res = {
    locals: {} as Record<string, unknown>,
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  const next = jest.fn();
  return { req, res, next, done: authenticateVendorPortal(req as never, res as never, next) };
}

describe("authenticateVendorPortal", () => {
  beforeEach(() => {
    mockResolve.mockReset();
  });

  it("puts the session on the response and goes on", async () => {
    mockResolve.mockResolvedValue(SESSION);
    const { res, next, done } = call("Bearer portal-token");
    await done;
    expect(mockResolve).toHaveBeenCalledWith("portal-token");
    expect(next).toHaveBeenCalledTimes(1);
    expect(getPortalSession(res as never)).toEqual(SESSION);
    expect(res.status).not.toHaveBeenCalled();
  });

  it.each([[undefined], [""], ["portal-token"], ["Basic portal-token"], ["bearer portal-token"]])(
    "answers 401 without a bearer token: %p",
    async (authorization) => {
      mockResolve.mockResolvedValue(SESSION);
      const { res, next, done } = call(authorization);
      await done;
      expect(mockResolve).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
      expect(res.locals.vendorPortal).toBeUndefined();
    },
  );

  it("answers the same 401 when the session does not resolve", async () => {
    mockResolve.mockResolvedValue(null);
    const { res, next, done } = call("Bearer expired-or-revoked");
    await done;
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("answers 500 and lets nothing through when the check itself fails", async () => {
    mockResolve.mockRejectedValue(new Error("database down"));
    const { res, next, done } = call("Bearer portal-token");
    await done;
    expect(res.status).toHaveBeenCalledWith(500);
    expect(next).not.toHaveBeenCalled();
  });
});
