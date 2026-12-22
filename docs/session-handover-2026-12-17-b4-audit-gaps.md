# Handover 2026-12-17: B4 part 3 (approval decisions + notification audit)

> **FINAL UPDATE 2026-12-17: B4 part 3 DONE.** #5784 (c00fe79538) and #5787 (5558030f53) merged; guide mirrored and deployed (website 560e4dbf); scratch DBs verifywise_it_b4_* and role vw_anchor_test dropped. Open: user decision on storing recipient email addresses in the ledger.

## Status

**UPDATE 2026-12-17 (end):** PR 2 = **#5787 OPEN** (head 79b3e391b4; Tasks 3–6 + final-review fix wave + /code-review fixes: per-org serial ledger queue, request-transaction afterCommit). PR 1 #5784 CI all green. Worktree `~/verifywise-b4n` REMOVED; full ledger with every ruling: `docs/b4-approval-notification-audit-sdd-ledger-2026-12-17.md`. Left: watch #5787 CI (full Servers unit set was not run locally after the fix wave — machine was out of memory; 527 related suites passed); after merges mirror guide files `ai-gateway/mcp-audit.ts`, `ai-gateway/mcp-approvals.ts`, `settings/organization-settings.ts` to the website and deploy; drop scratch DBs `verifywise_it_b4_seals`, `verifywise_it_b4_anchor`, `verifywise_it_b4_anchor2`, role `vw_anchor_test` (no longer needed).

**UPDATE 2026-12-17 (later):** Tasks 1–2 reviewed + approved, final whole-branch review (opus) fixes in `4ff7a7883e` (null latency shows "—", args capped via `_cap_arguments`, reason cut to 2,000 chars, guide typo + export line), re-review approved, gates green, Semgrep clean, /code-review clean. **PR 1 = #5784 OPEN**, branch pushed. Next: PR 2 (Tasks 3–6) per section 4 below; ledger in the worktree has every ruling. Guide mirror of `mcp-audit.ts` + `mcp-approvals.ts` after #5784 merges.

Safe to stop. No agents running. Next action: dispatch the **task review for Task 1** (commit `299092732d`), then Task 2, following the SDD ledger.

## Verified state

| Item | Value |
|---|---|
| Worktree | `~/verifywise-b4n`, branch `feat/agent-approval-decision-audit` (off develop `864440d5dd`) |
| HEAD | `299092732d` |
| Unpushed | 4 commits; branch NOT on origin yet |
| Tree | clean |
| Gateway tests | `test_mcp_approval_decision_audit.py` + `test_agent_policy_scope.py` + `test_mcp_audit_export.py`: **73 passed** (needs CI env vars, see Traps). Implementer reports the full CI list passed (1,440 + 43). |
| Real-DB check | done by implementer on a clone of `verifywise_it_b4_seals`: approve/deny rows written, sealed with settle 0, verify = intact; clone dropped (confirmed: no `verifywise_it_b4_audit`) |
| Servers / Clients gates | not run (Task 1 is gateway-only; Clients/Servers have no node_modules in this worktree yet) |
| Dev servers | none listening |
| Dev DB | not touched |
| PR #5763 | MERGED 2026-12-16; its guide mirror is LIVE (website `ef1213d3`, done by someone else) |

## What is done

- `cf46ca1227` design doc: `docs/superpowers/specs/2026-12-17-agent-approval-and-notification-audit-design.md`
- `a88cfe2952` + `e9ec2088e0` plan: `docs/superpowers/plans/2026-12-17-agent-approval-and-notification-audit.md`
- `299092732d` Task 1: `decide_approval` inserts an Agent Control log row (`approval_approved` / `approval_denied`, decider name + reason in `result_summary`, `metadata` {approval_id, decided_by, decision_reason}) in the same transaction; four stats queries exclude `DECISION_STATUSES`; docs in `agent-control.md` and `AIGateway/CLAUDE.md`. **Not yet reviewed.**

## What is next

Ledger (source of truth): `~/verifywise-b4n/.superpowers/sdd/2026-12-17-agent-approval-and-notification-audit/progress.md` (task briefs and reports are in the same folder).

