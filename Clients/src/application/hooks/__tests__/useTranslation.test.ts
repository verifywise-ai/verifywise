import { describe, it, expect, beforeAll } from "vitest";
import { renderHook, act } from "@testing-library/react";

import i18n, { ensureI18nNamespacesForPath, i18nReady } from "../../../i18n/i18next";
import { setLanguage } from "../../../i18n/domTranslator";
import { storageService } from "../../../infrastructure/storage";
import deCommon from "../../../i18n/__tests__/deCommon";

import { useTranslation } from "../useTranslation";

// A real key from the German common bundle whose translation differs from
// the English source.
const [KNOWN_KEY, KNOWN_DE] = Object.entries(deCommon).find(([key, value]) => key !== value) ?? [
  "",
  "",
];

const setLanguageDe = async () => {
  // Engine + shim state persists across tests in this file: once German is
  // active, later switches would take the reload branch of setLanguage.
  if (i18n.language === "de") return;
  await act(async () => {
    const loaded = new Promise<void>((resolve) =>
      window.addEventListener("vw:languagechange", () => resolve(), { once: true }),
    );
    setLanguage("de");
    await loaded;
  });
};

describe("useTranslation", () => {
  beforeAll(async () => {
    storageService.set("language", "en");
    await i18nReady;
  });

  it("returns the key unchanged when the active language is English", () => {
    const { result } = renderHook(() => useTranslation());

    expect(result.current.lang).toBe("en");
    expect(result.current.t("Hello")).toBe("Hello");
  });

  it("updates the language when setLanguage switches it", async () => {
    const { result } = renderHook(() => useTranslation());

    expect(result.current.lang).toBe("en");
    await setLanguageDe();

    expect(result.current.lang).toBe("de");
    expect(i18n.language).toBe("de");
  });

  it("translates a known key when a non-English language is active", async () => {
    const { result } = renderHook(() => useTranslation());
    await setLanguageDe();

    expect(result.current.lang).toBe("de");
    expect(result.current.t(KNOWN_KEY)).toBe(KNOWN_DE);
  });

  it("falls back to the key when no translation exists", async () => {
    const { result } = renderHook(() => useTranslation());
    await setLanguageDe();

    expect(result.current.t("Untranslated Key")).toBe("Untranslated Key");
  });

  it("t() results update when a route namespace finishes loading", async () => {
    const { result } = renderHook(() => useTranslation());
    await setLanguageDe();

    // "Preview suggested risk" lives in the vendors namespace, which is
    // not loaded yet: the key passes through untranslated…
    expect(result.current.t("Preview suggested risk")).toBe("Preview suggested risk");

    await act(async () => {
      await ensureI18nNamespacesForPath("/vendors");
    });

    // …and once the namespace arrives, the hook re-renders with it loaded.
    expect(result.current.t("Preview suggested risk")).toBe("Vorschau des vorgeschlagenen Risikos");
  });
});
