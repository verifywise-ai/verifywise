# Handover 2026-11-26: Saudi National AI Index (NAII), framework 30

## Status
Safe to stop. Next action: start the two UI tweaks the user asked for (drawer header spacing, search box in the AI Frameworks modal) on a NEW branch off `origin/develop`, then the report-builder fix on another new branch.

## Verified state (checked 2026-11-26 ~21:50 local)

| Item | State |
|------|-------|
| PR #5563 `feature/saudi-naii-framework` | OPEN, head `2c7038c619`, mergeStateStatus UNSTABLE because CI was running: 10 pass, 13 pending, 3 skipping, 0 fail at check time |
| Unpushed commits | 0 |
| Worktree `~/verifywise-naii` | clean, own `npm ci` in Servers and Clients, `build:tokens` done |
| Main checkout `~/verifywise` | on `develop`; pre-existing `.claude/settings.json` (M) and `.claude/scheduled_tasks.lock` (D), leave them. Untracked additions from this session: `docs/research/saudi-naii-research-2026-11-26.md`, this file, `.playwright-mcp/naii-*.png` + `naii-kpi-report.md` (screenshots/test file) |
| Website `~/website/verifywise/content/user-guide/content/{compliance/adding-frameworks.ts,compliance/assessments.ts,getting-started/welcome.ts}` | mirrored from the PR branch; uncommitted, not deployed (never commit website) |
| Scratch DBs | `verifywise_it_naii` (integration), `verifywise_e2e_naii` (browser check: org 1, user `verifywise@email.com` / `Verifywise#1`, org project 1, NAII added then removed, one note row left). Drop both when #5563 merges. Dev DB `verifywise` untouched (no framework >= 29 rows) |
| Processes | none. Scratch backend :3001 and Vite :5174 were stopped by me (exit 143 = my SIGTERM) |
| Subagents | none of mine. `/code-review` agent finished |

