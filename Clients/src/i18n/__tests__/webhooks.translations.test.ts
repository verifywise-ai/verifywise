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
const SERVER = join(__dirname, "..", "..", "..", "..", "Servers");
const PLACEHOLDERS = /\{\w+\}/g;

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

const parse = (path: string) =>
  ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);

const nodesIn = <T extends ts.Node>(root: ts.Node, is: (node: ts.Node) => node is T): T[] => {
  const found: T[] = [];
  const visit = (node: ts.Node) => {
    if (is(node)) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
};

const ROUTE = parse(join(SERVER, "routes", "v1", "webhookEndpoints.route.ts"));
const LIMITS = parse(join(SERVER, "middleware", "rateLimit.middleware.ts"));

/** What the routes import from a middleware file: file name -> imported names. */
const routeMiddleware = new Map(
  nodesIn(ROUTE, ts.isImportDeclaration).flatMap((declaration) => {
    const from = /\/middleware\/(.+)$/.exec((declaration.moduleSpecifier as ts.StringLiteral).text);
    const names = nodesIn(declaration, ts.isImportSpecifier).map(({ name }) => name.text);
    return from ? [[from[1], names] as const] : [];
  }),
);

/** The server's refusals of these routes. A 500 is left out: the screen has its own text for it. */
const errorTexts = (): string[] => {
  const errors = parse(join(SERVER, "services", "webhooks", "webhookApiError.ts"));
  return nodesIn(errors, ts.isArrayLiteralExpression).map(
    ({ elements }) => (elements[1] as ts.StringLiteral).text,
  );
};

/** The texts that a middleware sends through req.t, except with a 500. */
const middlewareTexts = (file: string): string[] =>
  nodesIn(parse(join(SERVER, "middleware", `${file}.ts`)), ts.isCallExpression)
    .filter(({ expression }) => /^STATUS_CODE\[(?!500\])\d+\]$/.test(expression.getText()))
    .flatMap((envelope) => nodesIn(envelope, ts.isCallExpression))
    .filter(({ expression }) => expression.getText() === "req.t!")
    .flatMap((call) => literalsIn(call));

/** A variable of the limiter file, or a setting in its configuration. */
const limitValue = (name: string): ts.Expression => {
  const values = [
    ...nodesIn(LIMITS, ts.isVariableDeclaration),
    ...nodesIn(LIMITS, ts.isPropertyAssignment),
  ];
  const value = values.find((node) => node.name.getText() === name)?.initializer;
  if (!value) throw new Error(`${name} is not in rateLimit.middleware.ts`);
  return value;
};

/** The text of a limiter's 429. */
const limiterText = (limiter: string): string => {
  const config = /RATE_LIMIT_CONFIGS\.(\w+)/.exec(limitValue(limiter).getText());
  if (!config) throw new Error(`${limiter} has no configuration`);
  const message = nodesIn(limitValue(config[1]), ts.isPropertyAssignment).find(
    (setting) => setting.name.getText() === "message",
  )!.initializer;
  const text = ts.isIdentifier(message) ? limitValue(message.text) : message;
  return (text as ts.StringLiteral).text;
};

/**
 * Every text the server can answer these routes with, read from its code. It has no Spanish and
 * sends English then, and its general limits are English in every language.
 */
const SERVER_TEXTS = [
  ...errorTexts(),
  ...["auth.middleware", "accessControl.middleware", "csrf.middleware"].flatMap(middlewareTexts),
  ...["generalApiLimiter", ...(routeMiddleware.get("rateLimit.middleware") ?? [])].map(limiterText),
  (limitValue("RATE_LIMIT_UNAVAILABLE_MESSAGE") as ts.StringLiteral).text,
];

/** Every literal inside a call of t(), or of attemptTo(), whose last one is the text of a failure. */
const stringsInCode = (): string[] => {
  const keys: string[] = [];
  for (const file of readdirSync(TAB).filter((name) => /\.tsx?$/.test(name))) {
    const path = join(TAB, file);
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === "t" || node.expression.text === "attemptTo")
      ) {
        const isFailure = node.expression.text === "attemptTo";
        const texts = isFailure ? node.arguments.slice(-1) : node.arguments;
        texts.forEach((argument) => keys.push(...literalsIn(argument)));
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
    ...constant("WebhookFormModal.tsx", '"invalid-url":'),
    ...constant("WebhookFormModal.tsx", "HEADER_NAME_ADVICE ="),
    ...constant("WebhookDetail.tsx", "paused:"),
    ...constant("WebhookDetail.tsx", "disabled:"),
    ...[1, 7, 30].flatMap((days) => constant("WebhookDeliveries.tsx", `_id: ${days}, name:`)),
    // The sidebar of the settings page, which the DOM translator translates.
    "Webhooks",
    "Tell another system when a record changes",
  ]);

  it("include every text of the server", () => {
    // A new middleware on these routes: does it send a text of its own?
    expect([...routeMiddleware.keys()].sort()).toEqual([
      "accessControl.middleware",
      "auth.middleware",
      "noStore.middleware",
      "rateLimit.middleware",
    ]);
    expect(SERVER_TEXTS).toEqual(
      expect.arrayContaining([
        "This address can't be used.",
        "This delivery is older than 30 days and can't be sent again.",
        "Access denied",
        "Authentication required",
        "Token not found",
        "Invalid token",
        "CSRF token missing or invalid",
        "Too many tests. Try again in a minute.",
        "Too many resends. Try again in a minute.",
        "Too many requests from this IP, please slow down and retry",
        "Rate limiting is temporarily unavailable, please retry shortly",
      ]),
    );
    expect(SERVER_TEXTS).not.toContain("Internal server error");
  });

  it("are found in the code", () => {
    expect(keys).toContain(
      "Enter a full address of up to 2048 characters, such as https://example.com/webhooks.",
    );
    expect(keys).toContain(
      "Use up to 100 letters, numbers or hyphens, and not a reserved name such as Host, Content-Type or Webhook-Id.",
    );
    expect(keys).toContain("Add webhook");
    expect(keys).toContain("The webhooks could not be loaded.");
    expect(keys).toContain("the receiver answered with status {code}");
    expect(keys).toContain("Remove the user name and password from the address.");
    expect(keys).toContain("Something went wrong, please try again");
    expect(keys).toContain("The webhook could not be turned on.");
    expect(keys).toContain("{count} deliveries were queued to be sent again.");
    expect(
      [...keys].filter((key) => /^(Deliveries that still wait|Only new events)/.test(key)),
    ).toHaveLength(2);
    expect([...keys].filter((key) => /^Last \d+ /.test(key))).toHaveLength(3);
    expect(keys.size).toBeGreaterThan(160);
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
