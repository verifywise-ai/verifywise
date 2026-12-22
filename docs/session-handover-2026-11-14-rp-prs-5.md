# Handover: risks + policies audit, PR G in progress (2026-11-14, late night)

Follows `docs/session-handover-2026-11-14-rp-prs-4.md`. Audit page: https://claude.ai/artifact/DzZtdjgx9dzrGwiuG9Ynqb (PR order A→I, decisions 1–5 accepted).

## Status

Safe to stop: nothing uncommitted, nothing unpushed, no agents or background jobs running. Next action: dispatch the task review for PR G Task 4 (frontend), then Task 5, then final review, gates, PR.

## Verified state (checked at handover)

| Item | Value |
|---|---|
| Worktree | `~/verifywise-rp-g`, branch `fix/policy-approval-workflow`, tracks `origin/fix/policy-approval-workflow` |
| HEAD | `71574a74cd`; 0 unpushed; tree clean |
| Base | `origin/develop` `2a3ed8c341` (not re-merged since) |
| Gates I ran on `71574a74cd` | Servers `npm run build` OK, `format-check` clean; Clients `typecheck` 0 errors, `format-check` clean, `i18n:audit:strict` 0 gaps (FR/ES 6761/6761) |
| Gates reported by implementers (not re-run by me) | Servers full unit suite after Task 3: 661 suites, 10420 passed, 5 skipped; `check:api-drift` no drift; `generate:swagger` idempotent. Clients after Task 4: 38 files / 342 vitest passed |
| Not run | Integration tests (Task 5 writes them); Semgrep; full Clients vitest; no browser check of anything |
| PR F #5381 | OPEN (unchanged by this session) |
| Dev DB / servers | untouched; no processes started |
| SDD ledger (source of truth) | `~/verifywise-rp-g/.superpowers/sdd/pr-g-plan/progress.md` (briefs, reports, review diffs alongside) |
| Plan | session scratchpad `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/348e8385-9dbe-4f90-a2d6-2d8a59010e0f/scratchpad/pr-g-plan.md` — may be wiped; every task brief in the ledger dir contains the full Spec S1–S11 + constraints |

## What is done (PR G: policy approval through approval workflows)

- `2b5ce536b0` Task 1: `services/policies/policyApproval.service.ts` (usable workflows, submit, direct approve, state), policy branches in `approvalRequest.utils.ts` (approve → Approved, reject → Draft + comment, withdraw → Draft), withdraw of non-Pending 409, `rejectApprovalRequestOnEntityDelete` column fix (also fixes file delete), policy delete rejects pending request, policy notification cases
- `2befd775b0` Task 1 fix: generic `POST /approval-requests` + advisor create refuse `entity_type 'policy'`; decisions require a policy workflow in the same org; approvers get `/approval-requests/:id` link
- `978697a2ca` Task 2: status gate `utils/policyStatus.utils.ts` on legacy create/update/bulk archive + advisor; transition table extracted; bulk set_reviewer drops `review_status` side effect, skips owner; advisor submit/approve/delete through the service
- `4daea82d62` Task 2 fix: lock rows then read pending (READ COMMITTED snapshot race); advisor null status = not sent
- `9c45535b93` Task 3: `GET /api/v1/policies/:id/approval`, `POST .../submit-for-approval`, `POST .../approve`; `Servers/scripts/apiDeprecations.ts` + generator; `/policies/:id/review/*` deprecated ("Sunset: not before v2.7.0"); Servers/CLAUDE.md note
- `71574a74cd` Task 4 (UNREVIEWED): editor approval section, status dropdown helper, new policies Draft, bulk copy, RequestorApprovalModal policy refresh, de/fr/es

Tasks 1–3 each passed task review (+ scoped re-review of fixes).

## What is next

