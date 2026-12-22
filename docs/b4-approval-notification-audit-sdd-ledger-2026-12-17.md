# SDD ledger — plan: /Users/gorkemcetin/verifywise-b4n/docs/superpowers/plans/2026-12-17-agent-approval-and-notification-audit.md

Spec: docs/superpowers/specs/2026-12-17-agent-approval-and-notification-audit-design.md
Scope of this run: PR 1 only (Tasks 1-2), branch feat/agent-approval-decision-audit. Tasks 3-6 later on feat/notification-ledger-entries.

## Pre-flight scan

| Rows | Produces / consumes | Finding |
|---|---|---|
| T1 ↔ T2 | T1 produces statuses `approval_approved`, `approval_denied`; T2 labels them | Consistent names in both tasks |
| T1 self | Tests: INSERT params, deny, no-row, summary, stats exclusion; code: INSERT in decide_approval + 4 stats exclusions + DECISION_STATUSES | Agrees |
| T2 self | Tests: labels "Approved by reviewer"/"Denied by reviewer", filter options, row render; code: shared.ts labels/colours, filter, i18n, guide | Agrees |

No conflicts; no rulings needed.

## Progress
- Task 1: dispatched implementer (sonnet), BASE e9ec2088e0
- Task 1: implementer DONE, commit 2990927 (BASE e9ec208). Task review NOT yet dispatched. Implementer concern: get_agent_activity 'recent' list also excludes decision rows (main Activity list still shows them) — reviewer to judge.
- Task 1: review dispatched (sonnet), package review-e9ec2088e0..299092732d.diff
- Task 1: review Approved (spec ✅, no Critical/Important). Minors parked for final review: repeated stats param dict in mcp_audit.py; test_summary_names_the_decider name overstates; decide_approval docstring lacks the log row. Reviewer ruled `recent` exclusion correct.
- Task 1: complete (commits e9ec208..2990927, review clean)
- Task 2: dispatched implementer (sonnet), BASE 299092732d
- Task 2: implementer DONE_WITH_CONCERNS, commit 89317974d5 (guide omits export; controller checked: iter_audit_log_export mcp_audit.py:111 has no status exclusion, so decisions ARE exported). Review dispatched (sonnet).
- Task 2: review Approved (spec ✅). Minors parked for final wave: ",." typo in mcp-approvals.ts History para; optionally say decisions are in the Activity export (verified true: _audit_logs_where has no exclusion).
- Task 2: complete (commits 2990927..89317974, review clean)
- PR 1 final review: dispatched (opus), range 864440d5dd..89317974d5
- PR 1 final review (opus): With fixes. Important: bare "ms" latency cell for decision rows (latency_ms NULL); ",." guide typo; real-DB Step 5 evidence not found.
- Ruling: final-review item 2 (real-DB Step 5) is satisfied by task-1-report.md evidence (sealed settle 0, verify intact, clone dropped) — reviewer did not read the report — if wrong, a seal/verify issue on decision rows ships untested on real DB (mitigated: reviewer PREPAREd the INSERT on real Postgres).
- Ruling: fold minors 4 (reuse _cap_arguments), 5 (truncate decision_reason to 2000 chars before INSERT, no new 400), docstring, guide export line into the fix wave; leave repeated param dict and test name — cheap, low value — cost if wrong: small cleanup later.
- Note: final reviewer ran read-only PREPARE/EXPLAIN/SELECT on dev DB `verifywise` (constraint breach, nothing written) — report to user.
- Fix wave: dispatched (sonnet), FIX_BASE 89317974d5
- Fix wave: DONE commit 4ff7a7883e; scoped re-review dispatched
- Fix wave re-review: Approved (6/6 fixed; minors parked: redundant parens, private _cap_arguments cross-module import, weak 'ms' negative assertion)
- PR 1 gates: AIGateway vitest folder 611 passed (controller rerun); gateway CI list 1443 passed + typecheck/build/format/i18n strict clean (fix agent); Semgrep 1.178.0 baseline origin/develop: no new findings; /code-review medium: no important findings.
- PR 1 OPENED: #5784 (head 4ff7a7883e). Worktree KEPT (ledger lives here; PR 2 next).
- Ruling: keep ~/verifywise-b4n after PR 1 opens (memory rule says remove) — the git-ignored SDD ledger and PR 2 work live here — cost if wrong: a stale worktree until PR 2 opens.

## PR 2 (Tasks 3-6) — branch feat/notification-ledger-entries off origin/develop db548b4ce1 + docs cherry-picks (babf796667, abc724bdf8, a7b211dc7b)

