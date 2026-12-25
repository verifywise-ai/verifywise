import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import ManageShareLinks from "../ManageShareLinks";

const link = { is_enabled: true, created_at: "2026-12-24T10:00:00.000Z" };

vi.mock("../../../../application/hooks/useShare", () => ({
  useShareLinks: () => ({
    data: [
      { ...link, id: 1, shareable_url: "https://example.com/shared/models/abc" },
      { ...link, id: 2 }, // Someone else's link: the API leaves its address out.
      { ...link, id: 3, is_enabled: false, created_by: 1, shareable_url: "https://example.com/3" },
      { ...link, id: 4, is_enabled: false, created_by: 2, shareable_url: "https://example.com/4" },
    ],
    isLoading: false,
    refetch: vi.fn(),
  }),
  useUpdateShareLink: () => ({ mutateAsync: vi.fn() }),
  useDeleteShareLink: () => ({ mutateAsync: vi.fn() }),
}));

it("offers to copy and open only the links whose address the viewer gets", () => {
  renderWithProviders(<ManageShareLinks resourceType="model" resourceId={1} />);

  for (const name of ["Copy link", "Open in new tab"]) {
    const [own, others] = screen.getAllByRole("button", { name });
    expect(own).toBeEnabled();
    expect(others).toBeDisabled();
  }
});

it("lets only the creator turn a link back on", () => {
  renderWithProviders(<ManageShareLinks resourceType="model" resourceId={1} />, {
    preloadedAuth: {
      session: {
        id: 1,
        roleName: "Admin",
        organizationId: 1,
        tenantId: "t",
        isSuperAdmin: false,
      },
    },
  });

  const [ownOn, , ownOff, othersOff] = screen.getAllByRole("switch");
  expect(ownOn).toBeEnabled();
  expect(ownOff).toBeEnabled();
  expect(othersOff).toBeDisabled();
});
