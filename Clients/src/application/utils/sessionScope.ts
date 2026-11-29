import { store } from "../redux/store";
import { extractUserToken } from "../tools/extractToken";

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

/** The scope of `token`; null without a token, or one with no user or organization. */
export const scopeOfToken = (token: string | null | undefined): SessionScope | null => {
  const payload = token ? extractUserToken(token) : null;
  const userId = toId(payload?.id);
  const organizationId = toId(payload?.organizationId);
  return userId && organizationId ? { userId, organizationId } : null;
};

/** The current session's scope, from the auth token in the store; null when signed out. */
export const getSessionScope = (): SessionScope | null =>
  scopeOfToken(store.getState().auth?.authToken);

export const isSameScope = (a: SessionScope | null, b: SessionScope | null): boolean =>
  !!a && !!b && a.userId === b.userId && a.organizationId === b.organizationId;
