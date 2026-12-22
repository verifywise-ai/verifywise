# Session handover: 2026-10-30 (intake batch closed, next: #5170–#5172)

**Status:** Safe to stop. **Next action:** implement issues #5170, #5171 and #5172. The user cleared them to start once this handover ran. See the queued-task memory `intake-next-issues-5170-5172.md`. Don't touch #5178; the user is reviewing it.

## Verified state (checked at the end of the session)

| Worktree | Branch @ HEAD | Unpushed | Tracked changes | PR |
|---|---|---|---|---|
| `~/verifywise` (main checkout) | `feat/ll144-self-service-module` @ `78ed2e1ec` | 0 | 2 (`.claude/scheduled_tasks.lock`, `.claude/settings.json`), already modified at session start, not this session's | none |
| `~/verifywise-field-editor-review` | `fix/intake-field-editor-review` @ `116a24093` | 0 | 0 | #5178 OPEN, MERGEABLE, BLOCKED (review). CI after the merge push: 2 pass, 16 pending, 2 skipping, result unknown |
| `~/verifywise-formula-labels` | `feat/intake-formula-labels` @ `471f9e5e1` | 0 | 0 | #5174 MERGED. **Keep:** #5178's `Clients/node_modules` is a symlink into this worktree |
| `~/verifywise-ll144-int` | `feat/ll144-generation` @ `4efdc0536` | 0 | 0 | #5140 OPEN, MERGEABLE, BLOCKED, on hold (user) |

- **Merged in this batch:** #5174, #5175, #5176, #5177. The worktrees for #5175, #5176 and #5177 were removed and their local branches deleted, after checking that no process ran from them.
- **Dev stack** (started with `/run-verifywise` from the main checkout; stops when this session ends):
  - 3000 answered 404 (alive).
  - 5173 answered 200.
  - 8000 answered 200.
  - 8100 answered 404 (alive).
  - 5174 is free; the PR client there was stopped.
- **Dev DB:** I added test intake form #2, "Browser check intake" (published, public id `02cc4d7bca57950e`), in the local `verifywise` DB. No submissions were made (only Test submit was used). It can be archived or left.
- **Subagents:** none running. A read-only mergeability poll (`gh pr view` loop) may still be running; it stops with the session and changes nothing.
- **Local gates on each merge commit, all exit 0:**
  - **#5176** (`351e13dc1`, client only; the merge brought no server changes):
    - typecheck and format-check: clean.
    - `i18n:audit:strict`: 0 gaps (DE/FR/ES 6597/6597).
    - vitest on IntakeFormBuilder + intakeFormLogic + i18n: 385 tests, 1 failure fixed in the merge commit, then that file passed 2/2.
  - **#5175** (`39ef54331`):
    - typecheck and format-check: clean.
    - i18n: 0 gaps (6611/6611).
    - vitest on IntakeFormBuilder + PublicIntakeForm + intakeRouting + i18n: 47 files, 410 tests.
  - **#5178** (`116a24093`):
    - typecheck and format-check: clean.
    - i18n: 0 gaps (6597/6597).
    - vitest on IntakeFormBuilder + i18n: 36 files, 275 tests.
  - **Not run:** the full client or server suites on any merge commit.

## What is done

- **#5175 CI shard 4/4 fix:** `5bb5c290c`, test-only (`SubmissionPreviewModal.simulation.test.tsx`). It adds a `ROUTING_LOADED` 5s budget and waits for the `getIntakeForm` call. After it, #5175 CI showed 35 pass, 2 skipping.
- **Chromium browser checks:**
  - #5175: banner, submit menu, Test submit sends no request, Enter opens the menu, Escape restores focus.
  - #5177: Logic panel, empty and filled states, at 1667 and 1280 px.
  - #5174: chip insert, arrow over chip, Backspace removes the chip, Cmd+Z restores it.
  - All passed.
- **Develop merges to clear conflicts:**
  - #5176 `351e13dc1`
  - #5175 `39ef54331`
  - #5178 `116a24093`

## What is next

1. **#5171** (better names for Calculations, Branching, Routing and Laning). Do this first or together with #5170, because #5170 documents these same concepts and should use the new names.
2. **#5170:** user guide collection covering field types, operations, calculations, branching and routing.
   - The source of truth is `shared/user-guide-content/`.
   - Always mirror changed files to `~/website/verifywise/content/user-guide/`, and never commit the website repo.
3. **#5172:** realtime updates in the Submissions tab.
4. One branch and one PR per issue, off develop, each in its own worktree. Run `/code-review` before offering a PR. Never open a PR without the user's explicit permission.
5. **When #5178 merges:** remove `~/verifywise-field-editor-review` and `~/verifywise-formula-labels` together (the symlinked `node_modules` pair), after checking that no process runs from them.

## Decisions already made: do not relitigate

