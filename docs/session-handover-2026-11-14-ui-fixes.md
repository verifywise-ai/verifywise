# Session handover 2026-11-14: AI Detection wrap-up, bulk bar contrast, imported frameworks move

Supersedes `docs/session-handover-2026-11-13-aidet-prs.md` for the AI Detection PRs (all merged now).

## Status

Safe to stop. No subagents or background commands from this session are running. Next action: when CI finishes, tell the user #5359 and #5361 are ready; the user merges them (never the assistant).

## Verified state (2026-11-14, checked at handover)

| Branch (worktree) | HEAD | Unpushed | Tree | PR | CI at handover |
|---|---|---|---|---|---|
| `fix/bulk-bar-contrast` (`~/verifywise-bulk-bar-contrast`) | `d0adffdfd` | 0 | clean | #5359 OPEN, MERGEABLE | 20 pass, 1 pending (Coverage), 2 skipping |
| `fix/framework-imported-to-settings` (`~/verifywise-framework-settings`) | `809d41304` | 0 | clean | #5361 OPEN, MERGEABLE | 16 pass, 4 pending (E2E shards 1/4/5, unit shard 3), 2 skipping |
| `fix/ai-detection-decisions-before-score` (`~/verifywise-aidet-order`) | `d868b7400` | 0 | clean | #5360 MERGED | 22 pass |

Local gates (run by me):
- #5359: Clients typecheck 0 errors; i18n:audit:strict DE/FR/ES 6748/6748 (100%); format-check clean; lint 0 errors; build ok; full vitest 987 files / 10578 tests passed (before the final `confirmLabel` test fix); shard 2/4 rerun locally after: 247 files / 2533 tests passed.
- #5361: typecheck 0; i18n DE/FR/ES 6750/6750; format clean; lint 0 errors; build ok; full vitest 988 files / 10585 passed (before the final review-fix amend); Framework tests after amend 23 files / 209 passed.
- #5360: Servers build ok; format clean; lint 0 errors; full jest 620 suites / 9913 passed; Semgrep 1.178.0 (CI rulesets, baseline origin/develop) no findings.

Not verified: no visual check in a browser of any of these UI changes (no dev stack was running: :3000 and :5173 down).

Website mirror `~/website/verifywise` (never commit it): uncommitted `content/user-guide/content/compliance/framework-import.ts` (this session, identical to repo copy), plus `ai-detection/*.ts` edits and a stray `ai-detection/risk-scoring.ts.orig` from earlier sessions. 90 changed paths in total, most not from this session.

## What is done

- AI Detection PRs all merged: #5354 (A), #5355 (E), #5356 (B, which also carries D #5358, merged into B's branch by the user), #5357 (C).
- #5357 CI fix `520ca7e5a` (FindingRow tests missing `repositoryOwner`/`repositoryName`).
- D review fixes (2 rounds) `641e7e743`, `51a6c8099`, shipped inside #5356.
- develop merged into E `2453cd2b6`, B `68551c0b3`, C `210162f75` to clear conflicts.
- #5360 merged: `d868b7400` apply stored review decisions before scoring (`applyDecisionsThenScore`), fixing the order the #5356/#5357 merge left.
- #5359 open: `d0adffdfd` darker red labels for error text/outlined buttons (`colors.errorHover`), pixel spacing, theme shadow, contrast test.
- #5361 open: `809d41304` imported frameworks moved to Frameworks Settings tab (`Settings/ImportedFrameworksSettings.tsx`), Delete framework button fix, loading/error states, guide + doc.
- #5356 PR body updated to say it ships D's notifications.

## What is next

