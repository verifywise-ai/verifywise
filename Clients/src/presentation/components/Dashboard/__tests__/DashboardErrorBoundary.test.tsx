import React from "react";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import DashboardErrorBoundary from "../DashboardErrorBoundary";

const captureErrorMock = vi.fn();
vi.mock("../../../../infrastructure/observability/errorTracking", () => ({
  captureError: (...args: unknown[]) => captureErrorMock(...args),
}));

const originalConsoleError = console.error;
beforeAll(() => {
  console.error = vi.fn();
});
afterAll(() => {
  console.error = originalConsoleError;
});
beforeEach(() => captureErrorMock.mockClear());

describe("DashboardErrorBoundary error reporting", () => {
  it("reports a caught render error with its component stack", () => {
    function BrokenWidget(): React.ReactElement {
      throw new Error("Dashboard exploded");
    }
    renderWithProviders(
      <DashboardErrorBoundary>
        <BrokenWidget />
      </DashboardErrorBoundary>,
    );
    expect(screen.getByText("Dashboard Error")).toBeInTheDocument();
    expect(captureErrorMock).toHaveBeenCalledTimes(1);
    expect(captureErrorMock.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(captureErrorMock.mock.calls[0][1]).toMatchObject({
      boundary: "DashboardErrorBoundary",
    });
  });
});
