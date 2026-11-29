import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { renderWithProviders } from "../../../../test/renderWithProviders";

const USERS = vi.hoisted(() => [
  {
    id: 1,
    name: "Self",
    surname: "Admin",
    email: "self@example.com",
    role_id: 1,
    role_name: "Admin",
    created_at: "2026-01-01T00:00:00Z",
    last_login: "2026-11-01T00:00:00Z",
    organization_id: 4,
    organization_name: "Acme",
  },
  {
    id: 9,
    name: "Ada",
    surname: "Lovelace",
    email: "ada@example.com",
    role_id: 3,
    role_name: "Editor",
    created_at: "2026-01-01T00:00:00Z",
    last_login: "2026-11-01T00:00:00Z",
    organization_id: 4,
    organization_name: "Acme",
  },
]);

vi.mock("../../../../application/repository/superAdmin.repository", () => ({
  getAllUsers: vi.fn().mockResolvedValue({ data: { data: USERS } }),
  getOrgUsers: vi.fn().mockResolvedValue({ data: { data: USERS } }),
  getOrgInvitations: vi.fn().mockResolvedValue({ data: { data: [] } }),
  getOrganizations: vi.fn().mockResolvedValue({ data: { data: [] } }),
  removeOrgUser: vi.fn(),
  updateUser: vi.fn(),
  inviteUserToOrg: vi.fn(),
  createUserInOrg: vi.fn(),
  checkEmailExists: vi.fn(),
}));
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userId: 1, isSuperAdmin: true }),
}));
// The page header's action buttons ask for permissions; not under test here.
vi.mock("../../../../application/hooks/useCan", () => ({
  useCan: () => true,
  useCanCheck: () => () => true,
  usePermissionsSettled: () => true,
}));
vi.mock("../../../../application/hooks/useFormattedDate", () => ({
  default: () => (date: string) => date,
}));
// The modal has its own tests; here only which user it opens for matters.
vi.mock("../../../components/SuperAdmin/ResetPasswordLinkModal", () => ({
  default: ({ target }: { target: { email: string } | null }) =>
    target ? <div data-testid="reset-modal">{target.email}</div> : null,
}));
vi.mock("../../../components/Modals/StandardModal", () => ({
  default: () => null,
}));

import AllUsers from "../AllUsers/index";
import Users from "../Users/index";

const rowOf = async (email: string) => (await screen.findByText(email)).closest("tr")!;
/** Opens the row's gear menu (RowActionsMenu, labelled "Actions for <name>"). */
const openRowMenu = async (row: HTMLElement) =>
  userEvent.click(within(row).getByRole("button", { name: /^Actions for / }));

describe.each([
  ["All users", () => renderWithProviders(<AllUsers />, { route: "/super-admin/users" })],
  [
    "Organization users",
    () =>
      renderWithProviders(
        <Routes>
          <Route path="/super-admin/organizations/:id/users" element={<Users />} />
        </Routes>,
        { route: "/super-admin/organizations/4/users" },
      ),
  ],
])("%s page: Reset password action", (_name, render) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens the reset modal for the row's user", async () => {
    render();
    const row = await rowOf("ada@example.com");

    await openRowMenu(row);
    await userEvent.click(screen.getByRole("menuitem", { name: "Reset password" }));

    expect(screen.getByTestId("reset-modal")).toHaveTextContent("ada@example.com");
  });

  it("hides the action on the signed-in super admin's own row", async () => {
    render();
    const row = await rowOf("self@example.com");

    await openRowMenu(row);
    expect(screen.queryByRole("menuitem", { name: "Reset password" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^Remove/ })).toBeInTheDocument();
  });
});
