# Home action queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. ONE agent at a time (16 GB machine); vitest/jest `--maxWorkers=2`, always `vitest run`.

**Goal:** A Home page (`/home`) whose Today tab lists everything that needs the signed-in user's action, from one org- and user-scoped endpoint, with Start here kept as a Get started tab.

**Architecture:** `GET /api/v1/home/queue` runs one small source module per kind of item (`Servers/services/homeQueue/sources/*`) in parallel with `Promise.allSettled`, plus a counts module; a failed source reports `unavailable`, never zero. The frontend reads it through a repository + React Query hook and renders a Today tab (queue + counts strip) and a Get started tab (the extracted Start here body).

**Tech Stack:** Express 4 + Sequelize 6 raw SQL (PostgreSQL, shared schema, `organization_id`), Jest; React 19 + MUI 7 + React Query, Vitest; i18n de/fr/es.

**Spec:** `docs/superpowers/specs/2026-11-14-home-queue-design.md` (read it; every source rule and every "Call" there is binding).

## Global Constraints
- Every query filters `organization_id = :organizationId`; user-scoped rules also filter the user. No cross-org data ever.
- A source that throws, times out or whose upstream is down → `{ status: "unavailable", count: 0 }` and no items; a count that fails → `null` (UI "—"). Never a silent zero.
- A source or count the user may not see is omitted from the response entirely (not zero).
- "Due soon" window = 14 days; overdue = due date before today (date-only, server's UTC date).
- Permission gating by permission key, never role name: intake = `intakeForm.edit`, Advisor AI approvals = `aiApproval.admin`; risks/policies/vendors/incidents/MRM/tasks/approvals need no extra key (reads are open to org members).
- Gateway prompts count: `period=24h` via `aiGatewayRequest` (`Servers/utils/aiGatewayInternal.utils.ts:44`), with a timeout; label "last 24 hours".
- Agent (MCP) approvals are NOT a source or count in this plan.
- Queue order: overdue first; then `dueDate` ascending (nulls last); then `waitingSince` ascending (nulls last).
- Titles/context lines are built on the client from structured fields + i18n; the server sends no English sentences.
- Classic look unchanged (its sidebar keeps "Start here" → `/start-here`). Landing page `/` unchanged. Dashboard unchanged.
- UI: house components (TabBar, CustomizableButton, Select/Popover pattern, Chip), theme tokens only (no hex in screens), part colours from `shared/design-tokens` `part.*` for the dot only, pixel-string spacing, sentence case, 34px controls, every new string in de/fr/es.
- Thin controller; logic in `Servers/services/homeQueue/`. New route documented in swagger (`npm run generate:swagger`, `npm run generate:endpoints`).
- Never `npx jest <pattern>` without `--testPathIgnorePatterns=/tests/integration/` after the pattern. Never write into `~/verifywise` (main checkout) or touch running servers.

## Review Focus
1. **Upstream failure looks like zero** — one source's SQL throws, or the gateway is down/slow: the other sources still return, the failed one is `unavailable`, the prompts count is `null`. Pinned in Task 1 (service test) and Task 4 (counts test).
2. **User in two organizations** (`organization_members`): items and counts come only from the token's organization. Pinned in Task 4 (tenant-isolation integration test).
3. **Intake second review** on an already-approved submission appears for the second reviewer and never for the first approver. Pinned in Task 2.
4. **Soft-deleted and null fields** — deleted tasks/risks/vendors/policies never appear; `mitigation_status` NULL counts as Not Started; a null due date sorts last and is never overdue. Pinned in Tasks 1 and 3.
5. **Brand-new user / empty org** — every source ok with 0 items → empty state with a link to Get started; no errors. Pinned in Task 5.

---

### Task 1: Endpoint, contract, service runner, approvals + tasks sources

**Files:**
- Create: `Servers/domain.layer/interfaces/i.homeQueue.ts`
- Create: `Servers/services/homeQueue/index.ts` (runner), `Servers/services/homeQueue/sort.ts`, `Servers/services/homeQueue/sources/approvals.source.ts`, `Servers/services/homeQueue/sources/tasks.source.ts`
- Create: `Servers/controllers/homeQueue.ctrl.ts`, `Servers/routes/homeQueue.route.ts`
- Modify: `Servers/routes/legacy/workflows.routes.ts` (mount `/home` beside `deadlineRoutes`), swagger source for the new path
- Test: `Servers/services/homeQueue/__tests__/homeQueue.service.test.ts`, `Servers/services/homeQueue/__tests__/sort.test.ts`, `Servers/services/homeQueue/__tests__/approvals.source.test.ts`, `Servers/services/homeQueue/__tests__/tasks.source.test.ts`, `Servers/controllers/__tests__/homeQueue.ctrl.test.ts`

**Interfaces:**
- Produces (in `i.homeQueue.ts`):
  - `type HomeQueueSourceId = "approvals" | "tasks" | "intake" | "aiApprovals" | "risks" | "policyReviews" | "vendorReviews" | "incidents" | "mrmFindings"`
  - `type HomeQueuePart = "automate" | "record" | "track" | "enforce"`
  - `interface HomeQueueItem { id: string; source: HomeQueueSourceId; part: HomeQueuePart; entityType: string; entityId: number; name: string; url: string; dueDate: string | null; waitingSince: string | null; overdue: boolean; meta: Record<string, string | number | null> }` (`id` = `${source}:${entityId}` plus a suffix when one entity can appear twice; dates ISO `YYYY-MM-DD` or ISO timestamp)
  - `interface HomeQueueSourceResult { status: "ok" | "unavailable"; count: number }`
  - `type HomeQueueCountId = "intakeWaiting" | "agentsToReview" | "aiOnRecord" | "untreatedRisks" | "vendorReviewsDue" | "policyReviewsDue" | "aiApprovalsWaiting" | "promptsBlockedMasked24h"`
  - `interface HomeQueueResponse { items: HomeQueueItem[]; sources: Partial<Record<HomeQueueSourceId, HomeQueueSourceResult>>; counts: Partial<Record<HomeQueueCountId, number | null>> }`
  - `interface HomeQueueContext { organizationId: number; userId: number; can: (permissionKey: string) => boolean; today: string /* YYYY-MM-DD UTC */ }`
  - `interface HomeQueueSource { id: HomeQueueSourceId; part: HomeQueuePart; isVisible(ctx: HomeQueueContext): boolean; load(ctx: HomeQueueContext): Promise<HomeQueueItem[]> }`
- Produces: `getHomeQueue(ctx: HomeQueueContext, sources?: HomeQueueSource[], counts?: CountsLoader): Promise<HomeQueueResponse>` in `services/homeQueue/index.ts` (sources/counts injectable for tests; defaults = the registered list; Task 4 supplies the real counts loader, until then counts `{}`), `sortQueueItems(items: HomeQueueItem[]): HomeQueueItem[]` in `sort.ts`, `type CountsLoader = (ctx: HomeQueueContext) => Promise<HomeQueueResponse["counts"]>`.

- [ ] **Step 1: Write failing tests**
  - `sort.test.ts` › "puts overdue first, then due soonest, nulls last, then oldest waiting": given items (A not overdue due 2026-11-20; B overdue due 2026-11-01; C no due date waiting since 2026-11-02; D no due date waiting since 2026-11-01; E not overdue due 2026-11-16) expect order `B, E, A, D, C`.
  - `homeQueue.service.test.ts`:
    - "a throwing source is unavailable and the others still return": sources s1 → `[item]`, s2 → throws; expect `sources.s1 = {status:"ok",count:1}`, `sources.s2 = {status:"unavailable",count:0}`, `items.length === 1`.
    - "an invisible source is omitted": `isVisible` false → key absent from `sources`, `load` never called.
    - "items are merged and sorted with sortQueueItems".
  - `approvals.source.test.ts` (mock the sequelize query): "returns pending steps where I am the approver of the current step only" — asserts the SQL is called with `organizationId` and `userId` replacements and maps a row to `{ source:"approvals", part:"enforce", entityType:"approval_request", url:"/approval-workflows?request=<id>" (use the URL the Approval requests modal/page actually opens — find it), waitingSince: <created_at>, overdue:false, meta:{ stepNumber, stepCount } }`.
  - `tasks.source.test.ts`: "assignee = me, status Open or In Progress, not deleted; overdue from due_date": row due yesterday → `overdue:true`; due in 3 days → `overdue:false`, `dueDate` set; `url` `/tasks?taskId=<id>` (use the real deep-link the Tasks page supports — find it; if none, `/tasks`).
  - `homeQueue.ctrl.test.ts`: "GET returns 200 with the service result for the token's org and user"; "500 path logs and returns the standard error shape".
- [ ] **Step 2:** Run `cd Servers && npx jest services/homeQueue controllers/__tests__/homeQueue --testPathIgnorePatterns=/tests/integration/ --maxWorkers=2` → FAIL (modules missing).
- [ ] **Step 3: Implement** the interfaces file, `sortQueueItems`, `getHomeQueue` (`Promise.allSettled` over visible sources; log failures with the house logger; merge; sort), the two sources (approvals: reuse/extend `getPendingApprovalsQuery` `Servers/utils/approvalRequest.utils.ts:425` — do not use the top-bar badge sum; tasks: assignee filter as in `task.utils.ts:283`, statuses from `task-status.enum.ts`, overdue derived from `due_date < today`), controller (builds `HomeQueueContext` from the JWT: `req.organizationId`, `req.userId`, `can` = the server-side permission check the existing permission middleware uses for keys, `today` = UTC date), route `GET /queue` with `authenticateJWT`, mounted at `/home` next to `deadlineRoutes`. Swagger entry for `GET /api/v1/home/queue` with the response schema.
- [ ] **Step 4:** Re-run the Step 2 command → PASS. `npm run build` clean.
- [ ] **Step 5: Commit** `feat(home): queue endpoint with approvals and tasks sources`.

### Task 2: Intake and Advisor AI approvals sources (permission-gated)

**Files:**
- Create: `Servers/services/homeQueue/sources/intake.source.ts`, `Servers/services/homeQueue/sources/aiApprovals.source.ts`
- Modify: `Servers/services/homeQueue/index.ts` (register both)
- Test: `Servers/services/homeQueue/__tests__/intake.source.test.ts`, `Servers/services/homeQueue/__tests__/aiApprovals.source.test.ts`

**Interfaces:**
- Consumes: `HomeQueueSource`, `HomeQueueContext`, `HomeQueueItem` (Task 1).
- Produces: `intakeSource: HomeQueueSource` (id `"intake"`, part `"record"`, `isVisible = ctx.can("intakeForm.edit")`), `aiApprovalsSource: HomeQueueSource` (id `"aiApprovals"`, part `"enforce"`, `isVisible = ctx.can("aiApproval.admin")`).

- [ ] **Step 1: Write failing tests** (intake: prefer a pure function `isIntakeReviewFor(userId, submission, routing): "review" | "second-review" | null` over the row shape, tested directly; then a thin SQL loader):
  - "pending, routing off, I hold intakeForm.edit → review".
  - "pending, routing on, my lane → review"; "pending, routing on, another lane → null even if I am Admin" (spec Call).
  - "pending, routing on, lane null → review".
  - "approved with second review open, I am in secondReviewerIds → second-review"; "same, but I was the first approver → null"; "second review missed → second-review".
  - "rejected or superseded → null".
  - Item mapping: `entityType:"intake_submission"`, `url` = the page where that submission is decided (find it: the Intake / Use cases pending submissions view), `meta:{ kind: "review" | "second-review", formName, lane }`, `waitingSince` = submitted/opened date.
  - aiApprovals: "pending items for my org only map to entityType ai_approval with url to the Advisor approvals page"; "isVisible false without aiApproval.admin". Confirm the pending status value from `Servers/routes/aiApproval.route.ts` and its utils.
- [ ] **Step 2:** Run `cd Servers && npx jest services/homeQueue --testPathIgnorePatterns=/tests/integration/ --maxWorkers=2` → new tests FAIL.
- [ ] **Step 3: Implement** both sources, mirroring `Servers/services/intakeRouting/oversight.ts:368-372` for the pending-or-second-review condition and `laneReviewerIdsFor` / routing settings from `Servers/services/intakeRouting/routingRules.ts`; register them.
- [ ] **Step 4:** Re-run → PASS; `npm run build` clean.
- [ ] **Step 5: Commit** `feat(home): intake and AI approval sources`.

### Task 3: Ownership sources — risks, policy reviews, vendor reviews, incidents, MRM findings

**Files:**
- Create: `Servers/services/homeQueue/sources/{risks,policyReviews,vendorReviews,incidents,mrmFindings}.source.ts`
- Modify: `Servers/services/homeQueue/index.ts` (register)
- Test: `Servers/services/homeQueue/__tests__/ownershipSources.test.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces: `risksSource` ("risks","track"), `policyReviewsSource` ("policyReviews","enforce"), `vendorReviewsSource` ("vendorReviews","track"), `incidentsSource` ("incidents","automate"), `mrmFindingsSource` ("mrmFindings","record"); all `isVisible = () => true`. Each exports its WHERE-clause builder or row predicate so tests can pin the rule.

- [ ] **Step 1: Write failing tests**, one `describe` per source, exact spec rules:
  - risks: owner = me, not deleted, `mitigation_status` Not Started / Requires review / NULL → item; In Progress with `deadline` yesterday → item `overdue:true`; Completed with past deadline → none; another owner → none. `meta:{ mitigationStatus, riskLevel }`.
  - policyReviews: I'm an assigned reviewer (join table `policy_manager__assigned_reviewer_ids`) OR `policy_owner_id` = me; `next_review_date` today+14 → item; today+15 → none; yesterday → item `overdue:true`; deleted policy → none.
  - vendorReviews: recipient = `reviewer`, or `assignee` when reviewer is null (assignee with a reviewer set → none); same status condition as the `vendor_review_due` sweep (`Servers/services/automations/automationWorker.ts:~187-197` — read it and copy its condition); `review_date` window today+14 incl. overdue.
  - incidents: `assignee_id` = me and status ≠ Closed → item (`meta:{ status, severity }`); Closed → none.
  - mrmFindings: `owner_id` = me and stage not in resolved/closed → item (`meta:{ stage, severity }`, `dueDate` = `due_date`, overdue from it).
  - Every source's SQL receives `organizationId` (assert the replacement).
- [ ] **Step 2:** Run the Task 2 command → FAIL.
- [ ] **Step 3: Implement** the five sources with org- and user-scoped SQL (no org-wide fetch then filter), `url` = each record's real detail route (find each). Register them.
- [ ] **Step 4:** Re-run → PASS; `npm run build` clean.
- [ ] **Step 5: Commit** `feat(home): risk, review, incident and MRM sources`.

### Task 4: Counts and tenant isolation

**Files:**
- Create: `Servers/services/homeQueue/counts.ts`
- Modify: `Servers/services/homeQueue/index.ts` (default counts loader)
- Test: `Servers/services/homeQueue/__tests__/counts.test.ts`, `Servers/tests/integration/tenant-isolation/home-queue.isolation.test.ts` (follow the pattern of the neighbouring `*.isolation.test.ts` files and their helpers)

**Interfaces:**
- Consumes: Task 1–3 sources and types.
- Produces: `loadHomeCounts: CountsLoader`.

- [ ] **Step 1: Write failing tests**
  - counts: each id computed from the rules in the spec's Counts strip; `intakeWaiting` only when `can("intakeForm.edit")`, `aiApprovalsWaiting` only when `can("aiApproval.admin")` (absent otherwise); `agentsToReview` = `/agent-discovery` stats `unreviewed` for the org (reuse `agentDiscovery.utils.ts:560`); `aiOnRecord` = use cases + models + AI apps + agents for the org; `promptsBlockedMasked24h`: mock `aiGatewayRequest` → `summary.blocked + summary.masked`, called with `period=24h`; gateway rejects or exceeds the timeout → `null`, other counts unaffected.
  - isolation (integration): seed two orgs and a user who is a member of both; items/counts for org A contain nothing from org B for every source with seed data (at least tasks, risks, policies, vendors, incidents, approvals).
- [ ] **Step 2:** Run unit tests → FAIL. (Integration: `npm run test:integration -- home-queue` with a scratch `DB_NAME` per project memory `local-integration-tests-scratch-db`; never against the dev DB.)
- [ ] **Step 3: Implement** `loadHomeCounts` (each count independent, `Promise.allSettled`, failure → `null`), make it the default loader.
- [ ] **Step 4:** Re-run unit + isolation → PASS; `npm run build`, `npm run format-check`, `npm run test` (unit) clean.
- [ ] **Step 5: Commit** `feat(home): counts and tenant isolation coverage`.

### Task 5: Frontend data layer and Today tab

**Files:**
- Create: `Clients/src/domain/types/homeQueue.types.ts` (mirror of Task 1 types), `Clients/src/application/repository/homeQueue.repository.ts`, `Clients/src/application/hooks/useHomeQueue.ts`
- Create: `Clients/src/presentation/pages/HomeQueue/TodayTab.tsx`, `QueueItemRow.tsx`, `CountsStrip.tsx`, `queueItemText.ts`
- Modify: i18n dictionaries (de/fr/es) for every new string
- Test: `Clients/src/application/hooks/__tests__/useHomeQueue.test.ts`, `Clients/src/presentation/pages/HomeQueue/__tests__/TodayTab.test.tsx`, `__tests__/queueItemText.test.ts`

**Interfaces:**
- Consumes: `GET /api/v1/home/queue` → `HomeQueueResponse`.
- Produces: `getHomeQueue(): Promise<HomeQueueResponse>`; `useHomeQueue()` (React Query key `["home-queue"]`, `staleTime: 60_000`, `refetchOnWindowFocus: true`); `queueItemText(item, t): { title: string; context: string; action: string }`; `<TodayTab />` (no props; reads the hook and the user's first name).

- [ ] **Step 1: Write failing tests**
  - `queueItemText`: one case per source id producing the sentence-case title/context/action from `meta` (e.g. intake `kind:"second-review"` → title starts "Second review:").
  - `TodayTab`:
    - renders items in server order, each with a part dot (token colour for record/track/enforce, neutral for automate), title, context, an "Overdue" chip only when `overdue`, and a link to `item.url`.
    - the filter (house dropdown) narrows to one source.
    - a source with `status:"unavailable"` shows its "couldn't be loaded" line; a count `null` shows "—"; a missing count is not rendered.
    - empty response (all sources ok, 0 items) → "Nothing needs you right now." with a link to `/home?tab=get-started` (Review Focus 5).
    - loading and request-error states use the house loading/error patterns.
- [ ] **Step 2:** `cd Clients && npx vitest run src/presentation/pages/HomeQueue src/application/hooks/__tests__/useHomeQueue.test.ts --maxWorkers=2` → FAIL.
- [ ] **Step 3: Implement** with house components (see Global Constraints); layout per the spec sketch and the mockup (https://claude.ai/artifact/6wF2kvhYxSnTXLwheEWmJw: queue card, then a 3-column counts grid that stacks on narrow widths).
- [ ] **Step 4:** Re-run → PASS; `npm run typecheck`, `npm run i18n:audit:strict`, `npm run format-check` clean.
- [ ] **Step 5: Commit** `feat(home): today tab`.

### Task 6: Home page, Get started tab, routing and navigation

**Files:**
- Create: `Clients/src/presentation/pages/HomeQueue/index.tsx` (`HomePage`: title + TabBar `today` | `get-started`, tab in `?tab=`)
- Create: `Clients/src/presentation/pages/StartHere/StartHereContent.tsx` (body extracted from `StartHere/index.tsx`; the page renders it unchanged)
- Modify: `Clients/src/application/config/routes.tsx` (`/home` route; `/start-here` → `<Navigate to="/home?tab=get-started" replace />` only when `!isClassicUi()`, else today's `StartHere`), `Clients/src/presentation/components/UnifiedSidebar/navConfig.ts:20` (Home path `/home`, `matchPrefixes` includes `/start-here`) + its tests and inventory fixture, `Clients/src/App.tsx:144-160` (onboarding modal triggers on `/home` too; `handleOnboardingDone` navigates to `/home?tab=get-started` in the new look, `/start-here` in classic), `guideRouteMap.ts` (`/home`)
- Test: `Clients/src/presentation/pages/HomeQueue/__tests__/HomePage.test.tsx`, updated `UnifiedSidebar/__tests__/navConfig.test.ts`, `StartHere/__tests__/*` still green, routing test for `/start-here` in both looks (classic via `vi.resetModules()` + localStorage + dynamic import, pattern in `themes/__tests__/chartThemeNamed.test.ts`)

**Interfaces:**
- Consumes: `<TodayTab />` (Task 5), `StartHereContent`.
- Produces: route `/home`.

- [ ] **Step 1: Write failing tests**: `/home` renders Today by default and Get started at `?tab=get-started` (Start here content present: onboarding progress card heading); switching tabs updates the URL; new look `/start-here` → `/home?tab=get-started`; classic `/start-here` renders StartHere and its sidebar still says "Start here"; unified sidebar Home is active on `/home` and on `/start-here`.
- [ ] **Step 2:** Run the affected vitest dirs → FAIL.
- [ ] **Step 3: Implement.** No behaviour change inside Start here (progress cache, dismiss, confetti, videos, LLM-key notice).
- [ ] **Step 4:** Re-run → PASS; full Clients gates: `npm run typecheck`, `npm run i18n:audit:strict`, `npm run format-check`, `npx vitest run --maxWorkers=2`.
- [ ] **Step 5: Browser check** on a separate Vite (port 5177, local uncommitted proxy edit to the dev backend copied from `~/verifywise/local-tools/phase1-restyle/vite.config.preview.ts`; never commit it) against a backend built from this branch: Home lists real items for the dev account, Get started works, `/start-here` redirects in the new look and not in classic. Screenshots to the plan workspace.
- [ ] **Step 6: Commit** `feat(home): home page with today and get started tabs`.

### Task 7: Docs, guide, full gates

- [ ] Add `shared/user-guide-content/content/getting-started/home.ts` (what Home shows, where each item comes from, what is not shown yet) and register it like its siblings; mirror to `~/website/verifywise/content/user-guide/content/getting-started/` (diff first, never commit there). Add `docs/technical/domains/home-queue.md` (sources, rules, adding a source) and link it from the root `CLAUDE.md` Detailed References table (update its "Last Updated"); `Clients/CLAUDE.md`: a new "needs action" source belongs in `Servers/services/homeQueue/sources/`.
- [ ] Full gates: Clients (typecheck, i18n strict, format-check, full vitest), Servers (build, format-check, unit tests), tenant isolation test from Task 4, `generate:swagger` + `generate:endpoints` committed, Semgrep 1.178.0 with CI rulesets and `--baseline-commit origin/develop` (venv bin first on PATH; print `semgrep --version`).
- [ ] Commit `docs(home): document the Home queue`.
