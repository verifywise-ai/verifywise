# Session handover — 2026-11-15 (6): extensions audit, F + G open, H built

Previous: `-ext-audit-5.md` (F build), `-4`, `-3`, `-2`, `-ext-audit.md`. Their decisions and traps still apply. Audit source: `docs/ext-audit-tools/index.html` (findings array `F`, ids `E-*`).

## Status
**Safe to stop.** No subagent or background task is running. **Next action:** `/code-review high /Users/gorkemcetin/verifywise-ext-h`, then one fix wave, then gates, IT, Semgrep, push, PR (see "What is next").

## Verified state (checked at handover)
| Item | State |
|---|---|
| PR F #5390 | OPEN, CI green, not merged. Branch `fix/extension-settings-flows` @ `e03251e940`, worktree `~/verifywise-ext-f`, clean, 0 unpushed. |
| PR G #5393 | OPEN, CI: 0 failing, 0 pending. Branch `fix/extension-hygiene-isolation` @ `b22eb00bf9`, worktree `~/verifywise-ext-g`, clean, 0 unpushed. |
| PR H (not opened) | Branch `fix/extension-copy-design` @ `07d356c705`, worktree `~/verifywise-ext-h`, tree clean, **NOT pushed** (no remote branch). Built on F head + merge of G (`481334064e`), then 8 commits. |
| H gates at `07d356c705` (`gates.sh`) | Servers: build OK; format clean; i18n:audit:strict missing 0 / untranslated 2 (pre-existing `{score} ({band})`, `pong`) / stale 0; i18n:check-en OK; swagger+endpoints no diff; jest **692 suites, 11320 passed, 5 skipped**. Clients: typecheck clean; i18n strict DE/FR/ES 6766/6766, 0 gaps; format clean; vitest **1032 files passed (1 skipped), 11317 passed, 5 skipped**. |
| H not yet run | `/code-review`, integration (RLS off/on), Semgrep, browser check. |
| Local stack | All down: :3000 :5173 :8000 :8100 → 000. Not restarted (user did not ask). |
| Dev DB | Not written by this session. H's new migration `20261116005338-extension-catalog-copy.js` is **not applied to the dev DB** (only to scratch `verifywise_it_ext_h`). Scratch DBs used: `verifywise_it_ext_f`, `_g`, `_h`. |
| Website mirror (`~/website/verifywise/content/user-guide/`, never commit) | Holds F+G+H guide edits (11 files touched by H). `content/integrations/extensions.ts` matches H except line ~296 (Risk import template paragraph = text from Risks+Policies PR I). Uncommitted, as always. |
| Ledgers (source of truth) | F: `~/verifywise-ext-f/.superpowers/sdd/plan/progress.md`. G: `~/verifywise-ext-g/.superpowers/sdd/ext-g/{plan,progress}.md`. H: `~/verifywise-ext-h/.superpowers/sdd/ext-h/{plan,progress,task-6-brief}.md`. |
| Peer sessions | verifywise-38 (shell), mp-1b, mp-1f idle — not ours. |

## What is done
- **PR F #5390** opened after `/code-review high` + fix wave (8 commits `fb66dd9dcb`…`e03251e940`). Gates: jest 11260, vitest 11278; IT 90/90 RLS off+on; Semgrep 0.
- **PR G #5393** (E-L2a/b, E-L3a/c/e, E-L4; 18 commits). Task 1 `17c8663aa4` `9cf4351a13` `098652a1c5` `cb1712b8a0` `3019e82707`; Task 2 isolation `ac8ccfa158`; Task 3 `f013d3b61e` `1d4953b0bb`; review fix wave `c726f775d5` `8ffff462bc` `5937bd5d26` `4f3ed27f83` `ea833177d8` `e5028b75f3` `db687eb73e` `8aaa3b6cc8` `9b407c97ba` `b22eb00bf9`. Gates: jest 11287, vitest 11228; IT 206/206 RLS off+on; Semgrep 0.
- **PR H** (E-M12, E-M13, E-L6, E-L7, E-L10):
  - `481334064e` merge G (conflict resolution below)
  - `748c2ad452` catalog rename migration, Slack description, permission text, JIRA→Jira server messages
  - `fe81d2816e` docs (router count, useCan guard), root CLAUDE.md 9 extensions
  - `7529869935` fixed T1 migration's stale Framework import description
  - `c9ee298c7e` catalog i18n (`catalogCopy.ts` + parity test, 101 entries ×3), interpolations split
  - `f8ba458cd7` Risk import + dataset bulk upload (StandardModal, CustomizableButton, sentence case, px spacing)
  - `d0aca31f2e` Model lifecycle (3 dialogs → StandardModal, buttons, copy, spacing)
  - `5ade55d546` MLflow, Azure, Jira Assets/incidents, sync panel, AgentTable, Extensions theme.ts
  - `07d356c705` user guide (13 files) + exploreVideos nine extensions

