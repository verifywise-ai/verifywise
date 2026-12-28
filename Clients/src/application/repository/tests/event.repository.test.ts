import { apiServices } from "../../../infrastructure/api/networkServices";
import { getEventsPage } from "../event.repository";

vi.mock("../../../infrastructure/api/networkServices", () => {
  return {
    apiServices: {
      get: vi.fn(),
    },
  };
});

const page = { events: [{ id: 1 }], total: 45, limit: 10, offset: 20, hasMore: true };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiServices.get).mockResolvedValue({ data: { data: page } } as any);
});

describe("getEventsPage", () => {
  it("reads one page from the v1 endpoint and returns it", async () => {
    await expect(getEventsPage(10, 20)).resolves.toEqual(page);

    expect(apiServices.get).toHaveBeenCalledWith("/v1/event-logs?limit=10&offset=20");
  });

  it("asks the server to sort", async () => {
    await getEventsPage(25, 0, { sortBy: "user", sortDir: "asc" });

    expect(apiServices.get).toHaveBeenCalledWith(
      "/v1/event-logs?limit=25&offset=0&sort_by=user&sort_dir=asc",
    );
  });

  it("rethrows when the request fails", async () => {
    const error = new Error("Network error");
    vi.mocked(apiServices.get).mockRejectedValue(error);

    await expect(getEventsPage(10, 0)).rejects.toThrow(error);
  });
});
