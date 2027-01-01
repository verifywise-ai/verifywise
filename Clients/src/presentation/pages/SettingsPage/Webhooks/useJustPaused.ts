import { useEffect, useState } from "react";

/** The server gives a request 60 seconds; then one more look at the log, which reloads every 15. */
const SETTLES_AFTER_MS = 80_000;

/**
 * Whether a request from before the pause of a webhook can still be under way. Counted from when
 * this page learns of the pause, as the API does not tell which requests are under way.
 */
export function useJustPaused(isPaused: boolean): boolean {
  const [isSettled, setIsSettled] = useState(false);
  useEffect(() => {
    if (!isPaused) return undefined;
    const timer = setTimeout(() => setIsSettled(true), SETTLES_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setIsSettled(false);
    };
  }, [isPaused]);
  return isPaused && !isSettled;
}
