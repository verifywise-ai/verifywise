import { vi } from "vitest";
import { Route, Routes } from "react-router";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

const repo = vi.hoisted(() => ({
  getOrganizations: vi.fn(),
  createOrganization: vi.fn(),
  createOrgWithUser: vi.fn(),
  deleteOrganization: vi.fn(),
  updateOrganization: vi.fn(),
  getOrgUsers: vi.fn(),
  getOrgInvitations: vi.fn(),
  inviteUserToOrg: vi.fn(),
  createUserInOrg: vi.fn(),
  removeOrgUser: vi.fn(),
  resendOrgInvitation: vi.fn(),
  revokeOrgInvitation: vi.fn(),
  getAllUsers: vi.fn(),
  deleteUserAccount: vi.fn(),
  updateUser: vi.fn(),
  checkEmailExists: vi.fn(),
}));
const { showAlert } = vi.hoisted(() => ({ showAlert: vi.fn() }));

vi.mock("../../../../application/repository/superAdmin.repository", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../../../application/repository/superAdmin.repository")
    >();
  // unsentInviteLink is pure: keep the real one.
  return { ...repo, unsentInviteLink: actual.unsentInviteLink };
});
vi.mock("../../../../infrastructure/api/customAxios", () => ({ showAlert }));

import { renderWithProviders } from "../../../../test/renderWithProviders";
import Organizations from "../Organizations/index";
import Users from "../Users/index";
import AllUsers from "../AllUsers/index";

const acme = {
  id: 1,
  name: "Acme",
  logo: "",
  created_at: "2026-11-01T00:00:00Z",
  onboarding_status: "completed",
  user_count: "3",
  admins: [{ id: 5, name: "Ada", surname: "Byron", email: "ada@acme.test" }],
  pending_invitation_count: "2",
};
const empty = {
  ...acme,
  id: 2,
  name: "Beta",
  user_count: "0",
  admins: [],
  pending_invitation_count: "0",
};

const openMenu = (label: string) => fireEvent.click(screen.getByRole("button", { name: label }));
const clickMenuItem = (label: string) =>
  fireEvent.click(screen.getByRole("menuitem", { name: label }));

beforeEach(() => {
  vi.clearAllMocks();
  repo.getOrganizations.mockResolvedValue({ data: { data: [acme, empty] } });
});

describe("Organizations page", () => {
  it("shows each organization's admins, and pending invitations next to its users", async () => {
    renderWithProviders(<Organizations />, { route: "/super-admin" });
    expect(await screen.findByText("Ada Byron")).toBeInTheDocument();
    expect(screen.getByText("ada@acme.test")).toBeInTheDocument();
    expect(screen.getByText("+2 invited")).toBeInTheDocument();
    expect(screen.getByText("No admin yet")).toBeInTheDocument();
  });

  it("finds an organization by its admin's email", async () => {
    renderWithProviders(<Organizations />, { route: "/super-admin" });
    await screen.findByText("Ada Byron");
    fireEvent.change(screen.getByPlaceholderText("Search organizations..."), {
      target: { value: "ada@acme" },
    });
    expect(screen.queryByText(/Beta/)).not.toBeInTheDocument();
    expect(screen.getByText(/Acme/)).toBeInTheDocument();
  });

  it("deletes only after the organization's name is typed", async () => {
    repo.deleteOrganization.mockResolvedValue({ data: { deleted: true } });
    renderWithProviders(<Organizations />, { route: "/super-admin" });
    await screen.findByText("Ada Byron");
    openMenu("Actions for Acme");
    clickMenuItem("Delete");

    const dialog = await screen.findByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "Delete organization" });
    expect(submit).toBeDisabled();
    const confirm = within(dialog).getByLabelText(/Type "Acme" to confirm/);
    fireEvent.change(confirm, { target: { value: "Acm" } });
    expect(submit).toBeDisabled();
    fireEvent.change(confirm, { target: { value: "Acme" } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(repo.deleteOrganization).toHaveBeenCalledWith(1));
  });

  it("shows why a delete failed instead of closing silently", async () => {
    repo.deleteOrganization.mockRejectedValue({ message: "Organization is busy" });
    renderWithProviders(<Organizations />, { route: "/super-admin" });
    await screen.findByText("Ada Byron");
    openMenu("Actions for Acme");
    clickMenuItem("Delete");
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Type "Acme" to confirm/), {
      target: { value: "Acme" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete organization" }));
    expect(await within(dialog).findByText("Organization is busy")).toBeInTheDocument();
  });

  it("renames an organization", async () => {
    repo.updateOrganization.mockResolvedValue({ data: {} });
    renderWithProviders(<Organizations />, { route: "/super-admin" });
    await screen.findByText("Ada Byron");
    openMenu("Actions for Acme");
    clickMenuItem("Rename");
    const dialog = await screen.findByRole("dialog");
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Organization name/), {
      target: { value: "Acme Corp" },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(repo.updateOrganization).toHaveBeenCalledWith(1, { name: "Acme Corp" }),
    );
  });
});

