# Readiness Scoring

> **Last Updated:** 2026-12-30

Readiness answers "how close is this use case to passing an audit for this
framework". It is computed in two layers.

## Layer 1 — control score

| Component | Weight | Source |
|---|---|---|
| `requirements_score` | 0.50 | share of the control's requirement rows that are complete |
| `evidence_quality_score` | 0.20 | `evidence_ai_analysis.overall_quality_grade` average |
| `evidence_count_score` | 0.15 | `normalizeEvidenceCount` over linked files |
| `evidence_recency_score` | 0.15 | `normalizeRecency` over the newest linked file |

Requirement completion matches each framework's own progress bar, so the two can
never disagree:

- **EU AI Act** — `subcontrols_eu.status = 'Done'` / total, for the `controls_eu`
  row matching this control and project framework.
- **ISO 42001** — `annexcategories_iso.status = 'Implemented'` → 100, else 0.

Scores exist for three framework types: `eu_ai_act`, `eu_ai_act_organization`
(framework 29) and `iso_42001`. The two EU AI Act types share the struct tables
and store evidence links under `framework_type = 'eu_ai_act'`; the control's
`moved_to_framework_id` and the project framework tell them apart.

Evidence reaches a control through its requirements: the framework drawers link
a file to a per-project row (`subcontrol` for the EU AI Act, `annex_category`
for ISO 42001), and `buildControlEvidenceSql` (`evidenceAi.utils.ts`) maps that
row to its control. Only rows of the use cases the control applies in count
(`project_framework_ids` of `getApplicableControlsWithRequirementsQuery`), so
both halves of a score cover the same scope. A `control` link (an accepted AI suggestion) names the shared
template and counts in every use case. Feedback files, EU AI Act assessment
answers and ISO 42001 subclauses do not count.

A public calculation reads the grade and date of public file analyses only; a
private one also reads its creator's own private analyses. The file still counts
toward `evidence_count_score` either way.

## Control set

Only controls the project is required to implement are scored:

- **EU AI Act** — categories returned by `getVisibleEuCategoryIdsForProject`,
  which filters by the project's risk tier and role.
- **ISO 42001** — annex categories with `is_applicable = TRUE` or
  `is_applicable IS NULL`. Only categories explicitly marked not applicable
  (`is_applicable = false`) are excluded. Untriaged is the default state on a
  real, non-demo project, so counting it as applicable means a fresh project
  scores as zero-done instead of returning no controls at all.
- **Organization-wide** — the union across every project framework of that type;
  a control's score is `SUM(done) / SUM(total)` across them.

## Layer 2 — framework score

- **EU AI Act:** `controls_avg × 0.70 + assessment_completion × 0.30`, where
  assessment completion is `answers_eu.status = 'Done'` / total.
- **ISO 42001, or any scope with no assessment questions:** `controls_avg`. The
  weight is renormalized, not scored as zero — otherwise such a framework could
  never exceed 70. `assessment_score` is stored as NULL in that case. Questions
  that exist but are unanswered are a real zero.

`framework_readiness_scores.avg_score` holds the blended layer-2 number;
`controls_avg_score` holds the layer-1 average. The heat map and weakest-controls
list show layer 1; the headline score, trend chart and history show layer 2.

## Levels

`ready ≥ 80`, `needs_work ≥ 60`, `at_risk ≥ 30`, otherwise `not_started`.

## Retired inputs

`task_completion_score` and `risk_mitigation_score` no longer feed the score.
Both were derived from an incidental relationship — a task or risk sharing a
file with the control — not a governance one. The upsert no longer names either
column, so a newly inserted row gets NULL; a row updated through `ON CONFLICT`
keeps whatever value it already held. Nothing reads them either way.

No query selects them any more either. The advisor's `generateRecommendations`
dropped them from its SELECT once nothing in the function read them: a NULL
column reached through `(col || 0) < 50` makes that branch — or that "weakest"
verdict — fire unconditionally, so leaving the columns in the result set only
invited the next reader to reintroduce the bug. Live task/risk state for a
control is available on demand through the separate `check_task_completion` /
`analyze_risk_status` advisor tools, which compute real values from the current
tasks and risks rather than reading the retired columns.

`requirements_score` is different: it carries half the control score, so the
advisor does branch on it. Below 100 it emits "Complete the remaining
requirements for this control", and it is the first entry of the
weakest-dimension map (ordered by scoring weight, so an exact tie resolves to
the dimension that moves the overall score most). A NULL `requirements_score`
— a row written before the column existed — defaults to 100 there, so an
unknown dimension can never win "weakest" or fire the recommendation
unconditionally.

