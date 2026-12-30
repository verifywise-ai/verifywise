#!/usr/bin/env node
/**
 * i18n build — Stage 1 of the i18n resource pipeline.
 *
 * Loads every src/i18n/modules/*.ts dictionary module and writes one flat
 * JSON resource file per (language, domain):
 *
 *   public/locales/<lng>/<domain>.json
 *
 * Each JSON file is the exact flat key→translation object exported by the
 * module (key order preserved, 2-space indent, trailing newline).
 *
 * esbuild is not installed in this repo, so TypeScript's transpileModule
 * (typescript is a direct devDependency) is used to transform each module
 * to JS. The transpiled modules are self-contained (no imports), so they
 * are written to a temp dir and loaded with dynamic import().
 *
 * Also warns (without failing) when a module's language dictionaries have
 * differing key sets.
 *
 * Usage: node scripts/i18n-build.mjs [--check]
 *   --check verifies committed public/locales JSON is up to date and writes nothing.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENTS_ROOT = join(__dirname, "..");
const MODULES_DIR = join(CLIENTS_ROOT, "src", "i18n", "modules");
const LOCALES_DIR = join(CLIENTS_ROOT, "public", "locales");
const SUPPORTED_LANGS = ["de", "fr", "es"];
const checkOnly = process.argv.includes("--check");

const require = createRequire(import.meta.url);
const ts = require("typescript");

const tmpDir = mkdtempSync(join(tmpdir(), "i18n-build-"));

try {
  const moduleFiles = readdirSync(MODULES_DIR)
    .filter((name) => name.endsWith(".ts"))
    .sort((a, b) => a.localeCompare(b));

  if (moduleFiles.length === 0) {
    throw new Error(`No dictionary modules found in ${MODULES_DIR}`);
  }

  const totalsPerLang = Object.fromEntries(SUPPORTED_LANGS.map((lng) => [lng, 0]));
  const mismatches = [];
  let filesWritten = 0;
  const staleFiles = [];
  const expectedPaths = new Set();

  for (const fileName of moduleFiles) {
    const domain = fileName.replace(/\.ts$/, "");
    const source = readFileSync(join(MODULES_DIR, fileName), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      fileName,
    });

    const tmpFile = join(tmpDir, `${domain}.mjs`);
    writeFileSync(tmpFile, outputText, "utf8");
    const mod = await import(pathToFileURL(tmpFile).href);

    // Key sets per language, for cross-language consistency warnings.
    const keySets = {};
    for (const lng of SUPPORTED_LANGS) {
      const dict = mod[lng];
      if (dict === undefined) {
        throw new Error(`Module ${fileName} does not export a "${lng}" dictionary`);
      }
      if (typeof dict !== "object" || dict === null || Array.isArray(dict)) {
        throw new Error(`Module ${fileName} export "${lng}" is not a flat object`);
      }
      keySets[lng] = new Set(Object.keys(dict));

      const outDir = join(LOCALES_DIR, lng);
      const outPath = join(outDir, `${domain}.json`);
      const content = JSON.stringify(dict, null, 2) + "\n";
      expectedPaths.add(outPath);
      if (checkOnly) {
        const existing = existsSync(outPath)
          ? readFileSync(outPath, "utf8").replace(/\r\n/g, "\n")
          : null;
        if (existing !== content) staleFiles.push(outPath);
      } else {
        mkdirSync(outDir, { recursive: true });
        writeFileSync(outPath, content, "utf8");
      }
      filesWritten += 1;
      totalsPerLang[lng] += Object.keys(dict).length;
    }

    // Compare each language's key set against the first (reference) language.
    const [ref, ...others] = SUPPORTED_LANGS;
    for (const lng of others) {
      const missing = [...keySets[ref]].filter((k) => !keySets[lng].has(k));
      const extra = [...keySets[lng]].filter((k) => !keySets[ref].has(k));
      if (missing.length || extra.length) {
        mismatches.push({ domain, ref, lng, missing, extra });
      }
    }
  }

  if (checkOnly) {
    for (const lng of SUPPORTED_LANGS) {
      const dir = join(LOCALES_DIR, lng);
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir)) {
        if (name.endsWith(".json") && !expectedPaths.has(join(dir, name))) {
          staleFiles.push(join(dir, name));
        }
      }
    }
    if (staleFiles.length > 0) {
      console.error("i18n JSON resources are out of sync with src/i18n/modules:");
      for (const file of staleFiles) console.error(`  ${file}`);
      console.error("Run npm run i18n:build and commit public/locales.");
      process.exit(1);
    }
    console.log(
      `i18n check passed: ${moduleFiles.length * SUPPORTED_LANGS.length} JSON namespace files are up to date.`,
    );
  }

  if (!checkOnly) {
    console.log(
      `\ni18n build: ${moduleFiles.length} domains × ${SUPPORTED_LANGS.length} languages = ${filesWritten} JSON files written to public/locales/`,
    );
    for (const lng of SUPPORTED_LANGS) {
      console.log(`  ${lng}: ${totalsPerLang[lng]} keys`);
    }

    if (mismatches.length > 0) {
      console.log("\nWARNING: key-set mismatches between languages (not failing):");
      for (const { domain, ref, lng, missing, extra } of mismatches) {
        console.log(`\n  ${domain}: ${lng} vs ${ref}`);
        for (const k of missing) console.log(`    - missing in ${lng}: ${JSON.stringify(k)}`);
        for (const k of extra) console.log(`    + extra in ${lng}: ${JSON.stringify(k)}`);
      }
    } else {
      console.log("\nAll language key sets match within every domain.");
    }
  }
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
