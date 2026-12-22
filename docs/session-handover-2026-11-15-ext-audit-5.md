# Session handover — 2026-11-15 (5): extensions audit, PR F built, final review running

Previous handovers: `-ext-audit-4.md` (PR E), `-3`, `-2`, `-ext-audit.md` (audit order, tools). Their decisions and traps still apply.

## Status
**NOT safe to stop yet:** `/code-review high` is running on the PR F worktree (started about 4 minutes before this handover). If the session ends, it stops. **Next action:** take its findings and run one fix wave. If it was lost, rerun `/code-review high /Users/gorkemcetin/verifywise-ext-f`.

## Verified state (checked at handover)
| Item | State |
|---|---|
| Worktree | `~/verifywise-ext-f`, branch `fix/extension-settings-flows`, base origin/develop `be4b9b2c07` |
| HEAD | `21ae72332a`. 9 commits ahead of origin/develop. **Not pushed:** `git ls-remote` shows no remote branch. Tree is clean. |
| SDD ledger (source of truth) | `~/verifywise-ext-f/.superpowers/sdd/plan/progress.md`. Briefs, reports, reviews and diff packages are in the same directory. Plan: `.superpowers/sdd/ext-f/plan.md`. |
| Whole-branch gates | **NOT run on HEAD.** Only per-task runs, taken from the implementer reports. **Server:** build, format-check, i18n:check-en, i18n:audit:strict all OK; jest 691 suites / 11256 passed / 5 skipped at `c933747bc4`. **Client:** typecheck 0, i18n strict 0 gaps de/fr/es, format-check clean; vitest on the touched dirs only (167 tests at `25c719ce7d`), not the full suite. |
| Integration / Semgrep | Not run. |
| Browser check | None. No dev server was started for this work. |
| Local stack | **All down.** :3000, :5173, :8000 and :8100 return 000. The system reaped backend, frontend, EvalServer and gateway for low memory mid-session. They were not restarted; restart only if the user asks. |
| Website mirror | `~/website/verifywise/content/user-guide/content/integrations/extensions.ts` is identical to the repo's at HEAD. It stays uncommitted along with older edits (`api-access.ts`, `automations.ts`, `slack-integration.ts`). Never commit there. |
| DB | Dev DB not touched. No scratch DB created for F yet. |
| Agents | One subagent is running: `code-review` (forked skill). Peers verifywise-38, mp-1b and mp-1f were not started by this session. |

## What is done (PR F: E-H6, E-M7, E-M8, E-M9, E-M10, E-L1, E-L5, E-L8, decision 4)
Each task was reviewed separately on spec and quality, and every review came back clean or was fixed.
- `0297b797e4` **Server config merge.** A field left out keeps its stored value; `null` clears; `""` clears a non-secret and keeps a secret. `secretsSet` is added to the extension JSON. The Jira Assets test with missing config returns a failed test, not a 500. Swagger regenerated.
- `c933747bc4` **Risk import (server).** A savepoint per row, still all-or-nothing. Plain row errors, a 5000-row cap, and a hidden `Lists` sheet for the owner and approval dropdowns. New messages in en/de/fr (the server has no es).
- `6e15150f1f` **Client save and secrets.** `prepareSubmitValues` sends `null` for emptied fields. Secret fields show Stored / Clear / Undo.
- `0572ed7fbe` **Settings page.**
  - Seeded from the stored values.
  - `ConfirmDisableModal` + `disableCopy.ts`.
  - Test connection only for MLflow/Azure, before and after Enable, with the result next to the button.
  - Enabled/Disabled label.
- `b3ad5daad1` **Catalog page.**
  - Disable confirmation.
  - Toggle errors shown on the card.
  - "Try again" on load error.
  - "Where it shows up" line.
  - Disabled pill.
  - The modal is locked while a disable runs.
  - The test result clears when a field is edited.
  - Unused common.ts keys removed.
- `407419663a` **E-H6.** Adds `loaded` to the Extensions context. The lifecycle detail page shows a spinner, then redirects to `/model-inventory?modelId=:id` when Model Lifecycle is off.
- `25c719ce7d` **Lifecycle and risk import modal.** Failed lifecycle saves show "Not saved. Try again." The risk import modal shows the row errors from a 400.
- `9db6821cee`, `21ae72332a` **Docs.** `extensions.md` and the user guide `integrations/extensions.ts` are updated, including risk import all-or-nothing, the cap, and Framework Import ("All nine"). Mirrored to the website.

