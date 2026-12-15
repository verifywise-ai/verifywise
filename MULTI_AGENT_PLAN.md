# Multi-Agent Plan: Consolidate Chart Libraries & Unify Styling (#4647 Item 4)

## Objective
Deliver item 4 of #4647 ("Consolidate chart libraries and unify styling") as a single, low-risk PR on branch `perf/4647-consolidate-charts-styling`.

## Audit Findings (Multi-Agent Discovery)
- **Plotly:** `plotly.js-basic-dist` and `react-plotly.js` have **zero imports** anywhere in the repo (last used by the removed Bias & Fairness module). Dead weight in `package.json` and `node_modules` (~2.95 MB).
- **MUI X-Charts:** `@mui/x-charts` also has **zero imports** — all charts were migrated to **Recharts** in March 2026 and centralized via `VWCharts.tsx`. The team decided to standardize on Recharts.
- **`vendor-charts` bundle (662 KB):** Contains ~460 KB of Recharts + ~200 KB of `html2canvas` (an unused optional dependency of `jspdf` eagerly captured by the `vendor-charts` regex). Removing `html2canvas` from the regex yields a ~30% chunk drop.
- **Styling:** `styled-components` has only 2 remaining files (`RadioGroup/RadioElement/index.tsx` runtime + `ApprovalWorkflows/style.ts` type-only), and `@mui/styled-engine-sc` is unused.

## Task Board & Return Points
1. [x] Create branch from `origin/develop` and publish plan (`852567e749`).
2. [x] Remove dead dependencies (`plotly.js-basic-dist`, `react-plotly.js`, `@mui/x-charts`, `@mui/styled-engine-sc`) from `Clients/package.json` + lockfile (`6c9f298a59`).
3. [x] Eliminate `styled-components` (`RadioElement` → MUI `styled`, `ApprovalWorkflows/style.ts` → `React.CSSProperties`, remove dep, add ESLint `no-restricted-imports` guard) (`b931dcecd1`).
4. [x] Slim `vendor-charts` (drop `html2canvas` from regex; clean `x-charts` from `vendor-mui-x`) and re-baseline `bundle-budgets.json` (`e42af5de6a`).
5. [x] Update docs (`docs/technical/frontend/overview.md`, `docs/technical/architecture/overview.md`, `docs/technical/frontend/styling.md`) to reflect Recharts + Emotion/`sx` standardization (`0be9497f10`).
6. [x] Validate: `npm run typecheck` (0 errors), ESLint on changed files (0 errors), targeted Vitest (6 files / 34 tests passed), `npm run build-dev` (5.78s), `npm run bundle:check` (all 539 chunks within budget).
7. [x] Open PR [#5743](https://github.com/verifywise-ai/verifywise/pull/5743), check off #4647 item 4 (issue stays open for items 5–10), wait for green CI (all 20 active checks passed), and post mandatory review analysis.

## Bundle Evidence
- `vendor-charts`: **662,092 B → 462,544 B** (−199,548 B, **−30.1%**). `html2canvas` (199,231 B) is now a separate lazy chunk only loaded if `jspdf.doc.html()` is ever called (VerifyWise never calls it).
- Removed 5 direct dependencies (`plotly.js-basic-dist`, `react-plotly.js`, `@mui/x-charts`, `@mui/styled-engine-sc`, `styled-components`), pruning 22+ transitive packages from `node_modules`.

## Constraints
- No changes to export paths (`xlsx`, `exceljs`, `jspdf`, Reporting downloads) — none depend on Plotly or Recharts DOM.
- Preserve all chart visuals and behavior; no rewriting of working Recharts charts.
- Commit and push every small, atomic step.
