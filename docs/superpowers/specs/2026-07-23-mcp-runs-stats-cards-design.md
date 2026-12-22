# Agent Control Runs — stat cards design

**Date:** 2026-07-23
**Status:** Approved
**Scope:** AIGateway (new stats endpoint) + Clients (StatCard row on Runs page)
**Branch:** `feat/mcp-runs-stats` (off latest develop, 659800c91)

## Goal

Add a row of three run-grain stat cards to the Agent Control "Runs" page
(`/ai-gateway/mcp/runs`), matching the pattern the "Audit" page already uses, so
the page reads like a dashboard rather than a bare table — and so the demo's
"visibility" story shows run-level signal the Audit page cannot.

## Why these three (non-duplicative vs /audit)

The Audit page's tiles are all tool-call grain (total calls, error rate, avg
latency, unique tools). A "run" is a higher grouping (`agent_run_id` correlating
model + tool calls), so these are meaningful only at run grain and have no audit
equivalent:

| Card | Metric | Icon |
|---|---|---|
| Total runs | distinct `agent_run_id` in the period | Activity |
| Avg tool calls / run | mean tool calls per run | Wrench |
| % runs with a blocked call | share of runs with ≥1 `result_status='blocked'` tool call | AlertTriangle |

Tokens/cost was considered and dropped — keeps the set tight and avoids pulling
spend data into the tiles.

## Time window

A 7/14/30-day selector, identical to the Audit page's `PERIOD_ITEMS` +
`days` state, so the two pages feel consistent. Default 7 days.

## Backend — new aggregate endpoint

`GET /ai-gateway/mcp/runs/stats?days=<7|14|30>` → `{status, data: RunStats}`.

`RunStats = { total_runs, avg_tool_calls_per_run, pct_runs_with_block }`.

New `get_run_stats(org_id, days)` in `AIGateway/src/crud/mcp_runs.py`, mirroring
`get_audit_stats` in `crud/mcp_audit.py` (validate `days` as int before
interpolating into `INTERVAL`; org-scoped `WHERE organization_id = :org_id`).

Run boundary = `agent_run_id` grouped across the same two source tables
`list_runs` already uses (`ai_gateway_spend_logs` model calls +
`ai_gateway_mcp_audit_logs` tool calls). Since the three metrics only need
tool-call counts and blocked flags, the query can group
`ai_gateway_mcp_audit_logs` by `agent_run_id` within the window:

```sql
WITH runs AS (
  SELECT agent_run_id,
         COUNT(*) AS tool_count,
         COUNT(*) FILTER (WHERE result_status = 'blocked') AS blocked_count
  FROM ai_gateway_mcp_audit_logs
  WHERE organization_id = :org_id
    AND agent_run_id IS NOT NULL
    AND created_at >= NOW() - INTERVAL '<days> days'
  GROUP BY agent_run_id
)
SELECT
  COUNT(*) AS total_runs,
  COALESCE(AVG(tool_count), 0) AS avg_tool_calls_per_run,
  COALESCE(
    100.0 * COUNT(*) FILTER (WHERE blocked_count > 0) / NULLIF(COUNT(*), 0), 0
  ) AS pct_runs_with_block
FROM runs
```

Scoping decision: runs are counted from the tool-call side
(`ai_gateway_mcp_audit_logs`). A run that is purely model calls with zero tool
calls would not appear — acceptable and correct for these three metrics, since
"tool calls per run" and "runs with a blocked *call*" are inherently about tool
activity. Documented in the query comment so it isn't mistaken for a bug.

New route `runs_stats` in `AIGateway/src/routers/mcp_runs.py`, same shape as the
existing `runs_list` (verify_internal_key, get_org_id, return
`{"status":"success","data":stats}`).

## Frontend — cards + selector on the Runs page

`Clients/src/presentation/pages/AIGateway/MCPRuns/index.tsx`:

- Add `RunStats` interface, `stats` state, `days` state (default "7"),
  `PERIOD_ITEMS` (reuse the Audit page's three items).
- A `loadStats` callback fetching `/ai-gateway/mcp/runs/stats?days=${days}`,
  keyed on `days`; the existing `load` (rows) stays as-is.
- Render a period `Select` (VerifyWise `Select`, matching Audit) and a
  three-column `StatCard` grid above the table, using the exact StatCard props
  the Audit page uses (`title`, `value`, `Icon`, `tooltip`, and `highlight` on
  the blocked-runs card when > 0).
- `% runs with a blocked call` formatted as `"12.5%"`; `avg tool calls / run`
  rounded to one decimal.
- Stats load independently of the table; a stats fetch failure must not blank
  the table (separate try/catch, like Audit).

## Out of scope

- No change to `list_runs`, the runs table, or the run-detail drawer.
- No tokens/cost card.
- No new StatCard component — reuse `components/Cards/StatCard`.

## Decisions log

- Three cards (total runs, avg tool calls/run, % runs with a blocked call);
  tokens/cost dropped.
- 7/14/30-day selector matching /audit.
- New branch off latest develop.
- Runs counted from the tool-call table (model-only runs excluded by design).