1. Wait for CI on #5359 (Coverage) and #5361 (E2E + unit shard 3): `gh pr checks 5359`, `gh pr checks 5361`. If a unit shard fails with no test name in the log (blob reporter), rerun it first: `gh run rerun <runId> --failed`; reproduce with `cd <worktree>/Clients && npx vitest run --shard=N/4 --maxWorkers=2`.
2. User merges #5359 and #5361 (order does not matter; no shared files).
3. Next release "What's new": AI Detection items (notifications, honest score, decisions carry over, CI/CD setup) + admin note "The CI threshold on a repository is now a minimum governance score, so PR checks fail when the score is below it. If you set a custom threshold, check that it still matches what you want." Every release gets one (title needs de/fr/es).
4. After merges, remove worktrees `~/verifywise-aidet-{correct,cicd,score,decisions,notify,order}`, `~/verifywise-bulk-bar-contrast`, `~/verifywise-framework-settings` (check no process runs from them first).

## Decisions already made (do not relitigate)

- Bulk bar keeps #5352's accent green fill; contrast is fixed on the button label (`errorHover`) instead, which works in both looks (5.49:1 phase 1, 5.56:1 classic on the bar).
- Solid (contained) red buttons not changed: 4.83:1 in phase 1; classic (3.99:1) retires January 2027.
- Imported frameworks live on the Frameworks **Settings** tab (user: "yes, move"); overview keeps Manage frameworks > Import framework from Excel.
- #5360 follow-ups deliberately left out: manual governance PATCH does not rescore; race between decision apply and scoring; failed decision apply still scores. All pre-existing.
- #5361 review items skipped: "topic(s)" pluralisation (same pattern in 2 other components), shared card sx, second import modal mount, list unreachable without an org project (also true before).
- One build/test job at a time (16 GB Mac); user merges, assistant never merges.

## Traps and hard-won facts

- Another Claude Code session works in this repo at the same time (shared `.git`). A concurrent `git fetch` caused "cannot lock ref 'refs/remotes/origin/develop'"; my rebase then ran on a half-updated state. Fetch once, check `git log origin/develop`, then rebase. Stay inside your own worktrees; never stash.
- CI "Unit & Component Tests" shards use the blob reporter: a failed shard's log has no test names. A shard 2/4 failure on #5359 was a flake (passed locally and on rerun).
- `CustomizableButton color="error" variant="text|outlined"` takes its colour from `singleTheme.buttons.error.*` (`v1SingleTheme.ts`), not `theme.palette.error.main`. My first contrast fix measured the wrong colour; /code-review caught it.
- Phase 1 restyle (#5353) added two looks (`isClassicUi()`, localStorage `vw-ui-style`); token values differ per look (e.g. `colors.errorHover` = `#B91C1C` both, `colors.error` = `#DC2626` phase 1 / `#DB504A` classic; `accent.primary.bg` = `#D9F2E9` phase 1). Tests render phase 1.
- `renderWithProviders` wraps in `ExtensionsProvider`; a `vi.mock` of `Extensions.context` must export `ExtensionsProvider` too or every test in the file fails.
- The user merged D (#5358) into B's branch, not develop; B's PR then carried both. Check a stacked PR's base before telling the user to merge.
- `gh pr edit` fails on this repo; edit PR bodies with `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.
- Force-push is blocked for the assistant; resolve conflicts with merge commits (`git merge origin/develop`) on pushed branches.

## Open items

- #5359, #5361 CI pending. Blocking for merge.
- No browser check of the bulk bar (Policies, Files, Tasks, Risks, AI Apps) or the Settings tab. Not blocking; user to eyeball.
- `.playwright-mcp/` in the main checkout holds a snapshot with the local dev password; untracked and not gitignored. Not created by this session. Not blocking.
- Website mirror: `framework-import.ts` change uncommitted (by design); stray `risk-scoring.ts.orig` there from an earlier session. Not blocking.
- Follow-up: rescore a scan when a reviewer changes a finding's governance status (`updateFindingGovernanceStatus`). Not blocking.
- Older AI Detection open items from `docs/session-handover-2026-11-13-aidet-prs.md` (carried model-security CWE/OWASP columns, BullMQ for background LLM analysis, pg "client already executing a query" warning). Not blocking.
