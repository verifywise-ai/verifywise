# Dashboard and Analytics

## Overview

The Dashboard domain provides centralized metrics, visualizations, and analytics across VerifyWise. It aggregates data from risks, vendors, policies, incidents, models, training, tasks, and use cases with time-series tracking and interactive charts.

## Key Features

- Real-time metrics aggregation
- Time-series risk history tracking
- Interactive charts (line, pie/donut)
- Executive and operations views (selection remembered per browser)
- Per-user layout: show, hide and reorder widgets, saved to the account
- Spoken walkthrough of the widgets, with captions, using on-device voices only
- Client-side caching with localStorage
- Organization-wide and project-specific views
- Framework compliance progress tracking

## API Endpoints

### Dashboard

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/dashboard` | Main dashboard metrics |

### Per-user layout (v1)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/v1/dashboard/preferences` | The caller's saved layout in their organization, or `{ layout: null }` |
| PUT | `/v1/dashboard/preferences` | Replace the caller's layout |

### Risk History

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/riskHistory/timeseries` | Time-series data |
| GET | `/riskHistory/current-counts` | Current parameter counts |
| POST | `/riskHistory/snapshot` | Manual snapshot |

## Dashboard Response

```json
{
  "projects": 5,
  "trainings": 12,
  "models": 8,
  "reports": 15,
  "task_radar": {
    "overdue": 2,
    "due": 4,
    "upcoming": 8
  },
  "projects_list": [...]
}
```

## Metrics Categories

### Core Metrics

| Metric | Source | Description |
|--------|--------|-------------|
| Projects | projects | Total project count |
| Trainings | trainingregistar | Training record count |
| Models | model_inventories | AI model count |
| Reports | files | Files with 'report' source |

### Task Radar

| Category | Criteria |
|----------|----------|
| Overdue | `due_date < today` AND status not Completed/Deleted |
| Due | `due_date` within 7 days |
| Upcoming | `due_date` beyond 7 days |

### Risk Metrics

```typescript
{
  total: number;
  high: number;
  medium: number;
  low: number;
  resolved: number;
  recent: Risk[];  // Last 5 risks
}
```

### Vendor Metrics

```typescript
{
  total: number;
  recent: Vendor[];
  statusDistribution: {
    notStarted: number;
    inReview: number;
    reviewed: number;
    requiresFollowUp: number;
  }
}
```

### Policy Metrics

```typescript
{
  total: number;
  pendingReview: number;
  statusDistribution: {
    draft: number;
    underReview: number;
    approved: number;
    published: number;
    archived: number;
    deprecated: number;
  }
}
```

### Incident Metrics

Computed in the client (`fetchIncidentMetrics` in `useDashboardMetrics.ts`)
from `GET /ai-incident-managements`, leaving archived incidents out so the
counts match the incidents page's default view.

```typescript
{
  total: number;
  open: number;
  statusDistribution: {
    open: number;
    investigating: number;
    mitigated: number;
    closed: number;
  }
}
```

### Model Lifecycle Metrics

```typescript
{
  pending: number;
  approved: number;
  restricted: number;
  blocked: number;
}
```

### Training Metrics

```typescript
{
  planned: number;
  inProgress: number;
  completed: number;
  completionPercentage: number;
  totalPeople: number;
}
```

### Evidence Hub Metrics

```typescript
{
  totalEvidence: number;
  totalFiles: number;
  modelsWithEvidence: number;
  coveragePercentage: number;
}
```

## Risk History Time-Series

### Tracked Parameters

| Parameter | Values |
|-----------|--------|
| `severity` | Negligible, Minor, Moderate, Major, Catastrophic |
| `likelihood` | Rare, Unlikely, Possible, Likely, Almost Certain |
| `mitigation_status` | Not Started, In Progress, Completed, On Hold, Deferred, Canceled, Requires review |
| `risk_level` | No risk, Very low, Low, Medium, High, Very high |

### Timeframes

| Timeframe | Interval |
|-----------|----------|
| `7days` | Daily |
| `15days` | Daily |
| `1month` | Daily |
| `3months` | Weekly |
| `6months` | Weekly |
| `1year` | Monthly |

### Time-Series Response

```json
{
  "parameter": "severity",
  "data": [
    {
      "timestamp": "2025-01-10T00:00:00Z",
      "data": {
        "Negligible": 5,
        "Minor": 3,
        "Moderate": 8,
        "Major": 2,
        "Catastrophic": 1
      }
    }
  ],
  "count": 7
}
```

### Snapshot Logic

Snapshots are recorded when risk data changes:

```typescript
function shouldRecordSnapshot(current, previous): boolean {
  // Compare parameter counts
  // Record only if differences detected
}
```

## Frontend Architecture

### Dashboard Pages

| Page | Path | Scope |
|------|------|-------|
| DashboardOverview | `/dashboard` | Main entry point |
| Framework Dashboard | `/framework/dashboard` | Organization-wide |
| Policy Dashboard | `/policy-dashboard` | Policy metrics |
| Evals Dashboard | `/evals-dashboard` | LLM evaluation |

## Per-user layout (#5257)

Each person can show, hide and reorder the widgets of the overview page with the "Edit layout" modal. Customization is presentation only: `getDashboardData` and the metrics hooks are unchanged and the widgets still draw from the single aggregate payload.

**Storage.** `dashboard_preferences` holds one row per `(user_id, organization_id)`, with `layout` as a JSONB list of `{ widgetKey, visible, position }` and an RLS `tenant_isolation` policy. The row owner comes from the JWT; the body cannot name a user or organization. Any role can read and write its own layout. The PUT validator (`middleware/validators/dashboardPreferences.validator.ts`) accepts at most 200 entries with no repeated key or position, and checks the form of a key but not whether the widget exists.

**Registry.** `pages/DashboardOverview/widgetRegistry.ts` lists every widget with a label, a width and `defaultVisible`, plus the default order of each view. `DashboardWidgets.tsx` maps each key to what it renders; the compiler rejects a registered widget without a renderer. Widget keys are stored in user data, so they must never be renamed.

**Views.** Operations and executive each have their own layout. Saved keys are `<view>.<widget key>`, for example `operations.task-radar`.

**Resolving a layout** (`resolveViewLayout`):

- No saved row, a failed or slow fetch (5 second limit) or malformed data gives the default layout. The page waits for this request so widgets do not jump after they appear.
- Saved keys the registry does not know are ignored, and kept when the layout is saved again.
- A widget missing from a saved layout (added in a later release) appears right after its nearest default predecessor, using `defaultVisible`.

**Rows** (`groupWidgetRows`). Consecutive widgets of the same width share a grid; a change of width starts a new row. The default order therefore gives the same rows as the fixed layout did. `organizational-frameworks` and `quantitative-portfolio` only exist when their data does: they are left out of the page and of the edit list otherwise, but keep their saved place.

## Spoken walkthrough (#5626)

A button at the bottom right of the overview page opens a panel that explains the widgets one by one, aloud and as captions, and outlines the widget being described. It is client only: no endpoint, no table, no network call.

**Offline by design.** The text comes from templates filled with the data the page already loaded, not from a language model, so every number said is the number on the screen. Speech uses the browser's `speechSynthesis` with on-device voices only (`voice.localService === true`). A browser may also list voices that send the text to a server to be spoken (Chrome's "Google" voices do); `pickLocalVoice` never returns one, even when it is the default. Do not relax this: the text is an organization's data.

**Script** (`narration/buildNarration.ts`). `buildNarration(view, keys, data, t)` returns an opening segment and one segment per widget, each `{ widgetKey, title, sentences }`. `keys` is the page's own list of shown widgets, so a hidden or unavailable widget is never described. `WIDGET_NARRATORS` is a `Record` over the widget keys: a widget added to the registry without a narrator is a compile error. A narrator restates what its card shows, including the empty state, and reads a chart as its legend ("By status: Open 2, Closed 1") using the label helpers in `constants.ts`. `use-case-lifecycle` and `quantitative-portfolio` only name what their cards hold.

**Speech** (`application/hooks/useSpeechNarrator.ts`).

- One utterance per sentence, since Chrome cuts off long ones.
- Without an on-device voice for the language, without speech support, when muted, or when a sentence fails to speak, the sentence is shown for a time based on its length and the rate instead (captions only).
- Pause cancels the current sentence and resume says it again from its start; the browsers' own pause and resume are unreliable.
- A change of speed or sound re-says the current sentence. A cancelled utterance still fires its end event, so each sentence has a run number and events of earlier runs are ignored.
- The metrics refetch rebuilds the segments while a walkthrough plays; the hook reads them through a ref and keeps its place.
- Unmounting stops the voice.

**Panel** (`narration/DashboardNarrator.tsx`). Nothing plays until the button is pressed. The panel reports the described widget to the page, which passes `highlighted` to `DashboardWidget`; every widget wrapper carries `data-widget-key`, scrolls itself into view when highlighted (instantly under `prefers-reduced-motion`) and draws the outline. The caption is `aria-live` only when no voice is speaking, so a screen reader does not say each sentence twice. The narrator is keyed by view, so a change of view closes it. Speed and sound are kept in `localStorage` (`dashboard_narrator_settings`), per browser because the voices are the device's.

**Translations.** All sentences and labels are in `i18n/modules/dashboard.ts`, with separate singular and plural keys chosen by `pluralKey`. `narration/__tests__/narration.translations.test.ts` collects every string the builder and the panel pass to `t()` and fails when one is missing from the dictionaries the dashboard route loads, or has different placeholders. The voice is picked by the interface language.

**Adding a widget.** Add its narrator to `WIDGET_NARRATORS` (the compiler asks for it), its sentences to the three dictionaries, and a case to `buildNarration.test.ts`.

## Custom Hooks

### useDashboard

```typescript
const { dashboard, loading, fetchDashboard } = useDashboard();
```

### useDashboardMetrics

```typescript
const {
  riskMetrics,
  vendorMetrics,
  policyMetrics,
  incidentMetrics,
  modelRiskMetrics,
  trainingMetrics,
  evidenceMetrics,
  usersMetrics,
  taskMetrics,
  useCaseMetrics,
  evidenceHubMetrics,
  modelLifecycleMetrics,
  organizationalFrameworks,
  isLoading,
  error,
  refetch
} = useDashboardMetrics();
```

Cache configuration:
- Fresh TTL: 30 seconds
- Stale TTL: 5 minutes

## Chart Components

### RiskHistoryChart

Line chart for time-series visualization:

```typescript
<RiskHistoryChart
  parameter="severity"
  timeframe="1month"
