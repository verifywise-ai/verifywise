import { useEffect, useRef } from "react";

/** False once the user has left: an answer that comes after that must not move the browser. */
export function useMounted() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
