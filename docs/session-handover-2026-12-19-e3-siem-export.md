# Handover 2026-12-19: E3 SIEM export (RFI gap)

**Status:** safe to stop. Next action: dispatch the Task 3 reviewer, then the Task 2 fix round, then Tasks 4-8 (subagent-driven).

## Verified state (2026-12-19, end of session)
| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-siem`, `feat/siem-export` (off develop 8aec45fe01) |
| HEAD | `8589a0c114`, pushed (0 unpushed) |
| Tree | clean (tracked files) |
| Servers siemExport unit tests | 3 suites, 30/30 pass (events, config, outputs) |
| Servers `tsc --noEmit` | exit 0; prettier clean on services/siemExport |
| Gateway pytest | test_siem_export_status.py + test_log_seals.py: 62 passed, 1 warning |
| Scratch DB | `verifywise_it_siem` (local Postgres, trust auth as `postgres`), gateway at a0025, tables in schema `verifywise` |
| Running agents / processes | none |
| Not run | Clients gates (no Clients change yet), full Servers suite, integration tests (Task 4 adds the first) |

## Source of truth
- Ledger (every ruling, task state): `~/verifywise-siem/.superpowers/sdd/2026-12-19-siem-export/progress.md`
- Spec (user-approved): `docs/superpowers/specs/2026-12-19-siem-export-design.md`; plan: `docs/superpowers/plans/2026-12-19-siem-export.md` (8 tasks)
- Briefs/reports/review diffs: same `.superpowers/sdd/2026-12-19-siem-export/` folder. Shared context for every subagent: `common-context.md`.
- Test env file: `/private/tmp/claude-501/s/706748396938/scratchpad/siem-test.env` (CI test values; scratchpad may be cleared by a reboot: values are the env block of `.github/workflows/backend-checks.yml` with DB_NAME=verifywise_it_siem, plus LOG_SEALS_TEST_DB_NAME=verifywise_it_siem).

## What is done
- Spec + plan: 9ea29d8bbf, 4c093653cc (+ plan edits c427211bd0, 52ee3e0cea)
- Task 1 gateway tables a0025 + `siem` block on /log-integrity: ff3f8e7e3c, fix c87d4c935d — reviewed, complete
- Task 2 event builders: a58be24dce — reviewed, fix round 1 PENDING (findings file below)
- Task 3 config + stdout/OTLP outputs: 8589a0c114 — NOT reviewed yet

## What is next
1. Review Task 3: `bash <sdd skill>/scripts/review-package <plan> a58be24dce 8589a0c114`, dispatch reviewer (sonnet) with task-3-brief.md, task-3-report.md, the diff, common-context.md.
2. Task 2 fix round 1: fresh sonnet implementer with task-2-brief.md, task-2-report.md and `task-2-review-1-findings.md` (4 items: 256 KB guarantee for every field, common fields must win over row keys / ledger `event_type` → `ledger_event_type`, shrink largest field first, redactSensitiveInfo on prompt text). Then scoped re-review.
3. Tasks 4 (export run, opus), 5 (worker schedule), 6 (Helm/Compose), 7 (card), 8 (guide + docs), then final whole-branch review (opus), /code-review, Semgrep, gates, PR.

## Decisions — do not relitigate
- Deployment-level (Helm), stdout JSON lines + optional OTLP; off by default. Per-org extension deferred.
- No sign-in events: RFI 6.4 scope is prompts, agent actions, decision traces, system notifications. User rule: if the RFI doesn't ask for it, don't build it.
- Prompts sent as stored (after guardrail masking), only with `includePrompts`; responses, tool results (`result_response`), guardrail `matched_text` never sent.
- Agent Control: event at the call + `agent_action_final` at seal (rows change until sealed).
- Status lives in the gateway `/log-integrity` response (Admin + Auditor), tables in gateway migration a0025 (like the locked copy).
- `last_error` = fixed English messages only, never exception text (security review). Unreadable SIEM status → `{"enabled": true, "status_unavailable": true}`, card says so.
- Prompts additionally pass `redactSensitiveInfo` (security review ruling).

## Traps
- Gateway tables and `aigateway_alembic_version` live in schema `verifywise`, not `public` (information_schema queries must not filter `public`).
- sdk-logs 3.1.1: batch `forceFlush` and `SimpleLogRecordProcessor` swallow failed exports; outputs.ts uses a collecting processor calling `exporter.export` directly.
- zsh: `grep --include=*.ts` without quotes fails ("no matches found") and an empty file list makes jest run the WHOLE unit suite. Quote globs.
- The tenant-isolation coverage audit lists 32 gateway tables as uncovered locally (CI DB has no gateway tables); `ai_gateway_siem_export_progress` follows `ai_gateway_log_exports` precedent (orgScopedTables.json only).
- The repo's Stop hook runs unit tests of changed files: it fails while an implementer is mid-TDD (RED tests). Not a defect.

## Open items
- Task 1 deferred minors: AIGateway/CLAUDE.md Last Updated bump; "with nulls" test doesn't assert waiting is None (non-blocking).
- Task 3 concern: OTLP network failure path tested only with a stub exporter (non-blocking).
- After merge: mirror guide to website + deploy; drop `verifywise_it_siem`; remove worktree; tick E3 in `~/Desktop/ATB-RFI-27.62-gaps.md`.
