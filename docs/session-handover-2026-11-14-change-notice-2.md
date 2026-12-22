# Handover: change notice PR #5373 open; UI polish PR not started (2026-11-14, later)

## Status
Safe to stop. None of this session's subagents are running. Next action: start the new UI polish PR (the 9 items under "What is next"), in a new worktree off `origin/develop`.

## Verified state
| Item | Value |
|---|---|
| PR #5373 | OPEN, `feature/change-notice` → `develop`, unassigned. https://github.com/verifywise-ai/verifywise/pull/5373 |
| Worktree / HEAD | `~/verifywise-change-notice`, HEAD `fa2409b7b`, 0 unpushed, tree clean |
| PR checks | Re-triggered by the push of `fa2409b7b`: 28 pending, 2 skipping. The earlier run failed only in "Lint and Build", step "i18n en.json check" (bare `STATUS_CODE` messages in `changeNotice.ctrl.ts`). `fa2409b7b` fixes it, and `npm run i18n:check-en` passes locally. The new CI result was NOT seen. |
| Local gates (head `ccd3d5764`, before the i18n fix) | Clients: typecheck clean, `i18n:audit:strict` 0 gaps de/fr/es, format-check clean, build OK. Servers: build OK, format-check clean. Semgrep 1.178.0 `--baseline-commit origin/develop`: 0 findings. After `fa2409b7b`: Servers jest unit (changeNotice) 3 suites / 19 tests pass; `i18n:check-en` OK; `i18n:audit:strict` exit 0 (2 pre-existing untranslated keys: "pong", "{score} ({band})"); format-check clean. Integration was not re-run after `fa2409b7b`; the last run was 18/18 on scratch DB `verifywise_it_changenotice`, reported by an agent. |
| Browser check | Not done by me. The user is checking at the preview. |
| Processes | Preview started by this session: backend `npm run watch` on **:3000** from `~/verifywise-change-notice/Servers`, and Vite on **:5178** from `~/verifywise-change-notice/Clients`. Both DIE when the session ends. :5176 and :5177 are older phase 2/3 previews from other sessions; leave them. :5173, :8000 and :8100 are down (the main stack is not running). |
| Files added outside git | `~/verifywise-change-notice/Servers/.env`, copied from the main checkout and ignored by git |
| DB | The dev DB is in use by the preview. Viewing or dismissing notices writes `user_preferences.preferences->'change_notices'` for the logged-in user. No migration. Scratch DB `verifywise_it_changenotice` still exists. |
| Main checkout `~/verifywise` | On `develop`, old (`5f2e6c36d`), not pulled; another Claude session shares the repo. This handover, plus `docs/handover-images-2026-11-14-ui-polish/`, is untracked there. |

## What is done
- Task 1, server endpoints and rules: `32d93d6b9`, review fix `6e6dbe4e6`
- Task 2, client registry, hooks and translations: `f136e4d1c`
- Task 3, the card (W2 welcome, standard/rename/moved, Show me, Undo): `59a47080b`, `97e089a55`
- Task 4, docs and user guide note (mirrored to the website, untracked file): `2c66ebd98`, `45e40eac0`
- Final review fixes: `274c3743c`, `924b8c709`, `0d48fcea3`
- /code-review fixes (user approved committing): `21c49b3be`, `3cd3b37a1`, `ccd3d5764`
- CI i18n fix: `fa2409b7b`
- Ledger with every ruling and deferred minor: `~/verifywise-change-notice/.superpowers/sdd/2026-11-14-change-notice/progress.md`

