# Session handover: 2026-10-31

**Status:** safe to stop. Next action: go over the open items below with the user, one by one, starting with merge order and the #5179 follow-ups.

## Verified state (checked at handover)

| Item | State |
|---|---|
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ 78ed2e1ec, 0 unpushed. The only tracked changes are the old `.claude/scheduled_tasks.lock` and `.claude/settings.json` edits, which weren't touched this session |
| Feature worktrees | Every one is clean (0 tracked changes) with 0 unpushed commits. The table below has the heads |
| Running subagents / background tasks | None. `ListAgents` shows only an unrelated peer session `mp-e0` |
| Dev servers :3000 / :5173 / :8000 / :8100 | None listening |
| Dev DB `verifywise` | Not written this session. All tests ran against scratch DBs. The dev DB was read once, read-only, to list frameworks |
| Scratch DBs left | `verifywise_multiorg_test` (mine, from #5179). The others are older or belong to other work, so leave them. Mine for 5187/5188/5189/5190/5192/5193 were dropped |

| PR | Issue | Branch → base | Head | CI (verified) |
|---|---|---|---|---|
| #5196 | #5187 use case lifecycle | feature/5187-use-case-lifecycle → develop | 2e2dda113 | pass:31 skipping:2 |
| #5199 | #5188 intake requests in In review | feature/5188-intake-in-review-tab → **feature/5187** (stacked) | 2b35399bd | pass:5 |
| #5197 | #5189 confirmation email | feature/5189-intake-confirmation-email → develop | 93392671a | pass:31 skipping:2 |
| #5198 | #5190 suggested risk level | feature/5190-intake-tier-suggestion → develop | 197c0e636 | pass:31 skipping:2 |
| #5194 | #5191 threshold tooltips | feature/5191-threshold-tooltips → develop | 523c820e2 | pass:31 skipping:2 |
| #5195 | #5192 default region/frameworks | feature/5192-default-regulation-by-region → develop | bf967691b | pass:31 skipping:2 |
| #5200 | #5193 AI apps lifecycle | feature/5193-ai-apps-lifecycle → **feature/5187** (stacked) | a9be23d9e | pass:5 |
| #5201 | (none) follow-redirects 1.16.2 | fix/follow-redirects-ghsa-mrwp → develop | d0c5313b3 | pass:31 skipping:2 |
| #5179 | Harsh's multi-org | hp-oct-29-user-multi-org → develop | dbf9e47b8 | pass:31 skipping:2 |

All develop-based PRs are BLOCKED on review approval only. Local gates were not re-run at handover; CI above is the gate evidence. The last local numbers per branch are in each PR's commit bodies.

## What is done

- #5179: merged develop in (a80677d3a), then RLS fixes 8b2e13c1c and dbf9e47b8 (membership checks through SECURITY DEFINER `user_has_organization_membership`, invite check, kept SuperAdmins, the 406 refresh exemption for login and emailed-link endpoints).
- Issues #5187–#5193 filed from the user's 7-point list. Each was implemented, `/code-review`ed, its findings fixed, and opened as a PR (table above). #5189 had two review rounds.
- #5201: lockfile bump of follow-redirects 1.16.1 → 1.16.2 for GHSA-mrwp-f3q8-3g9p. The same commit was cherry-picked onto all seven feature branches so their CI could pass.
- Memory `feedback_pre_pr_gates.md` updated: ESLint, the npm audit gate, and the rate-limit contract test.

## What is next

1. Go over the open items below with the user.
2. Merge order: #5201 first (it unblocks every PR's audit gate on develop). Then #5196, before its stacked #5199 and #5200. The rest in any order.
3. After merges, mirror the changed user guide files from `shared/user-guide-content/` to `~/website/verifywise/content/user-guide/` (never commit the website). Touched: `content/ai-governance/intake-forms.ts` (#5189 and #5190 both edit it), and the use-case and AI apps guide articles from #5187/#5188/#5193. Check with `git diff --name-only origin/develop... -- shared/user-guide-content` on each branch.
4. Clean up when the user says so: worktrees `~/verifywise-518{7,8,9}`, `~/verifywise-519{0,1,2,3}`, `~/verifywise-fr`, `~/verifywise-multi-org`, and scratch DB `verifywise_multiorg_test`. Check that no process runs in a worktree before removing it.

## Decisions already made (do not relitigate)

- **#5188:** pending submissions are *shown* in the In review tab, read from intake. No project is created until approval. (User.)
- **#5189:** the email waits for routing and names the lane's reviewers. After ~2 min it falls back to "the governance team". (User.) The review time is per form, in business days. Weekends are skipped, holidays are not, and dates are in UTC (no org timezone exists). The review sentence is English, like the rest of the template. Retries: at most 5, at 5 min / 15 min / 1 h / 6 h / 24 h, within 7 days.
- **#5190:** the tier and references come only from the EU AI Act rules engine. AI explains, only on request (the form promises "your answers go to AI only when you ask"). The explanation is points tied by index to engine reasons, and any point that cites something itself is discarded. (User: "Rules + AI explanation".)
- **#5187 / #5193:** one org "still live?" interval, default 90 days. (User.) `lifecycle_stage` is a new column; `projects.status` and `ai_apps.status` are unchanged. Only the server sets the stage. Approved AI apps are backfilled as Planned, not Live.
- **#5193:** AI app requests get no risk suggestions, because AI apps have no risk register. (My call; tell the user.)
- **ADR 0001:** legacy unversioned `/api/*` contracts are frozen. Every new field or endpoint went to `/api/v1`. That is why #5190 has a thin v1 submit adapter, #5189 has `/api/v1/intake-form-review-time`, and #5192's defaults are not applied inside legacy `POST /api/projects`.
- **#5192:** defaults are stored in `use_case_org_settings` (one row per org, RLS). Only project-level frameworks (`is_organizational = false`) are accepted.
- PRs: summary only, no test plan, no AI mentions. The user explicitly asked for PRs this session.

## Traps and hard-won facts

- **ESLint was missing from my gates and from the brief I gave the subagents**, even though memory already listed it. CI caught a `react-hooks/globals` error on #5197, the same rule that bit PR #5089. Copy the full gate list from `feedback_pre_pr_gates.md` into any brief, `npm run lint -- --quiet` in both packages included. ~3,365 server and ~6,815 client ESLint *warnings* are the develop baseline; CI fails only on errors.
- **npm audit gate** (`scripts/security/npm-audit-gate.js`, run inside the Lint jobs): a newly published HIGH advisory fails every open PR at once.
- **The rate-limit contract test** (`Servers/tests/integration/rate-limiting/limiter-config.test.ts`, run by `npm run test:ratelimit`, not by `npm run test`) pins every limiter in four tables.
- **CI Vitest shards use blob reporters**, so failing test names aren't in the log, and a failed shard uploads no artifact. #5198 shard 4/4 failed once with no assertion shown, passed locally (`npx vitest run --shard=4/4`: 2468 passed) and passed on rerun. I treated it as flaky and did not find a cause.
- **GitHub sometimes misses a push event.** #5194 kept showing the old head after a successful push (`git ls-remote` had the new sha). An empty commit fixed it.
- **CI's "RLS on" leg connects as the superuser**, which bypasses RLS. Real RLS tests must `SET LOCAL ROLE verifywise_app` inside a transaction (see `Servers/tests/integration/tenant-isolation/organizationMembers.rls.test.ts` on #5179).
- **`SET LOCAL app.current_org` hides other orgs' memberships** from any query on `organization_members`, including deferred triggers that fire at commit. Cross-org checks need a SECURITY DEFINER function owned by the table owner.
- **Importing `services/intakeLiveChecks` (the barrel) pulls in the prefill code**, which throws at import without JWT_SECRET/ENCRYPTION_KEY. Import from `services/intakeLiveChecks/aiChecks` directly. The v1 route registry test mocks `intakeTierSuggestion.route` for the same reason.
- **`useFrameworks` returns `[]` while loading.** Don't treat `[]` as "loaded".
- **The house `Select` has no empty option.** "No default" must be an explicit item. `CustomizableMultiSelect` renders a clickable placeholder with value "0" unless `isHidden` is passed.
- **The auto mode classifier blocked two subagent launches** (#5190 and #5191/#5192). I implemented those inline. Continuing an already-launched agent with SendMessage worked.
- **`npx jest <pattern>` can match an integration test that TRUNCATEs the dev DB.** Always add `--testPathIgnorePatterns=/tests/integration/`. Integration runs only with an explicit `DB_NAME=verifywise_<x>_test`; the worktrees have no `.env`.
- **The main checkout's `.claude/settings.json` and `scheduled_tasks.lock` changes** predate this session. Don't commit them.

## Open items

| Item | Blocking? |
|---|---|
| Nothing was checked in a real browser (all seven features: unit, component, integration and CI only) | Not blocking the PRs; should happen before release |
| #5179: six earlier review findings not fixed: SSO-only users can't accept invites; no last-Admin guard on SuperAdmin removal; the cross-tab check compares org only, not user; double-click join gives 500 instead of 409; duplicated refusal logic; raw SQL in `completeOrganizationLogin`. Also SuperAdmin/signed-out paths see no memberships under RLS enforcement (RLS design not done) | Not blocking; user to decide |
| #5189: holidays not skipped; UTC instead of org timezone; the sweep sends in the default language | Not blocking |
| #5188: the time-in-review card has no SLA comparison until #5189 merges | Not blocking |
| #5193: tracing an AI app back to its intake request isn't wired (the legacy by-entity lookup is frozen) | Not blocking |
| #5196: soft-deleting an approval workflow leaves its use cases in review until each request is decided or withdrawn | Not blocking, by design |
| #5198 flaky shard 4/4: cause not found | Not blocking |
| User guide mirroring to `~/website` (after merge) | Not blocking |
| Older handover items (custom roles, approval email links, dashboard cache, LL 144 #5140 on hold): see `docs/session-handover-2026-10-30-pm.md` and MEMORY.md | Not blocking |

## Update: afternoon 2026-10-31 (#5179 fixes + browser checks)

**#5179 (Harsh's multi-org): pushed 74459dbc7** (3 commits on top of dbf9e47b8, two /code-review rounds + a security review):
- ec0e0c036: SSO-only invite acceptance, double-click join → 409 (button disabled while submitting), last-Admin guard on super-admin remove/demote/delete (+ console dialogs show the error), cross-tab refresh compares user as well as org ("Account changed").
- ed3ed25dc / 74459dbc7: SSO join only for the account's own Microsoft identity (`sso_user_id` = Graph id; email alone is not trusted since org admins control their tenant), with the invited role, never a pure super admin; /join answers super admin / member before the Microsoft hint and respects SSO_ENABLED.
- Known limits (documented in authentication.md): IdP role claim replaces the invited role on later SSO sign-ins (pre-existing on develop); SSO-only accounts can't join an org on another Microsoft tenant (super admin console can add them). SSO role sync can still demote the last Admin (pre-existing on develop).
- The "changes requested" review on #5179 was only about CI, which is green.

**Browser checks (Chrome, scratch DBs `verifywise_bt_<n>`, email to a local SMTP sink, nothing sent externally):**
- #5187: pass. Fixed + pushed 4f573403a (dashboard card header wrap). OPEN: still-live email failure is swallowed by `sendInAppNotification`, so the reminder is marked sent and never retried (PR claims retry) — needs a user decision (email-first vs in-app-first).
- #5188: pass. Observation: intake approval sets delivery status "Under review" next to stage Planned (pre-existing on develop).
- #5193: pass; fixed + pushed c3040ce81 (builder chip said "Model inventory" for AI app forms). Questions: an unapproved (Draft) AI app can be marked live; AI app intake requests don't show in AI apps → In review.
- #5189: pass (routing off; email names recipient, "within 5 business days, by Friday, November 6, 2026", sent once). Not browser-checked: routing-on lane reviewers, retry after a failed send.
- #5190: applicant side pass (High risk, Annex III point 4, Accept/Add context). Reviewer side NOT checked: needs a real public submit (captcha — not solved by the assistant).
- #5191, #5192: pass.
- Public submits were not done (captcha); submissions were seeded in scratch DBs instead.

**Merge conflicts:** #5188 and #5193 (both stacked on #5187) conflict with each other (5 files). Every develop-based PR conflicts with the others in shared registries (locales, routes/v1/index.ts, swagger.yaml, api-docs endpoints, tenantIsolation.registry) — each needs a develop merge after the previous one lands.

**Leftovers:** scratch DBs verifywise_bt_5187/5188/5189/5190/5192/5193 (+ verifywise_multiorg_test). Worktree .env copies removed. Test SMTP sink/scripts in the session scratchpad only.

## Update: late afternoon 2026-10-31 (user decisions + sales brief)

User decisions: #5187 still-live email retry: ignore. #5193: a Draft AI app must not go live (built). #5193: AI app intake requests appear in AI apps → In review (built).

- #5193 (feature/5193-ai-apps-lifecycle @ 26548a751, pushed): merged #5188 in (1d675a970, resolves the 5-file conflict); PR #5200 base retargeted to feature/5188-intake-in-review-tab, so merge order is #5196 → #5199 → #5200. Go-live needs status approved/restricted (`goLiveCondition`, 409 "Approve this AI app before marking it as live", `can_go_live` on GET); live → draft moves to planned. `getPendingIntakeSubmissions(org, entityType)` shared; `GET /api/v1/ai-app-lifecycle/intake-submissions`; AI apps In review lists and counts requests. Two /code-review rounds; server unit 8241, client 9578, integration 39 (scratch DB verifywise_5193_test).
- Bug found while screenshotting, fixed on #5187 (31602988f) and #5193: lifecycle panel alerts were `position: fixed` toasts (house Alert needs `sx={{ position: "static" }}`).
- Sales brief: ~/Desktop/VerifyWise-sales-brief-AI-inventory-lifecycle.pdf (13 pages; source pdf-templates/sales-brief-lifecycle-intake.tsx, screenshots in pdf-templates/output/sales-brief-assets/, demo org "Northbridge Bank" in scratch DBs verifywise_bt_5189/5190/5192/5193).
