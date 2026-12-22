# Session handover: 2026-10-12

## Status

Safe to stop. Next action: run the extension sync engine plan, subagent-driven, from Task 1 in `~/wt-sync-engine`, starting with the pre-flight conflict scan.

## Verified state (checked at handover time)

| Item | State |
|---|---|
| Sync-engine worktree | `/Users/gorkemcetin/wt-sync-engine`, branch `feat/extension-sync-engine`, HEAD `7e750fda2` |
| Pushed | yes, `origin/feat/extension-sync-engine` (upstream set); 0 unpushed; 0 behind `origin/develop` |
| Tree | clean (no tracked changes) |
| Branch content | docs only: the spec and the plan (2 files, +8,554 lines vs develop). No code yet |
| Gates on this branch | **not run.** Docs-only diff, and the worktree has **no `node_modules`** in `Servers/` or `Clients/`. Run `npm install` in both before any gate |
| PR #4965 | `fix/ai-gateway-internal-key-check` @ `a98708759`: OPEN, MERGEABLE, 19/19 checks pass |
| PR #4966 | `fix/jira-assets-link-org-fk` @ `ecabfef3c`: OPEN, MERGEABLE, 16/16 checks pass |
| Other worktrees | `wt-jira-sched`, `.claude-worktrees/verifywise/data-retention`, `wt-incident-desc`, `wt-semgrep`, `wt-incident-reopen`: all clean, 0 ahead |
| Throwaway Postgres (port 55433) | not running; 0 processes |
| Dev DB | not changed this session. All migration tests ran on throwaway `initdb` clusters |
| Local dev servers | not checked; not needed for the next step |

## What is done (this session)

Merged to develop:

| PR | What |
|---|---|
| #4956 | incident description limit |
| #4958 | Jira Assets scheduled sync |
| #4959 | data retention |
| #4960 | Semgrep prints findings to the job log; engine pinned to 1.178.0 |
| #4961 | Jira Assets follow-ups |
| #4962 | retention follow-ups, round 1 |
| #4963 | Jira lock order and removals; shared `deleteProjectWithSideEffects` |
| #4964 | retention follow-ups, round 2; compose worker gets the AI Gateway env |

Open and ready to merge:

| PR | What |
|---|---|
| #4965 | one fail-closed internal-key check for every AI Gateway `/internal` route, mounted as a router dependency |
| #4966 | composite FK `jira_assets_use_cases (project_id, organization_id) → projects (id, organization_id)`; cross-org and orphan links are backed up and deleted |

Sync engine, on `feat/extension-sync-engine`:

| Commit | What |
|---|---|
| `cd3043e68` | spec |
| `eba1c980e` | spec revised after review |
| `a3718a290` | plan |
| `7e750fda2` | plan revised after review |

## What is next

1. In a new session, from `/Users/gorkemcetin/wt-sync-engine`:
   - run `npm install` in `Servers/` and in `Clients/`;
   - invoke `superpowers:subagent-driven-development` on `docs/superpowers/plans/2026-10-12-extension-sync-engine.md`.
2. The ledger is at `wt-sync-engine/.superpowers/sdd/2026-10-12-extension-sync-engine/progress.md`. It is git-ignored, so it is lost if the worktree is deleted. It holds two rulings, and its last line says that **no task has started** and the pre-flight scan has not run.
3. Plan tasks, in order: 1, 2, 3, 4, 5, 6a, 6b, 7, 8, 9, 10, 11. The plan headings are `### Task N` (`grep -n "^### Task"`).
4. Push the branch after tasks. Do **not** open a PR without asking the user. After all tasks, run `/code-review` on the branch.

## Decisions already made (do not relitigate)

**Sync engine scope and data:**

- **Scope is per-org runs only:** scheduled and on-demand. Webhooks and per-record push for the incident sync stay as ordinary jobs inside that extension.
- **One claim per (extension, org)** covers every exclusive operation. Jira's import, remove-missing and single delete share it, and single delete keeps the `remove_missing` kind.
- **Tables:** `extension_sync_runs` and `extension_sync_settings`, both TIMESTAMPTZ.
- **Statuses are real values:** `started`, `completed`, `failed`, `abandoned`, `skipped`.

