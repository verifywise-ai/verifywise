import { KEYS, NAMESPACE, SESSION_SCOPED_RAW_KEYS } from "./storageKeys";
import type {
  ScopedEntries,
  ScopedKeyName,
  StorageKeyConfig,
  StorageOptions,
  StorageScope,
  StorageValueMap,
} from "./storage.types";

const PROBE_KEY = `${NAMESPACE}__probe__`;

/**
 * Typed, safe wrapper around `localStorage`.
 *
 * - **Never throws.** When `localStorage` is unavailable (SSR, private mode,
 *   sandboxed iframe) or errors (quota), it transparently falls back to an
 *   in-memory `Map` for the lifetime of the instance.
 * - **JSON-safe.** (De)serializes JSON by default and returns the provided
 *   fallback on parse failure. `raw: true` keys are read/written as plain strings.
 * - **Namespaced.** Canonical keys live under `verifywise_` (see `storageKeys.ts`).
 *
 * Mirrors the try/catch + `console.warn` style of
 * `application/utils/paginationStorage.ts`.
 */
export class StorageService {
  private readonly memory = new Map<string, string>();
  private readonly available: boolean;

  constructor() {
    this.available = StorageService.probe();
  }

  /** Probe once whether a usable `localStorage` exists in this environment. */
  private static probe(): boolean {
    if (typeof window === "undefined" || !window.localStorage) {
      return false;
    }
    try {
      window.localStorage.setItem(PROBE_KEY, "1");
      window.localStorage.removeItem(PROBE_KEY);
      return true;
    } catch {
      return false;
    }
  }

  // `localStorage` and the in-memory Map are mutually exclusive: the constructor
  // probe decides once whether storage is usable. When it is not, every operation
  // uses `memory`. When it is, `window.localStorage` is read live on each call (so
  // the source of truth always reflects the current tab) and transient failures
  // (e.g. quota) are swallowed with a warning so callers never see a throw.