/>
```

Features:
- Timeframe selector (7d, 15d, 1m, 3m, 6m, 1y)
- Multi-series support
- localStorage persistence
- Color-coded lines

### StatusDonutChart

Pie/donut chart for distributions:

```typescript
<StatusDonutChart
  data={[
    { label: 'High', value: 10, color: '#EF4444' },
    { label: 'Medium', value: 25, color: '#F59E0B' }
  ]}
  total={35}
/>
```

Features:
- Center total display
- Zero filtering
- Tooltip support
- Empty state handling

## Color Schemes

### Severity Colors

| Level | Color |
|-------|-------|
| Negligible | #10B981 (green) |
| Minor | #84CC16 (light green) |
| Moderate | #F59E0B (amber) |
| Major | #F97316 (orange) |
| Catastrophic | #DC2626 (red) |

### Risk Level Colors

| Level | Color |
|-------|-------|
| No risk | #10B981 |
| Very low | #84CC16 |
| Low | #FCD34D (yellow) |
| Medium | #F59E0B |
| High | #F97316 |
| Very high | #DC2626 |

### Mitigation Status Colors

| Status | Color |
|--------|-------|
| Not Started | #94A3B8 (gray) |
| In Progress | #3B82F6 (blue) |
| Completed | #10B981 (green) |
| On Hold | #F59E0B (amber) |
| Deferred | #8B5CF6 (purple) |
| Canceled | #EF4444 (red) |
| Requires review | #F97316 (orange) |

## Data Aggregation

### Count-Based

```sql
SELECT COUNT(*) FROM "{tenant}".models
```

### Distribution

```sql
SELECT severity, COUNT(*)
FROM "{tenant}".risks
GROUP BY severity
```

### Coverage Metrics

```typescript
const modelsWithEvidence = new Set();
evidence.forEach(e => {
  e.mapped_model_ids?.forEach(id => modelsWithEvidence.add(id));
});
coverage = (modelsWithEvidence.size / totalModels) * 100;
```

## Organization vs Project Scope

### Project-Specific

- Basic dashboard metrics
- Risk management analytics
- Project framework progress

### Organization-Wide

- Framework Dashboard (NIST AI RMF, ISO 27001, ISO 42001)
- Aggregated metrics across all projects
- Use case metrics (excludes organizational projects)

## Caching Strategy

### Frontend Cache

```typescript
const CACHE_CONFIG = {
  freshTTL: 30 * 1000,   // 30 seconds
  staleTTL: 5 * 60 * 1000 // 5 minutes
};
```

Pattern: Stale-while-revalidate
- Show cached data immediately
- Refresh in background
- Update UI when fresh data arrives

The cache blob is `{ userId, organizationId, entries }`, stamped with the
session that wrote it (`storageService.setScoped` with `getSessionScope`,
`application/utils/sessionScope.ts`).
A reader in another session (another user on the browser, or the same user in
another organization) removes it instead of showing it; without a session the
cache is neither read nor written, and a response that lands after the session
changed is not stored. The key is also removed whenever a session starts or
ends (`storageService.clearSessionData`, see `authentication.md`).

### Storage Keys

```
verifywise_dashboard_metrics_cache   # metrics cache
dashboard_view_preference            # "executive" | "operations"
dashboard_active_tabs                # enabled dashboard tabs (tab bar currently hidden behind SHOW_AI_AGENT_DASHBOARD_TABS)
dashboard_selected_tab               # last selected dashboard tab
dashboard_narrator_settings          # walkthrough speed and sound, { rate, muted }
```

## Error Handling

### Error Boundary

```typescript
// IntegratedDashboard.tsx wraps the whole dashboard
<DashboardErrorBoundary>
  {/* dashboard content */}
