import React from "react";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import MegaDropdownErrorBoundary from "../MegaDropdownErrorBoundary";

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

describe("MegaDropdownErrorBoundary error reporting", () => {
  it("reports caught errors and renders the safe fallback", () => {
    function BrokenDropdown(): React.ReactElement {
      throw new Error("Menu crashed");
    }
    renderWithProviders(
      <MegaDropdownErrorBoundary>
        <BrokenDropdown />
      </MegaDropdownErrorBoundary>,
    );
    expect(screen.getByTitle("Add new menu temporarily unavailable")).toBeInTheDocument();
    expect(captureErrorMock).toHaveBeenCalledTimes(1);
    expect(captureErrorMock.mock.calls[0][1]).toMatchObject({
      boundary: "MegaDropdownErrorBoundary",
    });
  });
});
