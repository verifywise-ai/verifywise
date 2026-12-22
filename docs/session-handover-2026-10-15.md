# Handover — 2026-10-15 (v2.6.1 release fix, CI speed-ups, VCEL license; LL 144 parked)

## Status
Safe to stop. Single next action: rule on the LL 144 plan 2 Task 5 import conflict (below), then resume Task 5. Do it OUTSIDE auto mode (auto mode blocks subagent dispatch).

## Verified state (checked at handover)
| Item | Value |
| --- | --- |
| Main checkout | `~/verifywise` on `feat/ll144-self-service-module` @ `40e77ff61`, 0 unpushed |
| Main checkout changes | `M .claude/settings.json` (7 read-only allow rules added this session, NOT committed — tracked file, commit or drop); `?? Servers/services/biasAudit/applicability.test.ts` (Task 5 RED test, uncommitted); other untracked files are older docs/research |
| LL 144 module tests | `cd Servers && npm run test:unit -- utils/biasAudit services/biasAudit structures/NYC-Local-Law-144` → `Test Suites: 1 failed, 11 passed, 12 total; Tests: 157 passed, 157 total`. The 1 failed suite is the uncommitted `applicability.test.ts` (cannot import `./applicability`, expected RED) |
| Fix worktree | `~/verifywise-dockerfix` on `ci/warm-pr-caches` @ `d5afe0ad7`, clean, 0 unpushed |
| Open PRs | #4988 `ci/single-sbom-asset` (4ba838883) checks pass=8; #4990 `ci/warm-pr-caches` (d5afe0ad7) checks pass=8. Both unreviewed, not merged |
| Merged today | #4982, #4983, #4984, #4985, #4986 (by me, with user approval); #4987 (license) merged by the user |
| Release | v2.6.1 tag → `92ce1bdae` (master). Build run 38679599371 success in 4.9 min; images v2.6.1 + latest, amd64+arm64; Helm chart published |
| Production deploy | Run 38680032251 FAILED: `dial tcp ***:22: i/o timeout`. Same failure on v2.6 (7 Oct). User knows; prod not updated |
| master protection | required approvals = **0** (user lowered it to merge #4983; not restored) |
| Dev servers | none running (3000/5173/8000/8100 down) |
| Not verified | Clients gates on the LL 144 branch; full Servers suite; SBOM fix (#4988) only fully testable on the next release |

## What is done
- Release image build fix: `Servers/Dockerfile` copies MCPServer to `/app/MCPServer/` — #4982 (develop), #4983 (master).
- Release workflow: native arm64 + parallel per-image jobs, tags only after all pass — #4984, #4985. 60 → 4.9 min.
- v2.6.1 re-released on `92ce1bdae`; release notes rewritten with a summary (humanized) + #4982–#4985 added.
- PR checks: tenant-isolation split into 3 jobs, E2E 3→5 shards, npm/pip caches in E2E — #4986 (ef558549b). ~9.5 → ~8 min.
- License: BSL 1.1 → VCEL 1.0 (VerifyWise Ltd., England & Wales law, £100 cap, hello@verifywise.ai), FAQ rewrite, README notice — #4987 merged.
- LL 144 plan 2: Task 2 complete (dccf155..c021c67), Task 3 complete (c021c67..40e77ff). Ledger has details.

## What is next
1. **LL 144 Task 5 (blocking the plan).** Ledger: `.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/progress.md` (last lines). Conflict: brief's `Servers/services/biasAudit/applicability.ts` imports `Predicate` + `LL144_QUESTIONS` from `Servers/structures/NYC-Local-Law-144/`, but plan 1's `services/biasAudit/__tests__/moduleIndependence.test.ts` ("imports nothing from outside this module") forbids any import that leaves `services/biasAudit/`. Options: (a) implementer's suggestion — pass the question list in: `applicableQuestions(questions, answers, scope?)`; (b) narrow the independence test to allow the static question-set directory. Before ruling, grep the later briefs (`task-4/6/7/9/9b/10/11-brief.md` in the workspace) for imports of the question set — if many need it, (b) avoids threading `questions` everywhere. Ledger the ruling, then resume via `superpowers:subagent-driven-development`. Also note: amendment T5's "all 13 keys" = 13 total questions; only 9 carry predicates.
2. Merge #4988 and #4990 when the user approves.
3. Decide on `.claude/settings.json` change in the main checkout (commit on a chore branch, or `git checkout -- .claude/settings.json`).

## Decisions already made — do not relitigate
- v2.6.1 re-tagged (option 1), not v2.6.2: nothing usable shipped under the first tag.
- Release workflow keeps the name "Build and Push Images to GitHub Container Registry": `deploy-to-production.yml` triggers on it by name.
- Duration-balanced E2E sharding was tried and dropped (branch `ci/balance-e2e-shards` deleted): per-file times swing ±40–70% between runs, slowest shard 7.9 → 8.0 min.
- Python SDK and GitHub Action in `EvalServer/` stay Apache-2.0 (user decision).
- License governing law = England and Wales ("UK" is not one jurisdiction); cap £100.
- PR-checks speed-up plan: `docs/plans/2026-10-15-pr-checks-speedup.md` (its status line was NOT updated — user rejected that edit; items 1–2 are in fact done in #4986).
- All LL 144 rulings in the plan ledger and `amendments.md` stand (incl. T9/T11 note: `createRunQuery`/`createStanceQuery` no longer take version args).

## Traps and hard-won facts
- **Auto mode blocks subagent dispatch** ("Data Exfiltration" / "Auto-Mode Bypass"). Leave auto mode for LL 144 plan execution. `disableAutoMode` was removed from `~/.claude/settings.json` this session (auto mode works again).
- **Permission prompts outside auto mode come from compound shell commands** (loops, `$(...)`, `cd &&`). Plain read-only commands never prompt. User was frustrated by this — see memory `feedback_simple_commands_fewer_prompts`.
- **`deploy-to-production.yml` fires on ANY successful run of the release workflow name.** Never test release-workflow changes under that name; use a renamed copy (done for #4984).
- **master enforces reviews for admins** (`enforce_admins: true`); `gh pr merge --admin` works on develop but not master. Authors cannot approve their own PRs (gh runs as the user).
- **GitHub caches are only shared from the base branch.** E2E is PR-only, so its caches never existed on develop — hence #4990.
- **Local tag was stale**: `git rev-list v2.6.1` showed e59a474 while the remote tag was ddb689c6e. Always `git fetch --force tag <t>` or query the API before reasoning about a tag.
- **zsh**: `$i:c` is a history modifier (mangled image names); unquoted `$var` does not word-split (Playwright got one argument). Use `${i}` and run split-dependent loops under `bash -c`.
- `npm ci` in the backend image rejects `Servers/package-lock.json` (missing `openapi-types@12.1.3`, a peer of `@apidevtools/swagger-parser`) under node:26's npm and falls back to `npm install` — non-reproducible image installs. Not fixed.
- Force push is denied by policy; remove commits with a new commit instead.
- Local Docker build of the backend image takes ~25 min (tsc ~10 min) vs ~2 min on CI — do not use it as a timing reference.

## Open items
- LL 144 Task 5 import conflict — **blocking** the plan.
- `.claude/settings.json` uncommitted in main checkout — not blocking.
- Production SSH deploy unreachable since ≤7 Oct — not blocking (user aware).
- master required approvals still 0 — not blocking; user may restore to 1.
- `ci-test` tags left on the 4 GHCR packages — not blocking; delete via package pages.
- `Servers/package-lock.json` out of sync under npm 11 (see Traps) — not blocking.
- `EvalServer/action/README.md` links `../LICENSE`, which does not exist — not blocking.
- LL 144 deferred minors and parked items: in the plan ledger.
