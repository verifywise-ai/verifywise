# Handover 2026-12-14: Copilot usage merged, Dependabot pass, EvalServer telemetry

## Status
Safe to stop. Nothing is half done. Next action: the user merges #5738, and the Dependabot PRs when they want to.

## Verified state (2026-12-14, about 11:15 EST)
| What | State |
|---|---|
| `origin/develop` | `caaddcc1b0` (merge of #5737). All its checks passed, including Backend, Frontend, CodeQL and Semgrep |
| `~/verifywise` | `develop` at `8d72980076`, **19 commits behind**. Modified by the user, leave alone: `.claude/settings.json`, deleted `.claude/scheduled_tasks.lock`. 262 untracked files |
| #5738 (EvalServer telemetry) | OPEN, CLEAN, 8 passed, 1 skipped. Head `797fc5c415`, worktree `~/verifywise-deps` |
| Dependabot | 18 open. The 14 usable ones were green and merged together without a conflict, but **before** #5737 went in; GitHub showed UNKNOWN at handover (recalculating) |
| Copilot fix #5737 | MERGED by the user before its checks ended; 25 passed, 3 skipped afterwards. Local: 887 unit tests; 403 integration tests before the last small commit, and GitHub ran them after it |
| Test copy, this session's processes | web 5190 (pid 51495), API 3056 (47852), old API 3055 (35393), one worker. **They can stop when this session ends.** Worker still runs the old code from `~/verifywise-copilot-usage` |
| Ports 5173, 3000 | not running |
| Databases | `verifywise_it_copilot_usage` (live Microsoft test connection) unchanged: it has neither earlier-prompts migration. `verifywise` (dev) not touched |
| Subagents | none running |
| Disk | 16 GB free (97% full) |

Not verified: nginx 1.31.11 in a container (Docker does not respond on this Mac); the EvalServer with its full package set was resolved but not installed locally (GitHub installed and tested it); the earlier-prompts feature has never run against the real model or Microsoft.

## Done
- Copilot usage extension, all merged by the user: #5732 base, #5733 Overview, #5734 under Enforce > User controls, #5736 earlier prompts, #5737 earlier prompts survive a rate limit or outage (`584fb8bc28`, `2c9dbddb22`).
- Demo: over (user, 2026-12-14).
- #5724: rewritten as the combined OpenTelemetry 1.46 update for the AI Gateway (`8f355a1e9d`).
- #5714: contains #5716's branch, so it merges cleanly after it (`debec3e0b7`).
- #5727, #5728: develop merged in, rechecked, green.
- #5738: EvalServer telemetry fix (`797fc5c415`).

## Next
1. User merges #5738.
2. User merges Dependabot, if wanted, in this order: 5706 (nginx, six security fixes), 5726, 5725, 5719, 5718, 5717, 5713, 5716, 5714, 5722, 5720, 5724, 5727, 5728. After 5724, close 5721 and 5723. Leave 5715 and 5712.
3. Offered, needs the user's yes: update `~/verifywise` (pull, `npm install` in Servers and Clients, back up database `verifywise`, migrations).
4. Cleanup, after asking about the test copy: worktrees `verifywise-copilot-nav`, `-overview`, `-earlier` (all fully in develop), `verifywise-deps` once #5738 is merged, `verifywise-copilot-pr` + local branch `demo/copilot-preview` once 5190 is no longer needed; scratch databases `verifywise_it_copilot_earlier`, `_retry`, `_pr`, `_usage_p2`, `_usage_p3`. Keep `verifywise_it_copilot_usage`. Keep `~/verifywise-copilot-usage` (82 local commits, plans, ledger). `~/verifywise-advisor-files` has one commit not in develop: ask first.

## Decisions, do not reopen
- **No more work on the Dependabot PRs** (user, 2026-12-14).
- The user merges; never merge for them. Ask before opening a PR: the auto mode check blocked one that the user had not clearly approved.
- Checking starts at the first check that finds a person; earlier prompts are None by default, 7 or 30 days with confirmation.
- Earlier prompts may use up to half of the daily limit, so new prompts can wait a day on a busy day. The settings page says so; no reserve by volume.
- A transient model failure keeps earlier prompts for the next check; after five failed runs in a row they count as not checked.
- 5715 and 5712 wait for a DeepEval release that allows click >= 8.4.2 (4.3.7 caps it below 8.4).

## Traps
- `setup_observability()` catches ImportError. OpenTelemetry 1.46 removed `LoggingHandler`, so telemetry went off while 1,418 gateway tests passed. Run the code that uses a package; green checks are not enough.
- No test covers the EvalServer PDF reports. For reportlab, compare real PDFs of both versions.
- A failing frontend CI shard does not name its test (blob reporter only). #5733 and #5728 each failed once like this and passed on the next run; the cause is unknown.
- Local `pg_dump` is newer than the server: remove the line `SET transaction_timeout` before restoring.
- Run Vite only with real node_modules; `cp -Rc` clones them quickly on this disk.
- Never run `npx jest <pattern>` in Servers, and never integration tests or the sequelize CLI against `verifywise_it_copilot_usage` or `verifywise`.
- Prompt text must never reach the database, Redis, logs or errors.

## Open items (none blocking)
- Test copy on 5190 lacks #5736 and #5737. Updating it needs both migrations on `verifywise_it_copilot_usage`: back it up first.
- A prompt stamped in the exact millisecond coverage began is read by neither side.
- The migration of #5736 leaves `earlier_from` empty for existing people, so after an old reconnect some earlier prompts could count twice. Pilot organizations only, not released yet.
- Copilot later list: prompts of failed runs do not count for the daily limit; `readSetup` with the same five steps as readiness; jira-assets `PATCH /config/sync`; reviewer toggles without effect; reconnect within 8 days reads "Not checked".
- User: replace the Anthropic test key; test file uploads and cancel the Microsoft trial before 2027-01-12; three guide files in `~/website/verifywise/content/user-guide/content/shadow-ai/` are uncommitted.

Ledger: `~/verifywise-copilot-usage/.superpowers/sdd/2026-12-13-copilot-usage-3-sync/progress.md`.
