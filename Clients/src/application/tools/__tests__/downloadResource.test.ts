import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../repository/aiTrustCentre.repository", () => ({
  getAITrustCentrePublicResource: vi.fn(),
}));

import { downloadResource } from "../downloadResource";
import { getAITrustCentrePublicResource } from "../../repository/aiTrustCentre.repository";

describe("downloadResource", () => {
  const mockGetResource = vi.mocked(getAITrustCentrePublicResource);

  beforeEach(() => {
    vi.clearAllMocks();
    // Mock DOM APIs
    global.URL.createObjectURL = vi.fn().mockReturnValue("blob:mock-url");
    global.URL.revokeObjectURL = vi.fn();
    vi.spyOn(document.body, "appendChild").mockImplementation((node) => node);
    vi.spyOn(document.body, "removeChild").mockImplementation((node) => node);
  });

  it("returns early when tenantHash is empty", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await downloadResource("res-1", "");
    expect(mockGetResource).not.toHaveBeenCalled();
    expect(consoleSpy).toHaveBeenCalledWith("Tenant hash not found in token");
    consoleSpy.mockRestore();
  });

  it("fetches the resource and triggers download", async () => {
    const mockBlob = new Blob(["pdf content"], { type: "application/pdf" });
    mockGetResource.mockResolvedValue(mockBlob);

    const mockClick = vi.fn();
    vi.spyOn(document, "createElement").mockReturnValue({
      href: "",
      download: "",
      click: mockClick,
      style: {},
    } as unknown as HTMLElement);

    await downloadResource("res-123", "tenant-abc");

    expect(mockGetResource).toHaveBeenCalledWith("tenant-abc", "res-123");
    expect(global.URL.createObjectURL).toHaveBeenCalledWith(mockBlob);
    expect(mockClick).toHaveBeenCalled();
  });

  it("logs error when the download fails", async () => {
    mockGetResource.mockRejectedValue(new Error("Server error"));
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await downloadResource("res-1", "tenant-1");

    expect(consoleSpy).toHaveBeenCalledWith("Error downloading resource:", expect.any(Error));
    consoleSpy.mockRestore();
  });
});
