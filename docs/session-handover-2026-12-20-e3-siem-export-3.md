# Handover 2026-12-20 (3rd): E3 SIEM export + the checks-hook slowdown

**Status:** safe to stop; nothing running. Next action: fix the hook PR's two review findings (the user applies the patch: hook files are deny-listed for Claude), open that PR, then push SIEM `ac14765c0e` and finish SIEM (/code-review, Semgrep, gates, PR).

## Verified state (2026-12-20)
| Item | Value |
|---|---|
| SIEM worktree | `~/verifywise-siem`, `feat/siem-export`, HEAD `ac14765c0e`, tree clean, **1 commit unpushed** (`origin` at `ddf6bb6d6f`). The user rejected the push because the old push hook took 11+ minutes. |
| SIEM checks at ac14765c0e | Static check (patched check.mjs, no tests): 7/7 PASS in 22 s. siemExport unit tests (runSiemExport, events, outputs): 45/45. Integration `tests/integration/siemExport.integration.test.ts`: 18/18 on `verifywise_it_siem`. `helm template` with lagSeconds 0 / 120 / "" renders "0" / "120" / no var. |
| SIEM: not run at ac14765c0e | Full Servers unit suite on its own, Clients `npm run build`, AIGateway pytest (the subagent ran it at ddf6bb6d6f: 64 passed), Semgrep, `/code-review` of the full range. |
| Hook fix worktree | `~/verifywise-hookfix2`, `fix/claude-checks-push-only`, HEAD `fcf44ef15f`, pushed, clean. **No PR yet.** `/code-review` found 2 Important issues (below). |
| Old hook branch | `~/verifywise-hookfix`, `fix/claude-checks-stop-hang` `3f805c5d5a`, pushed, superseded. Delete the worktree and the remote branch. |
| Scratch DB / env | `verifywise_it_siem` exists. Env `/private/tmp/claude-501/s/706748396938/scratchpad/siem-test.env` (a reboot clears it; it is the env block of `.github/workflows/backend-checks.yml` with DB_NAME=verifywise_it_siem and LOG_SEALS_TEST_DB_NAME=verifywise_it_siem). |
| Running agents / tasks | none |

## What is done
- SIEM final fix wave (opus subagent): `6050e91ec9` xmin visibility guard and the 10 s send floor, `522c4ffdac` OTLP in gzip chunks and prompt content parts redacted, `afb7d7ae54` per-source staleness with a lag-aware count and `oldest_waiting_at`, `ddf6bb6d6f` docs. Report: `.superpowers/sdd/2026-12-19-siem-export/final-fix-report.md`.
- SIEM re-review (opus): Ready with fixes. I-1 (frozen rows) fixed by me in `ac14765c0e`, together with M-5 (docs: only write transactions) and M-7 (empty lagSeconds). The other minors are parked with rulings in `progress.md`.
- Hook: `fcf44ef15f` removes the Stop hook. The push hook runs only prettier, typecheck, eslint and the i18n audit; tests run with `check.mjs --tests`. The user applied the patch.

## What is next
1. **Hook review fixes.** Findings: (a) `claude-checks.mjs` ~l.357: when a step finds no time left, check.mjs returns "no time left before the deadline". That matches /no time left/, so the hook writes no `pushcannot` marker, and every retry of the same state is blocked again. (b) The 300 s timeout may be too short on a cold or busy machine. Fix both by keeping develop's `BUDGET_MS = 840_000` and the 900 s timeout in settings.json (the static checks take about 25 s, so the old ceiling costs nothing), and by matching only the hook's own "no time left in this hook" string. Write it as a patch in the scratchpad, `git apply --check` it on `~/verifywise-hookfix2`, and have the user run `git -C ~/verifywise-hookfix2 apply <patch>`. Then you commit and push, and open the PR into develop (summary only, no test plan, no assignee).
2. After the user merges it and `~/verifywise` pulls develop, push SIEM: `git -C ~/verifywise-siem push` (background). Until then the old hook takes 10-15 min per push; `CLAUDE_CHECKS_OFF=1` at session start avoids it.
3. SIEM: run `/code-review` once on `8aec45fe01..HEAD`, then Semgrep 1.178.0 (build a venv in the scratchpad), then the gates: Servers `npm run build`, `npm run format-check`; Clients `npm run typecheck`, `npm run build`, `npm run format-check`, `npm run i18n:audit:strict`; AIGateway pytest `tests/test_siem_export_status.py tests/test_log_seals.py`.
4. Open the SIEM PR into develop without asking (user rule). List every `Ruling:` line in `progress.md` under "Rulings I made" in the final message, then delete `.superpowers/sdd/2026-12-19-siem-export/`.
5. After merge: mirror `shared/user-guide-content/content/ai-gateway/siem-export.ts`, `content/index.ts` and `userGuideConfig.ts` to `~/website/verifywise/content/user-guide/` and deploy from a clean worktree. Drop `verifywise_it_siem`, remove `~/verifywise-siem`, and tick E3 in `~/Desktop/ATB-RFI-27.62-gaps.md`.

## Decisions — do not relitigate
- The earlier SIEM decisions (deployment-level Helm, stdout + OTLP, no sign-in events, fixed English `last_error`, and the others): see `docs/session-handover-2026-12-19-e3-siem-export-2.md` and `progress.md`.
- The gateway returns per-source `oldest_waiting_at`; a source warns only after its events have waited 15 min. This was the implementer's call beyond the ruling, and the re-review accepted it.
- Parked minors M-1, M-2, M-3, M-4 and M-6 (rulings in `progress.md`).
- **Hook (user, 2026-12-20):** "we made a mistake with this hook". No Stop hook; push runs static checks only; tests are left to CI or `--tests`. Supersedes `fix/claude-checks-stop-hang`.
- `.claude/hooks/**`, `scripts/claude/check.mjs` and `.claude/settings.json` are deny-listed for Claude, and a "yes" from the user does not lift that. Write a patch in the scratchpad and have the user run `git apply`. Don't apply it via Bash yourself.

## Traps
- `vitest related` follows imports. Every `src/i18n/modules/*.ts` reaches `translations.ts`, then `useTranslation`, and from there most screens, so one string change runs 728 of 1,199 Clients test files.
- `! cmd` typed inside a pasted multi-line `!` block is shell negation: `! cd x && git commit` skipped the commit. Give the user ONE command per `!` line.
- After `/clear` the session id changed (`761080c0` → `1c580bc7`); hook state is per session id in `~/.cache/claude-checks`. Subagent transcripts live under the NEW id's `subagents/` folder.
- Under load, the full runs report crashed test workers (SIGSEGV) and 5 s timeouts. `UnifiedSidebar.test.tsx`, `intakeLiveChecks.ctrl.test.ts` (37/37 alone) and `useCaseTemplates.route.test.ts` are unrelated to this branch.
- `rm -rf` is denied; use a new folder name instead.
- Guide files under `shared/` fail prettier on develop too. Never prettier them.
- From PostgreSQL 9.4 on, freezing a row keeps its original xmin, so `age(xmin)` goes negative after about 2^31 xids (this was I-1).

## Open items
- Hook PR review findings (a) and (b): **blocking** that PR.
- SIEM `ac14765c0e` unpushed; SIEM /code-review, Semgrep and the full gates not run: **blocking** the SIEM PR.
- Parked SIEM minors M-1 to M-6 (except M-5): not blocking.
- OTLP header and URL wiring against the real exporter is untested, and the card was never checked in a browser: not blocking.
