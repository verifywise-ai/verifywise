#!/usr/bin/env node
/**
 * Bundle-size budget gate (verifywise#4647 item 2).
 *
 * Reads dist/.vite/manifest.json after a production build and enforces
 * per-chunk byte budgets recorded in scripts/bundle-budgets.json:
 *
 *   - A chunk may grow at most BUDGET_REGRESSION_PCT (5%) over its recorded
 *     budget. Anything bigger fails CI, forcing an intentional, reviewable
 *     budget update (`npm run bundle:update`) instead of silent growth.
 *   - Any JS chunk without a budget entry must stay under ABSOLUTE_MAX_BYTES,
 *     so brand-new giant chunks cannot slip in unbudgeted.
 *
 * Usage:
 *   node scripts/check-bundle-size.mjs           # check (CI)
 *   node scripts/check-bundle-size.mjs --update  # re-baseline budgets
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MANIFEST = path.join(ROOT, "dist", ".vite", "manifest.json");
const BUDGETS_PATH = path.join(ROOT, "scripts", "bundle-budgets.json");
const REGRESSION_PCT = 5;
// Only chunks at or above this size carry a named budget; smaller ones are
// negligible individually and covered in aggregate by the budgeted vendors.
const MIN_BUDGET_BYTES = 100_000;
// A brand-new chunk with no budget entry may never exceed this size outright.
const ABSOLUTE_MAX_BYTES = 700_000;

const fmt = (n) => `${(n / 1024).toFixed(1)} kB`;

const die = (msg) => {
  console.error(msg);
  process.exit(1);
};

if (!existsSync(MANIFEST)) {
  die(`No build manifest at ${MANIFEST} - run \`npm run build-dev\` first.`);
}

const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
const jsFiles = new Map(); // fileName -> byte size, read from disk
for (const entry of Object.values(manifest)) {
  if (entry.file?.endsWith(".js")) jsFiles.set(entry.file, null);
}
for (const [file] of jsFiles) {
  const p = path.join(ROOT, "dist", file);
  if (!existsSync(p)) die(`Manifest references missing chunk: ${file}`);
  jsFiles.set(file, readFileSync(p).length);
}

// name -> { file, bytes }; fall back to the file name stem for unnamed chunks.
const chunks = new Map();
for (const [key, entry] of Object.entries(manifest)) {
  if (!entry.file?.endsWith(".js")) continue;
  const bytes = jsFiles.get(entry.file);
  const name = entry.name ?? entry.file.replace(/^assets\//, "").replace(/-[^-]+\.js$/, "");
  // Keep the largest file when two JS chunks share a name (e.g. the entry
  // "index" and an unnamed "index-*.js"), so the budget check attributes the
  // bigger payload.
  if (!chunks.has(name) || chunks.get(name).bytes < bytes) {
    chunks.set(name, { file: entry.file, bytes });
  }
}

const update = process.argv.includes("--update");

if (update) {
  const budgets = {};
  for (const [name, { bytes }] of [...chunks.entries()].sort()) {
    if (bytes >= MIN_BUDGET_BYTES) budgets[name] = bytes;
  }
  writeFileSync(BUDGETS_PATH, JSON.stringify(budgets, null, 2) + "\n");
  console.log(
    `Re-baselined ${Object.keys(budgets).length} chunk budgets in scripts/bundle-budgets.json`,
  );
  process.exit(0);
}

if (!existsSync(BUDGETS_PATH)) die(`No budgets file at ${BUDGETS_PATH}`);

const budgets = JSON.parse(readFileSync(BUDGETS_PATH, "utf8"));
const violations = [];
const rows = [];

for (const [name, { bytes }] of [...chunks.entries()].sort()) {
  const budget = budgets[name];
  if (budget === undefined) {
    if (bytes > ABSOLUTE_MAX_BYTES) {
      violations.push(
        `${name}: ${fmt(bytes)} has no budget and exceeds the absolute cap of ${fmt(ABSOLUTE_MAX_BYTES)}`,
      );
    }
    rows.push([name, "(unbudgeted)", fmt(bytes), bytes > ABSOLUTE_MAX_BYTES ? "TOO BIG" : "ok"]);
    continue;
  }
  const limit = Math.round(budget * (1 + REGRESSION_PCT / 100));
  const over = bytes > limit;
  if (over) {
    violations.push(
      `${name}: ${fmt(bytes)} is ${fmt(bytes - budget)} over its ${fmt(budget)} budget ` +
        `(+${REGRESSION_PCT}% regression limit is ${fmt(limit)})`,
    );
  }
  rows.push([name, fmt(budget), fmt(bytes), over ? "REGRESSION" : "ok"]);
}

if (rows.length === 0) die("No JS chunks found in the build manifest - is this a real build?");

const width = (i) => Math.max(...rows.map((r) => r[i].length));
console.log(`Chunk${" ".repeat(width(0) - 5)}  Budget      Actual      Status`);
for (const r of rows) {
  console.log(
    `${r[0].padEnd(width(0))}  ${r[1].padEnd(width(1))}  ${r[2].padEnd(width(2))}  ${r[3]}`,
  );
}

if (violations.length) {
  console.error(`\nBundle-size budget violated (${violations.length}):`);
  for (const v of violations) console.error(`  - ${v}`);
  console.error(
    "\nIf this growth is intentional, run `npm run bundle:update` and commit the new budgets.",
  );
  process.exit(1);
}
console.log(`\nAll ${rows.length} chunks within budget (+${REGRESSION_PCT}% regression limit).`);
