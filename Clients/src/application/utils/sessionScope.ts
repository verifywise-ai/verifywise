import type { SessionClaims } from "../redux/auth/authSlice";
import { store } from "../redux/store";

/**
 * The user and organization a session belongs to. Browser caches of server
 * data are stamped with it, so a cache written in one session is never shown
 * in another (another user on the same browser, or the same user after
 * signing in to another organization).
 */
export interface SessionScope {
  userId: number;
  organizationId: number;
}

const toId = (value: unknown): number | null => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

/** The scope of `session`; null when signed out, or one with no user or organization. */
export const scopeOfSession = (session: SessionClaims | null | undefined): SessionScope | null => {
  const userId = toId(session?.id);
  const organizationId = toId(session?.organizationId);
  return userId && organizationId ? { userId, organizationId } : null;
};

/** The current session's scope, from the session claims in the store; null when signed out. */
export const getSessionScope = (): SessionScope | null =>
  scopeOfSession(store.getState().auth?.session);

export const isSameScope = (a: SessionScope | null, b: SessionScope | null): boolean =>
  !!a && !!b && a.userId === b.userId && a.organizationId === b.organizationId;
