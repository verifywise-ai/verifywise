import { storageService, type ScopedEntries } from "../../infrastructure/storage";
import { getSessionScope, isSameScope, type SessionScope } from "./sessionScope";

export type RecentName = "evalsRecentExperiments" | "evalsRecentProjects";

// The session the lists in component state were loaded for. A save is skipped
// once the session has changed (another tab signed in as someone else or into
// another organization before the reload), so lists loaded for one session are
// never stored stamped with the next one.
let loadedScope: SessionScope | null = null;

/**
 * Recently viewed Evals projects or experiments of the signed-in user in this
 * organization. Stored stamped with the session, so another user or
 * organization on the same browser never sees them.
 */
export const loadRecent = <K extends RecentName>(name: K) => {
  loadedScope = getSessionScope();
  const entries = storageService.getScoped(name, loadedScope);
  return Array.isArray(entries) ? entries : [];
};

export const saveRecent = <K extends RecentName>(name: K, entries: ScopedEntries<K>): void => {
  if (!loadedScope || !isSameScope(loadedScope, getSessionScope())) return;
  storageService.setScoped(name, loadedScope, entries);
};