## What is next
1. `/code-review high /Users/gorkemcetin/verifywise-ext-h` (never while tests run in that worktree). Review range includes F+G commits because H's upstream is F; tell the reviewer to focus on `481334064e..HEAD` or diff against `origin/fix/extension-hygiene-isolation`.
2. One fix subagent with the whole list. Then `zsh ~/verifywise/docs/ext-audit-tools/gates.sh ~/verifywise-ext-h`. If the jest section prints nothing or a suite fails, rerun jest alone / the suite alone before concluding (load flakes, see traps).
3. IT: `zsh ~/verifywise/docs/ext-audit-tools/run-it.sh ~/verifywise-ext-h verifywise_it_ext_h 'extension|risk-import|riskImport|mlflow|azure-ai-foundry|jira-assets|model-lifecycle|tenantIsolation|deferred'`, then same + `rls`. Plain `|`.
4. Semgrep 1.178.0 from venv `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/eebaffb7-7224-41ac-8785-5521db209ba7/scratchpad/semgrep-venv/bin` (if gone: `pip install semgrep==1.178.0`); after `git fetch origin develop`: `semgrep scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop --quiet`.
5. Push (`run_in_background`). PR base: if F and G are both merged → `develop`; otherwise open against `develop` and say in the body it contains F (#5390) and G (#5393) and should merge after them. Summary only, no test plan, unassigned, never merge. Mention: catalog rename migration, the single-word dictionary keys, Reset button removed, release note that catalog names changed.
6. When F/G merge: whichever merges second hits the conflicts below — rebase/merge using the same resolution.
7. Audit is then complete (A–H). Update memory `extensions-audit-2026-11-14.md` and MEMORY.md line.

## Decisions already made — do not relitigate
- All decisions in handovers 1–5 stand (4 audit decisions accepted 2026-11-15).
- **E-L3d (lifecycle TIMESTAMP→TIMESTAMPTZ) deferred**: rewrites 7 tables, assumes DB TZ UTC, no user-visible bug. Stated in #5393.
- **Jira Assets email format check is cloud-only**: Data Center uses the field as Username.
- **Pickup lookup failure (G finding 5)**: job fails without a run row; the client's poll already ends with "The sync did not start. Try again." in ~9s. Not writing a failed row behind the gate.
- **H naming (picked per house sentence-case rule)**: Model lifecycle, Risk import, Dataset bulk upload, Framework import, "Jira Assets" (was "Jira Assets Integration"); MLflow/Jira spelling; Slack description lists only what is sent (membership/roles, use cases, policy reviews, deadlines); `extension.admin` = "Enable, configure and disable extensions"; forced 30/34px heights removed.
- **Single-word dictionary keys accepted** (error, errors, created, updated, set, rows, imported, no changes, enabled, disabled, item, active, available, completion status): the DOM translator matches whole text nodes only, no patterns; precedent `failed`/`items`; `CODE`/`PRE`/`data-vw-no-translate` are skipped. Say so in the H PR.
- **Numeric spacing → px at the 2px theme unit** (keep rendered size), e.g. F's `gap: 2` → "4px", `mb: 6` → "12px".
- Keep dictionary key "Imported from JIRA Assets" (stored use-case goals contain it).
- Parked in F: risk import 3 statements/row; Test connection shown for any extension with config fields; settings-page double toast (catalog fixed).

## Traps and hard-won facts
- **F↔G merge conflicts** (both `extensions.md` jira-assets test-connection row and `Servers/controllers/__tests__/extension.testConnection.test.ts`): resolution in `481334064e` — keep G's `...jest.requireActual(...)` mock (supplies F's `JiraNotConfiguredError`), combine both doc sentences, and F's "missing configuration" tests now pass valid fields (parse-first order: empty submission → "Jira base URL is required" since H renamed it; G alone still says "JIRA Base URL is required").
- **`git checkout --theirs <file>` takes the whole file**, dropping the other side's non-conflicting additions. Resolve hunks by hand. After `git checkout -m`, markers read `<<<<<<< ours` / `>>>>>>> theirs`, not branch names.
- **zsh**: `echo ######` comments out the rest of the line; `--include=*.test.ts` unquoted is a glob error (`no matches found`) — quote it.
- **gates.sh jest step can print nothing** (its `--detectOpenHandles` + grep). Rerun jest alone with a full log.
- **Load flakes**: full jest under a peer session's jest failed `intakeFormReviewTime.route.test.ts` (2 tests) and once `policyReviewReminderJobs` teardown; IT `extensionRuns.isolation` hook timeouts (60s, run took 1567s). All pass alone (11/11, 4/4 in 16s). Check `ps aux | grep jest` for peer runs.
- **Default `logger` has no production transport and drops the error arg** → use `logStructuredError` (added in G, `utils/logger/fileLogger.ts`).
- **Server i18n scanner treats any `messageKey`/`i18nKey` value as an en.json key** — use the English text as the key. Server interpolation is single-brace `{max}`.
- **Seed migrations were edited in place after running** (framework-import description) — read the current seed text, not the first version, when writing UPDATE migrations; T1 got this wrong and T2 caught it.
- **Website `extensions.ts` mirror**: never overwrite whole; it carries other branches' edits (PR I line ~296). Patch only.
- Memory is tight (16 GB): one heavy job at a time, `--maxWorkers=2`.

