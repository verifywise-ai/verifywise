import type { Lang } from "../i18n/types";

/**
 * Test-only view of the exact JSON resources served in production.
 * Never imported by application code, so merging every namespace here does
 * not put translation bundles in the browser entry chunk.
 */
const modules = import.meta.glob<Record<string, string>>("../../public/locales/*/*.json", {
  eager: true,
  import: "default",
});

export const translations: Record<string, Record<string, string>> = {
  en: {},
  de: {},
  fr: {},
  es: {},
};

for (const [file, bundle] of Object.entries(modules)) {
  const lang = file.match(/locales\/([^/]+)\//)?.[1] as Lang | undefined;
  if (lang && lang in translations) Object.assign(translations[lang], bundle);
}
