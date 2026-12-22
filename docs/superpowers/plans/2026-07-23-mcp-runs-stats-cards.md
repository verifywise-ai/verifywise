# Agent Control Runs stat cards — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add a `GET /ai-gateway/mcp/runs/stats?days=` endpoint and a row of three run-grain StatCards (+ 7/14/30-day selector) to the Agent Control Runs page.

**Architecture:** Mirror the existing Audit stats pattern exactly — a `get_run_stats` CRUD fn + `runs_stats` route in AIGateway, consumed by a StatCard grid on the Runs page. No new components; reuse `StatCard`, `Select`, `PERIOD_ITEMS` shape.

**Tech Stack:** FastAPI + SQLAlchemy `text()` (AIGateway), React + TS (Clients).

**Spec:** `docs/superpowers/specs/2026-07-23-mcp-runs-stats-cards-design.md`

## Global Constraints

- Backend: org-scoped `WHERE organization_id = :org_id`; validate `days` as `int(days)` before interpolating into `INTERVAL '<days> days'` (SQL-injection guard, exactly as `get_audit_stats` does).
- Endpoint response envelope: `{"status": "success", "data": <stats>}` (matches `runs_list`).
- Frontend: stats fetch must not blank the runs table on failure (separate try/catch). Use exact `StatCard` props already used on the Audit page. Sentence case for all UI text. VerifyWise components only (no raw MUI Select for the period control — use `components/Inputs/Select`).
- New user-facing strings (card titles, tooltips, "Last N days") — these mirror the Audit page's existing English copy; if the repo's i18n audit gates on them, add de/fr/es like the Audit page's equivalents. Card titles: "Total runs", "Avg tool calls / run", "Runs with a block".
- No console.log; run `cd Clients && npm run typecheck && npm run format-check` before the frontend task's commit.

**Reference — exact patterns to mirror:**
- CRUD stats fn: `AIGateway/src/crud/mcp_audit.py:84-119` (`get_audit_stats`).
- Stats route: `AIGateway/src/routers/mcp_audit.py:78-84` (`audit_stats`).
- Runs CRUD/router (where new code goes): `AIGateway/src/crud/mcp_runs.py`, `AIGateway/src/routers/mcp_runs.py`.
- StatCard grid + selector: `Clients/src/presentation/pages/AIGateway/MCPAuditLog/index.tsx:52-56` (PERIOD_ITEMS), `:186-225` (StatCard grid).
- StatCard props: `title, value, Icon (LucideIcon), highlight?, tooltip?` — `Clients/src/presentation/components/Cards/StatCard/index.tsx`.
- Runs page to modify: `Clients/src/presentation/pages/AIGateway/MCPRuns/index.tsx` (full file, ~114 lines).

---

### Task 1: Backend — `get_run_stats` + `/mcp/runs/stats` route

**Files:**
- Modify: `AIGateway/src/crud/mcp_runs.py` (add `get_run_stats` after `list_runs`)
- Modify: `AIGateway/src/routers/mcp_runs.py` (add `runs_stats` route + import)

**Interfaces:**
- Produces: `get_run_stats(org_id: int, days: int = 7) -> dict` returning
  `{"total_runs": int, "avg_tool_calls_per_run": float, "pct_runs_with_block": float}`.
- Route: `GET /mcp/runs/stats?days=<int>` → `{"status":"success","data": <that dict>}`.

- [ ] **Step 1: Add the CRUD function**

In `AIGateway/src/crud/mcp_runs.py`, after `list_runs` (before `get_run`):