## Open items
- **Blocking for H PR**: `/code-review high` + fixes, IT RLS off/on, Semgrep.
- Not blocking: no browser check of any F/G/H UI (catalog cards, settings page, lifecycle redirect/spinner, risk import modal, configure-lifecycle modals, 24px chips, MLflow details modal 16px gaps, Jira Assets 34px buttons, 3px/6px tiny gaps spelled out in px). Dev stack is down.
- Not blocking: dev DB needs `20261116005338-extension-catalog-copy.js` applied after H merges (via normal migrate), else old Title Case names show locally.
- Not blocking: line ~296 of guide `integrations/extensions.ts` will conflict between H (F's 5,000-row text) and Risks+Policies PR I (`fix/risks-policies-copy-docs`, duplicate-name rejection) — merged paragraph needs both.
- Not blocking (left by H, listed in H ledger): GroupStatsCard/JiraUseCaseOverview "n label out of total" sentence; LifecycleItemField "Enter {name}" placeholder; useFileAnalysis stored parse errors; ExtensionSyncPanel "Every N hours"; numbers inside sentences in risk import/bulk upload ("Showing first 10 of N errors" etc.); "Workspace ID" + some placeholders untranslated; explore video card titles untranslated (pre-existing).
- Not blocking: slack guide screenshot `slack-notifications.png` stale; Slack alt text written from code, image unseen.
- Not blocking, product call: disable copy says "Risk management" (page title) while sidebar says "AI risks".
- Release notes owed: Slack scopes + `/api/slackWebhooks` deprecation (PR D/E), catalog names renamed (H), ENCRYPTION_KEY required in prod (C).
- Older: `Servers/CLAUDE.md` names nonexistent `scripts/apiDeprecations.ts`; worktrees `ext-a`…`ext-h` and scratch DBs to clean once merged (check for running processes first).
