/**
 * @deprecated Compatibility shim over the i18next engine (./i18next.ts).
 *
 * Stage 2 of the i18n rebuild (verifywise#4647): the single source of truth
 * for translations is the i18next resource store backed by
 * public/locales/<lng>/<domain>.json. This module keeps the Stage-1 API —
 * translateKey for non-React callers, the MutationObserver DOM walker for
 * unwrapped JSX text, setLanguage/getLanguage — until every JSX call-site
 * uses the useTranslation hook. Removal plan: verifywise#4647 item 10.
 * Do not add new call-sites; use the useTranslation hook instead.
 */
import { storageService } from "../infrastructure/storage";
import i18n, {
  ensureI18nNamespacesForPath,
  getStoredLanguage,
  i18nReady,
  preloadAllI18nNamespaces,
} from "./i18next";
import { I18N_MODULE_IDS } from "./routeModules";
import type { Lang } from "./types";

const TRANSLATABLE_ATTRS = ["placeholder", "title", "aria-label", "alt"];
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "CODE", "PRE"]);

let currentLang: Lang = getStoredLanguage();
let observer: MutationObserver | null = null;
let observerActive = false;

// Keep the shim's language in sync when the engine changes it.
i18n.on("languageChanged", (lng: string) => {
  if (SUPPORTED.includes(lng as Lang)) currentLang = lng as Lang;
});

// Newly arrived namespaces re-translate the document when the legacy
// bridge's observer is active (tests that only use translateKey/React hooks
// do not opt into post-render DOM mutation).
i18n.on("loaded", () => {
  if (observerActive && currentLang !== "en") translateAll();
});

/** The loaded namespaces of one language, merged for lookup by the bridge. */
let merged: { lang: Lang; namespaces: number; dict: Map<string, string> } | null = null;

/**
 * Every rendered text node goes through a lookup, so the loaded namespaces are
 * merged once and again only when another one arrives. Namespaces are only ever
 * added whole, so their number says whether the merge is current.
 *
 * Later domains in I18N_MODULE_IDS win when several define the same key.
 */
const loadedDictionary = (lang: Lang): Map<string, string> => {
  const byNamespace = (i18n.getDataByLanguage(lang) ?? {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
  const namespaces = Object.keys(byNamespace).length;
  if (merged?.lang === lang && merged.namespaces === namespaces) return merged.dict;

  const dict = new Map<string, string>();
  for (const id of I18N_MODULE_IDS) {
    for (const [key, value] of Object.entries(byNamespace[id] ?? {})) {
      if (typeof value === "string") dict.set(key, value);
    }
  }
  merged = { lang, namespaces, dict };
  return dict;
};

/**
 * Look up `key` in the namespaces loaded for `lang`. Read-only: missing keys
 * are never created in the store.
 */
const lookupResource = (lang: Lang, key: string): string | undefined =>
  lang === "en" ? undefined : loadedDictionary(lang).get(key);

// ─── i18n gap audit ──────────────────────────────────────────────────────────
// Enable with `localStorage.setItem("vw_audit", "1")` and reload. While active,
// every untranslated text node / attribute we encounter is logged to the
// console (deduplicated, throttled). Use `__vwI18nGaps()` in the console to
// dump the full list as JSON ready to paste into domain dictionaries (then npm run i18n:build).

const AUDIT_KEY = "vw_audit";
const auditMisses = new Map<string, Set<string>>(); // lang → set of source strings
let auditFlushTimer: ReturnType<typeof setTimeout> | null = null;

const isAuditOn = () =>
  typeof window !== "undefined" && storageService.getRaw(AUDIT_KEY, null, { raw: true }) === "1";

const looksLikeDynamicData = (s: string): boolean => {
  // Skip strings we'd never want to translate so the log isn't drowned in noise.
  if (s.length < 3) return true;
  if (/^\d/.test(s)) return true; // numbers, dates, IDs
  if (/^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s)) return true; // email
  if (/^https?:\/\//i.test(s)) return true; // URLs
  if (/^[\w-]+\/[\w.-]+$/.test(s)) return true; // paths / repo slugs
  if (!/[a-zA-Z]/.test(s)) return true; // pure punctuation/symbols
  if (/^\s*$/.test(s)) return true;
  return false;
};

const recordMiss = (text: string) => {
  if (!isAuditOn()) return;
  if (currentLang === "en") return;
  const trimmed = text.trim();
  if (!trimmed) return;
  if (looksLikeDynamicData(trimmed)) return;
  if (lookupResource(currentLang, trimmed) !== undefined) return;

  let bucket = auditMisses.get(currentLang);
  if (!bucket) {
    bucket = new Set();
    auditMisses.set(currentLang, bucket);
  }
  if (bucket.has(trimmed)) return;
  bucket.add(trimmed);

  // Throttle console output: log a count line at most every 500ms.
  if (auditFlushTimer) return;
  auditFlushTimer = setTimeout(() => {
    auditFlushTimer = null;
    const total = Array.from(auditMisses.values()).reduce((n, s) => n + s.size, 0);
    console.warn(`[i18n] ${total} missing string(s) so far. Run __vwI18nGaps() for the full list.`);
  }, 500);
};

if (typeof window !== "undefined") {
  (window as any).__vwI18nGaps = () => {
    const out: Record<string, string[]> = {};
    for (const [lang, set] of auditMisses) {
      out[lang] = Array.from(set).sort();
    }
    console.log(JSON.stringify(out, null, 2));
    return out;
  };
  (window as any).__vwI18nClear = () => {
    auditMisses.clear();
    console.log("[i18n] gap audit cleared.");
  };
}

const SUPPORTED: Lang[] = ["en", "de", "fr", "es"];

const announceDictionary = (lang: Lang) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("vw:languagechange", { detail: { lang } }));
};

