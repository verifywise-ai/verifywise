import { renderHook } from "@testing-library/react";

const navigate = vi.fn();
const dispatch = vi.fn();
vi.mock("react-router", () => ({ useNavigate: () => navigate }));
vi.mock("react-redux", () => ({ useDispatch: () => dispatch }));
const { startSession } = vi.hoisted(() => ({ startSession: vi.fn() }));
vi.mock("../../utils/clearSession", () => ({ startSession }));
const { logEngine, getAuthSession } = vi.hoisted(() => ({
  logEngine: vi.fn(),
  getAuthSession: vi.fn(),
}));
vi.mock("../../tools/log.engine", () => ({ logEngine }));
vi.mock("../../repository/auth.repository", () => ({ getAuthSession }));

import { useStartLoginSession } from "../useStartLoginSession";
import { rememberMcpAuthorization } from "../../utils/mcpAuthorizeReturn";

const claims = {
  id: 1,
  roleName: "Admin",
  organizationId: 3,
  tenantId: "tenant-3",
  isSuperAdmin: false,
};
const session = { token: "t", isSuperAdmin: false } as Parameters<
  ReturnType<typeof useStartLoginSession>
>[0];

describe("useStartLoginSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    getAuthSession.mockResolvedValue(claims);
  });

  it("starts the session with claims from GET /v1/auth/session and lands on the home page", async () => {
    await renderHook(() => useStartLoginSession()).result.current(session, false);
    expect(startSession).toHaveBeenCalledWith(dispatch, claims);
    expect(navigate).toHaveBeenCalledWith("/");
  });

  /** Logging in to answer an MCP client's sign-in goes back to the consent page. */
  it("returns to a pending MCP consent page", async () => {
    rememberMcpAuthorization("/mcp/authorize?request=abc");
    await renderHook(() => useStartLoginSession()).result.current(session, false);
    expect(navigate).toHaveBeenCalledWith("/mcp/authorize?request=abc");
  });

  it("sends a bootstrap super admin without an organization to /super-admin", async () => {
    getAuthSession.mockResolvedValue({
      ...claims,
      roleName: "SuperAdmin",
      organizationId: null,
      tenantId: null,
      isSuperAdmin: true,
    });
    await renderHook(() => useStartLoginSession()).result.current(
      { ...session, isSuperAdmin: true },
      false,
    );
    expect(navigate).toHaveBeenCalledWith("/super-admin");
  });

  it("returns a super admin without an organization to the MCP page too, not /super-admin", async () => {
    getAuthSession.mockResolvedValue({
      ...claims,
      roleName: "SuperAdmin",
      organizationId: null,
      tenantId: null,
      isSuperAdmin: true,
    });
    rememberMcpAuthorization("/mcp/authorize?request=abc");
    await renderHook(() => useStartLoginSession()).result.current(
      { ...session, isSuperAdmin: true },
      false,
    );
    expect(navigate).toHaveBeenCalledWith("/mcp/authorize?request=abc");
  });
});
