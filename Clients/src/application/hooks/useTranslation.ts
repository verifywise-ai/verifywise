import { useCallback } from "react";
import { useTranslation as useReactI18nextTranslation } from "react-i18next";
import { getLanguage, translateKey } from "../../i18n/domTranslator";

/**
 * Translation hook over the i18next engine (src/i18n/i18next.ts).
 *
 * API unchanged from the Stage-1 hook: `t(key)` returns the translation or
 * the English key itself, `lang` is the active language. react-i18next's
 * subscription re-renders consumers when the language changes and when the
 * route's namespaces arrive; the lookup reads the shared i18next store via
 * the DOM translator's translateKey, so a key from any loaded namespace
 * resolves without naming the namespace.
 */
export const useTranslation = () => {
  useReactI18nextTranslation();
  const lang = getLanguage();

  const t = useCallback(
    (key: string): string => translateKey(key),
    // lang re-binds the callback so consumers re-render on a language change;
    // react-i18next re-renders when new namespaces arrive, and translateKey
    // always reads the live i18next store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang],
  );

  return { t, lang };
};

export default useTranslation;
