import { useEffect, useRef } from "react";

/**
 * Keeps the keyboard's place in a list that is edited: name the element to focus, and it gets
 * the focus once the changed `list` is on screen.
 */
export function useFocusAfterChange(list: unknown) {
  const elements = useRef(new Map<string, HTMLElement>());
  const next = useRef<string | null>(null);

  useEffect(() => {
    if (next.current === null) return;
    elements.current.get(next.current)?.focus();
    next.current = null;
  }, [list]);

  return {
    /** Ref callback for the element called `key`. */
    register: (key: string) => (element: HTMLElement | null) => {
      if (element) elements.current.set(key, element);
      else elements.current.delete(key);
    },
    focusNext: (key: string) => {
      next.current = key;
    },
  };
}
