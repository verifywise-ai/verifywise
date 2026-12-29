import { beforeEach, describe, expect, it, vi } from "vitest";
import { secureLog } from "../secureLogger.utils";

const captureMessageMock = vi.fn();
vi.mock("../../../infrastructure/observability/errorTracking", () => ({
  captureMessage: (...args: unknown[]) => captureMessageMock(...args),
}));

describe("secureLog tracker transport", () => {
  beforeEach(() => {
    captureMessageMock.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("sends production error logs to the tracker with context", () => {
    secureLog({
      level: "error",
      message: "File upload failed",
      context: "FileManager",
      isDevelopment: false,
    });
    expect(captureMessageMock).toHaveBeenCalledWith("[FileManager] File upload failed", {
      component: "FileManager",
    });
  });

  it("does not send development logs or warnings to the tracker", () => {
    secureLog({ level: "error", message: "dev detail", isDevelopment: true });
    secureLog({ level: "warn", message: "warning detail", isDevelopment: false });
    expect(captureMessageMock).not.toHaveBeenCalled();
  });
});
