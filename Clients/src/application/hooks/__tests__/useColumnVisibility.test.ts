import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useColumnVisibility, ColumnConfig } from "../useColumnVisibility";

type TestColumn = "name" | "email" | "role" | "status";

const columns: ColumnConfig<TestColumn>[] = [
  { key: "name", label: "Name", defaultVisible: true, alwaysVisible: true },
  { key: "email", label: "Email", defaultVisible: true },
  { key: "role", label: "Role", defaultVisible: true },
  { key: "status", label: "Status", defaultVisible: false },
];

describe("useColumnVisibility", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("initializes with default visible columns", () => {
    const { result } = renderHook(() => useColumnVisibility({ tableId: "test", columns }));

    expect(result.current.isColumnVisible("name")).toBe(true);
    expect(result.current.isColumnVisible("email")).toBe(true);
    expect(result.current.isColumnVisible("role")).toBe(true);
    expect(result.current.isColumnVisible("status")).toBe(false);
  });

  it("toggleColumn hides a visible column", () => {
    const { result } = renderHook(() => useColumnVisibility({ tableId: "test", columns }));

    act(() => {
      result.current.toggleColumn("email");
    });

    expect(result.current.isColumnVisible("email")).toBe(false);
  });

  it("toggleColumn cannot hide alwaysVisible columns", () => {
    const { result } = renderHook(() => useColumnVisibility({ tableId: "test", columns }));

    act(() => {
      result.current.toggleColumn("name");
    });

    expect(result.current.isColumnVisible("name")).toBe(true);
  });

  it("toggleColumn shows a hidden column", () => {
    const { result } = renderHook(() => useColumnVisibility({ tableId: "test", columns }));

    act(() => {
      result.current.toggleColumn("status");
    });

    expect(result.current.isColumnVisible("status")).toBe(true);
  });

  it("resetToDefaults restores default visibility", () => {
    const { result } = renderHook(() => useColumnVisibility({ tableId: "test", columns }));

    act(() => {
      result.current.toggleColumn("email");
      result.current.toggleColumn("status");
    });

    act(() => {
      result.current.resetToDefaults();
    });

    expect(result.current.isColumnVisible("email")).toBe(true);
    expect(result.current.isColumnVisible("status")).toBe(false);
  });

  it("persists to localStorage", () => {
    const { result } = renderHook(() => useColumnVisibility({ tableId: "test-persist", columns }));

    act(() => {
      result.current.toggleColumn("role");
    });

    const stored = JSON.parse(localStorage.getItem("verifywise_columns_test-persist")!);
    expect(stored).not.toContain("role");
  });

  it("restores from localStorage", () => {
    localStorage.setItem("verifywise_columns_test-restore", JSON.stringify(["name", "status"]));

    const { result } = renderHook(() => useColumnVisibility({ tableId: "test-restore", columns }));

    expect(result.current.isColumnVisible("name")).toBe(true);
    expect(result.current.isColumnVisible("status")).toBe(true);
    expect(result.current.isColumnVisible("email")).toBe(false);
  });

  describe("a column added after the visibility was saved", () => {
    type Grown = TestColumn | "clauses";
    const grown: ColumnConfig<Grown>[] = [
      ...columns,
      { key: "clauses", label: "Clauses", defaultVisible: true, addedAfterSavedState: true },
    ];

    it("is shown once to a user whose saved state predates the known list, then a hide sticks", () => {
      localStorage.setItem("verifywise_columns_grown", JSON.stringify(["name", "role"]));

      const first = renderHook(() => useColumnVisibility({ tableId: "grown", columns: grown }));
      expect(first.result.current.isColumnVisible("clauses")).toBe(true);
      // Columns the user hid before stay hidden.
      expect(first.result.current.isColumnVisible("email")).toBe(false);
      act(() => first.result.current.toggleColumn("clauses"));
      first.unmount();

      const second = renderHook(() => useColumnVisibility({ tableId: "grown", columns: grown }));
      expect(second.result.current.isColumnVisible("clauses")).toBe(false);
      expect(JSON.parse(localStorage.getItem("verifywise_columns_known_grown")!)).toContain(
        "clauses",
      );
    });

    it("is shown once when the known list exists and has not seen it, without a marker", () => {
      const unmarked: ColumnConfig<Grown>[] = [
        ...columns,
        { key: "clauses", label: "Clauses", defaultVisible: true },
      ];
      // Saved by a version that knew the four original columns.
      const first = renderHook(() => useColumnVisibility({ tableId: "known", columns }));
      act(() => first.result.current.toggleColumn("email"));
      first.unmount();

      const second = renderHook(() => useColumnVisibility({ tableId: "known", columns: unmarked }));
      expect(second.result.current.isColumnVisible("clauses")).toBe(true);
      expect(second.result.current.isColumnVisible("email")).toBe(false);
      act(() => second.result.current.toggleColumn("clauses"));
      second.unmount();

      const third = renderHook(() => useColumnVisibility({ tableId: "known", columns: unmarked }));
      expect(third.result.current.isColumnVisible("clauses")).toBe(false);
    });

    it("leaves a hidden-by-default new column hidden", () => {
      localStorage.setItem("verifywise_columns_quiet", JSON.stringify(["name"]));
      const quiet: ColumnConfig<Grown>[] = [
        ...columns,
        { key: "clauses", label: "Clauses", defaultVisible: false, addedAfterSavedState: true },
      ];
      const { result } = renderHook(() =>
        useColumnVisibility({ tableId: "quiet", columns: quiet }),
      );
      expect(result.current.isColumnVisible("clauses")).toBe(false);
    });

    it("does not re-show an unmarked column the legacy saved state had hidden", () => {
      localStorage.setItem("verifywise_columns_legacy-hidden", JSON.stringify(["name"]));
      const { result } = renderHook(() =>
        useColumnVisibility({ tableId: "legacy-hidden", columns: grown }),
      );
      expect(result.current.isColumnVisible("email")).toBe(false);
      expect(result.current.isColumnVisible("role")).toBe(false);
    });
  });

  it("migrates from the legacy colon-style key once", () => {
    localStorage.setItem("verifywise:columns:test-legacy", JSON.stringify(["name", "status"]));

    const { result } = renderHook(() => useColumnVisibility({ tableId: "test-legacy", columns }));

    expect(result.current.isColumnVisible("status")).toBe(true);
    expect(result.current.isColumnVisible("email")).toBe(false);
    // Value migrated to the namespaced key; legacy key removed.
    expect(localStorage.getItem("verifywise_columns_test-legacy")).not.toBeNull();
    expect(localStorage.getItem("verifywise:columns:test-legacy")).toBeNull();
  });

  it("getVisibleColumnConfigs returns only visible configs", () => {
    const { result } = renderHook(() => useColumnVisibility({ tableId: "test", columns }));

    const visible = result.current.getVisibleColumnConfigs();
    expect(visible.map((c) => c.key)).toEqual(["name", "email", "role"]);
  });
});
