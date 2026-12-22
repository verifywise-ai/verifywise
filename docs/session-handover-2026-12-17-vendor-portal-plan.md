# Handover: D2 CI fix, approval notices fix, vendor portal plan (2026-12-17)

## Status
Safe to stop. No code work in progress. Next action: when the developer starts the vendor portal, build from the two Desktop files (below); nothing else is pending from this session.

## Verified state
| Item | Value |
|---|---|
| `~/verifywise` | `develop` @ 6fdb0f1294; tracked changes `.claude/settings.json` (M) and `.claude/scheduled_tasks.lock` (D) were there at session start, not mine; 285 untracked (handover docs etc., by convention) |
| Worktrees | only `~/verifywise`. `~/verifywise-d2` and `~/verifywise-approval-ctx` removed |
| PR #5778 (D2 tool roles) | MERGED (061ad5be31); CI fix commit 4b88a20326 |
| PR #5782 (approval notices) | MERGED (c90e21b6b8); final checks pass=19 skipping=1 |
| PR #5781 (Copilot own app registration) | MERGED (0ee5b81768); checks pass=30 skipping=2; guide mirrored by another session (website 12a005e5) |
| Website `~/website/verifywise` | `main` @ 12a005e5, 0 ahead / 0 behind `github/main`; my D2 guide commit 7c4014bf deployed (`/user-guide/ai-gateway/mcp-tool-roles` returned 200); deploy worktree removed |
| Gates | none run at handover: no uncommitted code. Last gates per PR are in CI (numbers above) |
| Processes / subagents | none of mine running (ListAgents shows only peer sessions) |
| Dev DB `verifywise` | read-only queries only; integrity checked after an accidental full jest run: 4 orgs, 15 users, 6 approval_requests, 12 projects (unchanged) |

## What is done
- D2 PR #5778 CI: org-scoped tables + aiGateway budget 173884 (4b88a20326); merged; guide mirrored and deployed (website 7c4014bf).
- Microsoft SSO state/nonce: already fixed in 65fc3a15de (2026-11-28); stale memory removed.
- Dashboard cache (#5575) and approval links (#5547): already fixed.
- Approval notices: `getApprovalContext` joined `ar.requester_id` (no such column) so file-approval, step-progress and rejection notices never sent; fixed to `requested_by` + requester skipped in `notifyStepApprovers` (9e63da322f, c90e21b6b8, PR #5782, merged).
- Vendor portal plan reviewed, decided with the user, consolidated and independently cross-checked. Deliverables on `~/Desktop`:
  - `Vendor portal - implementation plan.md` (source of truth)
  - `Vendor due diligence questionnaire - draft.md` (signed off)
  - `Vendor portal plan - review and revisions.md` (merged into the plan; user may delete)

## What is next
- Nothing blocking. The user sends the two Desktop files to their developer.
- If asked to build the vendor portal: read the plan file, then `memory/vendor-portal-plan-decisions-2026-12-17.md`; 3 PRs, start with PR 1 (`feature/vendor-assessments-portal`).

## Decisions already made — do not relitigate
All vendor portal decisions are in `~/.claude/projects/-Users-gorkemcetin-verifywise/memory/vendor-portal-plan-decisions-2026-12-17.md` and the plan file. Headlines:
- Built-in extension `vendor-assessments`, off by default; niche features default to extensions (memory `feedback_niche_features_as_extensions.md`).
- Reuse intake builder/renderer components in a vendor mode; not the intake tables.
- No template versions; 4 tables; contact on the assessment; suggestions in `vendor_risk_findings`.
- Rules-first risk suggestions; LLM optional, off by default.
- Admin + Reviewer decide; approve `Reviewed`, reject `Requires follow-up`; reassessment via vendor `review_date`.
- Header token `type: "vendor_portal"` (no cookie); token in URL fragment; landing shows masked email only; HMAC codes; 30-day invitations (approved).
- Uploads 10 MB / 100 MB; vendor files out of File Manager; no malware scanning, stated.
- Data never removed by default; separate retention setting, off.
- All events to the audit ledger; no personal data in ledger entries; downloads logged; ledger off = works normally.
- Deleting a vendor with assessments refused; enabling refused without FRONTEND_URL and email.
- Seeded template: 23 questions, 30 risks, middle answers flag; no regional frameworks.
- Later: MCP read-only, LLM reading of evidence, several contacts. Cross-customer vendor accounts off the roadmap.

## Traps and hard-won facts
- zsh: `$M:shared/...` is parsed as a modifier ("bad substitution"); write `${M}:...`. Unquoted `--include=*.spec.ts` in zsh fails with "no matches found", leaving the file list empty, and `jest --runTestsByPath` with no paths ran the WHOLE Servers suite (287 suites failed for lack of `.env`/DB in the worktree). Quote globs; guard `[ -n "$F" ]`.
- `/code-review low <path>` from a session on `develop` reviewed nothing (ran in `~/verifywise`, 2 tool calls, "(none)"). Check its transcript before trusting an empty result.
- Tenant isolation `regression-suites` logs hundreds of `ECONNREFUSED 6379` (Redis) on PASSING runs too (707 on #5778's green run). Not a signal. `file-manager.test.ts` `afterEach cleanupDatabase` 5 s timeout flaked once on #5782; rerun passed.
- `gh run list --branch develop` for the tenant isolation workflow has no `regression-suites` job; compare with a PR's green run instead.
- Unit tests mocking `sequelize.query` hid the bad `requester_id` column for months; a real-DB query (`SET search_path TO verifywise;`) found it in seconds.
- The repo's ISO 42001 annex numbering differs from the published standard (third party = A.11 in repo, A.10 in the standard; no impact-assessment or incident control in the annex).
- The original vendor plan PDF was moved off the Desktop during the session; the independent review could not compare against it.

## Open items
- Not blocking: `notifyStepApprovers` uses workflow-template approvers, not the per-request snapshot (`approval_request_step_approvals`); notices can go to the wrong people if a workflow changes after a request is created.
- Not blocking: ISO 42001 annex numbering mismatch vs the standard (above); not raised as an issue.
- Not blocking (D2, parked for the user): cool-down re-check for queued calls; default `MCP_ARGUMENT_CHECK_WORKERS` 2 vs 3; monitor keys refused on ambiguous names; cancelled request kills a healthy worker; submitter not notified of approve/reject.
- Not blocking: public SSO org names (from the IDOR work) and the user guide overhaul decision remain open in memory.