- **#5178 is the user's to review** ("Leave 5178 - i'll check it"). Don't edit it or merge develop into it again unless asked.
- **#5140 (LL 144) is on hold** ("5140 can wait"). It does not gate #5170–#5172.
- **#5176 merge:**
  - Took develop's chip `FormulaEditor` and re-applied only #5176's wording: the empty picker says "Add a number field first".
  - Dropped the unused key "Add a field above this one to create a rule" and kept "Add another field to create a rule".
- **#5176 test:** "does not offer the field itself" now asserts that the self-reference chip has `data-state="unusable"`. The chip editor names every field in its summary, so the old "= missing field + 1" text is gone on purpose.
- **#5178 merge:** kept #5178's `duplicateField` body (it calls `markEdited`) and took develop's shorter comment.
- **#5175 merge:** both i18n modules (`intakePreview` and `intakeLogic`) are spread in de/fr/es. They share no keys.
- **Still standing:**
  - No PR without explicit permission.
  - PRs unassigned.
  - No test plan section.
  - No competitor names.
  - `/code-review` after every task.

## Traps and hard-won facts

- **Client CI shards hide the failing test.** They use `--reporter=blob`, and the failed shard's blob artifact is not uploaded (the upload only runs on success).
  - A local macOS run passed even with the exact CI command.
  - Running the shard in Linux reproduced the failure:
    `docker run --rm -v <worktree>:/src:ro -v <scratch>:/out node:22 sh /out/linux-shard4.sh`
  - The script copies the repo except `node_modules`, `.git` and `EvalServer`, then runs `npm ci --legacy-peer-deps` and `CI=true VITEST_SHARD_RUN=1 npx vitest run --shard=N/4 --coverage`.
  - Keep `Servers/` and the root `version.json` in the copy: client tests and `vite.config.ts` read them.
- **That container is far slower than CI.** `AITrustCenterOverview` tests time out at 10s there but pass on CI. Treat those timeouts as container noise, not a regression.
- **Without `VITEST_SHARD_RUN=1`,** one shard with `--coverage` fails the global coverage thresholds (22% against 50%). That's expected, not a test failure.
- **Two-step loads overrun Testing Library's 1s default on busy runners.** A load that only starts in an effect after the first fetch renders (preview fetch, then `getIntakeForm`) needs an explicit `{ timeout }`. Also, `findByTestId` on an element that renders in the loading state can resolve before the effect fires.
- **Read focus only after MUI finishes closing.** MUI Popover restores focus when the exit transition ends. Reading `document.activeElement` right after Escape shows `BODY`. I reported a false focus bug on #5175 this way, then withdrew it after a 1s wait.
- **The chip-editor summary updates a beat after the keystroke.** Read it after a short wait, or it looks one step stale.
- **Builder Preview menu:** it only renders when the form is published (`form.status === ACTIVE`).
- **Playwright setup:**
  - Screenshots must be saved under `~/verifywise` (`.playwright-mcp/`); the scratchpad is refused.
  - "Form as a submitter" calls `window.open`. Stub it to capture the URL.
- **Field cards in the builder have an overlay that intercepts clicks.** Click via `document.elementFromPoint(...).click()`.
- **Backend CORS allows 5173, 5174 and 5175.** A PR client on 5180 would be rejected by the dev backend. Use 5174 with `VITE_APP_API_BASE_URL=http://localhost:3000`.
- **Hooks block some commands:**
  - `rm -rf` is blocked.
  - `curl` to the local API is redirected to context-mode; plain status-code checks with `-o /dev/null` still work.
- **The Docker Desktop VM keeps read-only handles on a mounted worktree** after `--rm` containers exit. It shows in `lsof` as `com.apple.Virtualization...`. It's harmless and doesn't block `git worktree remove`.
- **In zsh, `echo ===` fails** ("== not found", `=cmd` expansion). Use `echo '---'`.
- **`| grep -v` after `git push` sets `$?` to grep's exit code.** Verify a push with `git status -sb`, not the echoed exit code.

## Open items

- **#5178 CI after the merge push:** pending at handover. Not blocking (the user owns it).
- **#5174 IME and Firefox/Safari checks:** never done (they can't be automated here). Already merged; worth a manual check.
- **#5175, minor:** if Submit is scrolled off screen when Enter is pressed, the menu is clamped into the viewport away from the button. Works, cosmetic, not blocking.
- **#5174, minor:** the `{` field picker partly covers the red formula validation message under the editor while the formula is invalid. Cosmetic, not blocking.
- **Test form #2** "Browser check intake" left in the local dev DB. Not blocking.
- **Carried from `docs/session-handover-2026-10-29-pm.md`:**
  - #5178 deferred minors (success message after a save reply, double-click Archive, Archive with unsaved edits, router-level save-switch test). Not blocking.
  - `PreviewSubmitMenu` imports `MenuOption` from the builder's `PopoverMenu`; a shared component would remove that coupling. Not blocking.
  - Intake spec 3b/3c still queued.
- **`MEMORY.md`** is over its 17.1 KB target. Not blocking.
