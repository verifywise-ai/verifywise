import { useCallback } from "react";
import { useTranslation as useReactI18nextTranslation } from "react-i18next";
import i18n from "../../i18n/i18next";
import { getLanguage, translateKey } from "../../i18n/bridge";
import { I18N_MODULE_IDS } from "../../i18n/routeModules";
import type { Lang } from "../../i18n/types";

/**
 * Translation hook over react-i18next and the JSON namespace store.
 *
 * `t(key)` looks across namespaces loaded for the current route and returns
 * the translated string or the English key itself. Passing an options object
 * enables native i18next interpolation/plural handling across all domain
 * namespaces; legacy `{name}` templates also continue to work via `fill()`.
 */
export const useTranslation = () => {
  useReactI18nextTranslation(); // subscribes to languageChanged + loaded events
  const lang: Lang = getLanguage();

  const t = useCallback(
    (key: string, options?: Record<string, unknown>): string => {
      if (options && Object.keys(options).length > 0) {
        return i18n.t(key, {
          ...options,
          ns: [...I18N_MODULE_IDS],
          keySeparator: false,
          nsSeparator: false,
          fallbackLng: false,
        });
      }
      return translateKey(key);
    },
    // lang re-binds the callback on language changes; react-i18next also
    // re-renders subscribers when lazy namespaces finish loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang],
  );

  return { t, lang };
};

export default useTranslation;