  private readString(key: string): string | null {
    if (!this.available) {
      return this.memory.has(key) ? (this.memory.get(key) as string) : null;
    }
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      console.warn(`StorageService: failed to read "${key}":`, error);
      return null;
    }
  }

  private writeString(key: string, value: string): void {
    if (!this.available) {
      this.memory.set(key, value);
      return;
    }
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      console.warn(`StorageService: failed to write "${key}":`, error);
    }
  }

  private deleteString(key: string): void {
    if (!this.available) {
      this.memory.delete(key);
      return;
    }
    try {
      window.localStorage.removeItem(key);
    } catch (error) {
      console.warn(`StorageService: failed to remove "${key}":`, error);
    }
  }

  /** Read `key`, migrating from `opts.legacyKey` on first access if needed. */
  private readWithLegacy(key: string, opts: StorageOptions): string | null {
    const current = this.readString(key);
    if (current !== null || !opts.legacyKey) {
      return current;
    }
    const legacy = this.readString(opts.legacyKey);
    if (legacy === null) {
      return null;
    }
    // One-time migration: copy to the canonical key, drop the legacy one.
    this.writeString(key, legacy);
    this.deleteString(opts.legacyKey);
    return legacy;
  }

  // --- Raw, string-keyed accessors (factory keys + escape hatch) ---

  getRaw<T>(key: string, fallback: T, opts: StorageOptions = {}): T {
    const stored = this.readWithLegacy(key, opts);
    if (stored === null) {
      return fallback;
    }
    if (opts.raw) {
      return stored as unknown as T;
    }
    try {
      return JSON.parse(stored) as T;
    } catch (error) {
      console.warn(`StorageService: failed to parse JSON for "${key}":`, error);
      return fallback;
    }
  }

  setRaw<T>(key: string, value: T, opts: StorageOptions = {}): void {
    const serialized = opts.raw ? String(value) : JSON.stringify(value);
    this.writeString(key, serialized);
  }

  remove(key: string): void {
    this.deleteString(key);
  }

  // --- Typed, registry-driven accessors ---

  get<K extends keyof StorageValueMap>(name: K, fallback: StorageValueMap[K]): StorageValueMap[K] {
    const config: StorageKeyConfig = KEYS[name];
    return this.getRaw(config.key, fallback, config);
  }

  set<K extends keyof StorageValueMap>(name: K, value: StorageValueMap[K]): void {
    const config: StorageKeyConfig = KEYS[name];
    this.setRaw(config.key, value, config);
  }

  removeKey<K extends keyof StorageValueMap>(name: K): void {
    this.remove(KEYS[name].key);
  }

  // --- Session-scoped values (stamped with user + organization) ---

  /**
   * The entries stored at `key` for `scope`, or null. A value stamped for
   * another user or organization, or stored in an older unstamped format, is
   * removed and never returned. Without a scope nothing is read.
   */
  getScopedRaw<T>(key: string, scope: StorageScope | null, opts: StorageOptions = {}): T | null {
    if (!scope) return null;
    const stored = this.getRaw<unknown>(key, null, opts);
    if (stored === null) return null;
    const value = stored as Partial<StorageScope> & { entries?: unknown };
    const matches =
      typeof value === "object" &&
      value.userId === scope.userId &&
      value.organizationId === scope.organizationId &&
      value.entries !== undefined &&
      value.entries !== null;
    if (!matches) {
      this.deleteString(key);
      return null;
    }
    return value.entries as T;
  }

  /** Stores `entries` at `key` stamped with `scope`; does nothing without a scope. */
  setScopedRaw<T>(key: string, scope: StorageScope | null, entries: T): void {
    if (!scope) return;
    this.setRaw(key, {
      userId: scope.userId,
      organizationId: scope.organizationId,
      entries,
    });
  }

  getScoped<K extends ScopedKeyName>(name: K, scope: StorageScope | null): ScopedEntries<K> | null {
    const config: StorageKeyConfig = KEYS[name];
    return this.getScopedRaw<ScopedEntries<K>>(config.key, scope, config);
  }

  setScoped<K extends ScopedKeyName>(
    name: K,
    scope: StorageScope | null,
    entries: ScopedEntries<K>,
  ): void {
    this.setScopedRaw(KEYS[name].key, scope, entries);
  }

  /** Every stored key that starts with `prefix` (localStorage or the in-memory fallback). */
  keysWithPrefix(prefix: string): string[] {
    if (!this.available) {
      return Array.from(this.memory.keys()).filter((k) => k.startsWith(prefix));
    }
    const found: string[] = [];
    try {
      const ls = window.localStorage;
      for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i);
        if (k && k.startsWith(prefix)) found.push(k);
      }
    } catch (error) {
      console.warn("StorageService: failed to enumerate keys:", error);
    }
    return found;
  }

  /**
   * Remove every key that holds one session's server data: the registry keys
   * marked `sessionScoped` (and their legacy keys, so a later read cannot
   * migrate old data back) and `SESSION_SCOPED_RAW_KEYS`. UI preferences
   * (theme, language, table sorting, column widths) are kept.
   *
   * Called whenever a session starts or ends (sign-in, organization switch,
   * logout, forced logout), so nothing one user or organization saw is shown
   * to the next.
   */
  clearSessionData(): void {
    const configs: StorageKeyConfig[] = Object.values(KEYS);
    for (const config of configs) {
      if (!config.sessionScoped) continue;
      this.deleteString(config.key);
      if (config.legacyKey) this.deleteString(config.legacyKey);
    }
    SESSION_SCOPED_RAW_KEYS.forEach((key) => this.deleteString(key));
  }

  /**
   * Remove only VerifyWise-namespaced (`verifywise_*`) keys — e.g. on logout —
   * leaving auth (`token`) and redux-persist (`persist:root`) entries intact.
   */
  clearNamespace(): void {
    const toDelete: string[] = [];
    if (this.available) {
      try {
        const ls = window.localStorage;
        for (let i = 0; i < ls.length; i++) {
          const k = ls.key(i);
          if (k && k.startsWith(NAMESPACE)) {
            toDelete.push(k);
          }
        }
      } catch (error) {
        console.warn("StorageService: failed to enumerate keys:", error);
      }
    }
    toDelete.forEach((k) => this.deleteString(k));
    for (const k of Array.from(this.memory.keys())) {
      if (k.startsWith(NAMESPACE)) {
        this.memory.delete(k);
      }
    }
  }
}

/** Shared singleton — import this in app code. */
export const storageService = new StorageService();
