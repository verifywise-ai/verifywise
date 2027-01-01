import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  ACTION_LABELS,
  DELIVERY_STATUS_LABELS,
  DISABLED_REASON_LABELS,
  ERROR_REASON_LABELS,
  EVENT_TYPE_LABELS,
  RECORD_TYPE_LABELS,
  WEBHOOK_STATUS_LABELS,
} from "../../presentation/pages/SettingsPage/Webhooks/webhookLabels";
import { modulesForPath } from "../routeModules";

// A key that sits only in another area's module is shown in English until the user happens to
// open that area, and `i18n:audit:strict` accepts it. This reads the tab's code, and looks only
// in the modules that /settings/webhooks loads.

const SETTINGS = join(__dirname, "..", "..", "presentation", "pages", "SettingsPage");
const TAB = join(SETTINGS, "Webhooks");
const PLACEHOLDERS = /\{\w+\}/g;

/** Texts of the server, which has no Spanish and sends English then. */
const SERVER_TEXTS = [
  "The request is not valid.",
  "Enter a name of up to 255 characters.",
  "Enter an address that starts with https://",
  "This address can't be used.",
  "Choose at least one event.",
  "This header name can't be used.",
  "This header value can't be used.",
  "Enter the header value again, because the address changed.",
  "You can add up to 10 webhooks.",
  "Webhook not found.",
  "Choose a number of days from 1 to 30.",
  "Delivery not found.",
  "This delivery is still waiting to be sent.",
  "Turn the webhook on first.",
  "Send a new test instead.",
  "This delivery can't be sent again.",
  "This delivery is older than 30 days and can't be sent again.",
  "Too many tests. Try again in a minute.",
  "Too many resends. Try again in a minute.",
];

const LABELS = [
  EVENT_TYPE_LABELS,
  RECORD_TYPE_LABELS,
  ACTION_LABELS,
  WEBHOOK_STATUS_LABELS,
  DELIVERY_STATUS_LABELS,
  ERROR_REASON_LABELS,
  DISABLED_REASON_LABELS,
].flatMap((labels) => Object.values(labels));

const literalsIn = (node: ts.Node, found: string[] = []): string[] => {
  if (ts.isStringLiteralLike(node)) found.push(node.text);
  ts.forEachChild(node, (child) => {
    literalsIn(child, found);
  });
  return found;
};

/** Every literal inside a call of t(). */
const stringsInCode = (): string[] => {
  const keys: string[] = [];
  for (const file of readdirSync(TAB).filter((name) => /\.tsx?$/.test(name))) {
    const path = join(TAB, file);
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "t"
      ) {
        node.arguments.forEach((argument) => keys.push(...literalsIn(argument)));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return keys;
};

const loaded = async (lang: "de" | "fr" | "es"): Promise<Record<string, string>> => {
  const modules = await Promise.all(
    ["common", ...modulesForPath("/settings/webhooks")].map(
      (id) => import(`../modules/${id}.ts`) as Promise<Record<string, Record<string, string>>>,
    ),
  );
  return Object.assign({}, ...modules.map((module) => module[lang]));
};

describe("the webhooks tab's strings", () => {
  /** The text of a constant that reaches t() by its name. */
  const constant = (file: string, name: string) => {
    const match = new RegExp(`${name}\\s*"([^"]+)"`).exec(readFileSync(join(TAB, file), "utf8"));
    return match ? [match[1]] : [];
  };
  const keys = new Set([
    ...stringsInCode(),
    ...LABELS,
    ...SERVER_TEXTS,
    ...constant("webhookLabels.ts", "HTTP_STATUS_LABEL ="),
    ...constant("WebhookFormModal.tsx", "UNKNOWN_ERROR ="),
    ...constant("WebhookFormModal.tsx", '"credentials":'),
    ...constant("WebhookFormModal.tsx", '"blocked-address":'),
    // The sidebar of the settings page, which the DOM translator translates.
    "Webhooks",
    "Tell another system when a record changes",
  ]);

  it("are found in the code", () => {
    expect(keys).toContain("Add webhook");
    expect(keys).toContain("The webhooks could not be loaded.");
    expect(keys).toContain("the receiver answered with status {code}");
    expect(keys).toContain("Remove the user name and password from the address.");
    expect(keys).toContain("Something went wrong, please try again");
    expect(keys.size).toBeGreaterThan(110);
  });

  it.each(["de", "fr", "es"] as const)(
    "are in a module that the page loads, with their placeholders, in %s",
    async (lang) => {
      const dictionary = await loaded(lang);
      const missing = [...keys].filter((key) => !dictionary[key]);
      expect(missing, missing.join("\n")).toEqual([]);
      for (const key of keys) {
        expect((dictionary[key].match(PLACEHOLDERS) ?? []).sort()).toEqual(
          (key.match(PLACEHOLDERS) ?? []).sort(),
        );
      }
    },
  );
});
