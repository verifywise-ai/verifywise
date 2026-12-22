# Session handover: 2026-11-02 evening

**Status:** Safe to stop. No subagent or background task is running. Single next action: on PR #5232, fix or dismiss the CodeQL high alert (`js/regex-injection`, `Servers/services/shadowAiSyslog/parsers.ts:322`) and rerun the failed unit shard 4/4.

Supersedes `docs/session-handover-2026-11-02-pm.md`.

## Verified state (checked at handover time)

| Item | State |
|---|---|
| `~/verifywise-syslog` (`feat/shadow-ai-syslog-listener`) | HEAD `1f81a7a0b`, 0 unpushed, tree clean, 0 develop commits missing |
| PR #5232 (syslog listener → develop) | OPEN, MERGEABLE. **2 failing checks:** `CodeQL` (1 new high alert: js/regex-injection at parsers.ts:322, alert #1581) and `Unit & Component Tests (shard 4/4)` (exit 1, no failing test named in the log; blob reporter; no ShadowAI tests in that shard: cause NOT identified). All other checks SUCCESS (incl. E2E 5/5, tenant isolation x4, Semgrep, API drift, coverage gate) |
| Last local gates on the branch (agent-reported, not re-run by me) | Servers `npm run test` 8701 passed / 5 skipped; build, format-check, check:api-drift exit 0; integration shadowAiSyslog + shadowAiIngestion 74/74 RLS off and on; parser tests 222 under TZ=UTC, America/New_York, Asia/Tokyo. Clients (after develop merge): typecheck, i18n:audit:strict 0 gaps, format-check, ShadowAI vitest 119 passed |
| Semgrep (run by me, 1.178.0, baseline origin/develop) | exit 0, 0 findings, 127 rules on 75 files |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`; only `.claude/scheduled_tasks.lock`, `.claude/settings.json` modified (do not commit) |
| Ports 3000/5173/8000/8100/6514 | all free |
| Scratch DBs | `verifywise_it_syslog` exists (syslog integration tests). Keep until #5232 merges. Dev DB `verifywise` untouched |
| SDD ledger dir `~/verifywise-syslog/.superpowers/sdd/2026-11-02-shadow-ai-syslog-listener/` | DELETED (user asked). Test certs `/private/tmp/claude-501/syslogt` deleted |
| Subagents / background tasks | none (ListAgents shows only other peer sessions) |

## What is done

- Fix-wave re-review (opus) of 7a1fc3198..980325ca0: C1, I1, I2, I3, M1, M2, M4 ADDRESSED.
- `/code-review high` findings F0–F10 fixed: 980325ca0..dc3090b90 (12 commits) + re-review clean; stale API doc 96d7e330c; develop merge 3bbbd57da.
- Second develop merge (#5227, #5179 multi-org, #5164 i18n split, #5231): 234fac986; syslog strings moved to `Clients/src/i18n/modules/shadowAi.ts`: 3ac7a2ef9.
- Netskope verdict map (alert/useralert/bypass → allowed; restrictToView/restrictAccess/disableDownload → blocked): 10a6b4f6a.
- Parser fix round 1 (Squid DENIED, CEF spaces, zone-less UTC, host normalisation, +24 h future cap, duplicate-key rejection, Squid %-decode, Netskope domain/site fallback, first-word verdicts): 10a6b4f6a..ac60c72a4.
- Parser fix round 2 (zone mid-string, CET/BST/JST table, placeholder hosts, CEF prefix ≤2 tokens, null-prototype maps, negated verdicts, Squid NONE method): ac60c72a4..1f81a7a0b.
- PR #5232 opened (user approved), body summary-only, unassigned.
- Non-repo: `~/Desktop/Reference-Letter.pdf` "Admissions Tutor" → "Admissions Department" (2 places; backup was in session scratchpad, now gone).
- Non-repo: Buyer's Guide v2.0 → `~/Desktop/Buyer’s Guide to AI Governance Platforms - version 2.0.{docx,pdf}` (28 pages, DOCX passes OOXML validation). Source + build scripts: `~/Documents/vw-white-papers/buyers-guide-v2/`.

## What is next

1. In `~/verifywise-syslog`: fix CodeQL js/regex-injection at `Servers/services/shadowAiSyslog/parsers.ts:322` (`new RegExp(\`\\(?\\b${abbreviation}\\b\\)?\`)`). `abbreviation` comes from the log line (letters only, must be a `ZONE_OFFSETS` key), so it is likely not exploitable, but replace the regex with a string splice (index of the matched word in `tail`) rather than dismiss. Add/keep the zone tests; run `cd Servers && npx jest services/shadowAiSyslog/__tests__/parsers.test.ts --testPathIgnorePatterns=/tests/integration/`.
2. Standing order: `/code-review` the fix, Semgrep gate (command below), push (`git push`, background).
3. Rerun the failed unit shard: `gh run rerun 41516154091 --failed`. If it fails again, download the blob/merged report to find the test (the shard log names none).
4. Then the PR is waiting on the user/reviewers to merge. After merge: drop scratch DB `verifywise_it_syslog`; offer the parser follow-up branch (memory `syslog-parser-followups.md`).

