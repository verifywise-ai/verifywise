// Node 25+ ships an experimental `localStorage` global that warns when read
// without `--localstorage-file`. `docx` reads `localStorage` at module load,
// so install a tiny in-memory stub before any imports run.
const localStorageStore = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (key: string) => localStorageStore.get(key) ?? null,
    setItem: (key: string, value: string) => localStorageStore.set(key, String(value)),
    removeItem: (key: string) => localStorageStore.delete(key),
    clear: () => localStorageStore.clear(),
    get length() {
      return localStorageStore.size;
    },
    key: (index: number) => Array.from(localStorageStore.keys())[index] ?? null,
  },
  configurable: true,
  writable: true,
});

import svgr from "@svgr/rollup";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vitest/config";
import { loadEnv, type PluginOption } from "vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { version } from "../version.json";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, "");
  const release = env.VITE_APP_VERSION || version;
  const uploadSourcemaps = Boolean(env.SENTRY_AUTH_TOKEN && env.VITE_SENTRY_DSN);
  const sentryPlugins: PluginOption[] = uploadSourcemaps
    ? [
        sentryVitePlugin({
          org: env.SENTRY_ORG || "sentry",
          project: env.SENTRY_PROJECT || "verifywise-frontend",
          authToken: env.SENTRY_AUTH_TOKEN,
          url: env.VITE_SENTRY_URL || env.SENTRY_URL,
          telemetry: false,
          release: { name: release },
          sourcemaps: {
            assets: "./dist/**",
            ignore: ["node_modules"],
            delete: true,
          },
        }),
      ]
    : [];

  return {
    plugins: [react(), svgr(), ...sentryPlugins],
    resolve: {
      alias: {
        "@user-guide-content": path.resolve(__dirname, "../shared/user-guide-content"),
        "@design-tokens": path.resolve(__dirname, "../shared/design-tokens"),
      },
    },
    server: {
      host: "0.0.0.0",
      port: process.env.VITE_APP_PORT ? parseInt(process.env.VITE_APP_PORT) : 5173,
      proxy: {
        // Forward all API requests to Node.js server which handles auth and proxies to FastAPI
        "/api": {
          target: "http://localhost:3000",
          changeOrigin: true,
          secure: false,
          timeout: 120000,
          configure: (proxy) => {
            proxy.on("error", (err) => {
              console.error("[vite proxy error]", err.message);
            });
          },
        },
        // MCP sign-in discovery documents, fixed at the site root by RFC 9728
        // and RFC 8414 (Servers/routes/mcpOAuthMetadata.route.ts).
        "/.well-known/oauth-": {
          target: "http://localhost:3000",
          changeOrigin: true,
        },
      },
    },
    build: {
      sourcemap: uploadSourcemaps ? "hidden" : false,
      // Generate manifest for cache busting
      manifest: true,
      chunkSizeWarningLimit: 500,
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          // Add hash to filenames for cache busting
          entryFileNames: "assets/[name]-[hash].js",
          chunkFileNames: "assets/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash].[ext]",
          // Native rolldown chunk groups. Dependency capture stays recursive (the
          // default): with `includeDependenciesRecursively: false` a group holds only
          // the packages its `test` matches, so shared internals (redux under
          // @reduxjs/toolkit, @mui/system under @mui/material) land in unrelated
          // chunks and the vendor chunk imports them back — a cycle that leaves
          // bindings uninitialized at module init and blanks the app on load.
          advancedChunks: {
            groups: [
              {
                name: "vendor-react",
                test: /node_modules\/(react|react-dom|scheduler|react-router)\//,
                priority: 20,
              },
              {
                // Core MUI ships with the entry chunk (Alert, theme, buttons),
                // so it is always preloaded.
                name: "vendor-mui",
                test: /node_modules\/(@mui\/(material|system|icons-material|styles)\/|@emotion\/)/,
                priority: 10,
              },
              {
                // The x-* packages are only reached through lazy routes (the
                // shared Datepicker, lab components). Keeping them out of
                // vendor-mui stops them from being hoisted into the eager
                // preload graph just because they share the old group.
                // NOTE: when adding another @mui/x-* or @mui/lab dependency,
                // extend this regex AND the vendor-mui one above so the new
                // package matches exactly one group.
                name: "vendor-mui-x",
                test: /node_modules\/@mui\/(x-date-pickers|lab)\//,
                priority: 10,
              },
              {
                name: "vendor-state",
                test: /node_modules\/(@reduxjs\/toolkit|react-redux|redux-persist|@tanstack\/react-query)\//,
                priority: 10,
              },
              {
                name: "vendor-editor",
                test: /node_modules\/@tiptap\//,
                priority: 10,
              },
              {
                // Recharts only: html2canvas is an unused optional jspdf
                // dependency (doc.html()) and stays out of the dashboard chart
                // payload (verifywise#4647 item 4).
                name: "vendor-charts",
                test: /node_modules\/recharts\//,
                priority: 10,
              },
            ],
          },
        },
      },
    },
    define: {
      global: "globalThis",
      // Use environment variable if available (for CI/CD), otherwise use package.json version
      __APP_VERSION__: JSON.stringify(process.env.VITE_APP_VERSION || version),
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setupEnv.ts", "./src/test/setup.ts"],
      globals: true,
      testTimeout: 20000,
      // Write console output straight to stdout instead of relaying it from the
      // worker over Vitest's RPC channel. With interception on, a test that logs
      // while its worker shuts down fails the whole run with
      // "EnvironmentTeardownError: Closing rpc while 'onUserConsoleLog' was
      // pending" even when every test passed, which made Coverage and the shard
      // jobs fail at random in CI.
      disableConsoleIntercept: true,
      exclude: ["e2e/**", "**/node_modules/**"],
      env: {
        VITE_APP_API_BASE_URL: "http://localhost:3000",
      },
      coverage: {
        provider: "v8",
        // CI shards (VITEST_SHARD_RUN=1) only collect raw coverage into their blob
        // report; the merge job (`vitest --merge-reports --coverage`) writes the
        // reports and enforces the thresholds over all shards combined.
        reporter: process.env.VITEST_SHARD_RUN ? [] : ["text", "html", "json-summary"],
        include: ["src/**/*.ts", "src/**/*.tsx"],
        exclude: [
          "src/test/**",
          "src/mocks/**",
          "src/**/*.d.ts",
          "vite.config.ts",
          "**/node_modules/**",
          "src/**/**/tests/**",
          "src/i18n/**",
        ],
        // Honest floors (see docs/COVERAGE_RATCHET.md): measured on develop
        // 2026-12-07 at stmts 67.0% / branches 59.6% / funcs 61.5% / lines 68.3%,
        // so the gate fails on any real regression while the ratchet plan in
        // docs/COVERAGE_RATCHET.md raises these ~5 points per month. The old
        // 50/40/45/50 values sat ~15 points below reality, so the gate could
        // not fail without a catastrophic regression (verifywise#4647 item 1).
        thresholds: process.env.VITEST_SHARD_RUN
          ? undefined
          : {
              statements: 65,
              branches: 58,
              functions: 60,
              lines: 66,
            },
      },
    },
  };
});
