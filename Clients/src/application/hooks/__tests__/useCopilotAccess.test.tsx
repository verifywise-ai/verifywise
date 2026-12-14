import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockGet = vi.fn();
vi.mock("../../repository/copilotUsage.repository", () => ({
  getCopilotUsageAccess: () => mockGet(),
  saveCopilotUsageReviewers: async () => [],
  saveCopilotUsageTeams: vi.fn(),
  saveCopilotUsageSettings: vi.fn(),
  confirmCopilotUsageNotice: vi.fn(),
  checkCopilotUsageConnection: vi.fn(),
  disconnectCopilotUsage: vi.fn(),
  getCopilotUsage: vi.fn(),
}));
const state = { enabled: true, userId: 1 };
vi.mock("../../contexts/Extensions.context", () => ({
  useExtensions: () => ({ isEnabled: (key: string) => key === "copilot-usage" && state.enabled }),
}));
vi.mock("../useAuth", () => ({ useAuth: () => ({ userId: state.userId, organizationId: 1 }) }));

import { useCopilotAccess } from "../useCopilotAccess";
import { useSaveCopilotUsageReviewers } from "../useCopilotUsage";

const NONE = { settings: false, purposes: false, results: false, prompt_preview: false };
const mount = () => mountHook(() => useCopilotAccess());
const mountHook = <T,>(hook: () => T) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(hook, { wrapper });
};

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(NONE);
  state.enabled = true;
  state.userId = 1;
});

it("asks for nothing while the extension is off", () => {
  state.enabled = false;
  const { result } = mount();
  expect(mockGet).not.toHaveBeenCalled();
  expect(result.current.canOpen).toBe(false);
});

it.each([
  ["settings", true],
  ["purposes", true],
  ["results", true],
  ["prompt_preview", false],
])("with %s only, the page opens: %s", async (right, opens) => {
  mockGet.mockResolvedValue({ ...NONE, [right]: true });
  const { result } = mount();
  expect(result.current.canOpen).toBe(false);
  await waitFor(() => expect(result.current.access).not.toBeNull());
  expect(result.current.canOpen).toBe(opens);
});

it("forgets the answer when the extension goes off or somebody else signs in", async () => {
  mockGet.mockResolvedValue({ ...NONE, results: true });
  const { result, rerender } = mount();
  await waitFor(() => expect(result.current.canOpen).toBe(true));
  state.enabled = false;
  rerender();
  expect(result.current.canOpen).toBe(false);
  state.enabled = true;
  state.userId = 2;
  mockGet.mockResolvedValue(NONE);
  rerender();
  expect(result.current.canOpen).toBe(false);
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
});

it("asks again by itself after a failure", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    mockGet.mockRejectedValueOnce(new Error("down"));
    const { result } = mount();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current).toMatchObject({ access: null, canOpen: false });
    mockGet.mockResolvedValue({ ...NONE, results: true });
    await vi.advanceTimersByTimeAsync(61_000);
    await waitFor(() => expect(result.current.canOpen).toBe(true));
  } finally {
    vi.useRealTimers();
  }
});

it("asks again once the reviewers are saved: the user may now be one", async () => {
  mockGet.mockResolvedValue({ ...NONE, settings: true });
  const { result } = mountHook(() => ({
    access: useCopilotAccess(),
    save: useSaveCopilotUsageReviewers(),
  }));
  await waitFor(() => expect(result.current.access.canOpen).toBe(true));
  mockGet.mockResolvedValue({ ...NONE, settings: true, results: true });
  await act(() => result.current.save.mutateAsync([]));
  await waitFor(() => expect(result.current.access.access?.results).toBe(true));
});
