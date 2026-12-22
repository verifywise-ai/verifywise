# Session handover: 2026-10-29 PM (intake issues #5166–#5169, field editor follow-up)

**Status:** Safe to stop. **Next action:** check the re-run of the failed `Unit & Component Tests (shard 4/4)` job on PR #5175, using `gh pr checks 5175 --repo verifywise-ai/verifywise`. It was re-run at the end of the session with the result unknown. If it fails again, find the failing test (see Traps) and fix it on `feat/intake-preview-roles`.

## Verified state (checked at the end of the session)

| Worktree | Branch @ HEAD | Unpushed | Tree | PR | CI at handover |
|---|---|---|---|---|---|
| `~/verifywise-formula-labels` | `feat/intake-formula-labels` @ `471f9e5e1` | 0 | clean | #5174 (#5166) | 21 pass, 2 skipping |
| `~/verifywise-preview-roles` | `feat/intake-preview-roles` @ `37597dd9b` | 0 | clean | #5175 (#5169) | **1 fail (unit shard 4/4, re-run started)**, 30 pass, 3 pending (Coverage Gate, E2E 1/5 and 4/5), 3 skipping |
| `~/verifywise-any-field-refs` | `feat/intake-any-field-refs` @ `5675bb572` | 0 | clean | #5176 (#5167) | 31 pass, 2 skipping |
| `~/verifywise-logic-overview` | `feat/intake-logic-overview` @ `4ded8c10b` | 0 | clean | #5177 (#5168) | 21 pass, 2 skipping |
| `~/verifywise-field-editor-review` | `fix/intake-field-editor-review` @ `80c7f4008` | 0 | clean | #5178 (#5165 follow-up) | 21 pass, 2 skipping |
| `~/verifywise-ll144-int` | `feat/ll144-generation` @ `4efdc0536` | 0 | clean | #5140 (on hold by user) | 35 pass, 2 skipping |

- All PRs are OPEN, unassigned, and BLOCKED on review only. #5165 is MERGED (`891befc24`), and its worktree has been removed.
- **node_modules symlinks:** `~/verifywise-field-editor-review/Clients/node_modules` points to `~/verifywise-formula-labels/...`, and `~/verifywise-logic-overview/Clients/node_modules` points to `~/verifywise-any-field-refs/...`. Remove each pair together, or the symlinked one breaks.
- Main checkout `~/verifywise` was not touched; it is still on `feat/ll144-self-service-module`.
- No dev servers are running (nothing on 3100 or 5180). The LL 144 smoke DB `verifywise_ll144_smoke` still exists, as described in `docs/session-handover-2026-10-29.md`.
- No subagents or background commands are running. The last CI watcher was stopped on purpose.
- Local gates last run on each branch (all exit 0):
  - **#5174:** 738 tests.
  - **#5175:**
    - Clients: typecheck, `i18n:audit:strict` (0 gaps), format-check, and vitest on PublicIntakeForm + IntakeFormBuilder + i18n + intakeRouting (369, then 60 after the last change).
    - Servers: the mirror jest suites (41).
  - **#5176:**
    - Clients: vitest 775, typecheck, i18n, format-check.
    - Servers: jest on intake + intakeFormLogic (887 tests, 40 suites), `npm run build`, format-check.
  - **#5177:** vitest 730, typecheck, i18n 0 gaps, format-check.
  - **#5178:** builder vitest 228, typecheck, format-check.
- **Not run anywhere:** the full client or server suites, and any browser check.

## What is done

- #5166 chip formula editor: `95124f9d6`, `471f9e5e1`, PR #5174.
- #5169 preview as role (simulation only, no server code): `52854bbc4`, `8f3e22762`, plus the heap cherry-pick `c72ceb3c4`. Test submit in the submitter preview: `ab24049e3`, `37597dd9b`. PR #5175.
- #5167 any-field references with Tarjan loop detection: `300366c98`, `5675bb572`, PR #5176.
- #5168 Logic overview panel: `04f7df7aa`, `4ded8c10b`, PR #5177.
- #5165 follow-up (Save on first edit, save races, stale replies): `a0ccbe267`, `713e10ee9`, `675a769fb`, `581ef4ad4`, `dcf6d16ef`, `80c7f4008`, PR #5178.
- #5140 Coverage Gate out-of-memory fix: `4efdc0536` (8 GB heap on that step only). Earlier in this session the gate passed 582/582 suites, 9,503 tests.
- User guide: `shared/user-guide-content/content/ai-governance/intake-forms.ts` changed in #5176 (any-field wording) and #5177 (Logic overview section). Both are mirrored, uncommitted, to `~/website/verifywise/content/user-guide/content/ai-governance/intake-forms.ts`.

## What is next

1. **#5175 shard 4/4 re-run:** `gh pr checks 5175 --repo verifywise-ai/verifywise`. If it passes, it was flaky. If it fails, see Traps for how to find the test.
2. **Browser check before merge, where jsdom can't reach:**
   - #5174 chip editor: caret next to chips, IME, native undo, in Chrome, Firefox and Safari.
   - #5175: banner and menu stacking, and Enter opening the submit menu.
   - #5177: the panel's look.
