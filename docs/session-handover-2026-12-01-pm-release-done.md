# Session handover, 2026-12-01 (pm): v2.7.1 shipped, guide sync, master ruleset

Supersedes `docs/session-handover-2026-12-01-release-v271.md`.

## Status
Safe to stop. Nothing is in flight. No next action is required; the next release (v2.7.2) has one extra step (see "What is next").

## Verified state (2026-12-01, after 16:45 UTC)
| Item | State |
|---|---|
| origin/develop | `46393ef07e` (#5619 merge). CI on it: Gitleaks, Backend Checks, Semgrep, CodeQL all `success` |
| origin/master | `9412b21ba9` = tag `v2.7.1` |
| Main checkout `~/verifywise` | on develop at `dd0a4029e0`, stale vs origin (not pulled; it is shared). Tracked changes not mine: `.claude/settings.json` M, `.claude/scheduled_tasks.lock` D. 237 untracked (old docs/handovers). |
| Release | https://github.com/verifywise-ai/verifywise/releases/tag/v2.7.1, published. `docker-image.yml` run 46689558950: `success` on all 14 jobs (preflight, 8 builds incl. Trivy, 4 publish, helm) |
| Website `~/website/verifywise` | `main` == `github/main` at `f77f6921`; deployed with `vercel --prod` (dpl_GchkgL3bC1M8auBFEBtMAHpyHt9B, READY, aliased verifywise.ai). Live check: /user-guide/settings/super-admin 200, shows "First-run setup guide" and "Resetting someone's password". Only uncommitted file: `scripts/validate-blog.js` (not mine, leave). |
| App vs website guide | Identical except website-only `regulations-tracker/` and its entries in `content/index.ts` (deliberate) |
| Master ruleset | `master-merge-commit-only` id 28494299, active, no bypass: deletion + non_fast_forward + pull_request (0 approvals, `allowed_merge_methods: ["merge"]`). Develop rules unchanged. |
| My worktrees | all removed (guide-sync, backmerge, pr-mcp-connect, web-deploy). Remaining worktrees in `git worktree list` belong to earlier sessions; untouched. |
| Subagents / background | none running |

## What is done
- v2.7.1 published (tag `9412b21ba9`), images built and published.
- #5617 `66e976eb51`: in-app guide search word-based (any order, punctuation-insensitive, 1-letter words dropped, exact phrase ranking), 3 articles switched from `@user-guide-content` alias to `../../contentTypes`, `useMemo` in SearchResults, `searchArticles.test.ts`.
- #5618 `a91572f3b8`: master merged back into develop (merge commit; merge-base now `9412b21ba9`).
- #5619 `46393ef07e`: MCP client registration caps + daily `mcp_oauth_cleanup` job.
- Website `f77f6921`: super-admin.ts, organization-settings.ts (MCP sign-in), userGuideConfig.ts (28 frameworks, keywords, new search), ai-detection/settings.ts import; two stray `.orig` files deleted. Deployed.
- Remote branch `feature/mcp-oauth-cleanup` deleted.
- Ruleset on master created (above). Release skill `~/.claude/skills/verifywise-release/SKILL.md` updated with the squash lesson.

## What is next
- Nothing pending. At v2.7.2: `generate-notes` (and the PR's commit list) will re-list PRs already shipped in v2.7.1, because develop's pre-v2.7.1 commits are not in master's history. Drop every PR present in `gh release view v2.7.1 --json body --jq .body` from the generated list. Merging the v2.7.2 release PR (merge commit, now enforced) ends this permanently. Already in the release skill.

## Decisions already made, do not relitigate
- Release PRs into master use "Create a merge commit" only; enforced by ruleset, no bypass (user: "yes").
- Not fixing the 230-commit history gap now: merging develop into master today would ship #5617/#5619 outside a release. Handled at v2.7.2 as above (user asked; answered "no attention needed").
- User guide: `shared/user-guide-content/` is source of truth; website-only items are `regulations-tracker/` + its `content/index.ts` entries. Everything else copies verbatim now.
- I commit, push and deploy the website guide sync (user: "you do it", 2026-12-01).

## Traps and hard-won facts
- Squash-merging a develop -> master PR gives master a commit with v2.7.0 as only parent: `generate-notes` with `target_commitish=master` then lists only the release PR. Workaround used: target the develop head SHA after checking `git diff origin/develop origin/master` is empty.
- The ruleset named `master-ruleset` targets `~DEFAULT_BRANCH`, which is **develop**. Before today master had no protection.
- Website: `git push github main` does NOT deploy (no new deployment appeared). Deploy = `vercel --prod --yes` from a clean `git worktree add --detach <dir> github/main` with `.vercel/project.json` copied in. Remove the worktree afterwards.
- Website tsconfig targets ES2017: `\p{L}` regex with the `u` flag would break its type check. The search uses `/[^a-z0-9]+/`.
- `tr '"' "'"` to compare quote styles also rewrites apostrophes and makes a diff look huge; use a plain diff.
- Semgrep pinned venv: none existed; created one at the session scratchpad (`sg/`, semgrep 1.178.0). Scratchpad is ephemeral; recreate with `python3 -m venv <dir> && <dir>/bin/pip install semgrep==1.178.0`, put its bin first on PATH.
- `gh pr create` printed "Warning: 239 uncommitted changes" from the main checkout; harmless (it reads the cwd repo), but run it from the branch's worktree.

## Open items
- Not blocking: #5567 product gaps (no absolute MCP connection lifetime; auth-code reuse doesn't revoke tokens; CORS blocks browser MCP clients). Keep out of public PR text.
- Not blocking: docs overhaul / sync-script decision (separate docs site vs script copy) still parked; raise again (see memory `docs-overhaul-2026-11-28.md`).
- Not blocking: OSFI E-23 LinkedIn post awaits user's headline choice.
- Not blocking: PR #5140 (LL144) still open, unrelated to this session.