**Schedule:**

- **Due time is derived, never stored.** Backoff is `LEAST(2^(n-1), 24)` hours, with the exponent capped to avoid overflow.
- **Abandoned scheduled runs count as failures.**
- **No auto-disable.** The UI shows "Failing since".

**API and UI:**

- **The generic API lives on `/api/extensions/:key/runs…` and `/:key/schedule`.** Keys without a provider fall through (`next`), so MLflow and Azure `/sync` keep working.
- **The old Jira routes keep their exact shapes** for one release, deprecated in comments and docs only. Never hand-edit `swagger.yaml`.
- **No visible change on the Jira page** except the "Failing since" line, plus two accepted changes: "Sync now" sits in the sync section, and labels are sentence case.
  - The panel reuses `VWToggle` and `VWSelect`.
  - The "Last sync:" colon stays.
  - "Sync now" appears under today's condition.
  - The event-log text stays "Updated Jira Assets sync settings (…)" via the provider's `displayName`.
- **Rulings:** keep `CustomizableButton` for "Sync now", and move `VWToggle` and `VWSelect` into `Clients/src/presentation/components/` in Task 11.

**Deploy:**

- **API and worker deploy together.** Old job names are routed to the engine for one release.

**Other settled rules:**

- **SuperAdmin is cross-tenant only.** It never grants in-org admin; elected SuperAdmins follow their org role. A user has exactly one org and one role.
- **The Shadow AI rate limit stays Admin/SuperAdmin-role only.**
- **Jira removals delete a project only if every link of it was selected.** The panel batches by use case.
- **Syncs never delete use cases.**

## Traps and hard-won facts

- **Agent launches get blocked.** The auto-mode classifier blocked an `Agent` launch with "[Auto-Mode Bypass]". Don't route around it; ask the user. It ended this session.
- **Merged PRs that were still being fixed.** The user merged several PRs (#4958, #4961, #4962) while fix rounds were still running. An agent then pushed to a deleted branch and recreated it. Before pushing to a PR branch, check `gh pr view N --json state`. If it's merged, start a new branch off develop.
- **Jest path patterns.** `--testPathPatterns jira` matches every test, because the worktree path contains "jira". Always pass explicit test file paths.
- **AIGateway venv drift.** The local venv (`~/verifywise/AIGateway/venv`) has FastAPI 0.135.1, but requirements need `>=0.143.0`. That caused two local-pass / CI-fail rounds. Fix: `venv/bin/pip install -r requirements.txt`.
- **Migration startup order.** `Servers/start.sh` starts the worker *before* migrations, and standalone workers never migrate. Code that reads a new column must tolerate it being missing.
- **Review loops on concurrency code don't converge.** Every review of the Jira delete and lock code found 8–10 new edge cases. Cap the rounds, review for correctness only, and merge.
- **My own brief caused a data-loss bug in #4963:** "flagged links shouldn't block each other" deleted use cases behind unselected links. A later review caught it. When writing briefs about deletion, never widen what gets deleted.
- **PR descriptions.** `gh pr edit` fails on this repo. Use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.
- **Bundled Semgrep scan.** It is only shown in the job log since #4960. Runs before that need a local repro.

## Open items

| Item | Blocking? |
|---|---|
| Sync engine plan not started, and the pre-flight conflict scan was not run | next step |
| Merge #4965 and #4966 (user action). #4966 deploy: worker stopped, no Jira removals running; writes to `projects` pause during the migration | no |
| EvalServer still returns a string `detail` for key refusals (the gateway returns `{message, code}`) | no |
| Deferred: drop the old Jira history table and columns after one release; remove the unreachable cross-org branches in the Jira delete flow after #4966's rollback window | no |
| Not investigated: authorization bypass in `Servers/controllers/approvalRequest.ctrl.ts` (develop, commit 92a6a693a). The user declined it earlier | no |
| Housekeeping: `git worktree prune` (12 stale `/private/tmp` entries); old worktrees can be removed | no |
| Browser check not done: an elected SuperAdmin whose org role is Editor is refused on the retention screens | no |
| Unverified: whether `/health` probing `127.0.0.1` works on IPv6-only gateway setups (documented: set `AI_GATEWAY_URL`) | no |