## What is next
1. **Check PR #5373 CI** once it settles (`gh pr checks 5373`). If red, `gh run view <id> --log-failed`.
2. **New PR: UI polish (all items in ONE PR, separate from #5373).** Branch `fix/ui-polish-...` in a new worktree off `origin/develop` with its own `npm ci` (never run Vite on symlinked node_modules). The user's requests, verbatim in substance:
   1. Remove all "Group" buttons above tables, everywhere.
   2. `/tasks` deadline view: the user dislikes it. Go over its colours and style and fix them.
   3. `/overview`: the green info icon in the amber "Use Cases define…" callout looks bad. Screenshot: `docs/handover-images-2026-11-14-ui-polish/overview-callout-green-icon.png`. Make the icon match the callout tone.
   4. Tables: the click area (row hover/selection highlight) of the first row is cut off, so only half of it shows. Fix it.
   5. `/ai-apps/10`: remove the extra boxes (bordered containers) around tables, except perhaps on Risk assessment.
   6. Sidebar, AI Detection: make the group labels "Shadow AI" and "Code" stand out a bit with a darker colour, and remove the "Recent tools" section. Screenshot: `docs/handover-images-2026-11-14-ui-polish/sidebar-ai-detection-groups.png`.
   7. Search boxes have a different border radius from other controls. Fix it (`SearchBox`).
   8. Add a horizontal line between the paginator and the table. Currently there is none.
   9. `/vendors`: "Add new vendor" wraps inside its button. More generally, find any button text that can wrap. No button text should wrap (`whiteSpace: nowrap` in the house button, then check long labels).
   These are new-look styling issues. The user saw them at http://localhost:5178, which runs the change-notice branch, essentially develop plus notices. Fix them on develop's code. Gates before the PR: `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npm run build`, `npx vitest run <changed areas> --maxWorkers=2`, Semgrep (venv below), then /code-review, push, open the PR (unassigned, no test plan).
3. After the user has checked the preview, they may want their normal stack back: the :3000 and :5178 processes from this session will be gone. Start the main stack as usual.

## Decisions already made — do not relitigate
- Welcome card = **W2** (old→new preview, "Keep the new look" / "Switch back"). User pick.
- "Got it" dismisses, with Undo, on every card variant. The global card's X shows Undo copy "You won't see this again."
- After the global card is dismissed, the page notice is held back on that path only; it shows on another page or the next load (spec line 27, "later visit").
- The ink palette is allowed in `themes/hexAllowList.ts`: it is a fixed dark surface in both looks and no theme token fits.
- Dismissing an unseen notice stores `first_seen_at: null`. `dismissed:false` on an unseen notice is a no-op. The 200-key cap applies on both write paths. The server answers `show:true` only when the view was written.
- Cross-org anchor (per-user state shared across a user's orgs) is parked with a code comment. The spec stores state per user.
- The card's buttons stay hand-rolled (approved ink design). The Undo button is 34px.
- Earlier decisions (ink style, per-user server state, 3 views / 90 days, new look only, E2E off-switch, "before" baseline = released v2.6.8 AppSwitcher): see the previous handover `docs/session-handover-2026-11-14-change-notice.md`.
- UI polish goes in a separate, single PR, not in #5373 (user).

## Traps and hard-won facts
- **The `run-verifywise` skill kills ports 3000/5173/8000/8100 and runs from the main checkout.** Don't use it to preview a worktree. Instead: copy `Servers/.env` into the worktree, run `npm run watch` there (it takes :3000, which the Vite proxy expects), and run Vite with `VITE_APP_PORT=<port> npm run dev`.
- Backend CI step `npm run i18n:check-en` (Servers) fails on any bare `STATUS_CODE[n]("...")`. Wrap the message in `req.t!("...")`, run `npm run i18n:extract`, then add de/fr to `Servers/locales/*.json`. No local gate in our list caught this; add it to pre-push checks for backend changes.
- The auto-mode classifier denied a subagent's `git commit` once (code-review fix wave). Do not commit on its behalf without asking the user. The user approved committing that time.
- `npm run test:integration -- --testPathPatterns=...` runs the WHOLE integration suite. Use `npm run test:integration -- tests/integration/change-notice.test.ts`, with `DB_NAME=verifywise_it_changenotice`.
- Never bare `npx jest <pattern>` in Servers (it can wipe the dev DB). One agent at a time (16 GB). `--maxWorkers=2`.
- Semgrep: venv `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/adb296ff-f874-4b9b-8730-e9fd3479955b/scratchpad/semgrep-venv/bin` first on PATH, then confirm `semgrep --version` = 1.178.0. Rules: `--config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop` (after `git fetch origin develop`).
- The website user-guide `getting-started/home.ts` in `~/website/verifywise` is UNTRACKED there, so `git diff` shows nothing. Compare with `diff` against the repo copy (currently identical).
- A reviewer's false alarm: none this session. One Task 4 reviewer note ("Switch back holds the page notice") is moot, because Switch back reloads into classic, where notices never render.

## Open items
- **Blocking for #5373:** the CI result after `fa2409b7b` has not been seen.
- **Not blocking:** the browser/visual check of the card (the user is doing it at :5178). Deferred minors are listed in the ledger, chiefly: `clearSession.ts` (application layer) imports `presentation/.../viewDecision` (layering); a stale docblock above `clearViewMarker` in `noticeStorage.ts`; tests hard-code "seven entries"; ShowMe ring measures a captured node; reduced-focus handling after Dismiss/Undo.
- **Not blocking:** a "What's new" entry for the restyle plus notices at the next release (de/fr/es title).
- **Not blocking:** merged worktrees `~/verifywise-phase3-home` and `~/verifywise-ati-nav` can be removed once :5177 Vite is stopped. Check processes before removing.
