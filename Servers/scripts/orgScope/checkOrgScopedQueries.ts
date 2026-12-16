#!/usr/bin/env ts-node
/**
 * Organization scope check for database access in Servers/.
 *
 * Every query on a table that carries organization_id has to be limited to
 * one organization, or a caller from one organization can read or change
 * another's rows. Postgres row-level security does not enforce this yet (it
 * is off by default, see docs/technical/security/rls-rollout.md), so this
 * check catches the most common way it goes wrong: a query that never
 * mentions the organization at all.
 *
 * It parses every TypeScript file (the compiler API, not regular expressions)
 * and flags:
 *   - SQL text (string and template literals, and + concatenations of them)
 *     that reads or writes an organization table and does not mention
 *     organization_id or organizationId;
 *   - Sequelize calls on a model of an organization table (update, destroy,
 *     find*, count, upsert, ...) whose arguments do not mention it, and every
 *     findByPk on such a model.
 *
 * It is deliberately coarse: a query that mentions organization_id anywhere
 * passes, so it does not prove the filter is right, only that it is there.
 *
 * Existing findings are recorded in orgScopedQueries.baseline.json, by a
 * fingerprint of the query text (not the line number), so only new ones fail.
 * A baseline entry that is no longer found (fixed, moved or renamed) is only
 * reported, so two changes to the same code never break each other; run
 * --update-baseline to drop it.
 * A query that is correct without the filter (it is scoped through a parent
 * row checked just before, or it is deliberately cross-organization) carries
 * a comment with the reason on the line before it, or on its own line:
 *
 *   // org-scope: <reason>
 *
 * The organization tables are listed in orgScopedTables.json, generated from
 * a migrated database. CI fails when a table with organization_id is missing
 * from that list.
 *
 * Usage (from Servers/):
 *   npm run check:org-scope                         check against the baseline
 *   npm run check:org-scope -- --update-baseline    rewrite the baseline
 *   npm run check:org-scope -- --write-tables       regenerate the table list (needs a database)
 *   npm run check:org-scope -- --verify-tables      fail if the list misses a table (needs a database)
 *
 * Exit codes: 0 clean (stale baseline entries are only reported), 1 new
 * findings or a stale table list, 2 runtime error.
 */

import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";

const SERVERS_ROOT = path.resolve(__dirname, "..", "..");
const TABLES_FILE = path.join(__dirname, "orgScopedTables.json");
const BASELINE_FILE = path.join(__dirname, "orgScopedQueries.baseline.json");
const RUNBOOK = "docs/technical/security/tenant-isolation.md";

/** Directories never scanned: dependencies, build output, tests, migrations, one-off scripts. */
const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  "coverage",
  "tests",
  "__tests__",
  "__mocks__",
  "migrations",
  "scripts",
  "docs",
]);

/**
 * Sequelize statics that read or change existing rows, with the index of the
 * argument that holds their options (and so the where clause).
 */
const SCOPED_MODEL_METHODS = new Map<string, number>([
  ["update", 1],
  ["destroy", 0],
  ["restore", 0],
  ["truncate", 0],
  ["findOne", 0],
  ["findAll", 0],
  ["findAndCountAll", 0],
  ["findOrCreate", 0],
  ["count", 0],
  ["increment", 1],
  ["decrement", 1],
  ["max", 1],
  ["min", 1],
  ["sum", 1],
  ["aggregate", 2],
]);

/** Receivers that return the model itself: Model.scope("x").findAll(...). */
const MODEL_SCOPE_CALLS = new Set(["scope", "unscoped", "schema"]);

