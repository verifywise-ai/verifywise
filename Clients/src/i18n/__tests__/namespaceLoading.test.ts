import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n, { ensureI18nNamespacesForPath, i18nReady } from "../i18next";
import { initI18nBridge, setLanguage } from "../bridge";
import { storageService } from "../../infrastructure/storage";

type Read = (lng: string, ns: string, done: (err: unknown, data: unknown) => void) => void;
const backend = () =>
  (i18n.services.backendConnector as unknown as { backend: { read: Read } }).backend;

describe("loading the namespaces of a page", () => {
  const realLocation = window.location;
  const goTo = (pathname: string) =>
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { pathname, reload: vi.fn() },
    });

  beforeEach(async () => {
    storageService.set("language", "en");
    await i18nReady;
    await i18n.changeLanguage("en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  });

  it("asks again on the next visit for a file that failed to load", async () => {
    await i18n.changeLanguage("fr");
    const spy = vi
      .spyOn(backend(), "read")
      .mockImplementation((_lng, _ns, done) => done(new Error("not JSON"), false));

    await expect(ensureI18nNamespacesForPath("/vendors")).resolves.toBe(false);
    expect(i18n.hasResourceBundle("fr", "vendors")).toBe(false);

    spy.mockRestore();
    await expect(ensureI18nNamespacesForPath("/vendors")).resolves.toBe(true);
    expect(i18n.hasResourceBundle("fr", "vendors")).toBe(true);
  });

  it("loads the page the user moved to while the switch was running", async () => {
    // Not a page of the test above: changeLanguage loads every namespace asked for before.
    goTo("/settings");
    await initI18nBridge();
    const change = i18n.changeLanguage.bind(i18n);
    vi.spyOn(i18n, "changeLanguage").mockImplementation((lng) => {
      goTo("/tasks");
      return change(lng);
    });
    await setLanguage("de");
    expect(i18n.hasResourceBundle("de", "tasks")).toBe(true);
  });
});
