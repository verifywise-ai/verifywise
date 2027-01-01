import { useCallback, useRef } from "react";

/**
 * Runs an action unless the one before is still running. `isPending` of a mutation is a moment
 * late, so a fast second click can get past a button that it disables.
 */
export function useSingleRun() {
  const isRunning = useRef(false);
  return useCallback(async (action: () => Promise<void>) => {
    if (isRunning.current) return;
    isRunning.current = true;
    try {
      await action();
    } finally {
      isRunning.current = false;
    }
  }, []);
}
