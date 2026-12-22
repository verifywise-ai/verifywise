# Session handover: 2026-10-13 (PM): intake form logic

## Status

Safe to stop. Next action: the user goes through the 13 rulings listed under "What is next" one by one, then decides on another `/code-review` and on opening a PR (never open a PR without an explicit "open the PR").

## Verified state (checked at handover time)

| Item | State |
|---|---|
| Worktree | `/Users/gorkemcetin/wt-intake-logic`, branch `feature/intake-form-logic`, HEAD `1dc9c6538` |
| Pushed | yes; 0 unpushed; 0 behind `origin/develop` (base `58fb5ac1c`); 17 commits ahead |
| Tree | clean |
| PR | none (user has not authorised one) |
| Servers gates at `1dc9c6538` | `npm run build` 0, `format-check` 0, `check:api-drift` 0, `npm run test` 441 suites, 6336 passed / 5 skipped |
| Clients gates at `1dc9c6538` | `typecheck` 0, `i18n:audit:strict` 0 (0 gaps de/fr/es), `format-check` 0, `npx vitest run` 860 files, 8686 passed / 5 skipped |
| Clients eslint | **cannot run**: exit 2, `typescript-eslint does not support TS 7.0` (also on develop). No Clients code in this branch has been linted |
| `/code-review` on `1dc9c6538` | **not run** (4 passes ran on earlier heads; see "What is done") |
| Manual browser test of the feature | **not done** (plan's final manual check skipped) |
| Local app | :3000 (404 = alive), :5173 200, :8000 200, :8100 (404 = alive), but running from the MAIN checkout (`~/verifywise`, branch `docs/intake-form-logic-spec` @`8f9b32326`), not from the feature worktree |
| Main checkout | `~/verifywise` on `docs/intake-form-logic-spec` @`8f9b32326` (spec + plan only), no tracked changes |
| DB | not touched (no migrations in this feature; schema is JSONB in `intake_forms.schema`) |
| Website user guide | `~/website/verifywise/content/user-guide/content/ai-governance/intake-forms.ts` matches the branch copy (mirrored, NOT committed in the website repo) |
| Disk | 98%, 12 GB free |
| Ledger | `docs/intake-form-logic-ledger-2026-10-13.md` (untracked copy of the SDD ledger; the `.superpowers/sdd` workspace was deleted) |

## What is done

- Spec `docs/superpowers/specs/2026-10-13-intake-form-logic-design.md`, plan `docs/superpowers/plans/2026-10-13-intake-form-logic.md`: also on branch `docs/intake-form-logic-spec` (`8f9b32326`) and copied into the feature branch (`54406f42a`).
- T1 formula parser/evaluator `f756f7a45`; T2 conditions/evaluateForm/cleanSubmission/validateSchemaLogic `0f7900742` (both agent-implemented and agent-reviewed).
- T3 server save checks + submission cleaning `b80d5de1f`; T4 risk scoring `249b04098`; T5 client copy + types + format helpers `41295b4a6`; T6 public form `f4c276cf8`; T7 builder calculated fields `a11e63fe9`; T8 builder rules/risk tags/live checks `e63983cb7` + translations `230da21d2`; T9 review screens `bc44fd53f`; T10 docs `646da1230` (T3–T10 implemented and reviewed inline).
- Final whole-branch review (opus) → fix wave `d725f238a` (builder order sync, removed-ref rule rows, chained hint), re-review 7/7 addressed.
- `/code-review` pass 1 → `edb994e1f`; pass 2 → `7a83d4d2d`; pass 3 + user scoring decisions → `4f58dc332`; pass 4 + decisions → `1dc9c6538`.

## What is next

1. **User reviews the 13 rulings** I made on their behalf (from the final summary of the previous session; full lines in `docs/intake-form-logic-ledger-2026-10-13.md`, grep `Ruling`):
   1. "Fill in X to calculate" hint is English only (template literal; the public form has no runtime translation).
   2. The two copies of the logic module change together (identity test enforces it).
   3. Tasks 3–10 implemented and reviewed inline (user-approved; agents were blocked).
   4. Clients commits used `--no-verify` (user-approved; eslint crashes on TS 7).
   5. Plan defect: Vitest `it.each` needed typed cases.
   6. Unchecked tagged checkbox / tagged-only scoring: **superseded** by the user's scoring decisions below.
   7. Decimals input: `InputProps.inputProps` drops Field's aria attributes on that one input (follow-up: add a `step` prop to `Field`).
   8. "Other answers (N)" and the hint untranslated (same as existing "Additional answers (N)").
   9. Deferred: `watch()` re-renders the public form per keystroke; formulas parsed once just to log a warning.
   10. Two copies vs `shared/` module: user's approach A.
   11. The `{` field picker uses MUI `Menu` (no house component for a typeahead popup).
   12. Mid-word compounds ("telehealth", "biomedical") not matched (user chose word-start).
   13. Literal colours in `CalculatedFieldDisplay.tsx` (plan allowed the public form's existing literals).
2. Optionally run `/code-review feature/intake-form-logic` on `1dc9c6538` (standing order). Every pass so far found 5–10 new items, 2–5 of them real.
3. Optionally browser-test: start the app from the worktree (`cd ~/wt-intake-logic/Servers && npm run watch`, `cd ~/wt-intake-logic/Clients && npm run dev`), after stopping the main-checkout servers on :3000/:5173.
4. PR only on explicit request. The PR body must state: unknown answer keys are dropped on submit; scoring changes (word-start matching, option and checked-checkbox labels scored, number/date/calculated not scored, tags decide first with fallback, high-risk floor); Clients code unlinted because eslint cannot run with TS 7.

## Decisions already made: do not relitigate

- Calculated fields are arithmetic only (`+ − * /`, parentheses, constants), shown live to the submitter, recomputed by the server. Formulas and conditions reference **earlier** fields only.
- Show/hide rules: several conditions, match all/any; an empty referenced answer makes every operator false except `is_empty`/`is_not_checked`; hidden fields are never required and their answers are dropped.
- Logic module mirrored byte for byte (approach A), one fixture read by Jest and Vitest; not a `shared/` module (Servers `rootDir`/dist layout risk).
- Fields mapped to required entity fields (use_case: `project_title`, `goal`; model: `name`) cannot have rules (enforced on server too).
- Review dialog gets an "Other answers" section; a visible calculated field with no result is stored as `null`; hidden ones are left out (`answered` flag on the by-entity endpoint).
- **Scoring (user, after review passes):** tagged answers decide a dimension when they match any keyword, else all answers; high-risk keywords in any answer set a floor; keywords match at word start (plurals + compounds count, "renamed" ≠ "name"); select scored by option label, checked checkbox by its label.
- Builder: calculated type in a collapsed "Advanced" palette section; rule and risk sections collapsed; "Required when shown"; Save and Publish blocked while `validateSchemaLogic` reports errors.
- Never open a PR without explicit permission; pushing is fine.

## Traps and hard-won facts

- **Auto mode blocks Agent launches intermittently** (`[Auto-Mode Bypass]`): implementer and per-task reviewer launches were blocked from Task 3 on; the final reviewer, the re-reviewer and all `/code-review` forks went through. Do not route around it.
- **Clients pre-commit hook fails on develop**: lint-staged runs `eslint --fix`, which crashes ("typescript-eslint does not support TS 7.0"; Clients pins `typescript@7.0.2`, `typescript-eslint@8.71.1`). Any Clients TS commit needs `--no-verify` until fixed.
- **react-hook-form 7.89 re-registers a Controller on every render** (`useRef(control.register(...))` evaluates its argument each render, and `register` sets `mount: true`). `unregister(keepValue)` alone does not stop a still-mounted hidden field from validating. Fix used: unmount hidden fields immediately (no exit animation). The final reviewer claimed the opposite; it was wrong, and a test proves it (`PublicIntakeForm.logic.test.tsx` "submits right after a required field is hidden").
- **`... | tail -1` hides a failing exit code**: one Task 9 commit went in with 2 unformatted files. Check gate exit codes explicitly.
- **Prettier/eslint rewrap the module files at commit**: always `cp` the committed server files to the client copy, never re-transcribe from the plan.
- **Plain-object lookups keyed by user data** (`REQUIRED_ENTITY_FIELDS[entityType]`, `OPERATORS_BY_TYPE[ref.type]`) throw for `"constructor"`; both now use `hasOwnProperty`.
- **The i18n audit cannot see template literals or strings returned from functions**; the DOM translator (`Clients/src/i18n/domTranslator.ts`) matches exact trimmed text, so such strings still need dictionary entries.
- **`/code-review` keeps finding new items each pass** and two passes contradicted each other on tag semantics; the user settled it (see Decisions).
- node_modules in the worktree are APFS clones (`cp -cR`) of the main checkout's (lockfiles identical to develop); no `npm install` needed.

## Open items

| Item | Blocking? |
|---|---|
| `1dc9c6538` not through `/code-review` | user's call |
| Feature not tested in a browser | not for code; recommended before merge |
| Clients code unlinted (eslint broken by TS 7 on develop) | no for this branch; tooling fix needed repo-wide |
| 13 rulings awaiting user review | user's call |
| Deferred minors (fixture positions, duplicate field ids not flagged, `watch()` perf, warn-only parse, renumber helper, duplicated `hasAnswer` rule, decimals aria) | no |
| PR not opened | waiting on explicit request |
| Carried over from the morning handover: PR #4967 sync-engine fixes (3 `/code-review` findings) in `~/wt-sync-engine` | yes for #4967 merge (separate work) |
