# Session handover — 2026-11-15 (Risks + Policies audit, part 8)

## Status

Safe to stop. No subagents or background commands are running. Next action: PR J task 3 (secondary read paths + required viewer), from the ledger `~/verifywise-rp-j/.superpowers/pr-j/ledger.md`.

## Verified state (checked at handover)

| Item | Value |
|---|---|
| PR I #5391 | OPEN, base develop, `fix/risks-policies-copy-docs`, head `0313c80105`, 0 unpushed, tree clean. CI: 31 pass, 2 skipping, 0 fail (E2E shard 5 failed once on a Vendors a11y check, passed on rerun of run 43772452437) |
| PR I worktree | `~/verifywise-rp-i` (own npm ci). Ledger `.superpowers/pr-i/ledger.md` (gitignored) |
| PR I local gates @ final | Servers build OK, format OK, i18n:check-en OK, unit 693/693 suites (11279 passed, 5 skipped, run by fix agent on ad9aa3b458; my last commit 0313c80105 re-ran risk-import suites only: 3 suites / 44 tests). Clients typecheck OK, i18n:audit:strict 0 gaps de/fr/es, format OK, build OK; full vitest 1022 files / 11194 tests ran BEFORE the review fix waves; later waves ran targeted vitest only. Semgrep 1.178.0 vs origin/develop exit 0 @ 0313c80105 |
| PR J branch | `fix/risk-use-case-visibility`, worktree `~/verifywise-rp-j` (own npm ci), base develop `be4b9b2c07`, head `619b40c312`, pushed (backup only, NO PR), tree clean |
| PR J gates | Servers build/format/i18n:check-en OK; unit 692/692 suites (11265 passed, 5 skipped) @ 619b40c312. No integration tests run yet. No Clients changes yet |
| Website mirror | Uncommitted edits in `~/website/verifywise/content/user-guide/content/` (ai-governance/share-links.ts, integrations/extensions.ts, policies/policy-management.ts). Never commit the website repo |
| Dev DB | Untouched this session. No servers started by this session |
| Main checkout | `~/verifywise` on develop; untouched apart from this handover file |

## What is done

- #5388 policy share-link warnings: CI green, MERGED by the user.
- PR I #5391 opened (copy, sorting, risk import rules, docs). 4 /code-review rounds, all fixed or parked. Commits 55700aef..0313c801 (see `git log origin/develop..` in the worktree).
- PR J task 1 `1e61b3dbce`: `Servers/utils/riskVisibility.utils.ts` (riskVisibilitySql, isRiskVisibleQuery, riskViewer), risk list / by-framework / by-project / by-id filtered.
- PR J task 2 `619b40c312`: hidden risk on PUT/DELETE/bulk = missing; linking needs use-case access; non-Admin edits keep hidden links; advisor create/update/delete/link and AI detection pass the viewer.

## What is next

1. PR J task 3 (dispatch subagent-driven, one agent at a time). Scope from ledger T3 plus additions:
   - search (`Servers/utils/search.utils.ts:211-218`), risk change history (`routes/projectRiskChangeHistory.route.ts`), risk links per-risk reads (`routes/riskLinks.route.ts`), suggest-ai (`risks.ctrl.ts` ~954), quantitative project portfolio (`quantitativeRisk.utils.ts:228`), policy linked-object risk names (`controllers/policy-linked-objects.ctrl.ts`).
   - Make `viewer` REQUIRED on risk list/by-id queries with an explicit SYSTEM viewer for MCP/seed/internal callers (security hook finding: optional viewer fails open).
   - Advisor raw-SQL tools `agent_assign_risk_owner`, `agent_change_risk_status`, `agent_bulk_update_risk_status`: add visibility.
   - Decide: `riskViewerForUserQuery` returns role "" for a user with no org membership, so a SuperAdmin via advisor is scoped as non-Admin.
2. Task 4: integration suite on a scratch DB (template `tests/integration/projectAccessGuard.test.ts`; runner per memory `local-integration-tests-scratch-db.md`), docs (`docs/technical/domains/risk-management.md`, `use-cases.md`), user guide + website mirror, Clients check that the risk form's use-case selector lists only visible use cases.
3. Gates, /code-review high, fix, scoped re-review, Semgrep, push, open PR J. Then PR K (decision 5).
4. Watch #5391 until the user merges; nothing pending on it.

## Decisions already made — do not relitigate

- Decisions 3 and 5 accepted 2026-11-14 and re-confirmed 2026-11-15; ship as separate PRs J (3) and K (5). PR I = copy/docs only.
- Stricter risk import: user said "go with your recommendation". It lives on new `POST /api/v1/risk-import/import` (app uses it); legacy `/api/extensions/risk-import/import` keeps develop's accept rules, English messages and no lock (frozen contract). Call it out in release notes.
- `GET /api/policies/:id` 404 is a bug fix (existing 404 branch was unreachable). Risk by-id 204, policy history/linked-objects 200-empty stay (frozen).
- Risk export has no controls column: the table's Controls cell is a "View controls" link to real links, never the free-text `controls_mapping` (reviewer 1 was wrong; reviewer 3 right).
- PR J rulings J1–J8 in the PR J ledger: owner/approver always see their risk; no new status codes on legacy routes; hidden links preserved; aggregates (dashboard, risk_history, org portfolio, home queue counts) stay org-wide; MCP Admin-only unaffected; hidden project request returns only own/approved risks; intake approval passes no viewer.
- Deferred to a PR J follow-up: advisor reads, reports org section, deadlines, evidence hub, FRIA, approval names, home queue owned list.

## Traps and hard-won facts

- `git diff origin/develop..HEAD` (two-dot) after develop moves shows other merged PRs as reversed deletions. Use `git diff <merge-base>..HEAD` or three-dot.
- The freeze rule (`Servers/CLAUDE.md:174`) bit three times: status codes, import validation, translated legacy messages. Check every legacy-route change against it before building.
- Each /code-review round found ~10 new items; two were wrong (export "visible data" claim; nothing else confirmed wrong). Verify UI claims in the render code before acting.
- Subagent "doubts" were accurate: SQL `lower()` vs JS `toLowerCase()` differ under some ctypes (strict import now also fetches non-ASCII names); `res.attachment` throws on lone surrogates (generateFilename strips them).
- Another Claude session shares the machine: vitest in `~/verifywise-ext-f` was running; full-suite flakes (`intakeLiveChecks.ctrl`, `virtualKeyProxyForwarding`) pass alone.
- The audit page artifact (claude.ai/artifact/DzZtdjgx…) no longer opens; the local copy is `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/4ca708b2-bb74-4e82-8e46-142397a63d12/scratchpad/rp-audit/index.html` (finding objects are a JS array in the file).
- Semgrep venv with 1.178.0: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/adb296ff-f874-4b9b-8730-e9fd3479955b/scratchpad/semgrep-venv/bin` (put first on PATH; check `semgrep --version`).

## Open items

- #5391 follow-ups (in PR body, not blocking): risk import history written row by row (no row cap); PUT/DELETE `/api/policies/abc` 500; non-ASCII name prefilter loads all non-ASCII names; list-level linked controls; share links have no role gate.
- PR J: no integration test has run against real SQL yet (all visibility logic mocked) — blocking for PR J.
- PR J: J2 follow-up list above — not blocking PR J.
- Website repo has many uncommitted guide edits from several sessions — not blocking; never commit.
- Release notes / What's new: items from #5381/#5384/#5385/#5388/#5391 (incl. stricter app risk import) — at next release.
