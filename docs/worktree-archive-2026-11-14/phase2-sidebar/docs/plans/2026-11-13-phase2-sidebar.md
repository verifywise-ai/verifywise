# Phase 2 sidebar — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax. ONE agent at a time (16 GB machine); vitest with `--maxWorkers=2`, always `vitest run`.

**Goal:** In the phase 1 look, replace the app switcher + per-module sidebars with one sidebar grouped Automate (no heading) / Record / Track / Enforce / Workspace, using the UI Proposal's names and part colours, while every entry, count, gate and function reachable today stays reachable. Classic look keeps today's switcher and sidebars unchanged.

**Architecture:** A single nav config (`presentation/components/UnifiedSidebar/navConfig.ts`) describes groups → items → optional sub-items, each sub-item pointing at today's routes. `UnifiedSidebar` renders it inside the existing `SidebarShell` styling primitives and `SidebarFooter`. `ContextSidebar` and the Dashboard layout render `UnifiedSidebar` and hide `AppSwitcher` when `!isClassicUi()`. Counts come from the existing module sidebar contexts and the main sidebar's task count. No page is merged or moved; no route changes.

**Spec:** UI Proposal artifact `Wc5fkAqRW7L1q423kBsBzY` (sidebar model: `renderNav`/`navItem`, part colours), phase 1 style guide "Waits for phase 2" (part colours, sidebar groups and order, names). Inventory of today's navigation: `.superpowers/sdd/phase2-nav-inventory.md` (git-ignored; copy path into every brief).

**Branch:** `feature/phase2-sidebar`, created from `feature/phase1-restyle`, worktree `~/verifywise-phase2-sidebar` with its own `npm ci` in `Clients` (never symlink node_modules). The branch is based on `feature/phase1-restyle`. Its PR targets `develop` once #5353 merges (rebase then); until then it stays a pushed branch.

