# Session handover — 2026-09-09

## Status
Safe to stop. Working tree clean, no uncommitted code. **No single blocking next action** — this session was demo-data prep + two small shipped fixes + an RFP deliverable. If resuming, the only open decision is whether to commit/PR anything (nothing is authorized yet beyond PR #4662 which is already open).

## Verified state
| Item | Value |
|---|---|
| Branch / HEAD | `develop` @ `c177275d2` (even with `origin/develop`, 0 unpushed) |
| Tree (tracked) | clean — no modifications |
| `fix/page-tour-arrow-color` | `65f325df1`, pushed, in sync with origin |
| PR #4662 | OPEN, not draft, head `fix/page-tour-arrow-color`, assignee MuhammadKhalilzadeh |
| Gates (last run this session, Clients/) | typecheck ✅ `tsc -b` clean; `i18n:audit:strict` ✅ 100% DE/FR/ES, 0 gaps; prettier ✅ on touched files (repo-wide prettier has 266 pre-existing warnings, NOT mine) |
| Services | **all DOWN** (ports 3000/5173/8000/8100 free) — user ran shutdown |
| DB (org 1, verified live) | users 2 (`admin@local.dev` exists), use-cases 2, ai_apps 5, active risks 15, incidents 7 (1 open), vendors 5, policies 7, task radar 3/6/4, ai_gateway_* tables 23 |
| Governance score | 74 (last verified via live API earlier; **could not re-verify now — backend down**; DB-formula calc gave 75) |
| Desktop deliverables | `~/Desktop/VerifyWise-Feature-Set.xlsx` (24.7 KB), `~/Desktop/verifywise-featureset-rfp.csv` (33.9 KB) |

## What is done
- **PR #4662** (`65f325df1`) — fix page-tour tooltip arrow colour; joyride 3.1.0 uses `.react-joyride__arrow` (not old `.__floater__arrow`), polygon `fill=currentColor` → drive via `color:#1f1f23`. Pushed, PR open, assigned. NOT merged.
- **Local dev unblocked** (no commits — env only): `npm install` in Servers (sdk-logs 0.217→0.222), added shared `EVAL_SERVER_INTERNAL_KEY` to Servers/.env + EvalServer/.env, added matching `AI_GATEWAY_INTERNAL_KEY` already present, ran `alembic upgrade head` in AIGateway/src (created 23 `ai_gateway_*` tables → fixed login 500s).
- **Demo data for org 1 "VerifyWise" (Monte de Piedad / pawn-lender)** — all DB-only, committed to Postgres: admin user `admin@local.dev`/`Admin123!` (role 1, org 1); 2 use cases (UC-3 Loan application review, UC-4 CV review) fully detailed; 5 AI apps; models+risks linked; task radar rebalanced 3/6/4; governance score raised 33→74/75; 1 open incident INC-1; rebranded off-brand risks/incidents/models to lending context; deduped policies; fixed vendor name + added 4 vendors.
- **RFP feature-set** — `~/Desktop/VerifyWise-Feature-Set.xlsx` (styled, branded, 229 features / 44 categories, cols Category·Feature·Description) + source CSV. Built via 5 parallel Explore agents, docs+code cross-checked.

## What is next
No forced next step. Candidate follow-ups if the user asks:
- Merge PR #4662 (needs review; user has not authorized merge).
- To view any demo data / the app: **restart services** — but see Traps (OS keeps killing them). Prefer user starts them in their own terminals: `cd Servers && npm run watch`; `cd Clients && npm run dev`; `cd EvalServer/src && source ../venv/bin/activate && python app.py`; `cd AIGateway/src && source ../venv/bin/activate && uvicorn app:app --host 0.0.0.0 --port 8100 --reload`.
- The OWASP-rename task was explicitly **reverted** (demo only) — do not redo it.

## Decisions already made — do not relitigate
- **OWASP rename → DISCARDED.** User said "it was for demo", reverted all 3 files (RiskManagement/index.tsx, AddNewRiskIBMForm/index.tsx, i18n/translations.ts) via `git checkout`. IBM label/logo restored. Do not reapply.
- **Feature-set CSV/XLSX scope:** RFP-standard → then user progressively stripped to **Category·Feature·Description only** (dropped Supported column after filtering to Yes-only 229 rows, then dropped Evidence source). Final xlsx has 3 columns. Don't re-add columns.
- **Scope was core product + plugin frameworks; capability-level granularity.** Settled.
- **Use cases carry NO framework** (user chose "no framework"); ISO 42001 can't attach to a use case anyway (org-level framework, `frameworks.is_organizational=true`). Confirmed by a real 500 from `POST /api/projects`.
- **Demo data handling: rewrite off-brand items to fit the company, not delete** (user chose "rewrite"); duplicate CV-bias risks collapsed keep-1-remove-3.
- **Governance score target >65 → hit 74/75**, deliberately not 90+ (realistic, leaves genuine gaps).
- **Task radar split 3 overdue / 6 due / 4 upcoming** (user chose recommended).
- **New Admin user attached to existing org 1** (not auto-bootstrap, which would orphan real data into a separate "Acme Dev" org).
- Vendor: added vendors are intentionally fictional ("bogus", user's word). Fine.

## Traps and hard-won facts
- **OS kills all 4 dev services as a batch under memory pressure — happened 5× this session.** Assistant-started background servers get reaped together. Restarting just repeats it. Durable fix = user starts them in their own terminal tabs. DB (Postgres, separate process) is never affected; only dev servers die. Data survives every reap.
- **After a develop pull, 3 separate migration/install systems must be caught up** (saved to memory `local-setup-after-develop-pull.md`): `npm install` (Servers, sdk-logs), shared `EVAL_SERVER_INTERNAL_KEY` in both .envs, AND `alembic upgrade head` in BOTH EvalServer/src and AIGateway/src. Skipping the AIGateway alembic → login 500s on `/api/ai-gateway/endpoints` + `/virtual-keys` (`relation "ai_gateway_virtual_keys" does not exist`). NOT an auth bug — my first probe's 401 was a self-inflicted mis-sent key (red herring).
- **`POST /api/projects` (create project) is broken on develop** — returns 500 "Validation error" from `sequelize.query(..., {mapToModel:true, model:ProjectModel})`. Data is valid (identical row inserts fine via raw SQL AND plain Sequelize). It's an app-internal mapToModel bug. I created use cases via **raw SQL** instead. If you need to create a project on develop, use raw SQL, not the API.
- **Score levers are enum-strict** (all verified before writing): `risks.risk_category` is an enum ARRAY (valid values are the 15 in `enum_projectrisks_risk_category`, e.g. "Compliance risk","Legal risk" — NOT "Bias & fairness risk"); vendor review = `Reviewed`; policy active = `status='Published'` (free varchar); project framework-adoption counts `projects_frameworks` join. First rebrand attempt rolled back on an invalid category value — always fetch the enum first.
- **Dropdown-backed fields store the display NAME, not an id:** `use_case_category/purpose/audience`, `deployment_context` — ProjectForm maps `_id→name` before saving; write exact names from the lists in `ProjectSettings/index.tsx:76-108` or the dropdown renders blank.
- **YouTube channel scrape doesn't work** — `@verifywise/videos` is JS-rendered; `ctx_fetch_and_index` returns only the page shell, no video IDs. The "embed training videos on /start-here" task was ABANDONED (user pivoted away). Note: the "Explore VerifyWise" cards on /start-here are NOT YouTube links — they open an in-app synthetic animated modal (`VideoPlayerModal` + `EXPLORE_VIDEO_DATA`), no youtube/iframe anywhere. The "What's new" block is hardcoded blog links in `StartHere/index.tsx:253-274` (stale, June 2026).
- **Never write temp `.ts` into the Servers tree** — tsc-watch restarts backend mid-request. All DB query-backs done via scratchpad node+pg scripts (creds from Servers/.env). Scratchpad: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/b8def82b-cb99-4416-8feb-cad303646c14/scratchpad/`.
- **Assignee spelling:** GitHub login is `MuhammadKhalilzadeh` (Muhammad, not the "Mohammad" the user typed). Verified against repo collaborators.

## Open items
- **PR #4662 unmerged** — open, awaiting review/authorization. Not blocking.
- **Governance score not re-verifiable right now** (backend down) — last live API value 74; DB calc 75. Not blocking; will show on next app start.
- **`POST /api/projects` 500 on develop** — real regression, unreported. Not this session's task; flag if it matters. Not blocking.
- **266 repo-wide prettier warnings on develop** — pre-existing, not mine. Not blocking.
- All demo data is **demo/fictional** (bogus vendors, staged score, illustrative risks) — do not treat as a real compliance posture.
