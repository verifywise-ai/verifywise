/**
 * The German common bundle for assertions. Files under public/ cannot be
 * statically imported, so this goes through Vite's eager glob (the same
 * mechanism the Vitest i18n backend uses).
 */
const deCommon = Object.values(
  import.meta.glob<Record<string, string>>("../../../public/locales/de/common.json", {
    eager: true,
    import: "default",
  }),
)[0];

export default deCommon;
