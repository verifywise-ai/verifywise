import { renderHook, act, waitFor } from "@testing-library/react";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  frameworkEvidenceSuggestionKeys,
  useAcceptEvidenceSuggestion,
  useEvidenceSuggestionStatus,
  useEvidenceSuggestions,
} from "../useFrameworkEvidenceSuggestions";
import { evidenceAiQueryKeys } from "../useEvidenceAi";

const mockStatus = vi.fn();
const mockList = vi.fn();
const mockAccept = vi.fn();

vi.mock("../../repository/frameworkEvidenceSuggestions.repository", () => ({
  getEvidenceSuggestionStatus: (...args: unknown[]) => mockStatus(...args),
  getEvidenceSuggestions: (...args: unknown[]) => mockList(...args),
  acceptEvidenceSuggestion: (...args: unknown[]) => mockAccept(...args),
  dismissEvidenceSuggestion: vi.fn(),
  analyzeAndMatchEvidence: vi.fn(),
}));

function createWrapperWithClient() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
  return { wrapper, queryClient };
}

const status = (state: string) => ({
  supported: true,
  state,
  no_llm_key: false,
  counts: { suggested: 0, accepted: 0, dismissed: 0 },
  unanalyzed_files: 0,
  unmatched_files: 0,
  last_run: null,
});

describe("useFrameworkEvidenceSuggestions", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("does not ask for a use case or framework id that is not a positive integer", () => {
    const { wrapper } = createWrapperWithClient();
    renderHook(() => useEvidenceSuggestionStatus(0, 1), { wrapper });
    renderHook(() => useEvidenceSuggestions(7, 0), { wrapper });
    renderHook(() => useEvidenceSuggestions(7, 1, { entityType: "subcontrol", implId: 0 }), {
      wrapper,
    });
    expect(mockStatus).not.toHaveBeenCalled();
    expect(mockList).not.toHaveBeenCalled();
  });

  it("refreshes the suggestion lists when a running run finishes", async () => {
    const { wrapper, queryClient } = createWrapperWithClient();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    mockStatus.mockResolvedValueOnce(status("running")).mockResolvedValue(status("done"));

    const { result } = renderHook(() => useEvidenceSuggestionStatus(7, 1), { wrapper });
    await waitFor(() => expect(result.current.data?.state).toBe("running"));
    expect(invalidate).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => expect(result.current.data?.state).toBe("done"));
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: frameworkEvidenceSuggestionKeys.listsAll(7, 1),
    });
  });

  it("refreshes the scope and the evidence gaps after an accept", async () => {
    const { wrapper, queryClient } = createWrapperWithClient();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    mockAccept.mockResolvedValue({ suggestion: { id: 11 }, file: null, link_created: true });

    const { result } = renderHook(() => useAcceptEvidenceSuggestion(7, 1), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(11);
    });

    expect(mockAccept).toHaveBeenCalledWith(11);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: frameworkEvidenceSuggestionKeys.scope(7, 1),
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: evidenceAiQueryKeys.gapsAll() });
  });
});
