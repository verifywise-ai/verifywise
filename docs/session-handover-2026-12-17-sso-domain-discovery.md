# Handover 2026-12-17: SSO sign-in by email domain

## Status
**UPDATE (end of 2026-12-17):** ALL 8 TASKS DONE, final whole-branch review + fix wave clean, /code-review (high) fixed (465eafdbf6). Branch PUSHED (origin/feat/sso-email-domain-discovery, HEAD 465eafdbf6). Gates green in both packages; Semgrep 1.178.0 0 findings. PR #5785 OPEN (first gh pr create was denied, retry approved); body ready at /private/tmp/claude-501/s/949337546240/scratchpad/pr-body.md (may be cleared; summary only, no test plan). Ledger copy: docs/sso-domain-discovery-sdd-ledger-2026-12-17.md; final review: docs/sso-domain-discovery-final-review-2026-12-17.md. Still to do: open PR; after merge mirror shared/user-guide-content/content/settings/single-sign-on.ts to the website + deploy; drop scratch DB verifywise_it_ssodomain; remove worktree ~/verifywise-ssodomain. Open user decision: signed ?sso_org links (residual crafted-link risk) — reviewer suggests doing it at v2.9.0 with the legacy list removal.

Safe to stop. Single next action: run the task review of Task 1 (commit 589c9eeb28), then continue the plan with Task 2, subagent-driven.

## Verified state (checked at handover time)
| Item | Value |
|---|---|
| Worktree | `~/verifywise-ssodomain`, branch `feat/sso-email-domain-discovery`, HEAD 589c9eeb28, tree clean |
| Remote | branch NOT pushed (0 remote heads); 3 local commits on top of origin/develop 864440d5dd |
| Gates | `ssoDomain.utils.test.ts` 16/16 passed (re-run by me). Build, format-check and `check:org-scope` were reported clean by the implementer; not re-run by me (tsc takes ~20 min under load). No integration test run yet. |
| Dependencies | Servers `npm ci` done in the worktree; Clients NOT installed yet (needs its own `npm ci` before Task 6; never symlink node_modules) |
| Processes | none from this session. Local app :3000/:5173/:8000/:8100 all DOWN (stopped earlier by low-memory reaping; not restarted, user not asked) |
| DB | dev DB untouched. Scratch DB `verifywise_it_ssodomain` not created yet. `verifywise_it_advprog` dropped (done). |
| Subagents | none running |

## What is done
- 75580a6553 design: `docs/superpowers/specs/2026-12-17-sso-email-domain-discovery-design.md` (approved by user)
- e192194c9b plan: `docs/superpowers/plans/2026-12-17-sso-email-domain-discovery.md` (8 tasks)
- 589c9eeb28 Task 1: `sso_domains` migration, `Servers/utils/ssoDomain.utils.ts`, unit tests, orgScopedTables + registry entry. Unreviewed.
- Earlier today: PR #5771 confirmed merged; scratch DB dropped.

## What is next
1. Resume with: invoke `superpowers:subagent-driven-development` on the plan above in `~/verifywise-ssodomain`. Ledger (source of truth): `~/verifywise-ssodomain/.superpowers/sdd/2026-12-17-sso-email-domain-discovery/progress.md`. Read `references/resuming.md` of that skill first.
2. Task 1 review: `bash <skill>/scripts/review-package <plan abs path> e192194c9b 589c9eeb28`, dispatch task reviewer (sonnet) with brief `task-1-brief.md`, report `task-1-report.md`, the package, and the plan's Global Constraints.
3. Tasks 2–8 in order; then final whole-branch review (opus), then `/code-review` on the full range, gates in both packages, Semgrep 1.178.0, push, PR (user's standing rule: open the PR once reviewed + gates green; never merge).
4. After merge: mirror `shared/user-guide-content/content/settings/single-sign-on.ts` to the website and deploy (see memory documentation.md).

## Decisions already made — do not relitigate
- Domain ownership proved by DNS TXT (user chose A over super-admin approval and admin's word).
- Fallback for people without their org's domain = "email me my sign-in options" + SSO link in invitations + remembered last org (user rejected a private per-org link as poor UX; multi-owner domains rejected).
- One verified owner per domain; transfer only when the holder's record is definitively gone; DNS error keeps the holder.
- Single-organization deployments skip the email step; legacy dropdown for unverified orgs behind a link until v2.9.0; `GET /ssoConfig/orgs` deleted; `check-status` without org id answers none.
- `sso_domains` has NO RLS policy (cross-org public lookup), like `sso_configurations`.
- Two-step login (Continue with SSO → provider button) is forced: SsoSignIn opens a popup, which browsers only allow inside a click.
- Ledger rulings (20 free-mail domains; T7 "moved" warning) are in progress.md.

## Traps and hard-won facts
- Never `npx jest <pattern>` in Servers (can wipe dev DB); use `./node_modules/.bin/jest <path> --runTestsByPath`. Integration: recipe in the plan's "Integration test runs" note.
- `// org-scope:` comment is not recognised above an arrow-expression body; use a block body.
- `tenantIsolation.coverage.test.ts` (integration) fails until Task 3 creates `sso-domains.isolation.test.ts`.
- Frontend text is translated by per-route dictionaries: login → `i18n/modules/authentication.ts`, settings → `settings.ts`.
- Machine is memory-constrained today: background shells get reaped; run one build/test agent at a time.

## Open items
- Task 1 unreviewed (blocking before Task 2 completes the chain, per process).
- Local app services down (not blocking; restart only if asked).
