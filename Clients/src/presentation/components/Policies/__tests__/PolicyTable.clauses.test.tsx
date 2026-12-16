import { screen } from "@testing-library/react";
import { vi } from "vitest";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import PolicyTable from "../PolicyTable";
import type { PolicyManagerModel } from "../../../../domain/models/Common/policy/policyManager.model";

vi.mock("../../../../application/hooks/useUsers", () => ({
  default: () => ({ users: [{ id: 1, name: "John", surname: "Doe" }] }),
}));

vi.mock("../../../../application/hooks/usePolicyClauses", () => ({
  usePolicyClauseCounts: () => ({ data: { 1: { total: 3, linked: 2 } } }),
}));

const policy = (id: number, title: string) =>
  ({
    id,
    title,
    content_html: "",
    status: "Draft",
    next_review_date: null,
    author_id: 1,
    last_updated_at: null,
    last_updated_by: 1,
    created_at: "2026-01-01T00:00:00Z",
  }) as unknown as PolicyManagerModel;

describe("PolicyTable clauses column", () => {
  const props = {
    onOpen: vi.fn(),
    onDelete: vi.fn(),
    onLinkedObjects: vi.fn(),
    isLoading: false,
    error: null as Error | null,
  };

  it("shows linked of total, and a dash for a policy with no clauses", () => {
    renderWithProviders(
      <PolicyTable {...props} data={[policy(1, "With clauses"), policy(2, "Without")]} />,
    );
    expect(screen.getByText("Clauses")).toBeInTheDocument();
    expect(screen.getByTestId("policy-clauses-cell-1")).toHaveTextContent("2 of 3 linked");
    expect(screen.getByTestId("policy-clauses-cell-2")).toHaveTextContent("—");
  });

  it("hides the column when it is turned off", () => {
    renderWithProviders(
      <PolicyTable
        {...props}
        data={[policy(1, "With clauses")]}
        visibleColumns={new Set(["title", "status"])}
      />,
    );
    expect(screen.queryByTestId("policy-clauses-cell-1")).not.toBeInTheDocument();
  });
});
