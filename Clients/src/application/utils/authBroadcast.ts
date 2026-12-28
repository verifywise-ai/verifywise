export type AuthBroadcastEvent = "login" | "logout";

interface AuthBroadcastMessage {
  id: string;
  tabId: string;
  type: AuthBroadcastEvent;
  at: number;
}

export const AUTH_BROADCAST_CHANNEL = "verifywise-auth";
/** Non-sensitive fallback marker for browsers without BroadcastChannel. */
export const AUTH_BROADCAST_STORAGE_KEY = "verifywise_auth_event";

const tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const seenIds = new Set<string>();

const createMessage = (type: AuthBroadcastEvent): AuthBroadcastMessage => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  tabId,
  type,
  at: Date.now(),
});

const isAuthMessage = (value: unknown): value is AuthBroadcastMessage => {
  if (!value || typeof value !== "object") return false;
  const msg = value as Partial<AuthBroadcastMessage>;
  return (
    typeof msg.id === "string" &&
    typeof msg.tabId === "string" &&
    (msg.type === "login" || msg.type === "logout")
  );
};

const markSeen = (id: string): boolean => {
  if (seenIds.has(id)) return false;
  seenIds.add(id);
  // Keep the dedupe set bounded for long-lived tabs.
  if (seenIds.size > 50) {
    const oldest = seenIds.values().next().value;
    if (oldest !== undefined) seenIds.delete(oldest);
  }
  return true;
};

/**
 * Notify other open tabs that the browser session signed in or out.
 * BroadcastChannel never delivers to the sender; the localStorage marker only
 * carries an opaque event type/timestamp (never a token or user data).
 */
export const notifyAuthEvent = (type: AuthBroadcastEvent): void => {
  const message = createMessage(type);
  markSeen(message.id);

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      channel.postMessage(message);
      channel.close();
    } catch {
      // BroadcastChannel blocked or unavailable.
    }
  }

  try {
    localStorage.setItem(AUTH_BROADCAST_STORAGE_KEY, JSON.stringify(message));
    localStorage.removeItem(AUTH_BROADCAST_STORAGE_KEY);
  } catch {
    // localStorage unavailable (private mode / sandbox).
  }
};

/**
 * Subscribe to auth events from other tabs. Returns an unsubscribe function.
 */
export const subscribeToAuthEvents = (
  handler: (event: AuthBroadcastEvent) => void,
): (() => void) => {
  let channel: BroadcastChannel | null = null;

  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      channel.onmessage = (event: MessageEvent<unknown>) => {
        if (!isAuthMessage(event.data)) return;
        if (event.data.tabId === tabId || !markSeen(event.data.id)) return;
        handler(event.data.type);
      };
    } catch {
      channel = null;
    }
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== AUTH_BROADCAST_STORAGE_KEY || !event.newValue) return;
    try {
      const message: unknown = JSON.parse(event.newValue);
      if (!isAuthMessage(message)) return;
      if (message.tabId === tabId || !markSeen(message.id)) return;
      handler(message.type);
    } catch {
      // Ignore malformed markers.
    }
  };

  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener("storage", onStorage);
    channel?.close();
  };
};