const ORG_MENTION = /organization_id|organizationId/i;
const OPT_OUT = /org-scope:\s*\S/;
const SQL_SHAPE =
  /\bselect\b[\s\S]*?\bfrom\b|\bupdate\s+(?:only\s+)?["\w.${}]+(?:\s+(?:as\s+)?\w+)?\s+set\b|\binsert\s+into\b|\bdelete\s+from\b/i;
const TABLE_REF =
  /\b(from|join|update|into)\s+(?:only\s+)?(?:"?verifywise"?\.)?(?:"?([a-z_][a-z0-9_]*)\b"?|(\$\{[^}]*\}))(\s*\()?/gi;

/** Stands for a table whose name is interpolated: FROM ${table}. */
export const DYNAMIC_TABLE = "<interpolated table>";

export interface Finding {
  file: string;
  line: number;
  kind: "sql" | "model";
  table: string;
  text: string;
  fingerprint: string;
}

interface BaselineEntry {
  file: string;
  fingerprint: string;
  count: number;
  table: string;
  sample: string;
}

const normalize = (text: string): string => text.replace(/\s+/g, " ").trim();

const fingerprintOf = (file: string, kind: string, text: string): string =>
  crypto
    .createHash("sha1")
    .update(`${file}|${kind}|${normalize(text)}`)
    .digest("hex")
    .slice(0, 16);

/**
 * The tables a SQL text reads or writes, lower-cased. A table whose name is
 * interpolated (FROM ${table}) is reported as DYNAMIC_TABLE.
 */
export const tablesReferenced = (sql: string): string[] => {
  const tables = new Set<string>();
  for (const match of sql.matchAll(TABLE_REF)) {
    // FROM unnest(...) or JOIN lateral fn(...) is a function, not a table;
    // INSERT INTO t (columns) is a table.
    const isFunctionCall = match[4] !== undefined && /^(from|join)$/i.test(match[1]);
    if (isFunctionCall) continue;
    tables.add(match[3] !== undefined ? DYNAMIC_TABLE : match[2].toLowerCase());
  }
  return [...tables];
};

/** True when the text looks like a SQL statement rather than prose or a key. */
export const looksLikeSql = (text: string): boolean => SQL_SHAPE.test(text);

const listSourceFiles = (dir: string, out: string[] = []): string[] => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) listSourceFiles(path.join(dir, entry.name), out);
    } else if (
      entry.name.endsWith(".ts") &&
      !entry.name.endsWith(".d.ts") &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".spec.ts")
    ) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
};

/**
 * Model class name -> table, from each class's @Table({ tableName: "..." })
 * decorator, in any file (the framework models live outside models/).
 */
