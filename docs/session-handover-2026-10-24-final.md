# Session handover: PR batch merged, cleanup, next = security/approvals fixes (2026-10-24 final)

Follows `docs/session-handover-2026-10-24-late.md` (now fully closed out).

## Status

Safe to stop. Next action: open a PR for `fix/lifecycle-detach-and-report-delete` (item 1 below) after merging develop into it and re-running gates. The user asked to open PRs for the priority list, so a PR is authorized for each item, but /code-review comes first, every time.

## Verified state (live commands at handover)

| Item | State |
|---|---|
| origin/develop | `e31e0b5ab` (merge of #5111) |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, 0 unpushed. Tracked changes: only `.claude/scheduled_tasks.lock`, `.claude/settings.json` (not ours, present at session start) |
| Worktrees | only `~/verifywise` and `~/verifywise-evidence-ai` (`fix/evidence-ai-file-access` @ `cc29fdd70`, 0 unpushed, **16 uncommitted/untracked files = review-fix WIP, keep**; its node_modules symlink into `~/verifywise/{Clients,Servers}/node_modules`) |
| `origin/fix/lifecycle-detach-and-report-delete` | `b8646b591`, 8 commits ahead of develop. `git merge-tree` against develop `e31e0b5ab`: **clean, exit 0**. Not in develop. No worktree |
| `origin/fix/ll144-stance-pdf-leaks` | `e70e197f5`, not in develop, no PR |
| Running processes | none on 3000/5173/8000/8100 |
| Disk | 57 GiB free (was 10 GiB at session start) |
| Gates this session | Only on the branches that are now merged (numbers in the PR sections of `docs/session-handover-2026-10-24-late.md`; #5109 last commit: Servers build OK, format-check clean, unit suite 508/508 suites, 7563 passed, 5 skipped; #5110/#5111: Clients typecheck 0 errors, format-check clean, i18n strict 0 gaps; Semgrep 1.178.0 0 findings on #5110). **No gates run on develop `e31e0b5ab` itself or on the lifecycle branch this session.** |
| Dev DB | Not touched this session. Migration `20261024001244` (#5109, DG demo cleanup) is merged but **not applied locally** |

## What is done (this session)

- All 7 PRs MERGED 2026-10-24: #5104 semgrep SARIF, #5106 risk suggestions use description, #5107 intake layout, #5108 agents links, #5109 DG out of demo (+ `f2749c21c` dropped unused DG demo narrative/registry plumbing), #5110 e2e deployed-target guard, #5111 Ioana Polmolea expert card
- #5110 = salvaged #5045 commits (`ec44ee9a5`, `cd391b2c9`, `2f12c0985` → `a35a8c949`, `dac1d5fd2`, `674f7f5cc`) + review fixes `7d8158876`. Dropped `ed607225a` (edited `deploy-to-production.yml`, deleted on develop)
- #5111: Ioana first in Start here "Your experts" (`Clients/public/images/ioanapolmolea.jpg`), all expert photos CSS grayscale, row wraps
- Issue #5105 closed (by user)
- Worktrees removed: v1-e2e, file-delete-fixes, ll144-leaks, test-db-guard, ll144-12b, pr5045, agents, dg-seed, e2e-guard, ioana, risk-desc, semgrep-sarif, issues. All their branches still exist locally and on origin
- Disk cleanup: npm/uv/brew/pip caches, Docker build cache + unused images + ALL unused volumes (anonymous and the 22 named ones: atlas_*, supabase_*civiclens, uptime_mongo_data, ddev-* — user said remove), all iOS simulators, Xcode DerivedData + iOS DeviceSupport (user ran the rm)

## What is next — user's priority list, in order

1. **Lifecycle detach + report delete** — `fix/lifecycle-detach-and-report-delete` (`b8646b591`). Reviewed in an earlier session (see `docs/session-handover-2026-10-18.md`). Steps: `git worktree add ~/verifywise-lifecycle origin/fix/lifecycle-detach-and-report-delete` (checkout as local branch), `npm ci` or symlink node_modules from `~/verifywise`, merge `origin/develop`, run gates (below), /code-review, push, PR. Overlap: it and `fix/ll144-stance-pdf-leaks` both edit `deleteReportByIdQuery` in `Servers/utils/reporting.utils.ts`; whichever merges second resolves the conflict. Its own known follow-ups (not done): File Manager upload accepts any `source` (`Servers/controllers/fileManager.ctrl.ts:237`); lifecycle phase/item delete hard-deletes linked files; lifecycle writes have no role check; lifecycle attachFile cross-org check exists only on the leaks branch.
2. **Approval email links** — approvers land where they can't act; the controller passes the request id as a use-case id; file approvals link to a non-existent `/approval-requests/:id`; `notification.service` `getApprovalContext` joins a nonexistent `ar.requester_id` (unverified against the DB). Source: `docs/session-handover-2026-10-20-badge-migration.md`.
3. **Approvals admin override UI + UX leftovers** — override exists only in the API (`override:true` + `step_number` + comment, perm `approvalRequest.admin`). UX findings 4–8: stale `votedStepId`, rejected-step chip, non-voters shown "Pending", "Approvers" label not `t()`, two toast systems. Review leftovers: override leaves others Pending; normal double-submit can hit the next step; admin gets 409 not 403 after override. Source: `docs/session-handover-2026-10-20-approvals-split.md`.
4. **RBAC** — ~169 write routes still have no role guard (core writes done in #5055); `GET /api/logger/logs` returns the tenant log to any org member (`Servers/utils/logger.util.ts:31`). Source: `docs/session-handover-2026-10-20-rbac.md`, memory `rbac-core-writes-2026-10-20.md`.
5. **Dashboard metrics cache** — the frontend localStorage cache is not scoped per org/user and not cleared on logout (code-confirmed 2026-10-20). Source: `docs/session-handover-2026-10-20-badge-migration.md`.

Gates per branch (from the package dir, never root):
- `cd Servers && npm run build && npm run format-check && npm run test` (`npm run test` excludes `tests/integration/`; NEVER `npx jest <pattern>` without `--testPathIgnorePatterns=/tests/integration/`, it wiped the dev DB once)
- `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npm run build`
- Semgrep 1.178.0 with `--baseline-commit origin/develop` (see Traps)

## Decisions already made — do not relitigate

- The 5 items above are the current priority, in that order; the rest of the backlog stays listed, not dropped (user).
- PRs: open them when the user has asked for the work; summary only, no test plan, never assigned, never mention AI. /code-review before every PR, no exemptions.
- Don't comment on #4806 or tick its boxes. #4806 is done except #5106 (merged); approval SLA/escalation item = ignore.
- Data Governance (16) is never seeded into demo data; its demo narrative and registry demo plumbing are deleted (merged).
- Ioana's name is "Ioana Polmolea" (earlier notes said "Yoana"); same role as Ulas and Gorkem; expert photos are grayscale via CSS.
- Canary workflow skips with a warning while `CANARY_BASE_URL`/secrets are unset (kept deliberately; failing every 30 min was worse). Docker-hostname stacks count as "deployed"; `E2E_ALLOW_DEPLOYED_SETUP=1` overrides.
- `~/verifywise-evidence-ai` WIP stays untouched until the user picks it up.

## Traps and hard-won facts

- **Semgrep version:** every `semgrep-venv` in old scratchpads is 1.156.0; CI pins 1.178.0 (`.github/workflows/semgrep*.yml` `SEMGREP_VERSION`). Build a fresh venv, `pip install semgrep==1.178.0`, and put its `bin` FIRST on PATH, or the global 1.156 engine is used and `--version` lies. Capture semgrep's own exit code, not `| tail`'s.
- `git cherry` / `--is-ancestor` say "not merged" for squash-merged branches; check `gh pr list --head <branch> --state all` and content diffs before calling a branch unused. My first per-commit check on pr5045 wrongly said `ec44ee9a5` was in develop (bad multi-file pathspec); the aggregate `git diff origin/develop HEAD -- <files>` was right.
- `gh pr list --state open` returned `[]` right after a re-login while PRs existed — they had in fact all been merged minutes earlier. Verify with `gh pr view N` before concluding anything.
- `rm -rf` is hook-denied; ask the user to run it with `!`. `gh issue close` was blocked by the auto-mode classifier; user ran it.
- Auto mode classifier can reject `gh pr create`/issue writes; the user can approve or run them.
- Worktree node_modules are symlinks; check `readlink` before removing a worktree that others point into. `~/verifywise-vk-chips2` no longer exists (old symlinks into it were already dangling).
- `docker volume prune -f` on Docker 29 removes only anonymous volumes; named ones need `docker volume rm`.
- i18n: proper names shown in the UI need identity entries (`"Name": "Name"`) in de/fr/es in `Clients/src/i18n/translations.ts`, or `i18n:audit:strict` fails.

## Open items (backlog — not blocking unless marked)

Unmerged branches (pushed, no PR):
- LL 144 stack: `feat/ll144-self-service-module` (main checkout), `feat/ll144-module-and-stance-fixes`, `feat/ll144-task-13`, `fix/ll144-stance-pdf-leaks`, `feat/ll144-generation` (Task 11 live run parked by user). Next: 13b → 14 → plan 3. Ledgers: `.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/progress.md`, `.superpowers/sdd/2026-10-14-bias-module-generation/progress.md`
- `fix/test-db-guard` (guards tests from wiping the dev DB)
- `fix/evidence-ai-file-access` + uncommitted WIP in `~/verifywise-evidence-ai`; also evidence-AI router has no role checks
- `chore/debora-one-fix-to-all` local only, obsolete except as history
- Stale remote `fix/approval-feedback-ux` — delete only on user OK

Bugs / gaps not started:
- Streamed AI Gateway requests not recorded in spend/budgets (BaseHTTPMiddleware cancels the finally write)
- Advisor attach-file can rewrite a stance PDF's source
- DailyRotateFile async write errors reach a tenant winston logger with no 'error' listener
- Gateway: VirtualKeys chip colour from translated label (grey in de/fr/es); null endpoint ids treated as a restriction; key with all endpoints inactive shows "Active"
- Intake follow-ups: FieldEditor debounce, formula picker Escape, intake email mjml; AI intake deferred gaps (memory `old-session-handovers.md`)
- `install.sh logs -f` never exits; `Servers/Dockerfile.dev` `npm install` fails on `@types/mjml-core@~5.4`
- Index user columns on gateway spend/guardrail logs; optional email on MCP guardrail disable-via-edit
- A judge that fails every call still shows the eval run as completed

Needs the user:
- Confirm prod `JWT_SECRET` rotation (old secret in git history since June). Not verified
- Rotate OpenRouter key `sk-or-v1-969e…` (flagged July). Not verified
- Silent revert of July PRs: next restore = #4322
- Release: much merged since v2.6.3, incl. DG cleanup migration `20261024001244` that runs on deploy (its `down` is a no-op) and intake migration `20261024110000` (flips saved alignment left → center, `down` no-op)
