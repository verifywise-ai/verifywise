import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useWiseSearch } from "../useWiseSearch";
import { signInAs, signOut } from "../../../test/mocks/crossOrgGuard";
import { RAW_KEYS } from "../../../infrastructure/storage";

vi.mock("../../repository/search.repository", () => ({
  performWiseSearch: vi.fn(),
  getEntityDisplayName: vi.fn((type: string) => type),
}));

describe("useWiseSearch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("returns initial state", () => {
    const { result } = renderHook(() => useWiseSearch());

    expect(result.current.query).toBe("");
    expect(result.current.results).toEqual({});
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isSearchMode).toBe(false);
    expect(result.current.totalCount).toBe(0);
  });

  it("isSearchMode is true when query >= 3 chars", () => {
    const { result } = renderHook(() => useWiseSearch());

    act(() => {
      result.current.setQuery("abc");
    });

    expect(result.current.isSearchMode).toBe(true);
  });

  it("isSearchMode is false when query < 3 chars", () => {
    const { result } = renderHook(() => useWiseSearch());

    act(() => {
      result.current.setQuery("ab");
    });

    expect(result.current.isSearchMode).toBe(false);
  });

  it("manages recent searches", () => {
    const { result } = renderHook(() => useWiseSearch());

    act(() => {
      result.current.addToRecent("test query");
    });

    expect(result.current.recentSearches).toHaveLength(1);
    expect(result.current.recentSearches[0].query).toBe("test query");
  });

  it("does not add short queries to recent", () => {
    const { result } = renderHook(() => useWiseSearch());

    act(() => {
      result.current.addToRecent("ab");
    });

    expect(result.current.recentSearches).toHaveLength(0);
  });

  it("clears recent searches", () => {
    const { result } = renderHook(() => useWiseSearch());

    act(() => {
      result.current.addToRecent("test query");
      result.current.clearRecentSearches();
    });

    expect(result.current.recentSearches).toHaveLength(0);
  });

  it("removes a specific recent search", () => {
    const { result } = renderHook(() => useWiseSearch());

    act(() => {
      result.current.addToRecent("query 1");
    });

    const ts = result.current.recentSearches[0].timestamp;

    act(() => {
      result.current.removeFromRecent(ts);
    });

    expect(result.current.recentSearches).toHaveLength(0);
  });

  describe("recent searches across sessions", () => {
    const USER_A = 1;
    const USER_B = 2;
    const ORG_1 = 1;
    const ORG_2 = 2;

    const searchAs = (organizationId: number, userId: number, query: string) => {
      signInAs(organizationId, userId);
      const { result, unmount } = renderHook(() => useWiseSearch());
      act(() => {
        result.current.addToRecent(query);
      });
      unmount();
    };

    const recentAs = (organizationId: number, userId: number) => {
      signInAs(organizationId, userId);
      const { result } = renderHook(() => useWiseSearch());
      return result.current.recentSearches.map((s) => s.query);
    };

    afterEach(() => signOut());

    it("are kept for the same user in the same organization after signing in again", () => {
      searchAs(ORG_1, USER_A, "fraud model");
      signOut();
      expect(recentAs(ORG_1, USER_A)).toEqual(["fraud model"]);
    });

    it("are never shown to another user on the same browser", () => {
      searchAs(ORG_1, USER_A, "fraud model");
      expect(recentAs(ORG_1, USER_B)).toEqual([]);
      expect(localStorage.getItem(RAW_KEYS.recentSearches)).toBeNull();
    });

    it("are never shown to the same user in another organization", () => {
      searchAs(ORG_1, USER_A, "fraud model");
      expect(recentAs(ORG_2, USER_A)).toEqual([]);
    });

    it("drop a list stored in the older unstamped format", () => {
      localStorage.setItem(
        RAW_KEYS.recentSearches,
        JSON.stringify([{ query: "old", timestamp: Date.now() }]),
      );
      expect(recentAs(ORG_1, USER_A)).toEqual([]);
      expect(localStorage.getItem(RAW_KEYS.recentSearches)).toBeNull();
    });

    it("are not re-stamped for the next session when the session changes while mounted", () => {
      signInAs(ORG_1, USER_A);
      const { result } = renderHook(() => useWiseSearch());
      act(() => {
        result.current.addToRecent("fraud model");
      });
      // Another tab signs in as user B before this tab reloads.
      signInAs(ORG_1, USER_B);
      act(() => {
        result.current.addToRecent("second query");
      });
      expect(recentAs(ORG_1, USER_B)).toEqual([]);
    });

    it("are not stored when signed out", () => {
      signOut();
      const { result } = renderHook(() => useWiseSearch());
      act(() => {
        result.current.addToRecent("fraud model");
      });
      expect(localStorage.getItem(RAW_KEYS.recentSearches)).toBeNull();
    });
  });
});