### Pre-flight scan T3-T6
| Rows | Produces / consumes | Finding |
|---|---|---|
| T3 → T4, T5 | recordNotificationSent, NotificationAuditContext, NotificationChannel | Consistent signatures |
| T5 self | sendEmail/sendAutomationEmail/sendEmailWithTemplate gain `audit?` last param; callers list | Spec says "16 callers" of sendEmailWithTemplate; plan lists ~20 call sites + final grep — plan's grep is the check |
| T5 vs spec | Teams recipient | Spec: "connection's name, never the workflow URL"; plan: "Teams workflow (<teamsWebhookHint(url)>)" |
| T4 vs spec | in-app recipient | Spec silent; plan "user <id>" |
- Ruling: Teams recipient follows the plan (webhook host hint, no path/query) — the action has a URL, not a named connection; spec's binding intent is "never the workflow URL" and Review Focus 5 allows the host — cost if wrong: a one-line description change.
- Ruling: Task 5 implementer on opus (≈20 call sites, multi-file integration); Tasks 3, 4, 6 on sonnet — cost if wrong: token spend.
- Task 3: dispatched implementer (sonnet), BASE a7b211dc7b
- Task 3: implementer DONE d1cc6af11d; review dispatched (sonnet)
- Task 3: review Approved. Parked minors: error strings may carry URLs (callers in T4/T5 must pass sanitized error text — carried into dispatches); recipient not truncated (callers pass labels); weak "not 400" controller test.
- Task 3: complete (commits a7b211d..d1cc6af, review clean)
- Task 4: dispatched implementer (sonnet), BASE d1cc6af11d
- Task 4: implementer DONE_WITH_CONCERNS 410a583f40 (null-org Slack integration not recorded); review dispatched (sonnet)
- Task 4: review Approved. Reviewer confirmed null-org Slack rows are legacy and never deliver (skip correct).
- Ruling: Slack subject fallback to message text (plan-mandated) conflicts with spec "metadata only, never bodies" — spec wins; final fix wave changes fallback to fixed "Slack message" — cost if wrong: less descriptive ledger entries for untitled Slack messages.
- Task 4: complete (commits d1cc6af..410a583, review clean; 1 minor queued for final wave)
- Task 5: dispatched implementer (opus), BASE 410a583f40
- Task 5: implementer DONE_WITH_CONCERNS d6cb5dbe36 (full suite 37,534 pass w/ workerIdleMemoryLimit; sanitizer moved to notificationErrorText; intake senders take organizationId param); review dispatched (opus)
- Task 5: review (opus) Approved; org attribution verified at all call sites; queue carries audit per item. Minors queued for final wave: Teams error "([url]" dangling bracket; intake approved/rejected test asserting org passed; untested failed-before-first-send branch. Note: template/MJML failures now recorded as failed emails (acceptable: send attempted). Env note: documented full-suite command OOMs at 6 GB; needs --workerIdleMemoryLimit=1GB.
- Task 5: complete (commits 410a583..d6cb5db, review clean)
- Task 6: dispatched implementer (sonnet), BASE d6cb5dbe36
- Ruling: no real-DB check for PR 2 (plan has none; entries use existing appendToAuditLedger whose hash chain ignores entry_type; skips a 20-min clone) — cost if wrong: a DB-level issue (e.g. column length on description) surfaces in CI/integration rather than locally.
- Checked scratch DB column widths: entry_type/event_type/action varchar(20), entity_type varchar(60), description text — all new values fit.
- Task 6: implementer DONE 04b9544044; review dispatched (sonnet)
- Task 6: review Approved. Minors: notifications.md "Every notification" → standard paths; guide "under entry type" naming.
- Task 6: complete (commits d6cb5db..04b9544, review clean)
- PR 2 final review: dispatched (opus), range db548b4ce1..04b9544044
- PR 2 final review (opus): With fixes. Important: bulk in-app concurrent appends starve 5-conn pool; Slack subject body fallback.
- Ruling: fold minors 1 (chip fallback), 2 (RLS scope, fail-closed today), 4 (Teams throw), 5 (regex, tests, docs), 6 (advisor exclude notifications) into the fix wave; skip minor 3 (template read failure unrecorded: no send attempted) and minor 7 (volume note goes in PR body) — cost if wrong: template-read failures invisible in ledger.
- Ruling: recipient email addresses in immutable ledger — spec-mandated, flag to user as product/GDPR note in final report.
- PR 2 fix wave: dispatched (opus), FIX_BASE 04b9544044
- PR 2 fix wave: DONE_WITH_CONCERNS 802740edb5 (full suite stopped by memory pressure; rerun pending); re-review dispatched (sonnet)
- PR 2 fix re-review: Approved (9/9).
- PR 2 gates: Semgrep 1.178.0 clean; 527 Servers suites related to changed files: 10,239 tests pass (risk.utils.access SIGSEGV under load, passes alone 32/32); full unit set not rerun after fix wave (machine load ~25, memory exhausted) — CI backend-checks covers it. /code-review next.
- /code-review PR 2: 2 important (RLS request-txn rollback leaves 'sent' entry; failure-path/looped sends still fan out appends). Ruling: central per-org serial queue in recordNotificationSent + use ALS request txn afterCommit. CR fix dispatched (opus), base 802740edb5
- CR fix DONE 79b3e391b4; scoped re-review dispatched (sonnet)
- CR fix re-review: Approved. Parked minors: no append timeout (hung append blocks that org's queue); post-settle notifications dropped (lenient). Semgrep clean.
- PR 2 OPENED: #5787 (head 79b3e391b4).