export const modelTablesInSource = (file: string, source: string): Map<string, string> => {
  const map = new Map<string, string>();
  if (!source.includes("tableName")) return map;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && node.name) {
      for (const decorator of ts.getDecorators(node) ?? []) {
        const call = decorator.expression;
        if (
          ts.isCallExpression(call) &&
          ts.isIdentifier(call.expression) &&
          call.expression.text === "Table" &&
          call.arguments[0] &&
          ts.isObjectLiteralExpression(call.arguments[0])
        ) {
          for (const prop of call.arguments[0].properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              prop.name.getText(sf) === "tableName" &&
              ts.isStringLiteralLike(prop.initializer)
            ) {
              map.set(node.name.text, prop.initializer.text);
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return map;
};

const modelTables = (files: string[]): Map<string, string> => {
  const map = new Map<string, string>();
  for (const file of files) {
    for (const [name, table] of modelTablesInSource(file, fs.readFileSync(file, "utf8"))) {
      map.set(name, table);
    }
  }
  return map;
};

/**
 * The text of a + chain of string parts, with ${...} standing for anything
 * that is not a literal; null when the chain holds no literal at all.
 */
const concatText = (node: ts.Expression, sf: ts.SourceFile): string | null => {
  if (ts.isParenthesizedExpression(node)) return concatText(node.expression, sf);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = concatText(node.left, sf);
    const right = concatText(node.right, sf);
    if (left === null && right === null) return null;
    return `${left ?? `\${${node.left.getText(sf)}}`}${right ?? `\${${node.right.getText(sf)}}`}`;
  }
  return literalText(node, sf);
};

const literalText = (node: ts.Node, sf: ts.SourceFile): string | null => {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return (
      node.head.text +
      node.templateSpans
        .map((span) => `\${${span.expression.getText(sf)}}${span.literal.text}`)
        .join("")
    );
  }
  return null;
};

/** The statement a node belongs to: the unit an org-scope reason covers. */
const enclosingStatement = (node: ts.Node): ts.Node => {
  let current: ts.Node = node;
  while (current.parent && !ts.isSourceFile(current.parent) && !ts.isBlock(current.parent)) {
    if (ts.isStatement(current) || ts.isClassElement(current)) return current;
    current = current.parent;
  }
  return current;
};

/**
 * True when an org-scope reason covers the node: on the node's own line, or
 * in the comments directly above the statement it belongs to. A reason covers
 * that one statement only, never the code after it.
 */
const hasOptOut = (node: ts.Node, sf: ts.SourceFile, lines: string[]): boolean => {
  const nodeLine = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
  if (OPT_OUT.test(lines[nodeLine] ?? "")) return true;
  const statement = enclosingStatement(node);
  const comments = ts.getLeadingCommentRanges(sf.text, statement.getFullStart()) ?? [];
  return comments.some((c) => OPT_OUT.test(sf.text.slice(c.pos, c.end)));
};

/**
 * The text that limits a model call's rows: its options' where clause when the
 * options are an object literal, otherwise the options as written (a variable
 * is given the benefit of a mention).
 */
const scopingText = (call: ts.CallExpression, optionsIndex: number, sf: ts.SourceFile): string => {
  const options = call.arguments[optionsIndex];
  if (!options) return "";
  if (!ts.isObjectLiteralExpression(options)) return options.getText(sf);
  return options.properties
    .filter(
      (p) =>
        ts.isSpreadAssignment(p) ||
        ((ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
          p.name.getText(sf) === "where"),
    )
    .map((p) => p.getText(sf))
    .join(", ");
};

/** The model class a call is made on: Model.x(...) or Model.scope(...).x(...). */
const modelReceiver = (expression: ts.Expression): string | null => {
  if (ts.isIdentifier(expression)) return expression.text;
  if (
    ts.isCallExpression(expression) &&
    ts.isPropertyAccessExpression(expression.expression) &&
    MODEL_SCOPE_CALLS.has(expression.expression.name.text)
  ) {
    return modelReceiver(expression.expression.expression);
  }
  return null;
};

/** Every finding in one file. */
export const scanSource = (
  relFile: string,
  source: string,
  orgTables: Set<string>,
  models: Map<string, string>,
): Finding[] => {
  const sf = ts.createSourceFile(relFile, source, ts.ScriptTarget.Latest, true);
  const lines = source.split("\n");
  const findings: Finding[] = [];
  const add = (node: ts.Node, kind: Finding["kind"], table: string, text: string) => {
    if (hasOptOut(node, sf, lines)) return;
    findings.push({
      file: relFile,
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      kind,
      table,
      text: normalize(text),
      fingerprint: fingerprintOf(relFile, kind, text),
    });
  };

  const checkSql = (node: ts.Node, text: string) => {
    if (!looksLikeSql(text) || ORG_MENTION.test(text)) return;
    const table = tablesReferenced(text).find((t) => t === DYNAMIC_TABLE || orgTables.has(t));
    if (table) add(node, "sql", table, text);
  };

  // The non-literal parts of a + chain (calls, nested templates) are still
  // visited, since they can hold queries of their own.
  const visitConcatParts = (node: ts.Node): void => {
    if (ts.isParenthesizedExpression(node)) return visitConcatParts(node.expression);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      visitConcatParts(node.left);
      visitConcatParts(node.right);
      return;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return;
    if (ts.isTemplateExpression(node)) {
      node.templateSpans.forEach((span) => visit(span.expression));
      return;
    }
    visit(node);
  };

  const checkModelCall = (node: ts.CallExpression): void => {
    if (!ts.isPropertyAccessExpression(node.expression)) return;
    const receiver = modelReceiver(node.expression.expression);
    const table = receiver ? models.get(receiver) : undefined;
    if (!table || !orgTables.has(table)) return;
    const method = node.expression.name.text;
    if (method === "findByPk") {
      add(node, "model", table, node.getText(sf));
      return;
    }
    if (method === "upsert") {
      // upsert has no where: the values decide which row it writes.
      const values = node.arguments[0]?.getText(sf) ?? "";
      if (!ORG_MENTION.test(values)) add(node, "model", table, node.getText(sf));
      return;
    }
    const optionsIndex = SCOPED_MODEL_METHODS.get(method);
    if (optionsIndex === undefined) return;
    if (!ORG_MENTION.test(scopingText(node, optionsIndex, sf))) {
      add(node, "model", table, node.getText(sf));
    }
  };

  const visit = (node: ts.Node): void => {
    // A + chain is checked as one text; its literal parts are not checked again.
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const text = concatText(node, sf);
      if (text !== null) {
        checkSql(node, text);
        visitConcatParts(node);
        return;
      }
    }
    const text = literalText(node, sf);
    if (text !== null) {
      checkSql(node, text);
      // Templates nested in ${...} are queries of their own.
      if (ts.isTemplateExpression(node)) {
        node.templateSpans.forEach((span) => visit(span.expression));
      }
      return;
    }
    if (ts.isCallExpression(node)) checkModelCall(node);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings;
};

export const scanServers = (orgTables: Set<string>): Finding[] => {
  const files = listSourceFiles(SERVERS_ROOT);
  const models = modelTables(files);
  return files.flatMap((file) =>
    scanSource(
      path.relative(SERVERS_ROOT, file).split(path.sep).join("/"),
      fs.readFileSync(file, "utf8"),
      orgTables,
      models,
    ),
  );
};

const readJson = <T>(file: string, fallback: T): T =>
  fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as T) : fallback;

const writeJson = (file: string, value: unknown): void =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

const toBaseline = (findings: Finding[]): BaselineEntry[] => {
  const byKey = new Map<string, BaselineEntry>();
  for (const f of findings) {
    const key = `${f.file}|${f.fingerprint}`;
    const entry = byKey.get(key);
    if (entry) entry.count += 1;
    else
      byKey.set(key, {
        file: f.file,
        fingerprint: f.fingerprint,
        count: 1,
        table: f.table,
        sample: f.text.slice(0, 120),
      });
  }
  return [...byKey.values()].sort(
    (a, b) => a.file.localeCompare(b.file) || a.fingerprint.localeCompare(b.fingerprint),
  );
};

/** Findings beyond the baseline's count for their query, and baseline entries no longer found. */
export const compareWithBaseline = (
  findings: Finding[],
  baseline: BaselineEntry[],
): { added: Finding[]; stale: BaselineEntry[] } => {
  const allowed = new Map(baseline.map((e) => [`${e.file}|${e.fingerprint}`, e.count]));
  const seen = new Map<string, number>();
  const added: Finding[] = [];
  for (const f of findings) {
    const key = `${f.file}|${f.fingerprint}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > (allowed.get(key) ?? 0)) added.push(f);
  }
  const stale = baseline.filter((e) => (seen.get(`${e.file}|${e.fingerprint}`) ?? 0) < e.count);
  return { added, stale };
};

/**
 * Tables the AI Gateway and EvalServer migrations (Alembic, raw SQL) create
 * with, or give, an organization_id column. CI's database runs only the
 * Servers migrations, so these are read from the files.
 */
export const orgTablesInPythonMigrations = (sources: string[]): string[] => {
  const tables = new Set<string>();
  const create = /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:"?verifywise"?\.)?"?(\w+)"?\s*\(/gi;
  const addColumn =
    /ALTER TABLE\s+(?:IF EXISTS\s+)?(?:ONLY\s+)?(?:"?verifywise"?\.)?"?(\w+)"?\s+ADD COLUMN\s+(?:IF NOT EXISTS\s+)?"?organization_id\b/gi;
  for (const source of sources) {
    for (const match of source.matchAll(create)) {
      // The column list: up to the parenthesis that closes CREATE TABLE (.
      let depth = 1;
      let i = (match.index ?? 0) + match[0].length;
      const start = i;
      while (i < source.length && depth > 0) {
        if (source[i] === "(") depth += 1;
        else if (source[i] === ")") depth -= 1;
        i += 1;
      }
      if (/\borganization_id\b/.test(source.slice(start, i))) tables.add(match[1].toLowerCase());
    }
    for (const match of source.matchAll(addColumn)) tables.add(match[1].toLowerCase());
  }
  return [...tables].sort();
};

const PYTHON_MIGRATION_DIRS = [
  "../AIGateway/src/database/migrations/versions",
  "../EvalServer/src/database/migrations/versions",
];

const readPythonMigrations = (): string[] =>
  PYTHON_MIGRATION_DIRS.flatMap((dir) => {
    const abs = path.join(SERVERS_ROOT, dir);
    if (!fs.existsSync(abs)) return [];
    return fs
      .readdirSync(abs)
      .filter((f) => f.endsWith(".py"))
      .map((f) => fs.readFileSync(path.join(abs, f), "utf8"));
  });

/** Tables with an organization_id column in the connected, migrated database. */
const tablesInDatabase = async (): Promise<string[]> => {
  // Loaded only in the database modes, so the static check needs no database.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { sequelize } = require("../../database/db");
  try {
    const rows = (await sequelize.query(
      `SELECT DISTINCT table_name FROM information_schema.columns
        WHERE table_schema = 'verifywise' AND column_name = 'organization_id'`,
      { type: "SELECT" },
    )) as { table_name: string }[];
    return rows.map((r) => r.table_name).sort();
  } finally {
    await sequelize.close();
  }
};

const main = async (): Promise<number> => {
  const args = new Set(process.argv.slice(2));

  if (args.has("--write-tables") || args.has("--verify-tables")) {
    const inDb = [
      ...new Set([
        ...(await tablesInDatabase()),
        ...orgTablesInPythonMigrations(readPythonMigrations()),
      ]),
    ].sort();
    if (args.has("--write-tables")) {
      // Keep tables the database lacks (another service's migrations, such as
      // the AI Gateway's, may not have run on it).
      const merged = [...new Set([...readJson<string[]>(TABLES_FILE, []), ...inDb])].sort();
      writeJson(TABLES_FILE, merged);
      console.log(
        `Wrote ${merged.length} organization tables to ${path.relative(SERVERS_ROOT, TABLES_FILE)}.`,
      );
      return 0;
    }
    const listed = new Set(readJson<string[]>(TABLES_FILE, []));
    const missing = inDb.filter((t) => !listed.has(t));
    if (missing.length > 0) {
      console.error(
        `These tables have organization_id but are not in scripts/orgScope/orgScopedTables.json:\n` +
          missing.map((t) => `  - ${t}`).join("\n") +
          `\nAdd them (npm run check:org-scope -- --write-tables against a migrated database), ` +
          `then run npm run check:org-scope and scope any query it reports.`,
      );
      return 1;
    }
    console.log(
      `Organization table list is current (${inDb.length} tables in the database and the AI Gateway and EvalServer migrations).`,
    );
    return 0;
  }

  const orgTables = new Set(readJson<string[]>(TABLES_FILE, []));
  if (orgTables.size === 0) {
    console.error("scripts/orgScope/orgScopedTables.json is missing or empty.");
    return 2;
  }
  const findings = scanServers(orgTables);

  if (args.has("--update-baseline")) {
    const baseline = toBaseline(findings);
    writeJson(BASELINE_FILE, baseline);
    console.log(
      `Wrote ${baseline.length} baseline entries (${findings.length} findings) to ${path.relative(SERVERS_ROOT, BASELINE_FILE)}.`,
    );
    return 0;
  }

  const { added, stale } = compareWithBaseline(
    findings,
    readJson<BaselineEntry[]>(BASELINE_FILE, []),
  );
  if (stale.length > 0) {
    console.warn(
      `${stale.length} baseline entr${stale.length === 1 ? "y is" : "ies are"} no longer found ` +
        `(fixed, moved or renamed). To drop ${stale.length === 1 ? "it" : "them"}, run ` +
        `npm run check:org-scope -- --update-baseline and commit the result:`,
    );
    for (const e of stale) console.warn(`  ${e.file}  [${e.table}]  ${e.sample}`);
    console.warn("");
  }
  if (added.length === 0) {
    console.log(
      `Organization scope check passed (${findings.length} known finding(s) in the baseline).`,
    );
    return 0;
  }
  console.error(
    `${added.length} database access(es) on organization tables without organization_id:\n`,
  );
  for (const f of added) {
    console.error(`  ${f.file}:${f.line}  [${f.table}]  ${f.text.slice(0, 160)}`);
  }
  console.error(
    `\nLimit each one to the caller's organization (WHERE organization_id = :organizationId, ` +
      `or where: { organization_id } for a model call). If it is correct as it is, put the reason ` +
      `on the line before it as "// org-scope: <reason>". See ${RUNBOOK}.`,
  );
  return 1;
};

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error("Organization scope check failed to run:", error);
      process.exit(2);
    },
  );
}