```python
async def get_run_stats(org_id: int, days: int = 7) -> dict:
    """Run-grain aggregates over the last N days: total runs, avg tool calls
    per run, and the share of runs that hit at least one blocked tool call.

    Runs are counted from the tool-call side (ai_gateway_mcp_audit_logs grouped
    by agent_run_id). A run consisting solely of model calls with zero tool
    calls is intentionally excluded — all three metrics are about tool activity.
    """
    days = int(days)  # validate before interpolating into INTERVAL

    sql = f"""
        WITH runs AS (
            SELECT agent_run_id,
                   COUNT(*) AS tool_count,
                   COUNT(*) FILTER (WHERE result_status = 'blocked') AS blocked_count
            FROM ai_gateway_mcp_audit_logs
            WHERE organization_id = :org_id
              AND agent_run_id IS NOT NULL
              AND created_at >= NOW() - INTERVAL '{days} days'
            GROUP BY agent_run_id
        )
        SELECT
            COUNT(*) AS total_runs,
            COALESCE(AVG(tool_count), 0) AS avg_tool_calls_per_run,
            COALESCE(
                100.0 * COUNT(*) FILTER (WHERE blocked_count > 0) / NULLIF(COUNT(*), 0),
                0
            ) AS pct_runs_with_block
        FROM runs
    """

    async with get_db() as db:
        row = (await db.execute(text(sql), {"org_id": org_id})).mappings().first()
        if row is None:
            return {"total_runs": 0, "avg_tool_calls_per_run": 0.0, "pct_runs_with_block": 0.0}
        return {
            "total_runs": int(row["total_runs"]),
            "avg_tool_calls_per_run": round(float(row["avg_tool_calls_per_run"]), 1),
            "pct_runs_with_block": round(float(row["pct_runs_with_block"]), 1),
        }
```

- [ ] **Step 2: Add the route**

In `AIGateway/src/routers/mcp_runs.py`, update the import and add the route.
Import line becomes:

```python
from crud.mcp_runs import list_runs, get_run, get_run_stats
```

Add this route AFTER `runs_list` and BEFORE `run_detail` (so `/stats` is matched
as a literal path before the `/{run_id}` catch-all — otherwise "stats" would be
captured as a run_id):

```python
@router.get("/stats", status_code=status.HTTP_200_OK)
async def runs_stats(request: Request, days: int = 7):
    verify_internal_key(request)
    org_id = get_org_id(request)
    stats = await get_run_stats(org_id, days=days)
    return {"status": "success", "data": stats}
```

- [ ] **Step 3: Verify route ordering + import**

Run: `cd AIGateway/src && python -c "import routers.mcp_runs; print([r.path for r in routers.mcp_runs.router.routes])"`
Expected: the list contains `/mcp/runs/stats` positioned BEFORE `/mcp/runs/{run_id}`.
(If Python import fails due to app-context deps, instead grep the file to confirm the `/stats` route def appears above the `/{run_id}` route def in source order — FastAPI matches in declaration order.)

- [ ] **Step 4: Smoke-test the endpoint against the running gateway (org 2 has seeded runs)**

The gateway is reachable behind the Node proxy. From the demo data, org 2 has runs.
Run (backend on :3000 injects org header via proxy — use the Node route):
`curl -s "http://localhost:3000/api/deepeval" >/dev/null 2>&1 || true`
Then hit the gateway route through its internal contract. Since the gateway expects `verify_internal_key` + org header, the simplest live check is via the frontend's own path once Task 2 lands. For this task, a direct DB-shape check suffices:

Run: `cd AIGateway/src && python -c "
import asyncio; from crud.mcp_runs import get_run_stats
print(asyncio.run(get_run_stats(2, 30)))
"`
Expected: a dict like `{'total_runs': <hundreds>, 'avg_tool_calls_per_run': <~a few>, 'pct_runs_with_block': <small %>}` — non-zero, since org 2 is seeded. If the import needs env/DB bootstrapping that this one-liner can't provide, note that and defer the live value check to Task 2's UI verification instead.

- [ ] **Step 5: Commit**

```bash
git add AIGateway/src/crud/mcp_runs.py AIGateway/src/routers/mcp_runs.py
git commit -m "feat(agent-control): runs stats aggregate endpoint (total runs, avg tool calls/run, % runs with block)"
```

---

