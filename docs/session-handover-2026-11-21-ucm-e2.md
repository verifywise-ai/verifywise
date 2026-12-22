# Handover: Use cases + Models audit after G2 and E2, 2026-11-21 (evening)

Supersedes `docs/session-handover-2026-11-21-ucm-g2.md`. Ledger: memory `use-cases-models-audit-2026-11-17.md` + MEMORY.md line 9.

## Status
Safe to stop. Nothing of mine is running. Next action: triage the 4 remaining kept worktrees (`evidence-ai`, `mrm-ux`, `intake-fallback`, `5260`), starting with whichever bug is still live on develop.

## Verified state (2026-11-21)
| Item | Value |
|---|---|
| Open PRs (mine, this session) | #5459 E2 `fix/advisor-use-case-writes` c293d519b6; #5460 `fix/incident-owner-org-check` 783d189f73; #5461 `fix/vendor-cleared-fields` 4a7d66fc76. All MERGEABLE, local = origin, 0 unpushed, trees clean |
| Merged this session | #5458 G2 (develop 123cc843ba) |
| #5459 gates | Implementer: build 0, format clean, unit 758/758 suites 12566 passed 5 skipped, IT advisorUseCaseWrites 11/11, IT `advisor\|useCase\|projects` 16/16 suites 743/743, Semgrep 1.178.0 0 findings. Me: i18n:check-en OK, check:api-drift 997/997, IT tenant-isolation 62/62 suites 345/345 (run at c293d519b6) |
| #5460 gates (me) | build 0 TS errors, format clean, unit 756/756 suites 12517 passed, IT incidentOwner + incidentUpdate.concurrency 2/2 suites 7/7, Semgrep 0. New test fails without fix (1 failed / 4 passed) |
| #5461 gates (me) | build 0, format clean, unit 756/756 suites 12515 passed, IT vendorEmptyFields+vendors+vendors.riskSuggestions+user-deletion-fks 4/4 suites 13/13, Semgrep 0 |
| Not run | Clients gates on E2/incident/vendor (no Clients changes). Tenant-isolation on #5460/#5461 |
| Processes | None of mine. 2 vitest processes are another session's (`~/mp-07-mpcol`) |
| Scratch DBs | Dropped: `verifywise_it_ucm_a…g2`, `_pmm`. Kept: `verifywise_it_ucm_e2` (E2), `verifywise_it_incowner` (#5460/#5461); others belong to other work |
| Website repo | 5 guide files mirrored from develop, UNCOMMITTED (by rule): `ai-governance/intake-forms.ts`, `ai-governance/model-inventory.ts`, `compliance/adding-frameworks.ts`, `compliance/assessments.ts`, `getting-started/welcome.ts` |
| Main checkout `~/verifywise` | develop, behind origin/develop (not pulled); only pre-existing `.claude/` edits |

## What is done
- G2 review round 2: 329dda25b8 (5 nits fixed; legacy-route finding = decision 10, kept) → PR #5458 → merged.
- Guide mirror to website (G2 + #5422 pages), diffed first; uncommitted.
- E2 (U-M6) via subagent: 7a413ec740 (shared after-commit notices → `services/useCaseNotifications.service.ts`), b5e901598b (advisor use case writes through the service, real lists, legacy label mapping), c9f85366f6 (IT), c293d519b6 (7 review fixes) → PR #5459.
- Incident owner 500 (live since v2.6.6): 0a9793cde6, 075226162d, 783d189f73 (only a new/changed owner is checked) → PR #5460.
- Vendor cleared-field 500: 4a7d66fc76, split out of the incident branch → PR #5461. Old combined branch kept locally as `backup/incident-owner-before-split` (617593bd41).

## What is next
1. **Kept worktrees** (ask the user before discarding any): for each, check whether develop already fixed it; if still valid, port onto a fresh branch off develop (they are far behind, so cherry-pick/re-apply rather than merge), gate, `/code-review high`, fix, Semgrep, PR.
   - `~/verifywise-evidence-ai` (`fix/evidence-ai-file-access`, 2184 behind): file-access check on every file-id endpoint; 1 commit cc29fdd70e + 16 uncommitted files.
   - `~/verifywise-mrm-ux` (`fix/mrm-copy-and-modals`, 1020 behind): MRM copy/modal fixes + next-review-due backfill migration; 24 uncommitted files, 0 commits.
   - `~/verifywise-intake-fallback` (`feat/intake-keyword-score-fallback`, 842 behind): keyword score for forms with no LLM key; 3 commits (239fcd1194, 994989a3c6, 59fa7cd093), unverified.
   - `~/verifywise-5260` (`feature/5260-training-groups-ai-apps`, 845 behind): trainingAssignment.service + tests + plan/spec, 1 commit cc753683f7 + 6 uncommitted.
2. If the user wants a patch release for the incident bug (all releases v2.6.6–v2.6.9 affected): after #5460 merges, `verifywise-release` skill for v2.6.10 (What's new entry is features only, so likely none for a fix-only patch: ask).
3. Remaining audit modules (order not chosen): vendors, incidents, tasks, evidence hub, frameworks, training, intake, AI Gateway, Agent Control.
4. Worktree clean-up (user runs; `git worktree remove --force` is blocked for me): `~/verifywise-ucm-g2` then `~/verifywise-ucm-g` now (G2 merged; g2's Servers node_modules links to g). `~/verifywise-ucm-c` only after #5459 merges (ucm-e2 Clients node_modules links to it); `incident-owner` now has its own Servers npm ci.

## Decisions already made, do not relitigate
- Decision 10 applies to legacy `/api/modelRisks` too (formula + label 400); review flagged it as "legacy frozen" three times, dismissed each time. PR body says so.
- Intake: "send both, formula wins"; pre-deploy hand-picked suggestion levels are dropped at approval (noted in #5458 body).
- E2: advisor default status "Not started" (same as console); writes take the 5 form classifications, read filter takes all incl. GPAI/General Risk; old labels map Draft→Not started, Active/In Progress→In progress, Archived→Closed, Unacceptable risk→Prohibited; non-string filter matches nothing; summary keys renamed (no client reader).
- E2 `updateUseCaseAsUser` reads `getProjectByIdQuery` without the transaction while holding the row lock: same pattern as the console (`project.ctrl.ts:380`), left as is.
- Incident owner: check only when the sent owner differs from the stored one; clearing `assignee_id` on member removal is a follow-up, not done.
- One branch per fix: vendor fix split from the incident branch.
- PRs: I open them once review fixed + gates + Semgrep green; user merges; no test plan; unassigned.

## Traps and hard-won facts
- `npm run test:unit -- --maxWorkers=2 <pattern>` in Servers ran the FULL suite here (756 suites) for some patterns; fine but slow.
- An integration regex like `incident|vendor` matches dozens of suites (tenant-isolation, riskLinks); with output piped through `grep` it looked hung for 40 min. Use anchored `tests/integration/(a|b)\.test\.ts` and write the log to a file.
- Semgrep venv: `semgrep --version` prints the system 1.156.0 unless the venv's bin is FIRST on PATH. Current venv: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/c6361478-14c7-41fe-bee0-9093138874e5/scratchpad/semgrep-venv` (1.178.0). Scratchpads get wiped; recreate with `pip install semgrep==1.178.0`.
- Moving `requestCallerIsAdmin` to the start of intake approve broke `intakeForm.routingDecisions.test.ts` (its `rolePermissions.utils` mock lacks `roleHasPermission`); fixed by mocking `organizationAdmin.utils`. Any new early helper call breaks such mocks.
- `/code-review` can reset a worktree: check no tests run there first.
- IT wrappers: `~/verifywise-ucm-e2/.superpowers/ucm-e2/it-ucm-e2.sh`, `~/verifywise-incident-owner/.superpowers/incowner/it.sh` (DB `verifywise_it_incowner`).

## Open items
- #5459, #5460, #5461 awaiting merge: not blocking (user merges).
- Follow-ups listed in PR bodies, not blocking: MCP use case tools send only owner notice; classification eligibility unenforced on any create path; incident `assignee_id` not cleared on member removal; incident create checks refs outside its transaction; vendor assignee/reviewer not checked against org members (cross-org email leak, worth its own PR); other bad vendor values still 500; Shadow AI model risk level from data sensitivity; likelihood labels untranslated in project risk UI.
- G2 review nit not fixed: an old advisor `agent_update_model_risk` approval appending "Previous likelihood" can race a concurrent description edit (transitional only).
- Website mirror uncommitted (by rule); user deploys.
- 5 known riskLinks integration failures on develop: pre-existing.
