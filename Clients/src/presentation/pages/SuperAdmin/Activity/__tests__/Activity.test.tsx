import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { SuperAdminActivityEntry } from "../../../../../domain/types/SuperAdminActivity";

vi.mock("../../../../../application/repository/superAdmin.repository", () => ({
  getSuperAdminActivity: vi.fn(),
}));

import { getSuperAdminActivity } from "../../../../../application/repository/superAdmin.repository";
import SuperAdminActivity from "../index";

const mockGet = vi.mocked(getSuperAdminActivity);

const ENTRY: SuperAdminActivityEntry = {
  id: 1,
  createdAt: "2026-11-29T10:00:00.000Z",
  action: "user.update",
  channel: "mcp",
  actor: { userId: 7, name: "Root User", email: "root@acme.com" },
  target: { type: "user", id: 9, label: "Jane Doe <jane@acme.com>" },
  organization: { id: 2, name: "Acme" },
  details: { changes: { role: { from: "Editor", to: "Admin" } } },
};

const respond = (entries: SuperAdminActivityEntry[], total = entries.length) =>
  mockGet.mockResolvedValue({
    data: {
      code: 200,
      data: {
        entries,
        total,
        page: 1,
        pageSize: 25,
        actors: [
          { userId: 7, name: "Root User", email: "root@acme.com" },
          { userId: 8, name: null, email: "ops@acme.com" },
        ],
      },
    },
    status: 200,
    statusText: "OK",
  } as Awaited<ReturnType<typeof getSuperAdminActivity>>);

const lastQuery = () => mockGet.mock.calls[mockGet.mock.calls.length - 1][0];

const pick = async (comboboxName: string, option: string) => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: comboboxName }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

describe("Super admin activity page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("shows each entry with its actor, channel, sentence and organization", async () => {
    respond([ENTRY]);
    renderWithProviders(<SuperAdminActivity />, { route: "/super-admin/activity" });

    expect(
      await screen.findByText("Changed Jane Doe's role in Acme from Editor to Admin"),
    ).toBeInTheDocument();
    const row = screen.getByText("Root User").closest("tr")!;
    expect(within(row).getByText(/root@acme.com/)).toBeInTheDocument();
    expect(within(row).getByText(/MCP/)).toBeInTheDocument();
    expect(within(row).getByText("Acme")).toBeInTheDocument();
    expect(lastQuery()).toEqual({
      page: 1,
      pageSize: 25,
      action: undefined,
      actorUserId: undefined,
    });
  });

  it("shows the empty state when nothing was recorded", async () => {
    respond([]);
    renderWithProviders(<SuperAdminActivity />, { route: "/super-admin/activity" });
    expect(await screen.findByText(/No super admin activity yet/)).toBeInTheDocument();
  });

  it("filters by action and by super admin on the server", async () => {
    respond([ENTRY]);
    renderWithProviders(<SuperAdminActivity />, { route: "/super-admin/activity" });
    await screen.findByText("Root User");

    await pick("Filter by action", "User changed");
    await waitFor(() => expect(lastQuery()).toMatchObject({ action: "user.update", page: 1 }));

    await pick("Filter by super admin", "ops@acme.com");
    await waitFor(() =>
      expect(lastQuery()).toMatchObject({ action: "user.update", actorUserId: 8 }),
    );
  });

  it("says so when filters match nothing", async () => {
    respond([ENTRY]);
    renderWithProviders(<SuperAdminActivity />, { route: "/super-admin/activity" });
    await screen.findByText("Root User");
    respond([]);
    await pick("Filter by action", "Organization deleted");
    expect(await screen.findByText("No activity matches these filters.")).toBeInTheDocument();
  });

  it("pages through the server's results", async () => {
    respond(
      Array.from({ length: 25 }, (_, i) => ({ ...ENTRY, id: i + 1 })),
      60,
    );
    renderWithProviders(<SuperAdminActivity />, { route: "/super-admin/activity" });
    await screen.findAllByText("Root User");
    expect(screen.getByText(/Showing 1 - 25 of 60 entries/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /next page/i }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 2, pageSize: 25 }));
  });

  it("shows an error when the log cannot be loaded", async () => {
    mockGet.mockRejectedValue(new Error("boom"));
    renderWithProviders(<SuperAdminActivity />, { route: "/super-admin/activity" });
    expect(await screen.findByText("Activity could not be loaded.")).toBeInTheDocument();
  });
});
