import { useCallback, useEffect, useState } from "react";
import i18n, { SUPPORTED_LANGS } from "../../i18n/i18next";
import { getLanguage, translateKey } from "../../i18n/bridge";
import { I18N_MODULE_IDS } from "../../i18n/routeModules";
import type { Lang } from "../../i18n/types";

const activeLang = (): Lang => {
  const candidate = i18n.language || i18n.resolvedLanguage || getLanguage();
  return (SUPPORTED_LANGS as readonly string[]).includes(candidate) ? (candidate as Lang) : "en";
};

/**
 * Translation hook over the i18next engine and lazy JSON namespaces.
 *
 * Re-binds `t` on language changes and on namespace loads for non-English
 * languages. English needs no resource loads, so unrelated `loaded` events
 * never invalidate memoized translations or components depending on `t`.
 */
export const useTranslation = () => {
  const [state, setState] = useState(() => ({ lang: activeLang(), version: 0 }));

  useEffect(() => {
    const onLanguageChanged = () =>
      setState((s) => ({ lang: activeLang(), version: s.version + 1 }));
    const onLoaded = () => {
      if (activeLang() !== "en") {
        setState((s) => ({ lang: s.lang, version: s.version + 1 }));
      }
    };
    i18n.on("languageChanged", onLanguageChanged);
    i18n.on("loaded", onLoaded);
    return () => {
      i18n.off("languageChanged", onLanguageChanged);
      i18n.off("loaded", onLoaded);
    };
  }, []);

  const { lang, version } = state;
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
    [lang, version],
  );

  return { t, lang };
};

export default useTranslation;