## What is next
1. Read the `/code-review high` findings and dispatch **one** fix subagent with the whole list. Also fold in two deferred minors: numeric spacing at `Clients/src/presentation/pages/Extensions/model-lifecycle/LifecycleItemField.tsx:306` (`gap: 2`) and in the `ModelLifecycleConfig.tsx` alert (`mb: 6`). Both must become pixel strings.
2. Gates: `zsh ~/verifywise/docs/ext-audit-tools/gates.sh ~/verifywise-ext-f`. Read the log closely.
3. Integration: `zsh ~/verifywise/docs/ext-audit-tools/run-it.sh ~/verifywise-ext-f verifywise_it_ext_f 'extension|risk-import|riskImport|tenantIsolation'`, without and with `rls`. Use a plain `|`. Check the suites actually ran (not "No tests found").
4. Semgrep 1.178.0, `--baseline-commit origin/develop`. The command is in `docs/session-handover-2026-11-15-ext-audit-2.md` line 33. Venv: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/eebaffb7-7224-41ac-8785-5521db209ba7/scratchpad/semgrep-venv` (if missing, `pip install semgrep==1.178.0`).
5. Push, then `gh pr create --base develop`: summary only, no test plan, unassigned. Never merge.
6. Before deleting the SDD workspace, copy every `Ruling:` line from the ledger into the final message. Then PR G (E-L2–L4), then PR H (E-M12, E-M13, E-L6, E-L7, E-L10).

## Decisions already made — do not relitigate
- All decisions in handovers 1–4 stand. Decision 4 (confirm before disable, naming what stops) was accepted by the user.
- **Save contract:** a field left out keeps its value; `null` clears; `""` keeps a secret. Clearing a required field returns 400 "Field '<key>' is required".
- **Disable copy is verified against the code** (`disableCopy.ts`). Four of the plan's sentences were corrected, and the reviewer spot-checked jira-incidents and framework-import:
  - **Azure:** "stops pulling Azure agents", not "hidden".
  - **Jira Assets:** all sync stops.
  - **Jira incidents:** import and status sync stop, and the Jira links on incidents are hidden.
  - **Framework import:** you can't attach a framework to a use case, but already-attached ones can still be assessed.
- **"Where it shows up"** uses the UI's real labels: "AI risks → Add new risk → Import from Excel", "Datasets → Bulk upload", "Frameworks → Manage frameworks → Import framework from Excel".
- **Website risk-import sentence:** the claims about duplicate-name rejection and change history were untrue, and no branch adds them, so the sentence was replaced with the repo text.
- **Parked minors** (rulings in the ledger):
  - Jira Assets test message stays English (PR H).
  - The "5000" in the cap message is hard-coded, separate from the constant.
  - The column name shows in the not-null `field`.
  - Each row takes 3 statements.
  - The hidden sheet is added even with 0 users.
  - "Will be removed when you save." also shows on a disabled extension.
  - The `!readOnly` guard is inconsistent.

## Traps and hard-won facts
- **The brief's `err.response.data.data` path was wrong.** `apiServices` throws a CustomException whose `.response` is the `{message, data}` body, so the risk import result is at `err.response.data`.
- **"Disable throws away unsaved edits" (E-L8)** did not reproduce on the settings page itself. The real loss came from the unseeded `formValues` plus the old server dropping omitted fields. The Slack, Jira and Lifecycle panels still lose unsaved edits on Disable, because they unmount.
- **Memory is tight.** A peer session's (`verifywise-rp-i`) jest suite ran at the same time and the system reaped all dev servers. Run one heavy job at a time with `--maxWorkers=2`.
- **The SDD workspace directory is `.superpowers/sdd/plan/`** (named after the plan filename), not `ext-f/`. Only `plan.md` lives in `ext-f/`.
- **Prettier on the guide file** would reformat about 750 lines. The guide `.ts` and the `.md` docs are not covered by `format-check` and were already non-conforming, so don't `prettier --write` them.

## Open items
1. **Blocking for the PR:**
   - The `/code-review high` result and its fix wave.
   - The whole-branch gates.
   - The integration runs, RLS off and on.
   - Semgrep.
2. **Not blocking:** no browser check of the catalog cards, the settings page, the lifecycle spinner and redirect, or the risk import modal.
3. **Not blocking:** the hidden-sheet dropdown is not checked in real Excel or LibreOffice.
4. **Not blocking, needs a product call:** disable copy and the guide say "Risk management" (the page title), while the sidebar says "AI risks".
5. **Not blocking:**
   - On a 5xx the card shows "Internal Server Error" next to the global toast.
   - In the disable modal, Cancel looks clickable while a disable runs but does nothing (StandardModal has no prop to disable it).
6. **Not blocking (PR H):** the "<name> enabled./disabled." banners are interpolated, so they can't be translated.
7. **Not blocking:** the dev stack is down (reaped). Restart only if the user asks.
8. Older open items in `-ext-audit-4.md` are unchanged:
   - Slack guide screenshot.
   - Release notes: Slack scopes and the `/api/slackWebhooks` deprecation.
   - `Servers/CLAUDE.md` refers to `scripts/apiDeprecations.ts`.
   - Worktrees `ext-a`/`b`/`c`.
   - Scratch DBs.
