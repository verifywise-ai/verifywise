# Session handover, 2026-12-08

## Status
Safe to stop. Next action: watch CI on PR #5685 (policy clauses) and fix any red check, especially the new clause integration and RLS suites.

## Verified state
| Item | Value |
|---|---|
| Main checkout | `~/verifywise` on `develop` at bb0cfe36a0 (stale local develop; untracked docs only, untouched) |
| PR #5685 | OPEN, head `ceca1815e2`, MERGEABLE, branch `feature/policy-clauses` pushed, 0 unpushed |
| PR #5685 CI (at handover) | 17 pass, 11 pending, 3 skipping, 0 failing |
| Worktree `~/verifywise-policy-clauses` | Removed after the PR opened |
| Local gates on ceca1815e2 | Servers build exit 0, format clean, lint 0 errors, unit 96 passed (5 suites); Clients typecheck clean, i18n:audit:strict 0 gaps, format clean, vitest 110 passed (5 files); Semgrep 1.178.0 0 findings on 43 files; check:api-drift no drift |
| NOT verified locally | `policyClauses.test.ts` after the review fixes (passed 6/6 before them); `policyClauses.rls.test.ts` and the RLS-on tenant-isolation run never finished (killed for low memory). CI is their first full run |
| Scratch DB `verifywise_it_inherited_risks` | Records the old migration name `20261208085558-create-policy-clauses`; renamed to `20261208090500` on the branch. Only matters for local reruns |
| Website `~/website/verifywise` | `github/main` at a5e7bf45 (guide sync 875e671d + merge); deployed to production (Vercel deployment Ready, SSO and use case guide pages return 200 with new text) |
| Subagents / background tasks | None running |

## What is done
- Website guide synced with develop (use case templates, evidence suggestions, linked risks, vendor reads, home reasons, new SSO article): 875e671d, pushed, deployed.
- Policy clauses (proposal item "policy to enforcing module link", option A + clause list), PR #5685:
  - bfd2d159a4 table + status resolution
  - 180320ffb7 v1 endpoints
  - 584fe56691 integration + RLS tests
  - 7e8e22b8c4 frontend card + list column
  - 9c1aa7bf2c docs
  - 3d6a1251e0 migration ordered after 20261208090000, both clause suites added to CI regression-suites pattern
  - ceca1815e2 six /code-review findings fixed (column visibility for returning users, pool deadlock, link dropped on edit, current link in picker + options error, guardrail tab links, auth tests)

## What is next
1. `gh pr checks 5685`; for a failure, reproduce locally in a fresh worktree off `origin/feature/policy-clauses` (own `npm ci`), compare with develop's run on the same base before blaming the PR.
2. The user merges. Never merge.
3. UI proposal items left after this: none in progress. Release is the user's call.

## Decisions already made: do not relitigate
- Clause list is separate from the policy HTML; no anchors in the TipTap document.
- Wording (user approved): "Enforced by guardrail: {name} (on, blocks|masks)", "Linked to guardrail: {name} (off)", "Enforced by Agent Control key: {name} (enforce mode)", "Linked to Agent Control key: {name} (monitor mode, does not block)", "Monitored by Shadow AI rule: {name} (on|off)", "Supported by approval workflow|training: {name}", "Written only". "Enforced" only for guardrails on and keys in enforce mode.
- Builder additions accepted: key inactive/revoked/expired reads "(off)"; 200 clauses per policy cap; history entries "Clause added/changed/link/removed".
- Proposal's "Meets", "Counts towards" and quick-fix buttons left out (unverified compliance claims).
- Linked target names are visible to any policy reader: the gateway already exposes guardrail and key names to every member.
- Missing token returns 400 "Token not found" (existing middleware for all routes); not changed.
- Website deploys only from a clean worktree with `.vercel` copied in.

## Traps and hard-won facts
- Website remote is named `github`, not `origin`. A pushed failure piped through `tail` reported exit 0.
- `vercel --prod` output tail only showed a suggestion block; confirm with `npx vercel ls verifywise`.
- Compound shell commands with `python3 -c` were denied; plain single commands went through.
- No pinned Semgrep venv existed; PATH semgrep is 1.156. Built one at `/private/tmp/claude-501/s/036278288194/scratchpad/sg` (scratch, may be wiped): `python3 -m venv sg && sg/bin/pip install semgrep==1.178.0`, put `sg/bin` first on PATH, check `semgrep --version`.
- Machine is memory-starved (~60 MB free during builds): the local RLS integration run was OOM-killed after 25 min. Do not run integration + full vitest together.
- The builder subagent died once on a network error mid-commit; its work was intact uncommitted and resumed fine via SendMessage.
- AI Gateway tables live in the app DB with `organization_id` but are created by AIGateway alembic, so Servers reads them in a savepoint and treats a missing table as "unavailable".

## Open items
- CI on #5685 still pending at handover (blocking merge only if it fails).
- Clause integration and RLS suites unverified locally after the review fixes (CI covers; not blocking by itself).
- `useColumnVisibility` change affects every table using it; worth a browser check of one other table's column picker after merge (not blocking).
- Browser test of the merged UI proposal features (#5668, #5672-#5676) never done (not blocking).
