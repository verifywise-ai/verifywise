/**
 * Engine tests for the Stage-2 i18next runtime (src/i18n/i18next.ts) and the
 * domTranslator compatibility shim over it. Uses the JSON resources from
 * public/locales via the test backend — nothing is mocked.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import i18n, { ensureI18nNamespacesForPath, i18nReady } from "../i18next";
import { initDomTranslator, setLanguage, translateKey } from "../domTranslator";
import { storageService } from "../../infrastructure/storage";
import deCommon from "./deCommon";

// A real key from the German common bundle whose translation differs from
// the English source.
const [KNOWN_KEY, KNOWN_DE] = Object.entries(deCommon).find(([key, value]) => key !== value) ?? [
  "",
  "",
];

const GAP_PROBE = "Completely untranslatable probe text zqx";
const OPT_OUT_PROBE = "Opted out probe text qxz";

const gaps = () =>
  (window as unknown as { __vwI18nGaps: () => Record<string, string[]> }).__vwI18nGaps();

describe("i18next engine", () => {
  beforeAll(async () => {
    storageService.set("language", "en");
    await i18nReady;
  });

  afterAll(() => {
    storageService.setRaw("vw_audit", "0", { raw: true });
    (window as unknown as { __vwI18nClear: () => void }).__vwI18nClear();
    document.body.innerHTML = "";
  });

  it("is a no-op for English: keys pass through and no namespaces load", async () => {
    expect(i18n.language).toBe("en");
    expect(translateKey("Hello")).toBe("Hello");
    await expect(ensureI18nNamespacesForPath("/vendors")).resolves.toBe(false);
  });

  it("translateKey reads the JSON-backed store once German loads", async () => {
    const loaded = new Promise<void>((resolve) =>
      window.addEventListener("vw:languagechange", () => resolve(), { once: true }),
    );
    setLanguage("de");
    await loaded;

    expect(i18n.language).toBe("de");
    // The baseline namespaces arrive with the language change.
    expect(i18n.hasResourceBundle("de", "common")).toBe(true);
    expect(i18n.hasResourceBundle("de", "changeNotice")).toBe(true);
    expect(translateKey(KNOWN_KEY)).toBe(KNOWN_DE);
  });

  it("passes missing keys through and never creates them in the store", () => {
    expect(translateKey(GAP_PROBE)).toBe(GAP_PROBE);
    expect(i18n.exists(GAP_PROBE)).toBe(false);
  });

  it("maps routes to namespaces and dedupes repeat loads", async () => {
    await expect(ensureI18nNamespacesForPath("/vendors")).resolves.toBe(true);
    expect(i18n.hasResourceBundle("de", "vendors")).toBe(true);

    await expect(ensureI18nNamespacesForPath("/login")).resolves.toBe(true);
    expect(i18n.hasResourceBundle("de", "authentication")).toBe(true);

    // Everything for this route is already loaded: nothing new.
    await expect(ensureI18nNamespacesForPath("/vendors")).resolves.toBe(false);
  });

  it("records untranslated DOM text in __vwI18nGaps, honoring the opt-out", async () => {
    storageService.set("language", "de");
    storageService.setRaw("vw_audit", "1", { raw: true });
    initDomTranslator();
    await new Promise((resolve) => setTimeout(resolve, 100));

    const probe = document.createElement("div");
    probe.textContent = GAP_PROBE;
    document.body.appendChild(probe);

    const optedOut = document.createElement("div");
    optedOut.setAttribute("data-vw-no-translate", "true");
    optedOut.textContent = OPT_OUT_PROBE;
    document.body.appendChild(optedOut);

    // Wait for the MutationObserver pass.
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(gaps().de ?? []).toContain(GAP_PROBE);
    expect(gaps().de ?? []).not.toContain(OPT_OUT_PROBE);
  });
});