## Global constraints
- Classic look (`vw-ui-style=classic`) renders today's AppSwitcher, ContextSidebar and module sidebars unchanged.
- **Nothing lost (user decision):** every entry in the inventory §1–§3 (main sidebar 17, footer Management, all module sidebar items incl. counts, recents, Evals project selector, Arena gating, Trust Index Admin-only Settings, Super Admin) is reachable from the unified sidebar or stays where it is today (footer, top bar, right rail, command palette unchanged). A test enumerates the inventory and asserts each path is present in the nav config or in a documented "kept elsewhere" list.
- Part colours (proposal CSS): Record `#208daa` (heading `#196f86`), Track `#e09b26` (heading `#85590f`), Enforce `#1d8a4c` (heading `#187340`), Workspace grey heading `#495a56`. Colour is wayfinding only: group heading text and the item icon colour; never a status, bar or severity. Values go in `shared/design-tokens` `part.*` (already present; verify values match, fix if not).
- Selected item: green.100 background, text 500, brand icon (style guide §11). Hover green.50. Icons 16px, VWIcon set.
- Labels: proposal names in sentence case, product names kept: Home, Dashboard, Workflows, Incidents, Tasks; Record: Inventory, AI Detection, Evidence & reports, Intake; Track: AI risks, Vendors, Frameworks; Enforce: Policy, LLM Evals, AI Gateway, Agent controls; Workspace: Settings. All new strings in de/fr/es.
- Expandable items (proposal: modules with more than a few pages open inside the sidebar): sub-items shown when the item is open; the item opens automatically when the current route is one of its sub-routes; one open at a time; chevron; `aria-expanded`.
- Collapsed sidebar: icons only, part-coloured; clicking an expandable item navigates to its first sub-item.
- Pixel-string spacing, tokens only (no hex in screens), house components, 34px rows not required (sidebar items keep today's height).

## Item map (binding)
| Group | Item | Path / sub-items (today's routes and labels) | Gates / counts |
|---|---|---|---|
| — | Home | /start-here | |
| — | Dashboard | / | |
| — | Workflows | Automations /automations · Approval workflows /approval-workflows | approval workflows: `approvalWorkflow.admin` |
| — | Incidents | /ai-incident-managements | |
| — | Tasks | /tasks | open-task count |
| Record | Inventory | Use cases /overview (+/project-view*) · Models /model-inventory · AI apps /ai-apps · Agents /agent-discovery · Datasets /datasets · AI Trust Index: Browse /ai-trust-index/browse, Tracked /ai-trust-index/tracked (count), Trust Index settings /ai-trust-index/settings (Admin) | |
| Record | AI Detection | Shadow AI: Insights, User activity, AI tools (count), Rules & alerts (count), Shadow AI settings · Code: Scan, Repositories (count), Scan results (count; /ai-detection/scans/*), Scan settings · Recent scans and Recent tools lists when non-empty | |
| Record | Evidence & reports | Evidence /file-manager · Reporting /reporting · AI trust center /ai-trust-center | |
| Record | Intake | /intake-forms | Admin (today's gate) |
| Track | AI risks | /risk-management | |
| Track | Vendors | /vendors | |
| Track | Frameworks | /framework | |
| Enforce | Policy | Policy manager /policies · Training registry /training | |
| Enforce | LLM Evals | Project selector (today's EvalsSidebar selector) then Overview … Settings (10 items, hash nav, counts, disabled without project, Arena gate) · Recent experiments · Recent projects | as today |
| Enforce | AI Gateway | Dashboard, Endpoints (count), Playground, Guardrails, Models, Logs, Settings | Prompts stays flag-hidden |
| Enforce | Agent controls | Runs, Activity, Approvals, Guardrails, Agent keys, MCP servers, MCP tools | |
| Workspace (footer) | Settings | Settings /settings · Event tracker /event-tracker · Extensions /extensions (disabled + tooltip unless `extension.admin`) · Super admin /super-admin (super admins only) | |
Kept where they are (not duplicated into the sidebar): SidebarFooter demo-data button, ReadyToSubscribe, user menu; top-bar buttons (search, bell, approval requests, approval workflows, intake, extensions, automations); right rail; command palette. Orphans `/ai-audit`, `/ai-observability`, `/organization`, `/governance*` stay as today (not in today's nav either).

## Review focus
1. Module detection: on `/evals/*`, `/ai-gateway/*` (incl. `/mcp/*` → Agent controls, not AI Gateway), `/shadow-ai/*`, `/ai-detection/*`, `/ai-trust-index/*` the right item is open and the right sub-item active; global pages (/settings, /event-tracker) highlight Settings.
2. Counts: every count today's module sidebars show still shows (contexts mounted in Dashboard).
3. Evals project selector and disabled-without-project behaviour unchanged.
4. Super admin (own layout) and a pure super admin (no org) still reach `/super-admin`; tenant users never see Super admin.
5. Classic: switcher + module sidebars render exactly as before (snapshot of ContextSidebar per module in classic).

---

### Task 1: Worktree, tokens and nav config
**Files:** create worktree/branch; verify `part.*` in `shared/design-tokens/palette.ts` against the proposal values; create `Clients/src/presentation/components/UnifiedSidebar/navConfig.ts` (+ `types.ts`) and `__tests__/navConfig.test.ts`.
**Produces:** `NAV_GROUPS: NavGroup[]` with `NavGroup { id: "automate"|"record"|"track"|"enforce"|"workspace"; heading?: string; items: NavItem[] }`, `NavItem { id; label; icon: VWIconName; path?; children?: NavSubItem[]; gate?: NavGate; countKey?: NavCountKey; matchPrefixes?: string[] }`, `NavSubItem { id; label; path; gate?; countKey?; matchPrefixes?; section?: string }`; `KEPT_ELSEWHERE: string[]`; `resolveActive(pathname, hash): { itemId; subId? }`.
- [ ] Test: every path in the inventory §1–§3 (encode them as a fixture array in the test) is in `NAV_GROUPS` or `KEPT_ELSEWHERE`; `resolveActive` cases from Review focus 1; labels match the Item map.
- [ ] Implement; part tokens fixed if they differ. Commit `feat(nav): unified sidebar config`.

### Task 2: UnifiedSidebar component
**Files:** `UnifiedSidebar/index.tsx` (+ test), reuse `SidebarShell` building blocks and `SidebarFooter`.
**Consumes:** Task 1 config. Counts: `useEvalsSidebarContext`, `useAIDetectionSidebarContext`, `useShadowAISidebarContext`, `useAIGatewaySidebarContext`, `useAITrustIndexSidebarContext` (exact names in `application/contexts/*Sidebar.context.tsx`) and the main sidebar's open-task fetch (move it to a small hook shared by both sidebars).
- [ ] Tests: group headings in part colours (token values), Automate has no heading; active item/sub-item per route; expandable opens on matching route, one open at a time, `aria-expanded`; gates hide/disable as specified; counts render; collapsed mode navigates to first sub-item; Evals project selector renders inside LLM Evals.
- [ ] Implement. Commit `feat(nav): unified sidebar`.

### Task 3: Layout swap
**Files:** `containers/Dashboard/index.tsx`, `components/ContextSidebar/index.tsx`, `components/AppSwitcher` (render nothing in phase 1), `application/hooks/useActiveModule.ts` only if needed for module→item mapping.
- [ ] Tests: phase 1 renders UnifiedSidebar and no AppSwitcher for each module route; classic renders AppSwitcher + the module sidebar (Review focus 5); super admin layout unchanged.
- [ ] Browser check on the preview (separate Vite on :5176 from the new worktree, backend :3002): every Item map row clickable, active states right, counts visible; both looks.
- [ ] Commit `feat(nav): one sidebar in the phase 1 look`.

### Task 4: Docs, guide, gates
- [ ] Update `docs/technical/guides/design-tokens.md` (part colours now used for wayfinding), `Clients/CLAUDE.md` (adding a page = add it to `navConfig.ts`), user guide navigation article(s) + website mirror (don't commit there), What's new later.
- [ ] Full gates: typecheck, i18n strict, format-check, full vitest, Semgrep; commit `docs(nav): ...`.
