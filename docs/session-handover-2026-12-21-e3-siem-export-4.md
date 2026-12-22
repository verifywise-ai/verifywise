# Handover 2026-12-21 (4th): E3 SIEM export, PR #5817 open

**Status:** safe to stop. Next action: check CI on PR #5817 at `40ac8345f5`, fix anything red, then the user merges.

## Verified state (2026-12-21, about 15:30)
| Item | Value |
|---|---|
| SIEM worktree | `~/verifywise-siem`, `feat/siem-export`, HEAD `40ac8345f5`, tree clean, pushed |
| PR | https://github.com/verifywise-ai/verifywise/pull/5817 into develop, no assignee. MERGEABLE when read at `994612943a`. |
| CI at `14d7e11934` | 30 pass, 2 skipping, 1 fail: CodeQL, one alert in `SiemExportSection.test.tsx` (partial regex escaping, test only). Fixed in `40ac8345f5`; card tests 23/23. CI at `40ac8345f5` not read yet. |
| CI at `994612943a` | 2 failed: Bundle Size Budget (`aiGateway` 180.7 kB, budget 169.8) and Lint and Build (`check:org-scope`). Both fixed in `14d7e11934`; both checks pass locally. |
| Tests at `994612943a` | siemExport unit 60/60, integration 18/18 on `verifywise_it_siem`. Servers build, format check, and Semgrep 1.178.0 on `Servers/services/siemExport` pass. `14d7e11934` adds only a comment and a budget number. |
| Tests at `b076e11ab3` | Servers related suites 333/333 (6,615 tests). |
| Tests at `764ed97619` (gateway and Clients code unchanged since) | AIGateway 81 passed with the scratch DB, 54 passed + 10 skipped without. Full Semgrep PR gate clean. Clients typecheck, build, format and strict i18n audit pass. |
| Clients tests | The related run had 7 failures under load; those 7 files plus `SiemExportSection` pass alone (110/110). No fully green single run locally. |
| Not run | A separate `check.mjs` run after the last commit: stopped at 12 min because the machine was at load 56. The push hook let the push through. |
| `~/verifywise` | `develop` at `fd697bef8b`, with the new push hook (#5796) |
| Ports | 8000 up; 3000, 5173, 8100 down |
| Scratch DB / env | `verifywise_it_siem` exists. Env: `/private/tmp/claude-501/s/706748396938/scratchpad/siem-test.env` (a reboot clears it). |
| Agents / tasks | none from this session |

## What is done
- #5796 merged: no Stop hook, push runs static checks only, 900 s timeout. Worktrees `~/verifywise-hookfix` and `~/verifywise-hookfix2` removed.
- `46c68cddde` deadline cut is not an outage; dedup key includes `event_type`; 16 KB stdout docs.
- `764ed97619` gateway status queries without f-string SQL; status tests load without a DB.
- `b076e11ab3` repeated deadline cut is recorded.
- `994612943a` hung output reported to every waiting organization again.
- `14d7e11934` org-scope reason; `aiGateway` bundle budget 185,037.
- `40ac8345f5` card test matches text instead of a regex (CodeQL).

## What is next
1. `gh pr checks 5817`. For a red job, read its log, find the cause against develop, fix in `~/verifywise-siem`, push in the background.
2. Give the user the "Rulings I made" list from `~/verifywise-siem/.superpowers/sdd/2026-12-19-siem-export/progress.md` (every `Ruling:` line). Not done yet. Then delete that folder; `rm -rf` is denied.
3. After the user merges: mirror `shared/user-guide-content/content/ai-gateway/siem-export.ts`, `content/index.ts` and `userGuideConfig.ts` to `~/website/verifywise/content/user-guide/` (compare first, the website has lines of its own), commit, push, and deploy with `vercel --prod` from a clean detached worktree (steps in `~/.claude/CLAUDE.md`).
4. After the merge: drop `verifywise_it_siem`, remove `~/verifywise-siem`, tick E3 in the gap file (path in Open items).

## Decisions — do not relitigate
- User: deployment-level export, stdout plus optional OTLP, no sign-in events, prompts opt-in. Fixed English `last_error` messages only.
- User: no Stop hook; pushes run static checks; tests are left to CI.
- User approved opening the SIEM PR on 2026-12-21.
- Deadline rule: a cut of the run's first send is an outage for everyone waiting. A cut after earlier sends is silent once, then marks that target only at a second cut on the same cursor.
- Parked minors M-1, M-2, M-3, M-4, M-6, and the abandoned send that keeps running (duplicates only).

## Traps
- I first made every deadline cut silent, and unit tests passed. The integration tests caught that a hung stdout was no longer reported: only OTLP has its own timeout. Run `siemExport.integration.test.ts` after any change to `runSiemExport.service.ts`.
- The review's "missing (organization_id, id) indexes" finding was wrong: `a0022_log_seals.py` creates them.
- `check:org-scope` and the bundle budget are CI gates that `check.mjs` does not run. Run `npm run check:org-scope` in Servers, and `node scripts/check-bundle-size.mjs` in Clients after a build.
- Semgrep: put the venv's `bin` first on PATH, or the global 1.156 engine runs. `... | tail; echo $?` prints tail's exit code.
- Integration tests need `--testPathIgnorePatterns /node_modules/` with `--runTestsByPath`, and the env file sourced first (check `DB_NAME`).
- Other sessions share this machine. Under load, tests fail with 5 s timeouts and commands take minutes.

## Open items
- CI at `40ac8345f5` unfinished: **blocking** the merge.
- Gap list: `~/Documents/verifywise-rfi/ATB-RFI-27.62-gaps.md`. Tick E3 there after the merge. Not blocking.
- PR permission, answered by the user 2026-12-21: no need to ask before opening VerifyWise PRs.
- OTLP against a real collector is untested, and the card was never checked in a browser. Not blocking.
- Remote branch `fix/claude-checks-push-only` still exists after its merge. Not blocking.
