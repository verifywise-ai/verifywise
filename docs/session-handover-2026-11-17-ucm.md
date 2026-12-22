# Session handover — 2026-11-17 (Use cases + Models audit, PRs A–C)

## Status

Safe to stop: no agents or background jobs running. Next action: in `~/verifywise-ucm-b`, merge latest develop, rerun the gates, push `fix/use-case-approval-workflow` and open PR B (review round done and fixed).

## Verified state (checked at handover)

| Item | Value |
|---|---|
| Audit page | https://claude.ai/artifact/TAkSqENNQuFK7viiQhBMNq (45 findings, 13 decisions, PRs A–H). Source: session 07f78310 scratchpad `ucm-audit/page/index.html` |
| #5421 PMM submit fix | MERGED by user (merge `46f2f47917`) |
| Running | NOTHING: all subagents finished; no jest/integration processes; :3000 and :5173 down |
| PR A #5424 | OPEN, `fix/use-case-child-access`, worktree `~/verifywise-ucm-a`, head `80e837bf77`, 0 unpushed, clean. CI: all checks pass (E2E shard 2/5 failed once on `ai-gateway.spec.ts:105`, unrelated; rerun passed). Ready for the user to merge |
| PR A local gates (merged with develop) | Servers build OK, i18n:check-en OK, api-drift none, format clean, ratelimit 174/174, unit 720 suites / 11,931 passed / 5 skipped, integration 79 suites 1,323/1,323 (scratch DB `verifywise_it_ucm_a`), Semgrep 0 |
| PR B | `fix/use-case-approval-workflow`, worktree `~/verifywise-ucm-b`, HEAD `81f251f47c` (6 commits on develop `46f2f47917`), clean, NOT pushed, no PR. One /code-review high round done; 8 items fixed in `402ccfe487`, `3b276f2d0f`, `81f251f47c`. Agent-reported gates at `81f251f47c` (not re-run by me): Servers build/i18n/drift (993)/format OK, ratelimit 174/174, unit 715 suites 11,878 passed, Clients typecheck/i18n OK, vitest 43/43, wide IT 627/631 (4 = `approval-workflows` 5 s hook timeouts under load; 17/17 alone), `intakeReviewTime` 12/12 ×3, Semgrep 0 |
| PR C | `fix/model-tenant-checks`, worktree `~/verifywise-ucm-c`, HEAD `aa58fb42f4`, 9 commits on develop `46f2f47917`, NOT pushed, clean. Agent-reported gates (not re-run by me): Servers build/i18n/drift (996)/format OK, ratelimit 174/174, unit 11,936 (1 intake test flaky, passes alone), IT batches 146/146 + 329/329 + riskLink 232/238 (5 known + 1 timeout passing alone), Clients typecheck/i18n/format OK, vitest 264, Semgrep 0. Migration `20261117061642-model-framework-links-without-use-case`. NOT code-reviewed yet |
| Dev DB | Baseline: audit test users 21–24, fixtures, workflows, share link, PMM test data all deleted. Org 5 "Ext Audit B" empty leftover (older audit) |
| Scratch DBs | `verifywise_it_pmm`, `verifywise_it_ucm_a`, `verifywise_it_ucm_b`, `verifywise_it_ucm_c` exist (drop after the PRs merge) |
| Other worktrees | `~/verifywise-pmm-fix` (merged, removable), `~/verifywise-whatsnew` (`feat/whats-new-v2-6-9` be149a53c1, pushed, no PR by user's choice), `~/verifywise-audit-rp` (detached 901c00cbd4, used for the audit stack) |

## What is done

- Use cases + Models audit published; user accepted all 13 decisions ("go with all 13").
- #5421 (split from PR F, M-H4): PMM cycle submit + answer upsert + org-scoped insert + report reads in the submit transaction — merged.
- PR A #5424: `150b7c6f30`…`80e837bf77` (child-route access, intake submitter scope, advisor bridge checks, PMM guards + stakeholders, strict ids, 2 review rounds + security-review items, develop merge `637741561b`).
- PR B: `0a88d22f3b` guard + usable workflows, `0dae022f47` go-live block, `6bbc8209ad` docs, `402ccfe487` history by id, `3b276f2d0f` locked workflow read + go-live needs approval + legacy 400 restored, `81f251f47c` form shows refusals + unblock message.
- Website mirror: `ai-governance/use-cases.ts` line 322 had an unescaped `can't` from PR B's docs commit (parse error); replaced with the fixed sentence, transpiles with 0 diagnostics. Uncommitted in the website repo (user commits it).
- PR C (built, not reviewed): `c20d7a9d4e` … `aa58fb42f4` (model.edit on dataset/evidence/snapshot, model-risk org checks, notices only to members, approver/use case/framework org checks, share-link permission + allow-list + risk visibility, v1 model routes, docs).

## What is next

1. PR B in `~/verifywise-ucm-b`: merge latest develop (expect locale-file conflicts: keep both sides), rerun gates (list in `.superpowers/ucm-b/review-fix-brief.md`; integration via `it-ucm-b.sh`), push, open PR B. Body: findings U-H2/U-M2/U-L1 + decisions 1, 2, 13; note the legacy 400 body is unchanged (field-shaped errors on v1 only) and the 403 guard is on legacy too; follow-ups: a live use case later rejected stays live; workflow logic into `updateUseCaseService`; advisor `agent_update_use_case` no access check/history; intake/advisor titles >255 → 500; client shows a withdrawn-with-workflow use case like an approved one (Mark as live enabled, server 409s).
2. PR C: /code-review high on `fix/model-tenant-checks`, fix, merge develop, rerun gates (integration in batches: the combined run OOMs), push, open PR. Check the framework-link migration carefully. PR body follow-ups: advisor write tools lack role/permission gating; advisor share-link tools use nonexistent columns; risk share-link public view queries nonexistent `projectrisks` (500); no DB uniqueness for direct model–use case links.
4. Then PRs D–H in order from the audit page (D: Settings/history/dates U-H3 U-M3 U-M4 U-L2 U-L10; E: bundled frameworks + advisor use case writes U-M1 U-M6; F: model integrity minus M-H4; G: model validation/one write path + decisions 9, 10, 12; H: notifications/roles/copy/docs + decisions 3, 4, 6).

Scripts (session 07f78310 scratchpad, `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/07f78310-bda6-401d-900e-53b2ca38bbc8/scratchpad/`): `it-ucm-a.sh`, `it-ucm-b.sh`, `it-ucm-c.sh`, `it-pmm.sh` (integration wrappers, one scratch DB each), `ucm-audit/h.mjs` + `probe*.mjs` (live API probes; need a backend on :3000 and test users — recreate via SQL, see memory).

## Decisions already made — do not relitigate

- All 13 audit decisions accepted as written on the page (2026-11-17).
- PR B rulings (in `~/verifywise-ucm-b/.superpowers/ucm-b/handover.md`): non-admin workflow change = 403; guard covers any workflow change while pending/rejected; admin clearing a rejected use case keeps frameworks parked and it stays rejected; "approval status" = latest decision; strict framework id compare.
- PR A: unparseable ids → 400; child rows of another org → 404 on writes; deleted child-row history readable only by "sees every use case" roles; stakeholder of an OPEN cycle may use their cycle without membership; advisor checks once in `bridgeTools` (read rule for reads, write rule for writes) and use case write executors also check (approved actions bypass the bridge).
- Legacy routes: access-control/tenant fixes go on legacy too; NEW contract shapes only on /api/v1 (`Servers/CLAUDE.md`).
- What's new v2.6.9 PR: user said ignore it and don't ask.
- Code review: stop after 2–3 rounds and ship.

## Traps and hard-won facts

- **PID 15185 (`claude --continue`) is THIS session's own process.** I misread it as "another session" editing PR B and asked the user to pick an owner on a false premise. Subagents' shells run under it. Check `ListAgents` before assuming another session.
- Resuming a subagent with a near-full context makes no progress; start a fresh agent from its handover file instead. Don't leave a stopped agent resumable while a fresh one works in the same worktree (the user resumed the old PR B agent; two agents then collided on `verifywise_it_ucm_b` → FK-violation noise).
- Integration runs sharing one scratch DB corrupt each other: one DB per worktree, one run at a time.
- `globalSetup` runs `npm run build`: an unused import (TS) makes the whole integration run fail silently-ish (no test output). When stubbing for a "does the test catch it" check, keep imports used.
- PMM `post_market_monitoring_reports` is UNIQUE(cycle_id): a fixture that seeds a report on the open cycle breaks submit tests once submit works.
- Teammates merge develop into open PR branches ("Update branch"): always `git fetch` and merge before pushing (non-fast-forward otherwise).
- Code review subagents diff against stale `develop`; review commits explicitly when the branch has merges.
- Automated security review (plugin) flags real "guard checks path id, handler trusts body id" bugs on every guard commit; route them to the building agent.
- Only org 2 (Meridian demo) has an LLM key: advisor findings were verified in code only.
- Dev DB `.env` has a live email key: create test users by SQL (reuse user 1's password_hash) and delete them after.

## Open items

- PR C gates/review not done — blocking PR C.
- `approval-workflows` / `intakeReviewTime` integration suites time out in hooks under a large combined run; pass alone — not blocking.
- PR A follow-ups (in #5424 body): legacy `/api/assessment`, org-wide framework reads, body risk ids vs risk visibility, 400/500 for missing rows, PMM config DELETE answers 404 after deleting, advisor `get_project_compliance_progress` reads a missing `controls` table — not blocking.
- Login with empty body → 500; Admin can't delete another user's share link (PR C should fix the latter) — not blocking.
- Scratch DBs and merged worktrees to clean up after merges — not blocking.
