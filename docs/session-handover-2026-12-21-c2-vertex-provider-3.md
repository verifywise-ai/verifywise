# Handover 2026-12-21 (3): parse5 fixed and merged, Vertex PR #5818 waiting for CI

**Status:** safe to stop. #5819 (parse5) is merged, and #5818 (Vertex) is updated from `develop` and pushed. Next action: read CI on #5818.

## Verified state (2026-12-21, about 18:55)
| Item | Value |
|---|---|
| Vertex worktree | `~/verifywise-vertex`, `feat/gateway-vertex-provider`, HEAD `ffcc701b23`, tree clean, 0 unpushed |
| PR #5818 | https://github.com/verifywise-ai/verifywise/pull/5818, OPEN, MERGEABLE. CI on `ffcc701b23`: 29 pending, 2 skipping, 0 failed so far |
| CI on the previous HEAD `a1771690dd` | 31 pass, 2 skipping, 2 fail; the handover before this one traced both to the parse5 audit gate |
| `origin/develop` | `fd2f1787fd`, the merge of #5819 |
| Local gates on `ffcc701b23` | npm audit gate passed in Servers and Clients; one parse5 copy, 8.1.1, in each; 3 email suites, 228 tests passed; the push hook let it through. Full suites not run locally on this HEAD |
| `~/verifywise` | `develop` at `fd697bef8b`, behind origin. Modified: `.claude/settings.json` (see Open items). Many untracked docs, as before |
| Website | `~/website/verifywise`, `main` at `d589942d`, pushed and deployed. Its two modified files and the untracked ones are not from this session |
| Ports | 3000, 5173, 8100 down. 8000 is held by a `node` process (pid 7054) that this session did not start |
| Databases | `verifywise_it_siem` dropped (it had 0 organizations). Dev database not touched |
| Background work | none running, no subagents |

## What is done
- parse5 GHSA-wp8c-jm64-5g84: `05d289e993`, PR #5819, 26 checks passed, merged as `fd2f1787fd`. Worktree removed.
- Vertex branch: `develop` merged in, no conflicts, `ffcc701b23`.
- SIEM (#5817) follow-ups, all finished: guide on the website (`d589942d`, live at https://verifywise.ai/user-guide/ai-gateway/siem-export), rulings shown to the user and accepted, E3 ticked in the gap file, worktree and scratch database removed. Ledger kept at `docs/siem-export-sdd-ledger-2026-12-19.md`.

## What is next
1. `gh pr checks 5818`. For a red job, read its log, find the cause against `develop`, fix it in `~/verifywise-vertex`, push in the background.
2. When it is green, tell the user. Merge #5818 only when the user asks for that PR: `gh pr merge 5818 --merge`. The request on 2026-12-21 covered #5819 only.
3. After #5818 merges:
   - Mirror `shared/user-guide-content/content/ai-gateway/endpoints.ts`, `settings.ts` and `models.ts` to `~/website/verifywise/content/user-guide/content/ai-gateway/`. All three differ today; read the diff first, because the website can have lines of its own. `userGuideConfig.ts` and `content/index.ts` are already identical.
   - Commit only those files, `git push`, then deploy from a clean detached worktree (steps in `~/.claude/CLAUDE.md`, Deployment).
   - Copy `~/verifywise-vertex/.superpowers/sdd/2026-12-21-gateway-vertex-provider/progress.md` to `docs/`, then `git worktree remove ~/verifywise-vertex`.
   - Tick C2 in `~/Documents/verifywise-rfi/ATB-RFI-27.62-gaps.md` (line 137). Its title also names Bedrock and Azure OpenAI, which were not built.
   - What's new entry at the next release.

## Decisions — do not relitigate
- User, 2026-12-21: when the user asks for a merge, merge it once CI is green. Only the PR named, never unasked. Saved in memory (`feedback_never_merge_prs.md`).
- User, 2026-12-21: no need to ask before opening VerifyWise PRs.
- User, 2026-12-21: the SIEM rulings stay as they are.
- parse5 in Servers is an npm override because no cheerio release accepts version 8. In Clients a lockfile update was enough.
- Vertex decisions (Vertex only, service account key, `gs://` refused, `extra_params` allowlist, and the rest) are in `docs/session-handover-2026-12-21-c2-vertex-provider-2.md`, section Decisions.
- `/code-review` is done for both the Vertex range and the parse5 change. Do not repeat it unless code changes.

## Traps
- parse5 8 is ESM-only. The app loads it, but Jest failed 106 suites until `parse5` was added to `transformIgnorePatterns` in `Servers/jest.config.js`. Expect the same from the next package that goes ESM-only.
- A command that contains `rm -rf` is refused as a whole, so nothing else in it runs either.
- The push hook refuses uncommitted files under `Clients/` or `Servers/`. Commit in one command and push in the next.
- The website's git remote is called `github`, not `origin`.
- Typechecking the website reports errors under `remotion/`. That folder's packages are not installed; ignore those lines.
- Semgrep: put the venv's `bin` first on PATH, or the global 1.156 engine runs.
- Never run plain `npx jest <pattern>` in Servers: it can wipe the dev database (memory: `feedback_npx_jest_wipes_dev_db.md`).
- More Vertex traps are in handover 2, section Traps.

## Open items
- CI on #5818 is unfinished: **blocking** its merge.
- `.claude/settings.json` in `~/verifywise` has one uncommitted change, applied by the user: the `gh pr merge*` deny line is gone. To make it permanent it needs a small PR that also corrects the Git Workflow text in `CLAUDE.md`. Offered, not answered. Not blocking, but do not discard the change: merging would be blocked again.
- Live Google Cloud test for Vertex needs a project with Gemini and Claude enabled (user). It blocks calling C2 production-ready, not the merge.
- SIEM over OTLP is untested against a real collector. Not blocking.
- The Vertex minors in handover 2, Open items, are unchanged. Not blocking.
- RFI response due 2026-12-31 17:00 MST. Input needed from the user is listed in `docs/session-handover-2026-12-21-c2-vertex-provider.md`, Open items.
