import { describe, it, expect, vi, beforeEach } from "vitest";
import { StorageService } from "../storageService";
import {
  KEYS,
  NAMESPACE,
  RAW_KEYS,
  SESSION_SCOPED_RAW_KEYS,
  dynamicKeyPrefixes,
  dynamicKeys,
} from "../storageKeys";

describe("StorageService", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe("typed accessors (get/set/removeKey)", () => {
    it("round-trips a JSON-valued typed key under its namespaced key", () => {
      const svc = new StorageService();
      svc.set("preferences", { date_format: "MM-DD-YYYY" });

      expect(svc.get("preferences", {})).toEqual({ date_format: "MM-DD-YYYY" });
      // Persisted as JSON under the canonical namespaced key.
      expect(localStorage.getItem("verifywise_preferences")).toBe(
        JSON.stringify({ date_format: "MM-DD-YYYY" }),
      );
    });

    it("stores a `raw` typed key as a bare (unquoted) string", () => {
      const svc = new StorageService();
      svc.set("tasksViewTab", "deadline");

      expect(localStorage.getItem(KEYS.tasksViewTab.key)).toBe("deadline");
      expect(svc.get("tasksViewTab", "list")).toBe("deadline");
    });

    it("returns the fallback when the key is absent", () => {
      const svc = new StorageService();
      expect(svc.get("preferences", { date_format: "DD-MM-YYYY" })).toEqual({
        date_format: "DD-MM-YYYY",
      });
    });

    it("removeKey deletes the canonical key", () => {
      const svc = new StorageService();
      svc.set("tasksViewTab", "deadline");
      svc.removeKey("tasksViewTab");
      expect(localStorage.getItem(KEYS.tasksViewTab.key)).toBeNull();
    });
  });

  describe("raw accessors (getRaw/setRaw/remove)", () => {
    it("round-trips JSON values by default", () => {
      const svc = new StorageService();
      svc.setRaw("verifywise_obj", { a: 1, b: [2, 3] });
      expect(svc.getRaw("verifywise_obj", null)).toEqual({ a: 1, b: [2, 3] });
    });

    it("preserves null and primitive JSON values", () => {
      const svc = new StorageService();
      svc.setRaw("verifywise_null", null);
      svc.setRaw("verifywise_num", 42);
      expect(svc.getRaw<null>("verifywise_null", undefined as never)).toBeNull();
      expect(svc.getRaw("verifywise_num", 0)).toBe(42);
    });

    it("does not JSON-encode/decode `raw` values", () => {
      const svc = new StorageService();
      svc.setRaw("verifywise_mode", "card", { raw: true });
      // Stored exactly, not as "\"card\"".
      expect(localStorage.getItem("verifywise_mode")).toBe("card");
      expect(svc.getRaw("verifywise_mode", "table", { raw: true })).toBe("card");
    });

    it("returns the fallback on corrupt JSON without throwing", () => {
      const svc = new StorageService();
      localStorage.setItem("verifywise_bad", "{not valid json");
      expect(() => svc.getRaw("verifywise_bad", { ok: true })).not.toThrow();
      expect(svc.getRaw("verifywise_bad", { ok: true })).toEqual({ ok: true });
    });

    it("remove deletes a raw key", () => {
      const svc = new StorageService();
      svc.setRaw("verifywise_tmp", "x", { raw: true });
      svc.remove("verifywise_tmp");
      expect(localStorage.getItem("verifywise_tmp")).toBeNull();
    });
  });

  describe("dynamic key factories", () => {
    it("produce fully namespaced key strings", () => {
      expect(dynamicKeys.paginationRows("users")).toBe("verifywise_pagination_rows_users");
      expect(dynamicKeys.sorting("vendors")).toBe("verifywise_vendors_sorting");
      expect(dynamicKeys.columns("files")).toBe("verifywise_columns_files");
      expect(dynamicKeys.deadlineSnooze(7)).toBe("verifywise_deadline_snooze_7");
      expect(dynamicKeys.deadlineCollapsedSections()).toBe(
        "verifywise_deadline_collapsed_sections",
      );
      expect(dynamicKeys.startHereDismissed("progress")).toBe(
        "verifywise_start_here_progress_dismissed",
      );
      expect(dynamicKeys.startHereDismissed("experts")).toBe(
        "verifywise_start_here_experts_dismissed",
      );
      expect(dynamicKeys.aiGatewayPlaygroundEndpoint()).toBe("verifywise_playground_endpoint");
    });
  });

  describe("migrated typed keys", () => {
    it("stores language as a raw string under vw_lang_prototype", () => {
      const svc = new StorageService();
      svc.set("language", "de");
      expect(localStorage.getItem("vw_lang_prototype")).toBe("de");
      expect(svc.get("language", "en")).toBe("de");
    });

    it("round-trips Evals dashboard typed keys", () => {
      const svc = new StorageService();
      const experiments = [{ id: "1", name: "Exp", projectId: "p1" }];
      svc.setScoped("evalsRecentExperiments", { userId: 1, organizationId: 1 }, experiments);
      svc.set("evalsLastProjectId", "p1");
      expect(svc.getScoped("evalsRecentExperiments", { userId: 1, organizationId: 1 })).toEqual(
        experiments,
      );
      expect(localStorage.getItem("verifywise_evals_last_project_id")).toBe("p1");
    });

    it("migrates legacy un-namespaced Evals keys", () => {
      localStorage.setItem("evals_last_project_id", "legacy-project");
      const svc = new StorageService();
      expect(svc.get("evalsLastProjectId", "")).toBe("legacy-project");
      expect(localStorage.getItem("verifywise_evals_last_project_id")).toBe("legacy-project");
      expect(localStorage.getItem("evals_last_project_id")).toBeNull();
    });

    it("round-trips Framework tab keys", () => {
      const svc = new StorageService();
      svc.set("frameworkSelected", "2");
      svc.set("iso27001Tab", "annex");
      expect(svc.get("frameworkSelected", "0")).toBe("2");
      expect(svc.get("iso27001Tab", "clause")).toBe("annex");
    });

    it("round-trips StartHere progress", () => {
      const svc = new StorageService();
      svc.set("startHereProgress", [true, true, false, false, true]);
      expect(svc.get("startHereProgress", [])).toEqual([true, true, false, false, true]);
    });

    it("round-trips Dashboard demo hidden flag", () => {
      const svc = new StorageService();
      svc.set("dashboardDemoHidden", true);
      expect(svc.get("dashboardDemoHidden", false)).toBe(true);
      expect(localStorage.getItem("verifywise_hide_demo_data_button")).toBe("true");
    });

    it("round-trips AI Gateway analytics period", () => {
      const svc = new StorageService();
      svc.set("aiGatewayAnalyticsPeriod", "30d");
      expect(svc.get("aiGatewayAnalyticsPeriod", "1d")).toBe("30d");
    });
  });

  describe("legacy-key migration", () => {
    const blob = (data: number) => ({
      userId: 1,
      organizationId: 1,
      entries: { riskMetrics: { data, timestamp: 99 } },
    });

    it("migrates a legacy value to the canonical key once, then removes the legacy key", () => {
      const legacy = blob(1);
      localStorage.setItem("dashboard_metrics_cache", JSON.stringify(legacy));

      const svc = new StorageService();
      expect(svc.get("dashboardMetricsCache", null)).toEqual(legacy);

      // Copied to canonical key; legacy key dropped.
      expect(localStorage.getItem("verifywise_dashboard_metrics_cache")).toBe(
        JSON.stringify(legacy),
      );
      expect(localStorage.getItem("dashboard_metrics_cache")).toBeNull();
    });

    it("ignores the legacy key when the canonical key already exists", () => {
      localStorage.setItem("dashboard_metrics_cache", JSON.stringify({ stale: true }));
      const svc = new StorageService();
      svc.set("dashboardMetricsCache", blob(5));

      expect(svc.get("dashboardMetricsCache", null)).toEqual(blob(5));
      // Legacy key is left untouched (canonical already present, no migration).
      expect(localStorage.getItem("dashboard_metrics_cache")).toBe(JSON.stringify({ stale: true }));
    });

    it("returns the fallback when neither the canonical nor the legacy key exists", () => {
      const svc = new StorageService();
      expect(svc.get("dashboardMetricsCache", null)).toBeNull();
      expect(localStorage.getItem("verifywise_dashboard_metrics_cache")).toBeNull();
    });
  });

  describe("session-scoped values (getScoped / setScoped)", () => {
    const A1 = { userId: 1, organizationId: 1 };
    const projects = [{ id: "p1", name: "Fraud model" }];

    it("returns entries to the same user in the same organization", () => {
      const svc = new StorageService();
      svc.setScoped("evalsRecentProjects", A1, projects);
      expect(JSON.parse(localStorage.getItem(KEYS.evalsRecentProjects.key)!)).toEqual({
        userId: 1,
        organizationId: 1,
        entries: projects,
      });
      expect(svc.getScoped("evalsRecentProjects", A1)).toEqual(projects);
    });

    it.each([
      ["another user", { userId: 2, organizationId: 1 }],
      ["another organization", { userId: 1, organizationId: 2 }],
    ])("never returns them to %s, and removes them", (_label, other) => {
      const svc = new StorageService();
      svc.setScoped("evalsRecentProjects", A1, projects);
      expect(svc.getScoped("evalsRecentProjects", other)).toBeNull();
      expect(localStorage.getItem(KEYS.evalsRecentProjects.key)).toBeNull();
    });

    it("drops an unstamped value in the older format, including a migrated legacy key", () => {
      localStorage.setItem("evals_recent_projects", JSON.stringify(projects));
      const svc = new StorageService();
      expect(svc.getScoped("evalsRecentProjects", A1)).toBeNull();
      expect(localStorage.getItem("evals_recent_projects")).toBeNull();
      expect(localStorage.getItem(KEYS.evalsRecentProjects.key)).toBeNull();
    });

    it("neither reads nor writes without a session", () => {
      const svc = new StorageService();
      svc.setScoped("evalsRecentProjects", A1, projects);
      expect(svc.getScoped("evalsRecentProjects", null)).toBeNull();
      // Reading without a session leaves the owner's value alone.
      expect(svc.getScoped("evalsRecentProjects", A1)).toEqual(projects);

      localStorage.clear();
      svc.setScoped("evalsRecentProjects", null, projects);
      expect(localStorage.getItem(KEYS.evalsRecentProjects.key)).toBeNull();
    });

    it("works the same for raw keys", () => {
      const svc = new StorageService();
      svc.setScopedRaw(RAW_KEYS.recentSearches, A1, [{ query: "fraud" }]);
      expect(svc.getScopedRaw(RAW_KEYS.recentSearches, A1)).toEqual([{ query: "fraud" }]);
      expect(
        svc.getScopedRaw(RAW_KEYS.recentSearches, { userId: 2, organizationId: 1 }),
      ).toBeNull();
      expect(localStorage.getItem(RAW_KEYS.recentSearches)).toBeNull();
    });
  });

  describe("keysWithPrefix", () => {
    it("lists only keys starting with the prefix", () => {
      localStorage.setItem(dynamicKeys.riskAnalysisDraft(1, "12"), "{}");
      localStorage.setItem(dynamicKeys.riskAnalysisDraft(1, "13"), "{}");
      localStorage.setItem(dynamicKeys.riskAnalysisDraft(12, "5"), "{}");
      const svc = new StorageService();
      expect(svc.keysWithPrefix(dynamicKeyPrefixes.riskAnalysisDrafts(1)).sort()).toEqual([
        dynamicKeys.riskAnalysisDraft(1, "12"),
        dynamicKeys.riskAnalysisDraft(1, "13"),
      ]);
    });
  });

  describe("clearSessionData", () => {
    it("removes every session-scoped key, its legacy key and the raw session keys", () => {
      const svc = new StorageService();
      svc.set("dashboardMetricsCache", {
        userId: 1,
        organizationId: 1,
        entries: { riskMetrics: { data: 1, timestamp: 1 } },
      });
      svc.set("evalsLastProjectId", "p1");
      localStorage.setItem("dashboard_metrics_cache", "{}");
      localStorage.setItem("evals_last_project_id", "p0");
      SESSION_SCOPED_RAW_KEYS.forEach((key) => localStorage.setItem(key, "x"));

      svc.clearSessionData();

      expect(localStorage.getItem(KEYS.dashboardMetricsCache.key)).toBeNull();
      expect(localStorage.getItem(KEYS.evalsLastProjectId.key)).toBeNull();
      expect(localStorage.getItem("dashboard_metrics_cache")).toBeNull();
      expect(localStorage.getItem("evals_last_project_id")).toBeNull();
      SESSION_SCOPED_RAW_KEYS.forEach((key) => expect(localStorage.getItem(key)).toBeNull());
      expect(SESSION_SCOPED_RAW_KEYS).toEqual(
        expect.arrayContaining([RAW_KEYS.evalsCurrentOrg, RAW_KEYS.advisorLlmKey]),
      );
    });

    it("keeps values stamped with their session, UI preferences, auth and redux-persist", () => {
      const svc = new StorageService();
      const A1 = { userId: 1, organizationId: 1 };
      svc.setScoped("evalsRecentProjects", A1, [{ id: "p1", name: "Fraud model" }]);
      svc.setScopedRaw(RAW_KEYS.recentSearches, A1, [{ query: "fraud" }]);
      svc.set("preferences", { date_format: "DD-MM-YYYY" });
      svc.set("darkMode", true);
      svc.set("language", "de");
      svc.set("tasksViewTab", "deadline");
      svc.setRaw(dynamicKeys.columns("risks"), ["name"]);
      svc.setRaw(dynamicKeys.riskAnalysisDraft(1, "12"), { savedAt: 1, answers: {} });
      localStorage.setItem("persist:root", "{}");

      svc.clearSessionData();

      expect(svc.getScoped("evalsRecentProjects", A1)).toEqual([{ id: "p1", name: "Fraud model" }]);
      expect(svc.getScopedRaw(RAW_KEYS.recentSearches, A1)).toEqual([{ query: "fraud" }]);
      expect(svc.get("preferences", {})).toEqual({ date_format: "DD-MM-YYYY" });
      expect(svc.get("darkMode", false)).toBe(true);
      expect(svc.get("language", "en")).toBe("de");
      expect(svc.get("tasksViewTab", "list")).toBe("deadline");
      expect(svc.getRaw(dynamicKeys.columns("risks"), null)).toEqual(["name"]);
      expect(localStorage.getItem(dynamicKeys.riskAnalysisDraft(1, "12"))).not.toBeNull();
      expect(localStorage.getItem("persist:root")).toBe("{}");
    });

    it("marks only session data keys as session-scoped", () => {
      const scoped = Object.entries(KEYS)
        .filter(([, config]) => "sessionScoped" in config && config.sessionScoped)
        .map(([name]) => name)
        .sort();
      expect(scoped).toEqual(["dashboardMetricsCache", "evalsLastProjectId"]);
    });
  });

  describe("clearNamespace", () => {
    it("removes only verifywise_* keys, leaving auth/redux-persist keys intact", () => {
      const svc = new StorageService();
      svc.set("tasksViewTab", "deadline");
      svc.setRaw("verifywise_other", "y", { raw: true });
      localStorage.setItem("token", "jwt");
      localStorage.setItem("persist:root", "{}");

      svc.clearNamespace();

      expect(localStorage.getItem(KEYS.tasksViewTab.key)).toBeNull();
      expect(localStorage.getItem("verifywise_other")).toBeNull();
      expect(localStorage.getItem("token")).toBe("jwt");
      expect(localStorage.getItem("persist:root")).toBe("{}");
    });

    it("clears namespaced keys from the in-memory backend (no window)", () => {
      vi.stubGlobal("window", undefined);
      const svc = new StorageService();
      svc.set("tasksViewTab", "deadline");
      svc.setRaw("token", "jwt", { raw: true });

      svc.clearNamespace();

      expect(svc.get("tasksViewTab", "list")).toBe("list"); // namespaced -> removed
      expect(svc.getRaw("token", null, { raw: true })).toBe("jwt"); // un-namespaced -> kept
    });

    it("does not throw when key enumeration fails", () => {
      const svc = new StorageService();
      svc.set("tasksViewTab", "deadline");
      vi.spyOn(Storage.prototype, "key").mockImplementation(() => {
        throw new Error("enumeration blocked");
      });
      expect(() => svc.clearNamespace()).not.toThrow();
    });
  });

  describe("sandbox / unavailable storage fallback", () => {
    it("falls back to memory when the constructor probe throws, never throwing", () => {
      const original = window.localStorage;
      const store: Record<string, string> = {};
      const throwingStorage = {
        getItem: (key: string) => store[key] ?? null,
        setItem: () => {
          throw new Error("storage disabled");
        },
        removeItem: (key: string) => {
          delete store[key];
        },
        key: (i: number) => Object.keys(store)[i] ?? null,
        clear: () => {
          for (const k of Object.keys(store)) delete store[k];
        },
        get length() {
          return Object.keys(store).length;
        },
      } as Storage;
      Object.defineProperty(window, "localStorage", {
        value: throwingStorage,
        writable: true,
        configurable: true,
      });

      try {
        const svc = new StorageService();
        expect(() => svc.set("tasksViewTab", "deadline")).not.toThrow();
        // Round-trips via the in-memory backend.
        expect(svc.get("tasksViewTab", "list")).toBe("deadline");
        // Nothing was written to the throwing localStorage backend.
        expect(window.localStorage.getItem(KEYS.tasksViewTab.key)).toBeNull();
      } finally {
        Object.defineProperty(window, "localStorage", {
          value: original,
          writable: true,
          configurable: true,
        });
      }
    });

    it("returns the fallback (no throw) when getItem throws after construction", () => {
      const svc = new StorageService();
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("read blocked");
      });
      expect(() => svc.get("preferences", { date_format: "DD" })).not.toThrow();
      expect(svc.get("preferences", { date_format: "DD" })).toEqual({ date_format: "DD" });
    });

    it("swallows a mid-session setItem failure (quota) and degrades to the fallback", () => {
      const svc = new StorageService();
      const original = window.localStorage;
      const store: Record<string, string> = {};
      const throwingStorage = {
        getItem: (key: string) => store[key] ?? null,
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        removeItem: (key: string) => {
          delete store[key];
        },
        key: (i: number) => Object.keys(store)[i] ?? null,
        clear: () => {
          for (const k of Object.keys(store)) delete store[k];
        },
        get length() {
          return Object.keys(store).length;
        },
      } as Storage;
      Object.defineProperty(window, "localStorage", {
        value: throwingStorage,
        writable: true,
        configurable: true,
      });

      try {
        // No throw; the write is dropped, so a subsequent read returns the fallback.
        expect(() => svc.set("preferences", { date_format: "X" })).not.toThrow();
        expect(svc.get("preferences", { date_format: "fallback" })).toEqual({
          date_format: "fallback",
        });
      } finally {
        Object.defineProperty(window, "localStorage", {
          value: original,
          writable: true,
          configurable: true,
        });
      }
    });
  });

  describe("SSR (no window)", () => {
    it("uses the in-memory backend for get/set/remove when window is undefined", () => {
      vi.stubGlobal("window", undefined);

      const svc = new StorageService();
      expect(() => svc.set("tasksViewTab", "deadline")).not.toThrow();
      expect(svc.get("tasksViewTab", "list")).toBe("deadline");

      svc.removeKey("tasksViewTab");
      expect(svc.get("tasksViewTab", "list")).toBe("list");
    });

    it("swallows a removeItem failure", () => {
      const svc = new StorageService();
      svc.setRaw("verifywise_tmp", "x", { raw: true });
      vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
        throw new Error("remove blocked");
      });
      expect(() => svc.remove("verifywise_tmp")).not.toThrow();
    });
  });

  describe("namespace constant", () => {
    it("matches the prefix used by the registry and factories", () => {
      expect(NAMESPACE).toBe("verifywise_");
      expect(KEYS.preferences.key.startsWith(NAMESPACE)).toBe(true);
    });
  });
});