</DashboardErrorBoundary>
```

Features:
- Catches render errors
- User-friendly error message
- Retry/reload buttons
- Dev mode error details

### Resilient Fetching

```typescript
// Parallel fetch with graceful degradation
const results = await Promise.allSettled([
  fetchRisks(),
  fetchVendors(),
  fetchPolicies()
]);

// Individual failures don't block others
```

## Key Files

### Backend

| File | Purpose |
|------|---------|
| `routes/dashboard.route.ts` | Dashboard routes |
| `controllers/dashboard.ctrl.ts` | Dashboard handler |
| `utils/dashboard.utils.ts` | Aggregation queries |
| `routes/v1/dashboardPreferences.route.ts` | Per-user layout routes |
| `controllers/dashboardPreferences.ctrl.ts` | Per-user layout handlers |
| `utils/dashboardPreferences.utils.ts` | Per-user layout queries |
| `routes/riskHistory.route.ts` | Risk history routes |
| `controllers/riskHistory.ctrl.ts` | Time-series handler |
| `utils/history/riskHistory.utils.ts` | Snapshot utilities |

### Frontend

| File | Purpose |
|------|---------|
| `pages/DashboardOverview/` | Main dashboard |
| `pages/DashboardOverview/widgetRegistry.ts` | Widget keys, defaults, layout resolution |
| `pages/DashboardOverview/DashboardWidgets.tsx` | What each widget renders |
| `pages/DashboardOverview/EditLayoutModal.tsx` | Show, hide and reorder |
| `hooks/useDashboardPreferences.ts` | Saved layout query and mutation |
| `pages/DashboardOverview/narration/buildNarration.ts` | Walkthrough script, one narrator per widget |
| `pages/DashboardOverview/narration/DashboardNarrator.tsx` | Walkthrough button and panel |
| `hooks/useSpeechNarrator.ts` | Speech with on-device voices, captions-only fallback |
| `pages/Framework/Dashboard/` | Framework analytics |
| `hooks/useDashboard.ts` | Dashboard data hook |
| `hooks/useDashboardMetrics.ts` | Metrics aggregation |
| `components/Charts/RiskHistoryChart.tsx` | Line chart |
| `components/Charts/StatusDonutChart.tsx` | Donut chart |
| `components/Dashboard/DashboardErrorBoundary.tsx` | Error handling |

## Related Documentation

- [Risk Management](./risk-management.md) - Risk metrics source
- [Compliance Frameworks](./compliance-frameworks.md) - Framework progress
- [Model Inventory](./models.md) - Model metrics
- [Policies](./policies.md) - Policy metrics
