import { useEffect } from "react";

/**
 * Runs `onRestore` when the browser shows this page from its page cache, as after Back on a
 * Microsoft page. The page is then as it was left: still busy.
 */
export function usePageRestore(onRestore: () => void) {
  useEffect(() => {
    const handle = (event: PageTransitionEvent) => {
      if (event.persisted) onRestore();
    };
    window.addEventListener("pageshow", handle);
    return () => window.removeEventListener("pageshow", handle);
  }, [onRestore]);
}