1. Review Task 4 (skill `superpowers:subagent-driven-development`, scripts under `~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2/skills/subagent-driven-development/scripts/`):
   `cd ~/verifywise-rp-g && bash <scripts>/review-package <plan> 9c45535b93 71574a74cd`, then dispatch task reviewer (opus) with brief `task-4-brief.md`, report `task-4-report.md`, the diff. Fix loop resumes a fresh implementer (old agent ids don't survive) with brief + report + findings.
2. Task 5 (`task-5-brief.md`): docs `policies.md` + `approvals.md`, user guide under `shared/user-guide-content/` mirrored to `~/website/verifywise/content/user-guide/` (never commit website), integration test `Servers/tests/integration/policyApproval.test.ts`. Also carry deferred items: DB-backed cross-org checks for v1 routes; file deletion leaves no Pending request; docs show real v1 status codes (generated swagger lists only 200/500).
3. Run integration on scratch DB (`verifywise_it_rp_tenant`, runner pattern in memory [[local-integration-tests-scratch-db]]).
4. Final whole-branch review: `/code-review` (standing order) → fix → merge `origin/develop` (and check #5381 state; both touch `policyManager.utils.ts`) → full gates (Servers build/format/unit/integration, `generate:swagger`/`generate:endpoints` no diff, Clients typecheck/i18n:audit:strict/format/vitest, Semgrep 1.178.0 vs origin/develop) → push → open PR (standing permission once those pass; never merge). PR body: summary + "Release notes items" (status gate 400s on legacy PUT/POST for Approved/Published/Under Review; `/review/*` deprecated; POST /approval-requests refuses policy; file-delete request fix).
5. Then PR H, PR I (see prs-4 handover).

## Decisions already made — do not relitigate

- Decision 2 accepted: policies use approval workflows; Admin direct approve only without a usable workflow; retire `/review/*`; new policies Draft.
- **User 2026-11-14: "usable workflows only"** — a policy workflow counts only if active and every step has ≥1 approver. Seeded "Policy Approval" workflows (migration 20260413175412) have no approvers and orgs created later have none: ignored. No data migration; other entity types untouched.
- Status changes are blocked while a request is pending (single + bulk), not auto-withdrawn.
- The legacy status gate and the `POST /approval-requests` policy refusal count as authorization bug fixes on frozen endpoints (PR A precedent); call them out in release notes.
- `/review/*` deprecated via ADR 0001, behaviour unchanged; removal in a later PR.
- Transition table wired; the content-similarity and future-review-date rules in the same file are NOT wired.
- Requester who is also a workflow approver can decide their own request: workflow configuration, unchanged.
- Bulk assign reviewer mirrors create/update (owner excluded, no author rule); a policy owned by the chosen user ends up with no team members.
- Earlier decisions in prs-3/prs-4 handovers still stand.

## Traps and hard-won facts

- The audit page claimed seeded policy workflows have "an Admin approves" step; they have NO approvers (request would reach nobody; only admin override could decide). Verify seeds before relying on them.
- `npx jest` from Servers must carry `--testPathIgnorePatterns=/tests/integration/` (can wipe dev DB). Full suite: `npx jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --detectOpenHandles --forceExit --maxWorkers=2`.
- The SDD `task-brief` script extracted only the 3-line task text (spec lives in a separate plan section); I rebuilt briefs as Spec + constraints + task. Reuse the existing `task-N-brief.md` files.
- Postgres READ COMMITTED: a `SELECT … FOR UPDATE` with an `EXISTS` subquery re-reads the locked row but keeps the old snapshot for the subquery — lock first, query second (Task 2 fix).
- `workflow_id` must be a JSON number on submit (string → 400).
- Reviews were accurate; both Important findings (forged policy requests via the generic endpoint; snapshot race) were real. An automated security review also caught the advisor null-status fail-open.
- Task 4 added unsaved-changes tracking to the editor; if TipTap normalises content on load the policy may show dirty immediately and Submit stays disabled — needs a browser check.

## Open items

- Task 4 review — BLOCKING (next step).
- Task 5 — BLOCKING.
- Deferred minors (ledger, triage at final review; not blocking): delete reads pending without policy lock (submit racing delete → orphan request); non-string comment gets length message; success log before outer commit; approve ctrl re-queries entity info; pending query duplicated in status utils; unneeded lock on null status; untested unreachable bulk branch; policyApproval.ctrl imports policy.ctrl for helpers; generator rewrites a hand-written "**Deprecated.**" prefix; stale i18n key "Replaces existing reviewer assignments.".
- Deferred to PR H: bulk archive/set_reviewer write no policy history; `get_policy_review_status` advisor tool unimplemented.
- `notifyApprovalRequested` still gives use-case links for other non-use-case entities (pre-existing, not fixed).
- No browser verification yet (Task 4 report lists what to check).
- Extensions audit (verifywise-30): their PR D adds an organization argument to `sendSlackNotification`; if #5381 is open then, expect a small signature change there. Not ours.
- Leftovers from earlier: worktrees `~/verifywise-rp-e` (merged), `~/verifywise-audit-rp`; #5140 LL144 still open.