1. Task 1 review: `bash <sdd skill>/scripts/review-package <plan> e9ec2088e0 299092732d`, dispatch the task reviewer with brief `task-1-brief.md`, report `task-1-report.md`, and the package. Have it judge the implementer's concern below.
2. Task 2 (Activity labels "Approved by reviewer" / "Denied by reviewer", filter, de/fr/es, guide `mcp-audit.ts` + `mcp-approvals.ts`). Needs `npm ci` in `~/verifywise-b4n/Clients` (never symlink node_modules).
3. Final whole-branch review → /code-review → gates (Clients typecheck/build/format/i18n strict; gateway CI list; Semgrep 1.178.0) → push → open PR 1.
4. PR 2 (Tasks 3–6, notification ledger entries) on new branch `feat/notification-ledger-entries` from origin/develop with the docs commits cherry-picked.
5. After each PR merges: mirror changed guide files to `~/website/verifywise` (remote `github`), deploy from a clean worktree.

## Decisions already made — do not relitigate

- **B4 part 3 scope = bare RFI minimum (user).** RFI 6.4 names prompts, agent actions, decision traces, system notifications. Two real gaps: people's approve/deny on agent actions (mutable, unsealed, deleted by cleanup) and system notifications (no record at all). Those two are the whole of part 3.
- **Dropped (user agreed):** retention lock, legal hold, locking the app ledger, prompt logging on by default. The RFI asks how immutability is guaranteed; tamper-evident + recorded retention answers it.
- **Two PRs:** PR 1 gateway decisions, PR 2 notification ledger entries. Order: decisions first.
- **Decisions go in the sealed Agent Control log** (not the ledger, not a new sealed table).
- **Notifications go in the existing audit ledger** as new `entry_type` `notification`, **metadata only** (channel, recipient, subject, related item, sent/failed); never bodies, webhook URLs or tokens; recipients stored as email addresses.
- **Organization passed explicitly** to email senders (≈20 call sites), not read from AsyncLocalStorage: the email queue drains other callers' items, so context could mis-attribute an org.
- **Not recorded:** expired-undecided approvals, password-reset emails, orgs with the ledger off.
- Plans run subagent-driven; never ask the mode.

## Traps and hard-won facts

- **Gateway pytest needs CI env vars** or collection fails with a pydantic ValidationError: `DB_USER=test DB_PASSWORD=test DB_HOST=localhost DB_PORT=5432 DB_NAME=verifywise_test AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!' OPENAI_API_KEY=sk-test` (from `.github/workflows/aigateway-checks.yml`). Python: `~/verifywise/AIGateway/venv/bin/python`.
- **`createdb -T verifywise_it_b4_seals` takes ~20 minutes** (921 MB template). Budget for it in PR 2 real-DB checks.
- `sendEmail` providers can return `{ error }` without throwing; `notificationService.ts` checks `result.error`. Plan Task 5 records those as failed.
- `event_logs.event_type` is a fixed enum (Create/Read/Update/Delete/Error); `audit_ledger` columns are free text, so the `notification` type needs no migration. Ledger readers don't branch on `entry_type`.
- Grep for the customer name in committed docs: the word "RFI" itself matched once in the plan's own rule line; reworded. Check with `grep -i -E "atb|alberta|rfi"` before every commit.
- Buyer's answers to questions are due Dec 18; RFI closes **Dec 31, 2026 17:00 MST**.

## Open items

- **Task 1 implementer concern (review it, not blocking):** `get_agent_activity`'s `recent` list also excludes decision rows (the brief's exclusion covered all its queries); the main Activity list still shows them. Probably fine since `recent` sits beside counts, but the reviewer should decide.
- Scratch DBs still to drop when B4 is done: `verifywise_it_b4_seals`, `verifywise_it_b4_anchor`, `verifywise_it_b4_anchor2`, role `vw_anchor_test`. Keep `verifywise_it_b4_seals` until PR 2's real-DB checks are done.
- Unrelated: large-export limits for the Agent Control export (nginx 120 s, axios blob in memory) still need the user's decision.