describe("Organizations page row", () => {
  const renderWithUsersRoute = () =>
    renderWithProviders(
      <Routes>
        <Route path="/super-admin" element={<Organizations />} />
        <Route path="/super-admin/organizations/:id/users" element={<p>Users of org</p>} />
      </Routes>,
      { route: "/super-admin" },
    );

  it("opens the organization's users when its row is clicked", async () => {
    renderWithUsersRoute();
    fireEvent.click(await screen.findByText("Ada Byron"));
    expect(await screen.findByText("Users of org")).toBeInTheDocument();
  });

  it("opening the row menu stays on the page", async () => {
    renderWithUsersRoute();
    await screen.findByText("Ada Byron");
    openMenu("Actions for Acme");
    expect(screen.getByRole("menuitem", { name: "Rename" })).toBeInTheDocument();
    expect(screen.queryByText("Users of org")).not.toBeInTheDocument();
  });
});

describe("Organization users page", () => {
  const invitation = {
    id: 17,
    email: "new@acme.test",
    name: "Nia",
    surname: "Ray",
    role_id: 3,
    role_name: "Editor",
    status: "pending",
    invited_by: 1,
    created_at: "2026-11-20T00:00:00Z",
    expires_at: "2099-01-01T00:00:00Z",
  };

  const renderUsers = () =>
    renderWithProviders(
      <Routes>
        <Route path="/super-admin/organizations/:id/users" element={<Users />} />
      </Routes>,
      { route: "/super-admin/organizations/1/users" },
    );

  beforeEach(() => {
    repo.getOrgUsers.mockResolvedValue({ data: { data: [] } });
    repo.getOrgInvitations.mockResolvedValue({ data: { data: [invitation] } });
  });

  it("opens a member's editor when their row is clicked", async () => {
    repo.getOrgUsers.mockResolvedValue({
      data: {
        data: [
          {
            id: 8,
            name: "Sam",
            surname: "Hill",
            email: "sam@acme.test",
            role_id: 3,
            created_at: "2026-11-01T00:00:00Z",
            last_login: null,
          },
        ],
      },
    });
    renderUsers();
    fireEvent.click(await screen.findByText("sam@acme.test"));
    expect(await screen.findByRole("dialog", { name: "Edit user" })).toBeInTheDocument();
  });

  it("shows the organization's name instead of its id", async () => {
    renderUsers();
    expect(await screen.findByText("Manage the users of Acme.")).toBeInTheDocument();
  });

  it("resends an invitation and shows the new link to copy when email isn't set up", async () => {
    repo.resendOrgInvitation.mockResolvedValue({
      link: "https://vw.test/register?token=new",
      expiresAt: "2026-12-29T00:00:00Z",
      emailSent: false,
    });
    renderUsers();
    await screen.findByText("new@acme.test");
    openMenu("Actions for the invitation to new@acme.test");
    clickMenuItem("Resend invite");
    await waitFor(() => expect(repo.resendOrgInvitation).toHaveBeenCalledWith(1, 17));
    expect(
      await screen.findByDisplayValue("https://vw.test/register?token=new"),
    ).toBeInTheDocument();
    expect(screen.getByText("Invitation resent")).toBeInTheDocument();
  });

  it("revokes an invitation after confirming", async () => {
    repo.revokeOrgInvitation.mockResolvedValue({ data: { revoked: true } });
    renderUsers();
    await screen.findByText("new@acme.test");
    openMenu("Actions for the invitation to new@acme.test");
    clickMenuItem("Revoke");
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(repo.revokeOrgInvitation).toHaveBeenCalledWith(1, 17));
    expect(showAlert).toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
  });

  it("marks expired invitations", async () => {
    repo.getOrgInvitations.mockResolvedValue({
      data: { data: [{ ...invitation, expires_at: "2020-01-01T00:00:00Z" }] },
    });
    renderUsers();
    expect(await screen.findByText(/^Expired/)).toBeInTheDocument();
  });
});

describe("All users page", () => {
  const membership = (organization_id: number, organization_name: string) => ({
    id: 9,
    name: "Sam",
    surname: "Hill",
    email: "sam@acme.test",
    role_id: 3,
    role_name: "Editor",
    created_at: "2026-11-01T00:00:00Z",
    last_login: null,
    organization_id,
    organization_name,
  });

  it("deletes a whole account, naming every organization it leaves", async () => {
    repo.getAllUsers.mockResolvedValue({
      data: { data: [membership(1, "Acme"), membership(2, "Beta")] },
    });
    repo.deleteUserAccount.mockResolvedValue({ data: { deleted: true } });
    renderWithProviders(<AllUsers />, { route: "/super-admin/users" });
    await screen.findAllByText("sam@acme.test");
    fireEvent.click(screen.getAllByRole("button", { name: "Actions for Sam Hill" })[0]);
    clickMenuItem("Delete account");
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/all 2 of their organizations \(Acme, Beta\)/),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(repo.deleteUserAccount).toHaveBeenCalledWith(9));
  });

  it("opening the row menu does not open the row's editor", async () => {
    repo.getAllUsers.mockResolvedValue({ data: { data: [membership(1, "Acme")] } });
    renderWithProviders(<AllUsers />, { route: "/super-admin/users" });
    await screen.findByText("sam@acme.test");
    openMenu("Actions for Sam Hill");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
  });
});
