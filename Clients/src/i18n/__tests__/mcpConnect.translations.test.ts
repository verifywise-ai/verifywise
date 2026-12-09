import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import * as common from "../modules/common";
import * as mcpConnect from "../modules/mcpConnect";

// The MCP tab is shown on /settings and on /super-admin, which load different
// modules besides their own. Its strings live in mcpConnect, which both load
// (routeModules.ts). A key that sits only in another area's module is shown in
// English until the user happens to open that area, and a test that preloads
// every module cannot see it. This reads the tab's code instead.

const TAB = join(__dirname, "..", "..", "presentation", "pages", "SettingsPage");
const FILES = ["McpConnect/index.tsx", "McpConnect/McpCallLog.tsx", "index.tsx"];
/** Constants whose strings the tab passes to t() by name. */
const TRANSLATED_PROPERTIES = new Set(["label", "steps"]);
const TRANSLATED_ARRAYS = new Set(["COLUMNS"]);
const DISABLED_REASON = "disabledReason";

const textOf = (node: ts.Node): string | undefined =>
  ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined;

/** Every string literal inside a node, at any depth (both branches of a condition, etc.). */
const literalsIn = (node: ts.Node, found: string[] = []): string[] => {
  const text = textOf(node);
  if (text !== undefined) found.push(text);
  // forEachChild stops at the first callback that returns a value, so this one returns nothing.
  ts.forEachChild(node, (child) => {
    literalsIn(child, found);
  });
  return found;
};

const tabStrings = (): Set<string> => {
  const keys = new Set<string>();
  for (const file of FILES) {
    const path = join(TAB, file);
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        if (node.expression.text === "t")
          node.arguments.forEach((arg) => literalsIn(arg).forEach((k) => keys.add(k)));
        // pluralKey(lang, count, one, other): the two templates.
        if (node.expression.text === "pluralKey")
          node.arguments.slice(2).forEach((arg) => literalsIn(arg).forEach((k) => keys.add(k)));
      }
      if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
        const name = node.name.text;
        const text = textOf(node.initializer);
        if (text !== undefined && TRANSLATED_PROPERTIES.has(name) && file.startsWith("McpConnect/"))
          keys.add(text);
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        TRANSLATED_ARRAYS.has(node.name.text) &&
        node.initializer
      ) {
        literalsIn(node.initializer).forEach((k) => keys.add(k));
      }
      // <McpConnect disabledReason={...} />: McpConnect translates it.
      if (
        ts.isJsxAttribute(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === DISABLED_REASON &&
        node.initializer
      ) {
        literalsIn(node.initializer).forEach((k) => keys.add(k));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return keys;
};

describe("the MCP tab's strings", () => {
  const keys = tabStrings();

  it("are found in the tab's code", () => {
    // Guards the reader itself: if it stopped finding strings, the check below would pass vacuously.
    expect(keys.size).toBeGreaterThan(60);
    expect(keys).toContain("Call");
    expect(keys).toContain("Copy the sign-in command");
  });

  it.each(["de", "fr", "es"] as const)("are in a module both routes load, in %s", (lang) => {
    const loaded = { ...common[lang], ...mcpConnect[lang] };
    expect([...keys].filter((key) => loaded[key] === undefined)).toEqual([]);
  });
});