## What is done
- `1b31af5a59` feat(frameworks): NAII as framework 30: structure file `Servers/structures/Saudi-NAII/saudi-naii.structure.ts` (7 sub-pillars, 23 domains), registry, maps, file source, notes enum `SAUDI_NAII_DOMAIN`, badge `Clients/public/assets/badges/saudi_naii.svg`, migration `20261126211629-add-saudi-naii-framework.js`, isolation test `saudi-naii.isolation.test.ts`, structure test `saudiNaii.structure.test.ts`, text revision, docs counts (25 bundled, ids 5-28 and 30, 29 total), user guide NAII section.
- `2c7038c619` review fixes: migration `down()` no-op (fresh-install rollback would cascade-delete orgs' work); stale counts in CLAUDE.md files and comments.
- Gates (local, before push): Servers build OK, format-check clean, unit 227 passed (structures + mcp) and 163 (frameworkBuild, risk archive, mcp); Clients typecheck OK, `i18n:audit:strict` 0 gaps, format-check clean, build OK; integration (scratch DB) 2 suites / 9 tests passed; migration on pre-NAII DB seeds 7/23 and re-run skips; tenant audit `"status": "ok"`; Semgrep 1.178.0 exit 0.
- Browser check (scratch stack): NAII appears in "Create new framework" regulations list and in AI Frameworks dialog with badge; add -> POST 200, dashboard 23 Not started, sub-pillar cards "1. Directions: Strategy"; list "Domains: 0 of 23 completed"; drawer Details/Evidence/Cross mappings/Notes; status save 200; evidence `.md` upload stored as `saudi_naii/domain/22`, source "Saudi NAII domains"; note 201 with `SAUDI_NAII_DOMAIN`; remove -> DELETE 200, impl rows 0, file links 0, pf rows 0, struct 23. Guide section renders.
- Research note: `docs/research/saudi-naii-research-2026-11-26.md` (untracked).

## What is next
1. **UI tweaks (user request, new branch e.g. `fix/framework-drawer-and-modal-polish` off `origin/develop`, own worktree + `npm ci`):**
   a. `Clients/src/presentation/components/Drawer/GenericFrameworkDrawer/index.tsx`: the header divider under the title touches the tab bar (Details/Evidence/...). Add spacing between header line and tabs (token/pixel string, e.g. `mt: "16px"` on the tab container). Check other drawers sharing the header style.
   b. AI Frameworks modal (Frameworks -> Manage frameworks -> Add/remove frameworks; also used from a use case's Frameworks/regulations tab): add a `SearchBox` (house component) filtering cards by name/description. Find the modal: `grep -rn "AI Frameworks" Clients/src/presentation`. New strings need de/fr/es (`i18n:audit:strict`).
   c. Verify in the browser (see restart recipe below), screenshot, gates, /code-review, push. Ask before `gh pr create` unless the user already said "open the PR" for it.
2. **Report-builder fix (user wants a SEPARATE PR):** `Clients/src/presentation/components/Reporting/GenerateReport/constants.ts:97` and `:119` use `frameworkId >= FIRST_BUNDLED_FRAMEWORK_ID`, so EU AI Act (organization) (id 29) is offered "Framework requirements", which the backend skips (`isBundledFrameworkId(29) === false`, `Servers/services/reporting/collectors/frameworkRequirements.ts:32`). Exclude `FRAMEWORK_IDS.EU_AI_ACT_ORGANIZATION` (or use a bundled-id list). Add/adjust a vitest. Branch e.g. `fix/report-builder-bundled-ids` off `origin/develop`.
3. **#5563 follow-through:** watch CI to green; when merged, remove worktree `~/verifywise-naii` (check no processes), drop `verifywise_it_naii` and `verifywise_e2e_naii`. At next release: What's new item for NAII (features only; title needs de/fr/es in `Clients/src/i18n/modules/common.ts`).

### Restart the scratch browser stack
Env file (scratchpad may be gone, recreate): export DB_HOST/PORT/USER/PASSWORD from `~/verifywise/Servers/.env`, `DB_NAME=verifywise_e2e_naii`, `NODE_ENV=development`, `PORT=3001`, `SUPERADMIN_EMAIL=admin@verifywise-test.com`, `SUPERADMIN_PASSWORD='TestAdmin!Str0ng'`, JWT/REFRESH/ENCRYPTION_KEY test values from `.github/workflows/backend-checks.yml`, `MULTI_TENANCY_ENABLED=false`, `FRONTEND_URL`/`ALLOWED_ORIGINS=http://localhost:5174`, `VITE_APP_API_BASE_URL=http://localhost:3001`; guard `if [ "$DB_NAME" = "verifywise" ]; then return 1; fi`. Then backend `node dist/index.js` in a built Servers, frontend `npx vite --port 5174 --strictPort` in Clients (own node_modules, never symlinked). For a branch off develop without NAII, the backend from `~/verifywise-naii` still works with its frontend.

## Decisions already made (do not relitigate)
- NAII = SDAIA-P123 v1 (May 2025); NOT the Saudi PDPL (framework 18).
- Organization-wide; name "Saudi National AI Index (NAII)"; id 30 (29 = EU AI Act (organization), not in the registry).
- Two levels: 7 sub-pillars titled "<Pillar>: <Sub-pillar>", 23 domains, strict 1:1 (verified in English and Arabic editions).
- Maturity levels explained only (description + guide), not calculated: SDAIA does not publish weights.
- No 8th "assessment cycle" group.
- Questions/evidence are VerifyWise guidance, labelled so; "Employee productivity" keeps SDAIA's description verbatim (it describes beneficiary personalization) plus staff-productivity guidance questions.
- The two UI tweaks and the report-builder fix go in their own branches/PRs, not #5563 (report-builder separation was explicit from the user).

## Traps and hard-won facts
- `gh pr create` needs explicit user approval in the same conversation; the user gave it for #5563 only.
- The generic drawer never shows level-2 `description` (all 25 bundled frameworks): NAII's SDAIA descriptions are stored but invisible in the UI; targets are repeated in questions. Flagged to user, not fixed.
- Evidence upload: the file picker accepts `.txt` but the server rejects it with 415 on Save and the drawer showed no visible error in my screenshot. Pre-existing, all frameworks. Allowed: PDF, DOC(X), XLS(X), CSV, MD, images, videos.
- Playwright MCP can only write inside `~/verifywise` (use `.playwright-mcp/`), not the scratchpad.
- zsh: `--include=*.ts` needs quotes; `PIPESTATUS` is empty (use `pipestatus` or check output).
- Fresh worktree: `npm run build:tokens` before Servers build; `npm run framework-text:record` after changing structure text; `generate:endpoints` after swagger edits.
- Migrations: `20260805*` registry loop creates new frameworks on fresh DBs before your migration runs, so guard with an existence check and keep `down()` a no-op. Framework 29's migration inserts an explicit id with `ON CONFLICT`, so ordering is safe.
- Firecrawl scrape with `parsers: ["pdf"]` worked for the SDAIA PDFs; direct curl was reset / blocked by the auto-mode classifier.
- Semgrep: create a venv with `semgrep==1.178.0` (strip quotes from the workflow's `SEMGREP_VERSION`), put its bin first on PATH, commit first (baseline needs a clean tree).

## Open items
- #5563 CI: 13 checks pending at handover. Not blocking for stopping; must be green before merge.
- UI tweaks (drawer spacing, modal search): not started. User request.
- Report-builder id-29 bug: not started. User request, separate PR.
- Generic drawer does not render descriptions: reported, no decision. Not blocking.
- Evidence `.txt` rejected only on Save without visible error: reported, no decision. Not blocking.
- Guide panel React warnings (border shorthand vs borderLeft*): pre-existing, not blocking.