### Task 2: Frontend — StatCard row + period selector on Runs page

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/MCPRuns/index.tsx`

**Interfaces:**
- Consumes: `GET /ai-gateway/mcp/runs/stats?days=` from Task 1.

- [ ] **Step 1: Add imports, interface, PERIOD_ITEMS**

At the top of `MCPRuns/index.tsx`, add to the lucide import: `Wrench`. Add imports:

```tsx
import Select from "../../../components/Inputs/Select";
import { StatCard } from "../../../components/Cards/StatCard";
```

Add near `RUNS_LIMIT`:

```tsx
interface RunStats {
  total_runs: number;
  avg_tool_calls_per_run: number;
  pct_runs_with_block: number;
}

const PERIOD_ITEMS = [
  { _id: "7", name: "Last 7 days" },
  { _id: "14", name: "Last 14 days" },
  { _id: "30", name: "Last 30 days" },
];
```

Add `Activity`, `AlertTriangle` are already imported; confirm `Wrench` added.

- [ ] **Step 2: Add stats + days state and a loadStats callback**

Inside `MCPRuns`, add state alongside the existing ones:

```tsx
  const [stats, setStats] = useState<RunStats | null>(null);
  const [days, setDays] = useState("7");
```

Add a callback (separate try/catch so a stats failure never blanks the table):

```tsx
  const loadStats = useCallback(async () => {
    try {
      const res = await apiServices.get<Record<string, any>>(
        `/ai-gateway/mcp/runs/stats?days=${days}`,
      );
      setStats(res?.data?.data ?? null);
    } catch {
      setStats(null);
    }
  }, [days]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);
```

(The existing `useEffect(() => { load(); }, [load])` stays as-is.)

- [ ] **Step 3: Render the selector + StatCard grid above the table**

Inside the `<Box sx={{ px: 3, pt: 2 }}>`, BEFORE the `loading ? ...` ternary, add:

```tsx
        <Stack
          direction="row"
          sx={{ justifyContent: "flex-end", mb: "16px" }}
        >
          <Box sx={{ width: 180 }}>
            <Select
              id="runs-period"
              value={days}
              items={PERIOD_ITEMS}
              onChange={(e) => setDays(e.target.value as string)}
            />
          </Box>
        </Stack>
        {stats && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: "16px",
              mb: "16px",
            }}
          >
            <StatCard
              title="Total runs"
              value={stats.total_runs}
              Icon={Activity}
              tooltip="Distinct agent runs in the selected period"
            />
            <StatCard
              title="Avg tool calls / run"
              value={stats.avg_tool_calls_per_run}
              Icon={Wrench}
              tooltip="Mean number of tool calls per run"
            />
            <StatCard
              title="Runs with a block"
              value={`${stats.pct_runs_with_block}%`}
              Icon={AlertTriangle}
              highlight={stats.pct_runs_with_block > 0}
              tooltip="Share of runs where at least one tool call was blocked by a policy or guardrail"
            />
          </Box>
        )}
```

- [ ] **Step 4: Typecheck + format**

Run: `cd Clients && npm run typecheck && npm run format-check`
Expected: both pass. If format-check flags the file, run `npm run format` and re-stage.

If the repo's i18n audit is part of the gate for new strings, also run
`cd Clients && npm run i18n:audit:strict`; if it flags "Total runs" / "Avg tool
calls / run" / "Runs with a block" / "Last N days", add de/fr/es entries in
`i18n/translations.ts` mirroring how the Audit page's card titles are handled,
then re-run until clean.

- [ ] **Step 5: Verify in the running app**

Frontend is on :5173, backend :3000, gateway :8100; org 2 is seeded. Log in
(`demo-admin@verifywise.local` / `DemoAdmin#1`), open `/ai-gateway/mcp/runs`:
- Three cards render above the table with non-zero values (org 2 has ~hundreds of runs).
- The blocked-runs card shows a non-zero % and is highlighted.
- Switching the period selector (7 → 14 → 30) changes the numbers; the table below is unaffected by a stats reload.
- The cards visually match the Audit page's card row (same StatCard styling).

- [ ] **Step 6: Commit**

```bash
git add Clients/src/presentation/pages/AIGateway/MCPRuns/index.tsx
git commit -m "feat(agent-control): run-grain stat cards + period selector on Runs page"
```
