/**
 * i18next backend used only under Vitest (imported by i18next.ts when
 * import.meta.env.MODE === "test"): there is no dev server serving /locales
 * in tests, so the same public/locales JSON the HTTP backend fetches in the
 * app is loaded through Vite's import.meta.glob instead. The import is
 * lazy, so tests that never switch language never read the JSON.
 */
import type { BackendModule, ReadCallback } from "i18next";

const loaders = import.meta.glob<{ default: Record<string, string> }>(
  "../../public/locales/*/*.json",
);

const JsonTestBackend: BackendModule = {
  type: "backend",
  init() {},
  read(language: string, namespace: string, callback: ReadCallback) {
    const loader = loaders[`../../public/locales/${language}/${namespace}.json`];
    if (!loader) {
      callback(new Error(`No locale bundle for ${language}/${namespace}`), false);
      return;
    }
    loader().then(
      (mod) => callback(null, mod.default),
      (err: unknown) => callback(err as Error, false),
    );
  },
};

export default JsonTestBackend;