## Pruning

The applicable control set is a moving target: changing a project's
`ai_risk_classification` or `high_risk_roles` changes what
`getVisibleEuCategoryIdsForProject` returns, and marking an ISO annex category
`is_applicable = false` drops it. Each recalculation therefore ends with
`pruneControlScoresQuery`, which deletes the scope's `control_readiness_scores`
rows whose `control_id` is not in the set just recalculated. Without it those
orphans keep their stale score and, being lower than the live rows, monopolize
every `ORDER BY overall_score ASC` consumer — weakest controls, recommendations
and the heat map.

The delete is scoped by exactly the columns of the upsert's `ON CONFLICT` key
(`uq_ctrl_readiness_full`) minus `control_id` — `organization_id`,
`framework_type`, `COALESCE(project_id, 0)`, `COALESCE(created_by, 0)` — so it
can only ever remove rows that same recalculation would have overwritten. One
user's run cannot destroy another user's scores, and a project-scoped run
cannot destroy the organization-wide (`project_id IS NULL`) rows.

## Visibility and deleting a calculation

`POST /api/readiness/calculate` and `/calculate/:frameworkType` take
`framework.edit` (built-in Admin and Editor); every read stays open. The
dashboard disables **Calculate readiness** without it.

Each framework score has a `visibility`, `public` or `private`. Visibility is
not part of the `ON CONFLICT` keys, so a recalculation by the same user in the
same scope overwrites the row and its controls; the upserts set
`visibility = EXCLUDED.visibility`, so the choice made at recalculation sticks.
A calculate request without a visibility (the page's All chip) keeps the
person's existing calculation's visibility, or saves public when there is
none (`resolveVisibility` in the controller), so recalculating never shares a
private result unasked.
The list filter (`buildVisibilityFilter`) returns public rows, the caller's own
private rows, or both.

Visibility is only ever `public` or `private`: the calculate endpoints
normalize it, and a check constraint on all three tables enforces it.
Migration `20261126130000-readiness-visibility-cleanup` cleaned older rows,
failing closed: values differing only in case or spacing take the value they
spell; any other value (such as `all`, which matched no filter) becomes
`private` so its owner can see and delete it (`public` when the row has no
creator); and a calculation whose framework and control rows disagree becomes
`private` as a whole if any of them is. A calculation's rows now always share
one visibility.

`DELETE /api/v1/readiness/scores/:id` removes one calculation: the framework
score, the control scores in the same scope (organization, framework, project,
creator) and the history points in that scope, in one transaction. The
person who ran it removes rows of both visibilities (a recalculation can
switch it); an admin deleting someone else's public calculation removes only
public rows, so that person's private rows stay. The person who ran it may delete it; anyone else needs
`readiness.admin` (built-in Admin) and may delete only public calculations.
Someone else's private calculation answers 404, as if it did not exist.

### Private results outside the readiness page

A private calculation or file analysis is its author's alone. A reader that
answers one signed-in person uses `buildVisibilityFilter` with that person's
id; anything sent to, or readable by, several people reads public rows only.

| Reader | Sees |
|---|---|
| AI Advisor (`evaluate_evidence`, `generate_recommendations`, `detect_evidence_gaps`) | Public rows and the signed-in user's own private ones |
| Evidence gaps (`getEvidenceGapsQuery`) | The same with a `userId`; public only without one |
| Reports on one project (`collectAnalyzerInputs.ts`) | Public only, even for the person who runs the report. Every scored framework of the project, EU AI Act (organization) included |
| Framework gap and model deployment workflows, weekly digest, compliance drop alert | Public only |
| AI content items (`trackAIContent`, `markReviewedQuery`) | An item takes the visibility of the result it describes, and only someone who can see it can review it |

Migration `20261230120000-private-ai-content-visibility` made the older AI
content items of private results private too. An item whose score or
analysis was since deleted or replaced is treated as private.

## Key files

| Purpose | Path |
|---|---|
| Formula and weights | `Servers/advisor/scoring/readinessCalculator.ts` |
| Calculation pipeline and delete | `Servers/controllers/readiness.ctrl.ts`, `Servers/routes/v1/readiness.route.ts` |
| Queries and persistence | `Servers/utils/readiness.utils.ts` |
| UI | `Clients/src/presentation/pages/ReadinessDashboard/` |
| Tests of private results in every reader | `Servers/tests/integration/readinessPrivateResults.test.ts` |
