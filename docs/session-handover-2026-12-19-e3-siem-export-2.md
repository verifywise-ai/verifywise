# Handover 2026-12-19 (2nd): E3 SIEM export (RFI gap)

**Status:** safe to stop. All 8 tasks are built, reviewed and pushed. The final whole-branch review (opus) returned **With fixes**: 0 Critical, 6 Important. Next action: send ONE opus fix subagent `.superpowers/sdd/2026-12-19-siem-export/final-review-findings.md` plus the ledger's final-review rulings.

## Verified state (2026-12-19)
| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-siem`, `feat/siem-export` (merge base with develop `8aec45fe01`) |
| HEAD | `ca36736643`, pushed, 0 unpushed |
| Tree | clean |
| Gates (push hook at ca36736) | Servers tsc, eslint, unit: PASS. Clients prettier, typecheck, eslint, i18n strict (de/fr/es 0 gaps): PASS |
| Known gate failures, not from this branch | Root `CLAUDE.md` fails Servers prettier, and develop's copy fails the same check (`--write` reflows 185 lines; not done). Clients `UnifiedSidebar.test.tsx` and `LLMKeys.test.tsx` time out in the 615 s full run but pass 152/152 alone. The hook lets the same state through on the second push. |
| Integration | `tests/integration/siemExport.integration.test.ts` 15/15, three runs (implementer's report, Task 4 fix round) |
| Scratch DB | `verifywise_it_siem` exists (local Postgres, trust auth as `postgres`), gateway at a0025, gateway tables in schema `verifywise` |
| Env file | `/private/tmp/claude-501/s/706748396938/scratchpad/siem-test.env` (exists; a reboot clears it; it is the env block of `.github/workflows/backend-checks.yml` with DB_NAME=verifywise_it_siem and LOG_SEALS_TEST_DB_NAME=verifywise_it_siem) |
| Running agents | none. The final review finished; its findings are in `final-review-findings.md`. It also ran: siemExport unit 40/40, SiemExportSection 12/12, integration 15/15. |
| Not run | Semgrep, `/code-review`, full Servers unit suite on its own, `Clients npm run build` after Task 8's fix (the implementer reports it passes) |

## Source of truth
- Ledger: `~/verifywise-siem/.superpowers/sdd/2026-12-19-siem-export/progress.md` (every ruling, deferred minor and task state)
- Spec: `docs/superpowers/specs/2026-12-19-siem-export-design.md`. Plan: `docs/superpowers/plans/2026-12-19-siem-export.md`
- Briefs, reports, findings and review diffs are in the same `.superpowers/sdd/2026-12-19-siem-export/` folder

## What is done
- Spec + plan: 9ea29d8bbf, 4c093653cc, c427211bd0, 52ee3e0cea
- Task 1 gateway tables + `siem` status block: ff3f8e7e3c, c87d4c935d
- Task 2 event builders: a58be24dce + fix 99c64bb4ec (size bound, common fields win, prompt redaction)
- Task 3 config + stdout/OTLP outputs: 8589a0c114 + fix 665d6d9517 (listener leak)
- Task 4 export run: de3cb78ccd + fix a7115e6577 (every waiting org marked when an output fails; each org guarded)
- Task 5 worker schedule: 600c690d89
- Task 6 Helm/Compose + deployment docs: b364b8025f + fix 07f8a40dbd
- Task 7 card section: d00ba20c9b
- Task 8 guide + technical reference: 2600e3359c + fix ca36736643

## What is next
1. Send ONE opus fix subagent the whole list in `final-review-findings.md` (Important 1-6 plus the minors the ledger rulings include), with the four `Ruling:` lines after "FINAL REVIEW" in `progress.md`. The list touches the gateway (lag-aware `waiting`, so the gateway also needs `SIEM_EXPORT_LAG_SECONDS` in Helm, Compose and docs), the run service (per-source staleness inputs, error clearing, xmin visibility guard, a 10 s send floor, new unit tests with mocked `sequelize.query`), `outputs.ts` (OTLP chunks of about 4 MB plus gzip), the card, and the guide.
2. Then ONE scoped re-review (sonnet or opus) over `ca36736643..HEAD`. Residual findings: park them with rulings in the ledger; there is no second wave.
3. `/code-review` once, on the full range `8aec45fe01..HEAD`.
4. Semgrep 1.178.0. No pinned venv is kept, so build one in the scratchpad.
5. Gates: Servers `npm run build` + `npm run format-check`; Clients `npm run typecheck`, `npm run build`, `npm run format-check`, `npm run i18n:audit:strict`; AIGateway pytest `tests/test_siem_export_status.py tests/test_log_seals.py`.
6. Open the PR into develop. Per the user's rule, open it once reviewed with gates and Semgrep green, without asking. Summary only, no test plan, no assignee, no customer names.
7. List every `Ruling:` line from the ledger under "Rulings I made" in the final message, then delete the workspace `.superpowers/sdd/2026-12-19-siem-export/`.

## Decisions — do not relitigate
- Deployment-level (Helm), stdout JSON lines + optional OTLP, off by default. Per-org extension deferred.
- No sign-in events: the RFI asks for prompts, agent actions, decision traces and system notifications only.
- Prompts are sent as stored (after guardrail masking) plus `redactSensitiveInfo`, and only with `includePrompts`. Responses, tool results and guardrail `matched_text` are never sent.
- Agent Control: one event at the call plus `agent_action_final` at seal.
- `last_error` holds only fixed English messages: "Could not send to the container log output", "Could not send to the OTLP collector", "Could not read the {source} records", "Stopped at a ledger entry whose hash was not finished". Never exception text.
- Once an output fails in a run, nothing more is sent in that run, and every org/source with rows waiting gets the failure message.
- `send` is bounded by the run's time budget (45 s); a timeout counts as a failed send.
- The card shows the stale warning only when the oldest `last_success_at` is over 15 min AND something is waiting (idle orgs don't refresh `last_success_at`).
- `SIEM_EXPORT_ENABLED` is required on the backend (schedules the job), the worker (runs it) and the gateway (status).
- `agent_action_final` may exceed the row limits by one seal.

## Traps
- `/clear` or a session end stops subagents mid-edit. The Task 4 fix implementer was stopped this way and left uncommitted work. Resuming the same agent with SendMessage worked.
- The repo's Stop and push hooks run tests of changed files. They fail while an implementer is mid-TDD (RED) or mid-edit (prettier on an uncommitted file), and full runs time out on unrelated Clients and Servers tests under load. Rerun the named files alone before believing a failure.
- Gateway tables are in schema `verifywise`; Servers sets `search_path TO verifywise` per connection (`Servers/database/db.ts:134`).
- The ledger is hidden from the app role by RLS, so the start id and the reads are per org with `set_config('app.current_org', …, true)`.
- sdk-logs 3.1.1 `forceFlush` and `SimpleLogRecordProcessor` swallow failed exports. `outputs.ts` uses its own collecting processor that calls `exporter.export`.
- Helm `| default N` turns 0 into N (fixed for `lagSeconds`).
- zsh: unquoted `--include=*.ts` fails, and an empty jest file list runs the WHOLE unit suite. Quote globs and never run plain `npx jest <pattern>`.

## Open items
- Final review Important 1-6: **blocking** (see `final-review-findings.md`). The worst are 1 and 2: the card shows false status for any org with an idle source, and a read error never clears.
- Deferred minors (all in the ledger; the final review triages them): Task 2 fitLine 20-pass guard; Task 3 parse-then-emit, severity pass-through and OTLP constructor untested; Task 4 shared `remaining` starves later sources, seal with zero rows, pinned cursor gets last_success_at, order-dependent integration tests, pending-hash re-recorded, duplicated doc comment, markWaiting pins startId; Task 5 invalid config leaves an old scheduler, worker handler untested, stack not logged; Task 7 weak error-mapping tests; Task 8 Servers/CLAUDE.md row alignment. Not blocking unless the final review says so.
- ⚠️ Guide claim "holds nothing back from database cleanup" has not been checked against the retention code (the final review is asked to check it).
- OTLP header and URL wiring against the real exporter package is untested (the tests use an injected exporter).
- After merge: mirror `shared/user-guide-content/content/ai-gateway/siem-export.ts`, `content/index.ts` and `userGuideConfig.ts` to `~/website/verifywise/content/user-guide/`, then deploy from a clean worktree. Also drop `verifywise_it_siem`, remove the `~/verifywise-siem` worktree, and tick E3 in `~/Desktop/ATB-RFI-27.62-gaps.md`.