3. **After the user merges each PR,** remove its worktree after checking that no process runs from it, and keep the node_modules symlink pairs in mind:
   ```
   git worktree remove ~/verifywise-<name> && git branch -D <branch>
   ```
4. **Merge order:** #5174 and #5176 both touch `FormulaEditor.tsx` (#5176 changes only one string and a comment) and `FieldEditor.tsx`. #5176 and #5177 both touch the builder `index.tsx` and the user guide file. Expect small conflicts in whichever merges second.
5. **Still queued from earlier:**
   - Intake spec 3b (full reviewer brief) and 3c (weekly oversight email).
   - LL 144 #5140 cleanup after its merge (see `docs/session-handover-2026-10-29.md`).

## Decisions already made: do not relitigate

- **One PR per issue for #5166–#5169** (explicit user request). The user also said "yes" to a PR for `fix/intake-field-editor-review`, which became #5178.
- **#5166 uses the full chip/token editor**, not the plain-language-line MVP. The issue's acceptance criteria say no raw ids may show.
- **#5169 is a simulation only, with no server code changes.** The server still authorises every real action.
- **The submitter preview must not send by accident** (user: "this needs to be fixed", dropdown suggested). In a preview, Submit opens a menu offering Test submit (sends nothing) or Submit for real.
- **#5167 loops:** they block publishing, a draft can still be saved, and evaluation never hangs (fields in a loop come out empty). The pickers hide fields that would create a loop (`readersOf`).
- **The heap fix is the same commit on #5140 and #5175** (cherry-picked), so whichever merges first, the other merges cleanly.
- **#5140 is on hold** (user).
- **Do it inline when an agent spawn is blocked** (user choice after the auto-mode denials).
- Still standing: no PR without permission, PRs unassigned, no test plan section, no competitor names, `/code-review` after every task.

## Traps and hard-won facts

- **Auto mode blocked Agent spawns** for #5167 ("Data Exfiltration", twice, even with a short brief) and #5168 ("Auto-Mode Bypass"). The #5166 and #5169 briefs had been allowed. Don't retry spawns to get around this. Work inline, or ask the user.
- **The Coverage Gate runs out of memory.** The backend `test:coverage` uses `--detectOpenHandles`, which runs every suite in one process, and develop's 521 suites are near the 4 GB default heap. Any PR that adds server suites can tip it over (exit 134, "JavaScript heap out of memory", with no test failing). The fix is `NODE_OPTIONS=--max-old-space-size=8192` on that step only.
- **The client unit shards use `--reporter=blob`,** so the job log doesn't name the failing test; it's mostly MSW and network noise. To see failures, download the blob artifact and run `npx vitest --merge-reports`, or run that shard locally with `npx vitest run --shard=4/4` in `~/verifywise-preview-roles/Clients`.
- **`npx prettier` in a worktree without `node_modules`** uses another Prettier version. On the JSON fixture it expanded the whole file (1,599 lines). Run `npm ci` first. Prettier also keeps objects expanded once they're expanded, so edit `intakeFormLogic.cases.json` as text, not with a full `json.dump`.
- **`translations.ts` spreads modules last, so a module key overrides any existing key with the same text.** "About" already exists (meaning "About", German "Über"), and adding it to a module would have changed it everywhere. Check new keys with `grep -H` and filter out your own module. (`grep -h` drops filenames, which made my first check report false collisions.)
- **zsh doesn't split `$F` into words.** Use `xargs npx eslint < files.txt`.
- **`data-vw-no-translate` must equal `"true"`** for the DOM translator (`domTranslator.ts:119`). Text inside it is never translated, so don't put translatable fixed strings in it.
- **An implicit Enter submit needs a submit button.** With Submit as `type="button"`, a form with several fields ignores Enter. In a preview, keep `type="submit"` and cancel the click.
- **Review agents were wrong or overstated in places:**
  - The #5165 follow-up review said publish with an empty reply used to set the status to live. It didn't; the old code was the same.
  - One #5175 review said the success token fallbacks might be needed. They aren't: `theme.d.ts` declares them as required and `light.ts` defines them.
  - Every other finding was verified before being fixed.
- **The automated security review on #5167 was right:** per-field DFS in loop detection was quadratic. It's now a single Tarjan pass (`dependencyGraph` in `intakeFormLogic/evaluate.ts`, kept identical on client and server).

## Open items

- **BLOCKING #5175:** the unit shard 4/4 failure, cause unknown. Same branch code, and the other shards passed. A re-run was started.
- **Not blocking, but needed before merge:** no browser verification of #5174, #5175 or #5177.
- **Not blocking (#5178):** these were deliberately left:
  - A success message after a save reply for a form that's no longer open.
  - A double-click on Archive before the button disables.
  - Archiving with unsaved edits.
  - No router-level test for switching forms during a save.
- **Not blocking (#5178):** after a save with edits made during it, only a fixed list of server-owned values comes from the reply; anything else the server normalised arrives on the next save.
- **Not blocking (#5175):** `PreviewSubmitMenu` imports `MenuOption` from `IntakeFormBuilder/preview/PopoverMenu`, which couples the two pages, and it duplicates the popover styling. A shared component would fix both.
- **Not blocking (#5176):** loop and other logic validation messages stay in English, as before.
- **Not blocking:** `MEMORY.md` is 17.3 KB against a 17.1 KB target.
