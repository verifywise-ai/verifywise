# Handover — phase 1 restyle (2026-11-13)

## Status
Safe to stop. Next action: push `feature/phase1-restyle` and open the PR into `develop` (body ready at `local-tools/phase1-restyle/pr-body.md`). Before that, check with the user: they asked to *see* the redesign and haven't yet signed off on the look.

## Verified state

| Item | Value |
|---|---|
| Worktree | `~/verifywise-phase1-restyle`, branch `feature/phase1-restyle` |
| HEAD | `2795694d1`, rebased on `origin/develop` `91fabccf3` (v2.6.8 release merge) |
| Unpushed | 6 commits; the branch is **not on origin yet** (`git ls-remote` empty) |
| Tree | 1 modified file: `Clients/vite.config.ts`. This is a LOCAL PREVIEW ONLY edit (proxy target `:3002`); never commit it. Restore with `git checkout -- Clients/vite.config.ts`. Backup at `local-tools/phase1-restyle/vite.config.preview.ts` |
| Client typecheck | 0 errors (on the rebased HEAD) |
| Client vitest (full, rebased) | `Test Files 969 passed \| 1 skipped (970)`, `Tests 10177 passed \| 5 skipped (10182)` |
| Client i18n:audit:strict | DE/FR/ES 6732/6732 covered, 0 gaps (before the rebase; not re-run after it) |
| Client format-check | clean (before the rebase) |
| Client eslint (changed files) | 0 errors, 79 warnings (existing warning backlog) |
| Servers build / format-check | build exit 0, prettier clean (before the rebase) |
| Servers unit tests | **Full suite NOT verified.** `npm run test -- --maxWorkers=2` was killed by my `timeout 1700` (exit 124) before printing totals. During that run `tests/mocks/jiraCloud/__tests__/server.test.ts` hit a 5000 ms timeout under load. Rerun alone with the token suites on the rebased HEAD: `Test Suites 15 passed`, `Tests 211 passed` |
| Semgrep PR gate (1.178.0, baseline origin/develop) | 0 findings on 523 files (run before the review fixes and the rebase) |
| /code-review medium | ran on `5bf59754c`; all 10 findings fixed in `2795694d1` (pre-rebase sha `db2584a97`) |
| Running processes (started by this session; reaped when it ends) | backend `node dist/index.js` on **:3002** (worktree build, your dev DB `verifywise`, no BullMQ worker); Vite on **:5175** (worktree). Email preview server :8765 stopped |
| DB | Only read through the UI and :3002 backend. No migrations run (`npm start` skipped on purpose), no writes made |
| Restart preview | `cd ~/verifywise-phase1-restyle/Servers && npm run build && node dist/index.js` (its `.env` is a copy of main's with `PORT=3002`, gitignored), then `cd ../Clients && npx vite --port 5175 --strictPort` (needs the uncommitted vite.config.ts proxy edit). Login with the local dev account. Compare looks via Settings → Preferences → Interface style |

## What is done
- `5b0478b7d` Phase 1 tokens in `shared/design-tokens/`; old values in `shared/design-tokens/classic/`; switch (`themes/uiStyle.ts`, localStorage `vw-ui-style`); theme radius, type, tables, tab bar; Geist Mono self-hosted
- `2ed5cc81d` `components/VWIcon` (57 icons); sidebar, app switcher and settings icons; Preferences → Interface style select (+ de/fr/es)
- `bbf590b0e` Codemod: 45 CSV colours (779 uses) and 814 `borderRadius: "4px"` → tokens across 450 files; `themes/chartTheme.ts`; `themes/cssVars.ts`; PDF report risk bars use `riskMark`; vendor-risk Low/Very low swap fixed
- `99f2530a7` Phase 1 pills (StatusBadge/Chip); table headers via CSS variables; second codemod pass on neutral greys (341 uses)
- `d7c9fd547` Docs: `docs/technical/guides/design-tokens.md`, `CLAUDE.md` house UI rules, user guide (Settings → Preferences → Interface style; mirrored to `~/website/verifywise/content/user-guide/content/settings/user-management.ts`, uncommitted there)
- `2795694d1` All 10 code-review findings fixed (see the commit body)

## What is next
1. Restore `Clients/vite.config.ts` (`git checkout -- Clients/vite.config.ts` in the worktree) before any commit.
2. Re-run the gates that weren't re-run after the rebase: `cd Clients && npm run i18n:audit:strict && npm run format-check`; `cd Servers && npm run format-check && npm run build`. Run the Servers unit suite with no outer timeout (it takes more than 28 min with `--maxWorkers=2`): `cd Servers && npm run test -- --maxWorkers=2`.
3. Re-run Semgrep (commands in memory `feedback_semgrep_before_push.md`; venv in the session scratchpad is gone, so recreate it: `python3 -m venv v && v/bin/pip install -U pip && v/bin/pip install semgrep==1.178.0`).
4. `git push -u origin feature/phase1-restyle` (run_in_background), then open the PR with `local-tools/phase1-restyle/pr-body.md`. Per memory `feedback_pr_permission.md`, open it once reviewed and the gates are green; no test plan, no assignee, no mention of AI.
5. "What's new" entry at the next release (title needs de/fr/es).

## Decisions already made — do not relitigate
- **Classic look is switchable; new style is the default** (user, 2026-11-13). Reason: the hand-off README says the old UI stays switchable until the January 2027 cutover.
- **Emails and PDFs use the new style, with no switch** (user). The backend compiles only the top-level token files.
- **Switch = localStorage + page reload, read once at module load.** Tokens are module-level constants in ~490 files, so a live React switch isn't feasible.
- **Hold `part.*` (Record/Track/Enforce) colours until phase 2.** Per the hand-off.
- **Keep today's sidebar labels and groups.** Renames are phase 2, per the hand-off.
- **Hand-off step 7 (stage step bars, filter chips, removing the Filter/Group/Columns buttons) is deferred.** The README allows moving it to phase 3.
- **Tab counts use `grey.500`, not `text.accent`.** `text.accent` is 3:1; `grey.500` is 5.46:1 on white and 5.02:1 on the tab grey (WCAG AA).
- **App switcher: Shadow AI uses `ai-detection.svg`, AI Detection uses `code.svg`.** The README maps both to one icon; flag this to Harry. Governance and Super Admin keep Lucide (no mapping given).
- **In-progress, investigating and due-this-week use the Medium (yellow) signal.** In phase 1, warning is the High orange and collided with emergency action and needs-rework. Classic is identical because warning and medium are the same amber there.
- **`domain/` and `application/` keep their hex values.** They have no dependency on `presentation/themes` on develop, and the codemod must not add one.
- **Colour lists (≥3 hex) are categorical, not statuses.** They weren't auto-mapped. Folder colours and the intake colour picker are user-chosen (possibly stored) and stay as they are.
- **Pills capitalise with CSS `::first-letter`, not by rewriting the text.** Rewriting broke 29 tests, and it changes what screen readers and queries see.

## Traps and hard-won facts
- **`sx` numbers multiply.** `borderRadius: 4` in `sx` renders 8px (theme `shape.borderRadius` is 2). Only `"4px"` strings were swapped; 30× `4`, 111× `2`, 54× `1`, 97× `"8px"` and 36× `"6px"` remain.
- **`Clients/src/presentation/components/Table/index.css` forces table header size, weight and padding globally** and beats theme `sx`. Header values now come from `--vw-table-head-*` variables. A `:root[data-ui-style="phase1"]` rule there makes the `Typography` labels inside header cells inherit 11px.
- **MUI `sx` dropped `fontSize: "inherit"` and `letterSpacing: "inherit"` on a `Typography`** (verified in computed styles). Use explicit values or the CSS rule above.
- **The Vite proxy target is hard-coded to `:3000`** (`Clients/vite.config.ts` line 41); `VITE_APP_API_URL` doesn't change it. That's why the local preview edit exists.
- **First page loads on :5175 take 20–45 s** after big codemod changes, or while vitest runs. A blank panel with a "Create demo data" button and a "?" avatar is the *loading* state, not lost data.
- **Imports added by the codemod:** files that `import palette from ".../themes/palette"` (default import) had no named import to merge into, which produced 25 "Cannot find name vwPalette/radiusPx" errors. These were fixed by hand; `restyle.cjs` still has this gap.
- **Full backend unit suite exceeds 28 min with `--maxWorkers=2`.** Don't wrap it in `timeout 1700`. `jiraCloud/server.test.ts` times out at 5 s under load and passes alone.
- **The `mjml` package returns a Promise.** Render emails through `Servers/dist/tools/mjmlCompiler.js` `compileMjmlToHtml`, which also resolves `partials/email-head.mjml`.
- **Playwright MCP can't open `file:` URLs** and only saves screenshots under `~/verifywise/.playwright-mcp/`. Login snapshots there capture the dev password; one was deleted. That folder is untracked and not in `.gitignore` in the main checkout.
- **The code-review agent was right on all 10 findings**, but its fix for "uppercase default hides lowercase labels" needed a CSS approach (see the decisions above).
- **Another Claude session works in `~/verifywise` (main checkout).** Never edit or restart anything there, and never use `git stash` (the stash list is shared across worktrees).

## Open items
- **Unverified: full Servers unit suite on HEAD.** Not blocking the code, but it must be green before the PR.
- **Not re-run after the rebase:** i18n audit, format-check (both packages), Servers build, Semgrep. Run them before pushing.
- **About 720 chromatic hard-coded colours (287 distinct values) remain in screens.** The README's "aim for no hex" isn't met. Not blocking; follow-up.
- **Not auto-mapped:** 20 files of colour lists (`local-tools/phase1-restyle/categorical.txt`), including six "risk summary" pages now handled by `chartTheme.riskSummary`, EmptyStateTip, ArenaResults, SubmissionPreviewModal scores, IncidentManagement status cards and StartHere module colours. Not blocking.
- **Non-`"4px"` radii** (`"8px"`/`"6px"` cards and modals, numeric `sx` radii) aren't moved to 2px. Not blocking; visible on some cards.
- **Email card radius is still 8px** (email CSS partial, outside tokens). Not blocking.
- **Hand-off step 7 (table tools) not started.** Deferred by the README.
- **Sidebar section headings** ("INVENTORY", ...) unchanged. Phase 2.
- **`restyle.cjs` doesn't handle default-import palette files.** Fix before reusing it.