const pathnameNow = (): string => (typeof window !== "undefined" ? window.location.pathname : "/");

let transitionQueue: Promise<void> = Promise.resolve();

const enqueueTransition = (work: () => Promise<void>): Promise<void> => {
  const next = transitionQueue.then(work, work);
  transitionQueue = next.catch(() => {});
  return next;
};

const applyLanguage = async (lang: Lang, pathname?: string): Promise<void> => {
  storageService.set("language", lang);
  currentLang = lang;
  await i18nReady;
  if (i18n.language !== lang) await i18n.changeLanguage(lang);
  // Read the path only now: the user can change page while the switch loads.
  if (lang !== "en") await ensureI18nNamespacesForPath(pathname ?? pathnameNow(), lang);
};

/**
 * @deprecated Stage-1 name kept for call-sites; use
 * ensureI18nNamespacesForPath (./i18next.ts) in new code.
 *
 * Loads the route's namespaces for the active language, then re-walks the
 * document once they arrive so DOM text updates after the async JSON loads.
 */
export const ensureI18nModulesForPath = async (pathname: string): Promise<void> =>
  enqueueTransition(async () => {
    if (currentLang === "en") return;
    await applyLanguage(currentLang, pathname);
    if (observerActive) translateAll();
  });

/**
 * @deprecated Stage-1 name kept for i18n tests; use
 * preloadAllI18nNamespaces (./i18next.ts) in new code.
 *
 * Load every domain namespace for the active language. Used by i18n tests so
 * screens that do not go through the router still see a full dictionary.
 */
export const preloadAllI18nModules = async (): Promise<void> => {
  await i18nReady;
  await enqueueTransition(async () => {
    if (currentLang === "en") return;
    await preloadAllI18nNamespaces(currentLang);
    if (observerActive) translateAll();
  });
};

const translate = (text: string): string | null => {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const translated = lookupResource(currentLang, trimmed);
  if (translated === undefined) {
    recordMiss(text);
    return null;
  }
  if (translated === trimmed) return null;
  return text.replace(trimmed, translated);
};

const walkTextNodes = (node: Node) => {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.nodeValue;
    if (!text || !text.trim()) return;
    const parent = node.parentElement;
    if (parent && SKIP_TAGS.has(parent.tagName)) return;
    if (parent?.closest('[data-vw-no-translate="true"]')) return;
    const next = translate(text);
    if (next !== null && next !== text) {
      node.nodeValue = next;
    }
    return;
  }

  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element;
    if (SKIP_TAGS.has(el.tagName)) return;
    if (el.getAttribute("data-vw-no-translate") === "true") return;

    for (const attr of TRANSLATABLE_ATTRS) {
      const val = el.getAttribute(attr);
      if (val) {
        const next = translate(val);
        if (next !== null && next !== val) {
          el.setAttribute(attr, next);
        }
      }
    }

    node.childNodes.forEach(walkTextNodes);
  }
};

const translateAll = () => {
  if (currentLang === "en") return;
  if (typeof document === "undefined" || !document.body) return;
  walkTextNodes(document.body);
};

const startObserver = () => {
  if (observer) return;
  observer = new MutationObserver((mutations) => {
    if (currentLang === "en") return;
    for (const m of mutations) {
      if (m.type === "childList") {
        m.addedNodes.forEach(walkTextNodes);
      } else if (m.type === "characterData") {
        walkTextNodes(m.target);
      } else if (m.type === "attributes") {
        if (m.target.nodeType === Node.ELEMENT_NODE) {
          const el = m.target as Element;
          const attr = m.attributeName;
          if (attr && TRANSLATABLE_ATTRS.includes(attr)) {
            const val = el.getAttribute(attr);
            if (val) {
              const next = translate(val);
              if (next !== null && next !== val) {
                el.setAttribute(attr, next);
              }
            }
          }
        }
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: TRANSLATABLE_ATTRS,
  });
};

/** Resolves once the stored language's texts for the current page are applied. */
export const initI18nBridge = (): Promise<void> => {
  if (typeof window === "undefined") return Promise.resolve();
  observerActive = true;
  startObserver();
  return enqueueTransition(async () => {
    await applyLanguage(getStoredLanguage());
    translateAll();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => translateAll(), { once: true });
    }
  });
};

/**
 * Switch the language. From English the page is translated in place, and the
 * promise resolves once the route's namespaces are applied.
 *
 * Leaving another language reloads the page: text the bridge has translated no
 * longer matches the English keys, and React does not write it again because its
 * own value has not changed.
 */
export const setLanguage = (lang: Lang): Promise<void> => {
  if (lang === currentLang) return Promise.resolve();
  if (currentLang !== "en") {
    storageService.set("language", lang);
    window.location.reload();
    return Promise.resolve();
  }
  return enqueueTransition(async () => {
    await applyLanguage(lang);
    translateAll();
    announceDictionary(lang);
  });
};

export const getLanguage = (): Lang => currentLang;

// Synchronous lookup against loaded i18next JSON resources, for non-DOM
// consumers (customAxios error toasts, useTranslation). English keys pass
// through, as do keys seen before namespaces have finished loading.
export const translateKey = (key: string): string => {
  if (currentLang === "en") return key;
  return lookupResource(currentLang, key) ?? key;
};
