# Session handover — 2026-11-22 (vendors + incidents audits, PRs #5464–#5468)

## Status
Safe to stop. Nothing is running or uncommitted. Next action: get the user's answers to the two audit decision lists, then build the PRs (one at a time).

## Verified state (2026-11-22 evening)
| Item | State |
|---|---|
| origin/develop | `b1d6997ec1` (merge of #5468) |
| `~/verifywise` main checkout | on `develop`, **behind origin by 109**, user's own local edits + many untracked docs (not mine, leave them) |
| PRs | #5464, #5465, #5466, #5467, #5468 all **MERGED** |
| Worktrees (all clean, all pushed) | `~/verifywise-incident-perms` (fix/incident-permissions), `~/verifywise-incident-create`, `~/verifywise-training-adv`, `~/verifywise-vendor-members`, `~/verifywise-member-cleanup`, `~/verifywise-audit-vendors` (detached at d2dffe8548, used for both audits). Not removed: removing worktrees needs the user's OK. |
| Last gates (#5468 branch) | Servers unit 767/767 suites, 12721 passed / 5 skipped; incident IT 13/13 suites, 92/92; Clients vitest (touched dirs) 219/219; local shard 4/4 2753 passed; typecheck + format + i18n strict + Semgrep 1.178.0 = 0 findings. CI on #5468: CLEAN after a rerun of the flaky frontend shard 4. |
| Dev stack | backend :3000 and frontend :5173 **down** (not started this session) |
| Scratch DBs | mine dropped (`incaudit`, `incperms`, `devcheck`, `incident_create`, `member_cleanup`, `vendormem`). Others listed by `\l verifywise_it_%` belong to other sessions; leave them. |
| Website `~/website/verifywise` | remote **`github`**, `main` = `cc808df0` pushed. Two modified files there (`compliance/adding-frameworks.ts`, `reporting/generating-reports.ts`) and `.claude/` are **not mine**; leave them. **Not deployed:** last Vercel prod deploy was 4 days old; today's commits eb950939, b24452bf, 92d5fd4e, cc808df0 are not live. User runs `npx vercel --prod` (I may not). |
| Agents / background tasks | none running |

## What is done
- #5464 vendor assignee/reviewer/action-owner membership checks — merged.
- #5465 Advisor training tools via console path; gateway records `success:false` as failed; toolBridge drops `_` params; i18n key fix f4723ddce7 — merged.
- #5466 member removal clears incident owners — merged.
- #5467 incident references checked inside the create transaction, FK error → 400 — merged (develop merged in, clean).
- #5468 incident permissions: `incident.edit` (Admin, Editor, Reviewer) on PATCH + archive, `incident.delete` (Admin) on DELETE, Advisor incident tools precheck + recheck, migration `20261122180000` for custom roles, page read-only for roles without edit, docs + guide — merged. Commits 7adc3bf8d5, 238dcc2dea, 511da31f04.
- Website guide mirror for #5468: `cc808df0`.
- Vendors audit page: https://claude.ai/artifact/65Zxy8ng1okwxELmyi2AUy (42 findings, 14 decisions, PRs A–G).
- Incidents audit page: https://claude.ai/artifact/UFPFy2Vz4tDwDBwo9THhg7 (42 findings, 10 decisions, PRs A–F; A is now mostly done by #5468).

## What is next
1. Ask the user for the **14 vendors decisions** and **10 incidents decisions** (both pages say: reply "go with all" or name changes). Do not build before.
2. Vendors PRs A–G (A: writes incl. V-H1 Editor 500 and V-M7 empty PATCH 500; B server-owned risk level/score; C history/delete/restore; D Advisor via service + gateway passes role, also fixes incidents I-L7; E reminders; F Vendors page; G docs). Plan and IDs on the page; raw findings in session scratchpad `vendors-audit/` (may be wiped; the page is the durable copy).
3. Incidents PRs: remaining A part (approval-only `incident.approve` for Reviewers, server-set approver/date = decision 2; Home queue hides Auditor-assigned incidents), then B validation, C archive/delete/links, D critical workflow, E dates + people, F page.
4. Then the next audits in the user's order: evidence hub, tasks, training, intake, frameworks, AI Gateway, Agent Control.
- Method for each audit: two read-only code agents (backend, client) in parallel → my own HTTP probes as a throwaway `tests/integration/zz-audit-*.probe.test.ts` in `~/verifywise-audit-vendors` via an `it.sh` wrapper on a scratch DB → delete the probe file, drop the DB → publish an artifact page → memory file.

## Decisions already made — do not relitigate
- Branch per fix; never commit to develop; never merge PRs (user merges); open PRs myself after `/code-review` findings are fixed, gates and Semgrep are green, and the branch is pushed. No "Test plan" section, PRs unassigned, never mention AI.
- Priority order the user set: fixes first (done), then module audits in the order above.
- Reviewers keep `incident.edit` (the drawer is the only place approval is recorded); narrowing to approve-only is incidents decision 2, still open.
- `incident.delete` stays server/Advisor only; the page has no delete action. It's not in the client permission constants because a client test requires every listed key to be used in the UI.
- The incident lock design was dropped after 6 deadlock cycles; FK error → 400 instead. Possible follow-up: composite FK `(organization_id, assignee_id)` → `organization_members`.
- Website: commit directly to `main` on remote `github`; the user deploys.

## Traps and hard-won facts
- **Integration test pattern trap:** `--testPathPatterns` matches the absolute path. A worktree named `verifywise-incident-perms` made `[Ii]ncident` match *every* test, and the run OOM'd (exit 134). Anchor the pattern on `tests/integration/...`.
- **Tests that insert roles directly** must call `invalidateRoleMapCache()` and `invalidateRolePermissionsCache()`, or custom-role requests get 403 from stale caches.
- **Pre-existing failure:** `tests/integration/invitations.revokeRefused.test.ts` fails 6/6 on unmodified develop d2dffe8548 (empty Postgres error message). Not caused by our PRs.
- **Frontend CI shards** use `--reporter=blob`, so a failing shard log shows no test names. Run `npx vitest run --shard=N/4` locally, then rerun the job; shard 4 on #5468 was flaky.
- **Fresh worktree:** needs `npm ci` in both packages and `npm run build:tokens` in Servers before `tsc`, or you get palette module errors.
- Semgrep 1.178.0 venv lives in the session scratchpad (`semgrep-venv`); recreate with `python3 -m venv … && pip install semgrep==1.178.0` and put its bin first on PATH. Capture the exit code directly, not through `| tail`.
- **Shell chaining:** use `&&`, not `;`, after `cd`. An earlier `cd` to a missing worktree plus `;` ran `git checkout --detach` in `~/verifywise`. Already restored.
- **Large-diff `i18n:extract`** on Servers re-sorts the whole en.json locally. Add single keys by hand (en/de/fr) next to their neighbours.
- Both `/code-review` passes on #5468 found real issues the first implementation missed (Advisor bypass, Reviewer approval loss, custom-role grant gaps). Run the review; don't skip it on "small" permission PRs.

## Open items
- Two audit decision lists unanswered — **blocking** further audit PRs.
- Website not deployed (4 commits pending) — not blocking code work; the user must run the deploy.
- `~/verifywise` 109 behind origin — the user's checkout with local edits. Don't pull it without asking.
- Later items carried over: intake keyword fallback, #5260, stale agentToolMap names in 6 agents (incl. 6 fake incident tools), 5 riskLinks IT failures, NOT_VALIDATED MRM cadence, file access by permission key, composite FK follow-up, `removeUserById` stale org list, one-automation-action-per-event pattern (20 places). None blocking.