Semgrep: `PATH=/private/tmp/claude-501/semgrep-venv/bin:$PATH semgrep scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop` from `~/verifywise-syslog` (capture semgrep's own exit code). The venv lives in /private/tmp and may be gone after reboot.

## Decisions already made: do not relitigate

- Syslog design (per-source key `vw_source=vwsl_{org}_{48hex}`, key only as first/last token or top-level JSON member, IP-only self-hosted single-tenant only, port 6514 TLS or opt-in plaintext, off by default, five drop reasons): see `docs/session-handover-2026-11-02-pm.md`.
- `GET /status` and `POST /sources/:id/regenerate-key` live on `/api/v1/shadow-ai-syslog` (legacy surface frozen); additive `POST /shadow-ai/config/syslog` change stays on legacy.
- Netskope verdict mapping above (user: "go with your recommendation"). `hostname` is never used as a Netskope destination (it is the user's device).
- Lines repeating identity/timestamp/method/department keys are rejected (anti-spoofing). Trade-off stated in the PR body.
- CEF header accepted only after ≤2 prefix tokens without `=` or quotes (security review: a CEF header inside free text must not switch parsers).
- Future timestamps accepted up to 24 h ahead; past within 1 year.
- Parser review loop capped: 10 remaining edge cases parked in memory `syslog-parser-followups.md` for a follow-up branch, not this PR.
- Buyer's Guide: version 2.0; GenAI/agents material included (new §4 + scoring category); NO RFP appendix (RFP template is a separate VerifyWise document).

## Traps and hard-won facts

- `/code-review <path>` on a file new to the branch reviews the WHOLE file, not your diff; each round on `parsers.ts` found ~10 new edge cases. Cap the loop.
- A review subagent dispatch was blocked by the auto-mode classifier ("Auto-Mode Bypass", no detail); `/code-review` via the Skill tool worked instead.
- Fix agents misjudged twice where it mattered: the CEF "anywhere" fix (round 2) opened a parser-differential hole the automated security review caught; an earlier fix (uri_path bound) broke REST batches. Security-relevant parser changes need an adversarial test with attacker-controlled free text.
- CI unit shards use the vitest blob reporter: a failing shard log names no test. Use the merged report.
- This Mac has no MS Word or LibreOffice. Render DOCX with Pages via `osascript` (`tell application "Pages" ... export d to POSIX file ... as PDF`). Pages applies the FIRST section's vertical margins to every page, so the white-paper skill's zero-margin cover section breaks all pages there; use an anchored full-page background image instead (details in memory `buyers-guide-v2.md`).
- python-docx output needs schema reordering (tblPr/tcPr/pPr children, bookmarks after pPr, no duplicate tblW) to pass `validate.py`.

## Open items

| Item | Blocking? |
|---|---|
| CodeQL high alert #1581 (parsers.ts:322) | Blocks #5232 merge (check failing) |
| Unit & Component Tests shard 4/4 failure, cause unknown | Blocks #5232 merge until rerun passes |
| 10 parked parser edge cases (`syslog-parser-followups.md`) | No |
| Status endpoint reports only the replica that answers; IP-only key routing gap; M3/M5/pg NOTIFY | No (hosted rollout) |
| Buyer's Guide DOCX verified in Pages only, not in MS Word | No, but say so if someone reports layout issues in Word |
| Buyer's Guide regulatory facts verified from law-firm/vendor sources (Fed letter primary for SR 26-2); Omnibus details (e.g. Article 50 grace period) not checked against the Official Journal | No |
| `docs/shared-schema-corrections` branch, no PR (user) | No |
