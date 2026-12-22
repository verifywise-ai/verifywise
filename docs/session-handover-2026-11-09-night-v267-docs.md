# Session handover: 2026-11-09 night, v2.6.7 guide docs and cleanup

Supersedes `docs/session-handover-2026-11-09-night-guard-5296.md`, except its Traps and Open items. Those, and the Traps and Open items in `docs/session-handover-2026-11-09-guard-pr-ll144-merge.md`, still apply unless a row below closes them.

**Status:** Safe to stop. Next action: the user commits the website guide changes in `~/website/verifywise` (Claude must not). Nothing else is in progress.

## Verified state

Checked at the end of this session.

| Item | Value |
|---|---|
| `origin/develop` | `7f748d990`. Contains `b2c744c09` (#5303) and `85705addd` (#5302), checked with `git merge-base --is-ancestor` |
| Latest release | v2.6.7, published 2026-11-09 20:47 UTC. #5302 and #5303 merged after it (21:32 UTC) |
| PR #5303 `docs/user-guide-v2-6-7` | MERGED 21:32:01 UTC, head `b2c744c09`. CI 6 success, 1 skipped |
| PR #5302 `docs/remove-mockdata-flag-references` | MERGED 21:32:16 UTC, head `85705addd`. CI 22 success, 1 skipped |
| PR #5291, #5296 | MERGED. #5296 at 20:07 UTC as `df1c16cdf` |
| PR #5140 LL144 | OPEN when last checked this session, head `95f2c79f8`, CI 31 success, 2 skipped. Not re-checked at the end |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, 0 unpushed. Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified, plus untracked docs. Stale for LL144 |
| Worktrees | 12 entries remain, counting the main checkout. All of this session's are removed. `~/verifywise-ll144-int` and `~/verifywise-ll144-review` kept: #5140 is open |
| Website repo `~/website/verifywise` | HEAD `51c26848`. 32 uncommitted paths under `content/user-guide`; 9 are from this session (listed in "What is done"), the rest predate it |
| Ports 3000, 5173, 8000, 8100 | 0 listeners |
| Dev database `verifywise` | Exists, not connected to or changed by this session, except as the read-only template for a copy that was dropped |
| Scratch databases left | `verifywise_it_ll144int`, `_ll144review` (kept for #5140), plus older ones not touched: `verifywise_5193_test`, `_jira_test`, `_ll144_smoke`, `_mhr`, `_mrm_test`, `_multiorg_test`, `_refactor_tests`, `_restore4319`, `_restore4320`, `_retention_scratch`, `_riskstep` |
| Subagents and background tasks | None running. Both `/code-review` agents finished; both servers stopped |
| Peer sessions | `checkmate-web-c6`, `civicdesk-2d`: other projects |
| Disk | 14 GB free, 97% used (was 8.1 GB at the start) |

Gates, run this session (exit 0 unless stated):

| Gate | Result |
|---|---|
| Clients `npm run typecheck` on `b2c744c09` | Pass, run twice. `tsconfig.app.json` includes `../shared/user-guide-content` |
| Prettier on the 8 controller docs, Servers config | Pass |
| Prettier on `shared/user-guide-content` | Fails, including on untouched files. `shared/` is in neither package's `format-check`, so it is not a gate |
| `/code-review low` on both branches | `(none)` for each. Each ran in under 10 seconds |
| Scan of added guide text for banned words and dashes | 0 hits |
| CI | See PR rows |

**Not verified:** the new guide sections were not viewed rendered, in the app or on the website. The website build was not run. Vitest, build and format-check were not run locally for the docs branch; CI ran on it.

## What is done

- #5296 confirmed merged. Removed worktrees `project-access`, `policy-pdf`, `usecase-aiapp`, `raci`, `dashboard-prefs`, `external-owner`, `patch-auth`, pruned `syslog`, `tool-registry` (their directories were already gone). Branches kept.
- Dropped `verifywise_it_projaccess`, `_aiapplink`, `_raci`, `_dashprefs`, `_extowner`, `_patchauth`.
- Browser checks on develop `df1c16cdf`, on a copy of the dev database with the Resend key removed. Passed: Edit layout hide, reorder, save, reload, reset; external owner confirm dialog, invalid email refused, valid save, shown after reload, failed email does not fail the save.
- `b2c744c09` (#5303): guide coverage for RACI (#5294), linked AI apps (#5293), use case access (#5270, #5291, #5296), Admin MCP tab (#5136), policy PDF images (#5292), search keywords.
- `85705addd` (#5302): removed `MOCKDATA_ON` from 8 docs in `Servers/documentation/controllers/`.
- Website, uncommitted: `ai-governance/{ai-apps,governance-os,mrm,use-cases}.ts`, `getting-started/{dashboard,installing}.ts`, `policies/policy-templates.ts`, `settings/organization-settings.ts`, `userGuideConfig.ts`.
- Memory: new rule `feedback_user_guide_per_pr.md`.

## What is next

1. The user commits the 9 website files above. Claude never commits in the website repo. Do not stage the other 23 paths without asking; they predate this session.
2. Nothing else is queued. The items under Open items wait on the user.

## Decisions already made (do not relitigate)

- Every user-visible feature PR carries its in-app guide update, mirrored to the website (user, saved to memory).
- Website takes develop's `governance-os.ts` and `mrm.ts`; `MOCK_DATA_ON=false` removed from website `installing.ts` (user).
- "Inline help" was read as the in-app user guide, `shared/user-guide-content/`. The user did not correct this.
- MCP docs went into the Organization settings article, not a new article: smallest change.
- No guide changes for #5151, #5156, #5235, #5238, #5265, #5290, #5295 (internal or a bug fix).
- LL144 findings and product or legal calls: deferred by the user. Do not raise unprompted.

## Traps and hard-won facts

- **Never copy the guide to the website wholesale.** The website uses `../../contentTypes` where some develop files use `@user-guide-content/contentTypes`, and its `content/index.ts` registers a website-only `regulations-tracker` section. Expected remaining differences: `use-cases.ts` (import only), `index.ts`, `regulations-tracker/`, `quantitative-risk-assessment.ts`, `risk-assessment.ts` (import only).
- The website copy is one level deeper than it looks: compare against `content/user-guide/content`, not `content/user-guide`.
- **`/code-review` is forked and can reset the target worktree.** Wait for it before touching that worktree.
- Backgrounded `.yml` snapshot files from Playwright can be read before they are written if the grep runs in the same batch. An empty grep there means nothing.
- The external owner dropdown opens a "Confirm owner change" dialog first. It looks like the selection failed until you read the dialog.
- `${PIPESTATUS[0]}` is empty under zsh, the default shell here. Do not pipe a gate if you need its exit code.
- The `run-verifywise` skill force-kills the ports and launches from the main checkout, which is stale. Do not follow it literally for a develop check.
- Removing a worktree that others symlink `node_modules` into breaks them silently: `~/verifywise-syslog` was gone while three worktrees still pointed at it.
- The user's word can be ahead of `gh`, or `gh` ahead of memory: #5296 and then #5302 and #5303 merged without this session noticing. Re-check before stating PR state.

## Open items

| Item | Blocking? |
|---|---|
| Website guide changes uncommitted | Blocks the website showing the new docs |
| v2.6.7 images do not contain #5303, so the in-app guide on v2.6.7 lacks the new sections until the next release | Not blocking |
| Real email not sent: one external owner email, one #5258 owner email. Needs a recipient and a Resend key. Listed as pre-release; v2.6.7 shipped without them | Not blocking the merge; unverified in production |
| Inline policy PDF fix not checked on a live deployment. Also pre-release, also shipped | Not blocking; unverified |
| Stance PDF never read from a real run. Needs LL144, on #5140 | Blocks shipping LL144 only |
| New guide sections not viewed rendered | Not blocking |
| LL144 decisions and eight findings | Deferred by user; blocks shipping LL144 |
| #5140 and its worktrees, `verifywise_it_ll144int`, `_ll144review` | Clean up after merge |
| Website `regulations-tracker` section exists only on the website | Not blocking; product call if wanted |
| Other rows in the `night-guard-5296` Open items table | Unchanged |
