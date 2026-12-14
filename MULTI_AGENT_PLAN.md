# Multi-Agent Plan: Consolidate Chart Libraries & Unify Styling (#4647 Item 4)

## Objective
Deliver item 4 of #4647 ("Consolidate chart libraries and unify styling") as a single, low-risk PR on branch `perf/4647-consolidate-charts-styling`.

## Audit Findings (Multi-Agent Discovery)
- **Plotly:** `plotly.js-basic-dist` and `react-plotly.js` have **zero imports** anywhere in the repo (last used by the removed Bias & Fairness module). Dead weight in `package.json` and `node_modules` (~2.95 MB).
- **MUI X-Charts:** `@mui/x-charts` also has **zero imports** — all charts were migrated to **Recharts** in March 2026 and centralized via `VWCharts.tsx`. The team decided to standardize on Recharts.
- **`vendor-charts` bundle (662 KB):** Contains ~460 KB of Recharts + ~200 KB of `html2canvas` (an unused optional dependency of `jspdf` eagerly captured by the `vendor-charts` regex). Removing `html2canvas` from the regex yields a ~30% chunk drop.
- **Styling:** `styled-components` has only 2 remaining files (`RadioGroup/RadioElement/index.tsx` runtime + `ApprovalWorkflows/style.ts` type-only), and `@mui/styled-engine-sc` is unused.

## Task Board & Return Points
1. [x] Create branch from `origin/develop` and publish plan.
2. [ ] Remove dead dependencies (`plotly.js-basic-dist`, `react-plotly.js`, `@mui/x-charts`, `@mui/styled-engine-sc`) from `Clients/package.json` + lockfile.
3. [ ] Eliminate `styled-components` (`RadioElement` → MUI `styled`, `ApprovalWorkflows/style.ts` → `React.CSSProperties`, remove dep, add ESLint `no-restricted-imports` guard).
4. [ ] Slim `vendor-charts` (drop `html2canvas` from regex; clean `x-charts` from `vendor-mui-x`) and re-baseline `bundle-budgets.json`.
5. [ ] Update docs (`docs/technical/frontend/overview.md`, `docs/technical/architecture/overview.md`, `docs/technical/frontend/styling.md`) to reflect Recharts + Emotion/`sx` standardization.
6. [ ] Validate (typecheck, lint, unit tests, build, bundle check), open PR, update #4647 item 4, wait for green CI, post mandatory review analysis, and leave working tree clean.

## Constraints
- No changes to export paths (`xlsx`, `exceljs`, `jspdf`, Reporting downloads) — none depend on Plotly or Recharts DOM.
- Preserve all chart visuals and behavior; no rewriting of working Recharts charts.
- Commit and push every small, atomic step.
