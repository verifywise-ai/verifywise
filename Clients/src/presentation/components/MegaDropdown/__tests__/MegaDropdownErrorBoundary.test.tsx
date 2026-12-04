import React from "react";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import MegaDropdownErrorBoundary from "../MegaDropdownErrorBoundary";
import { captureError } from "../../../../infrastructure/observability/errorTracking";

vi.mock("../../../../infrastructure/observability/errorTracking", () => ({
  captureError: vi.fn(),
}));

// Suppress console.error output from the error boundary during tests
const originalConsoleError = console.error;
beforeAll(() => {
  console.error = vi.fn();
});
afterAll(() => {
  console.error = originalConsoleError;
});

function GoodChild() {
  return <div>Dropdown content</div>;
}

function BadChild(): React.ReactElement {
  throw new Error("MegaDropdown crashed!");
}

describe("MegaDropdownErrorBoundary Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders children when no error occurs", () => {
    renderWithProviders(
      <MegaDropdownErrorBoundary>
        <GoodChild />
      </MegaDropdownErrorBoundary>,
    );

    expect(screen.getByText("Dropdown content")).toBeInTheDocument();
  });

  it("shows the disabled 'Add new' fallback when a child throws", () => {
    renderWithProviders(
      <MegaDropdownErrorBoundary>
        <BadChild />
      </MegaDropdownErrorBoundary>,
    );

    expect(screen.getByText("Add new")).toBeInTheDocument();
  });

  it("reports the error to error tracking in production", () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      renderWithProviders(
        <MegaDropdownErrorBoundary>
          <BadChild />
        </MegaDropdownErrorBoundary>,
      );
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
    }

    expect(captureError).toHaveBeenCalledTimes(1);
    expect(captureError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        componentStack: expect.any(String),
      }),
    );
  });

  it("does not report errors to error tracking outside production", () => {
    renderWithProviders(
      <MegaDropdownErrorBoundary>
        <BadChild />
      </MegaDropdownErrorBoundary>,
    );

    expect(captureError).not.toHaveBeenCalled();
  });
});
