# Handover 2026-12-15 (final): B3 spend limits MERGED and deployed

## Status
Safe to stop. B3 is finished: PR #5758 is merged into develop (`65a2379ac2`), and its guide pages are live on verifywise.ai. **Next action: start the next RFI item, B4** (see `~/Desktop/ATB-RFI-27.62-gaps.md`).

## Verified state (checked at the end of the session)

| What | Value |
|---|---|
| PR #5758 | MERGED by me at the user's explicit request ("merge 5758"), merge commit `65a2379ac2`, method merge commit (like the other recent PRs). It was MERGEABLE/CLEAN at the time |
| CI on the PR head `5bb3d98882` | 19 pass, 2 skipping, 0 fail (`gh pr checks 5758`) |
| Gateway CI test list | 1582 passed at `5bb3d98882` (`/private/tmp/claude-501/s/035833369546/scratchpad/gw-test.sh <worktree>`; no args = CI list). The script lives in the scratchpad and may be gone after a reboot: it sets DB_*/AI_GATEWAY_INTERNAL_KEY/ENCRYPTION_KEY env vars and runs `~/verifywise/AIGateway/venv/bin/python -m pytest` over the list in `.github/workflows/aigateway-checks.yml` |
| Semgrep 1.178.0 | exit 0, 0 findings on AIGateway (`--baseline-commit origin/develop`) |
| Worktree `~/verifywise-b3` | REMOVED. Remote branch `feat/gateway-finops-budgets` still exists at `5bb3d98882` (not deleted; harmless) |
| `~/verifywise` | on `develop`, **39 commits behind origin/develop** (not pulled: it runs the user's local app/demo). Only `.claude/scheduled_tasks.lock` (deleted) and `.claude/settings.json` are modified; neither is mine. Many untracked docs, as before |
| Website `~/website/verifywise` | `main` in sync with `github/main` (the remote is named `github`, not `origin`). My commit `98aed2d9` "docs: sync AI Gateway spend limits guide from the app" (`ai-gateway/settings.ts`, `ai-gateway/analytics.ts`, identical to develop's `shared/user-guide-content`). Still modified there and NOT mine: `app/user-guide/[collectionId]/page.tsx`, `content/user-guide/content/integrations/automations.ts`, `scripts/validate-blog.js` |
| Website deploy | `vercel --prod` from a clean detached worktree `/private/tmp/vw-web-deploy` (since removed): deployment `dpl_EV8sNKQS6incRkfyUKwFYj85VMjH`, READY, aliased https://verifywise.ai. Live check: `/user-guide/ai-gateway/settings` 200 with "Spend limits", `/user-guide/ai-gateway/analytics` 200 with "Spend by tag" |
| Processes / ports | none started by this session. Nothing listening on 3000/5173/8000/8100 |
| Databases | dev DB untouched. SQL was checked only on scratch DB `verifywise_it_copilot_usage`, inside rolled-back transactions |
| Subagents / background tasks | none (`ListAgents`: no subagents; all background commands finished) |

## What is done
B3 commits, all in `65a2379ac2`:
- `ae761bcaf8` migration a0021, service, router, proxy wiring
- `007b1a5ace` end-user limits count per key and user
- `0ca2e92c19` unit tests; the lookup cache scan covers `ai_gateway_spend_limits`
- `8ae953db45` docs (AIGateway/CLAUDE.md, guide settings.ts)
- `f8107788bd` UI: `Settings/SpendLimits.tsx`, `SpendDashboard/SpendByTag.tsx`, de/fr/es
- `06dba3feb5` review round 1 fixes
- `61682f84d3` CLAUDE.md notes
- `f234533aa4` RPM counted atomically (security review)
- `3106b0c26a` `aiGateway` bundle budget 150914 (that key only)
- `c9168d4f06` review round 2 fixes
- `ad92c819ff` review round 3 fixes:
  - cancelled calls settle (`_settle_cancelled`);
  - streams that never start settle (`_AccountedStream`);
  - free timeouts are marked `timed_out`;
  - TPM counts the token estimate on a timeout;
  - the key-tag list is capped at 500 values per name, and gateway fields are filtered in SQL.
- `5bb3d98882` security follow-up: a non-streamed call cancelled after it was sent keeps its whole estimate.

Outside the repo:
- Website guide `98aed2d9`, deployed.
- Memory: MEMORY.md and `rfi-gap-tasks-a1-a2-2026-12-15.md` are updated.

## What is next
1. **B4**, the next RFI item by the user's ranking (B3 > B4 > D2 > C2 > F1 > E1 > F3 > F2 > E3 > D3 > B5). Read the B4 entry in `~/Desktop/ATB-RFI-27.62-gaps.md` first.
   - Work in a new worktree off `origin/develop`, never in `~/verifywise` (the demo).
   - Then run `npm ci` in Clients/Servers as needed.
2. Optional, not asked: in `~/Desktop/ATB-RFI-27.62-gaps.md`, mark B3 done (it is still `[~]`).
3. Optional, not asked: `git push origin --delete feat/gateway-finops-budgets`.

## Decisions already made (do not relitigate)
- **End-user usage counts per virtual key and user** (subject `<vk id>:<sha256(trimmed user)>`). User choice: one app must not use up another app's users.
- Open PRs directly without asking (user). Merging stays the user's call: I merged #5758 only because the user asked in so many words.
- Tag budgets, not teams. Only Admin-set key tags count, never request tags, and only text tag values match.
- Periods are calendar periods (day, ISO week, month) on the database clock. A call is admitted while usage is under the cap, so calls in flight can pass it.
- Refusals: 402 for USD/token caps, 429 for TPM/RPM, 503 when Redis is down and the fail mode is closed.
- **A request that was sent and then cancelled keeps its whole estimate**, like a timeout. Settling it at the prompt alone is a cap bypass (security review): don't go back to that.
  - A stream that never started releases everything: the generator is what calls the provider.
  - A stream cut off mid-way counts the prompt plus the streamed text.
- The key-tag list shows at most 500 values per tag name.
- Editing a limit's scope, key, tag, end user or period clears its usage.
- Only the `aiGateway` bundle budget was raised, by hand.

## Traps and hard-won facts
- **Starlette 1.9 `StreamingResponse` never starts (or closes) the body generator** when it is cancelled, or its first `send` fails, before iteration. A generator's `finally` is therefore not a complete settlement path.
- In a cancelled anyio scope, every later `await` is cancelled too. Settlement after a cancellation must go through `_finish_detached` (a shielded task).
- The held spend-limit state is `(applied, reservations, rpm_keys, estimated_tokens)`. A TPM-only limit reserves nothing in the DB.
- `/code-review <branch>` can reset that branch's worktree: commit first.
- The automated security review caught a real flaw in my round-3 fix (prompt-only settlement). The code review suggested "release or settle", and release was the wrong half.
- Scratch DB tables are in schema `verifywise`: run `SET LOCAL search_path TO verifywise, public` first.
- `semgrep … | tail; echo $?` reports tail's status: redirect to a file instead.
- An old `gh pr checks --watch` exits 1 with "no checks reported" when a new push clears the checks. That is not a CI failure.
- Website remote is `github`. `vercel --prod` uploads uncommitted files, so always deploy from a clean detached worktree with `.vercel` copied in.

## Open items
- Not tested end to end against a running gateway and Redis: only unit tests with fakes, plus the SQL on PostgreSQL. Not blocking. A hand test would be: create a limit in Settings, send `/v1` calls with a virtual key, and watch for 402/429.
- No What's new entry: that is per release, not per PR. Not blocking.
- A3 #5757 (Teams) is still OPEN and untested with a real Teams webhook. Not blocking.
- Other sessions' uncommitted website edits are still in `~/website/verifywise` (see Verified state). Not mine; left alone.
- Local `~/verifywise` is 39 commits behind develop. Pulling it is the user's call (demo).
