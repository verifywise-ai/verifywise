import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { i18nReady } from "../i18next";
import { initI18nBridge, setLanguage } from "../bridge";
import { storageService } from "../../infrastructure/storage";
import deCommon from "./deCommon";

/**
 * Text the bridge has already translated no longer matches the English keys, so
 * a switch away from a non-English language cannot be done in place: the page
 * reloads and starts from the English source again.
 */
const [KEY, KEY_DE] = Object.entries(deCommon).find(([key, value]) => key !== value)!;

describe("switching the language", () => {
  const reload = vi.fn();
  const realLocation = window.location;

  beforeAll(async () => {
    storageService.set("language", "en");
    await i18nReady;
  });

  beforeEach(() => {
    reload.mockClear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { pathname: "/", reload },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
    document.body.innerHTML = "";
  });

  it("translates in place from English, and reloads when leaving German", async () => {
    await initI18nBridge();
    const node = document.createElement("p");
    node.textContent = KEY;
    document.body.appendChild(node);

    await setLanguage("de");
    expect(node.textContent).toBe(KEY_DE);
    expect(reload).not.toHaveBeenCalled();

    // Saving the preferences without changing the language is not a switch.
    await setLanguage("de");
    expect(reload).not.toHaveBeenCalled();

    await setLanguage("fr");
    expect(storageService.get("language", "en")).toBe("fr");
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
