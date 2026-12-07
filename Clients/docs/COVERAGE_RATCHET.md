# Frontend coverage ratchet

Part of [verifywise#4647](https://github.com/verifywise-ai/verifywise/issues/4647)
(item 1: "Close the frontend coverage gap honestly").

## The problem

The Vitest coverage gate enforced `statements: 50, branches: 40, functions: 45,
lines: 50` while the issue snapshot (Aug 2026) claimed ~31% lines / ~27%
functions. One of those was wrong — and an enforced threshold far below
reality is a gate that can never fail, which is worse than no gate.

## Measured baseline (2026-12-07, `develop`)

Full-suite run, v8 provider, thresholds enforced at merge
(`npx vitest --merge-reports --coverage` in CI):

| Metric     | Actual | Enforced floor | Old (dishonest) value |
| ---------- | -----: | -------------: | --------------------: |
| Statements | 66.96% |        **65%** |                   50% |
| Branches   | 59.57% |        **58%** |                   40% |
| Functions  | 61.53% |        **60%** |                   45% |
| Lines      | 68.32% |        **66%** |                   50% |

The floors sit ~1.5–2 points under the measured values, so normal run-to-run
noise cannot fail the gate, but any real regression (a big untested feature or
deleted tests) fails CI again.

## Ratchet plan

Raise every floor **+5 points once per month** (all four metrics together,
never one metric alone), in a dedicated PR that must also land real test
backfill so actuals stay above the new floor:

| Month             | Statements | Branches | Functions | Lines |
| ----------------- | ---------: | -------: | --------: | ----: |
| 2026-12 (this PR) |         65 |       58 |        60 |    66 |
| 2027-01           |         70 |       63 |        65 |    71 |
| 2027-02           |         75 |       68 |        70 |    76 |
| 2027-03           |         80 |       73 |        75 |    81 |

Rules:

1. A raise ships only together with tests that lift actuals above the new
   floor; if actuals are not there yet, the raise waits a month.
2. Thresholds are raised only in `Clients/vite.config.ts`; the PR-comment
   thresholds in `.github/workflows/frontend-checks.yml` must be updated in
   the same commit.
3. Coverage reporting stays on in CI (`json-summary` + HTML artifact +
   the `<!-- coverage-gate -->` PR comment) so the ratchet is visible.
4. Untested-page backfill order follows the coverage report's 0%-file list;
   current heavy owners: `EvalsDashboard/` (`ModelsPage`, `ProjectScorers`,
   `ArenaResultsPage`, `BiasAuditDetail`, `PlaygroundPage`,
   `BuiltInDatasetsPage`, `DatasetEditorPage`), `Reporting/GenerateReport/`,
   `Reporting/Reports/`. (`ProjectsList` and `BiasAuditsList` were backfilled
   in the 2026-12 PR that introduced this plan.)
