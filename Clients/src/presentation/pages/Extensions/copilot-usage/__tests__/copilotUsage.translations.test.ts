import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { modulesForPath } from "../../../../../i18n/routeModules";
import { LANGS } from "../../../../../test/i18nHelpers";

const FOLDER = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STRING = /"((?:[^"\\]|\\.)*)"/g;

const REPORT_FOLDER = resolve(FOLDER, "../../ShadowAI");

const sourcesIn = (folder: string, name: RegExp) =>
  readdirSync(folder)
    .filter((file) => name.test(file))
    .map((file) => resolve(folder, file));

/** Every text the pages show is written as t("...") or listed in a table of texts. */
function sourceTexts(files: string[]): string[] {
  const texts = new Set<string>();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const [, text] of source.matchAll(STRING)) {
      // A sentence or a label: starts with a capital letter or a placeholder and is no identifier.
      if (/^(?:[A-Z][a-z]+\b|\{(?:count|name)\})/.test(text) && !/^[A-Za-z]+[A-Z]\w*$/.test(text)) {
        texts.add(JSON.parse(`"${text}"`));
      }
    }
  }
  // Product names, a provider and the icon of a tab.
  return [...texts].filter(
    (text) => !["Custom", "Microsoft 365 Copilot", "Microsoft Teams", "Radar"].includes(text),
  );
}

/** Shared components whose texts these pages show too. */
const SHARED_SOURCES = ["CopilotRetentionConfirmation", "ExtensionSyncPanel"].map((name) =>
  resolve(FOLDER, `../../../components/${name}/index.tsx`),
);
const REPORT_SOURCES = sourcesIn(REPORT_FOLDER, /^(?:copilot|purpose).*\.tsx?$/i);

describe("Copilot usage translations", () => {
  it("say sensitive use and not allowed on the page, never purpose or prohibited", () => {
    expect(sourceTexts(REPORT_SOURCES).filter((text) => /purpose|prohibited/i.test(text))).toEqual(
      [],
    );
  });

  it("hold the texts of the shared components on the settings page", async () => {
    const modules = await Promise.all(
      modulesForPath("/extensions/copilot-usage/settings").map(
        (name) => import(`../../../../../i18n/modules/${name}.ts`),
      ),
    );
    // Written as plain JSX in the panel, so not found as a string.
    const texts = [...sourceTexts(SHARED_SOURCES), "Last sync:", "Enable automatic sync"];
    expect(texts.length).toBeGreaterThan(10);
    for (const lang of LANGS) {
      const dictionary = Object.assign({}, ...modules.map((module) => module[lang]));
      expect(texts.filter((text) => !dictionary[text])).toEqual([]);
    }
  });

  it.each([
    ["/extensions/copilot-usage/settings", sourcesIn(FOLDER, /\.tsx?$/), 50],
    ["/extensions/copilot-usage/callback", sourcesIn(FOLDER, /\.tsx?$/), 50],
    ["/shadow-ai/copilot", REPORT_SOURCES, 90],
  ] as const)("are all in a dictionary module that %s loads", async (path, files, atLeast) => {
    const modules = await Promise.all(
      modulesForPath(path).map((name) => import(`../../../../../i18n/modules/${name}.ts`)),
    );
    const texts = sourceTexts(files);
    expect(texts.length).toBeGreaterThan(atLeast);
    for (const lang of LANGS) {
      const dictionary = Object.assign({}, ...modules.map((module) => module[lang]));
      expect(texts.filter((text) => !dictionary[text])).toEqual([]);
    }
  });
});
