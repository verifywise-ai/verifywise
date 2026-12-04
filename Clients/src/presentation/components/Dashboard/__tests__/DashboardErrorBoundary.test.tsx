import React from "react";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import DashboardErrorBoundary from "../DashboardErrorBoundary";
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
  return <div>Dashboard loaded</div>;
}

function BadChild(): React.ReactElement {
  throw new Error("Dashboard crashed!");
}

describe("DashboardErrorBoundary Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders children when no error occurs", () => {
    renderWithProviders(
      <DashboardErrorBoundary>
        <GoodChild />
      </DashboardErrorBoundary>,
    );

    expect(screen.getByText("Dashboard loaded")).toBeInTheDocument();
  });

  it("shows the default fallback UI when a child throws", () => {
    renderWithProviders(
      <DashboardErrorBoundary>
        <BadChild />
      </DashboardErrorBoundary>,
    );

    expect(screen.getByText("Try Again")).toBeInTheDocument();
    expect(screen.getByText("Reload Page")).toBeInTheDocument();
  });

  it("reports the error to error tracking in production", () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      renderWithProviders(
        <DashboardErrorBoundary>
          <BadChild />
        </DashboardErrorBoundary>,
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
      <DashboardErrorBoundary>
        <BadChild />
      </DashboardErrorBoundary>,
    );

    expect(captureError).not.toHaveBeenCalled();
  });
});
