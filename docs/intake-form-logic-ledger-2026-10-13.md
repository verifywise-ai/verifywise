# SDD ledger — plan: docs/superpowers/plans/2026-10-13-intake-form-logic.md
Spec: docs/superpowers/specs/2026-10-13-intake-form-logic-design.md
Worktree: /Users/gorkemcetin/wt-intake-logic, branch feature/intake-form-logic off origin/develop 58fb5ac1c; spec+plan commit 54406f42a.
node_modules: APFS clones of the main checkout's (lockfiles identical to develop). Disk ~5.9 GB free — avoid npm install.
Baseline (54406f42a): Servers intake jest 4 suites / 94 passed; Clients intake vitest 14 files / 95 passed.
Plan pre-validated before approval: logic module code + fixture extracted and run (113/113), typechecks under Servers and stricter Clients flags; formatter outputs checked against Node Intl.

## Pre-flight scan

| Rows | Produces / consumes | Finding |
|---|---|---|
| T1 ↔ T2 | T1 creates types/formula/index, fixture, Jest runner; T2 extends all three | consistent; T2 runner import list replaces T1's |
| T2 ↔ T3 | `cleanSubmission(schema, answers)`, `validateSchemaLogic(schema, entityType)`, `parseFormula` | signatures match; IIntakeFormField structurally fits LogicField (checked) |
| T2 ↔ T5 | client copy must be byte-identical to server module | T5 copies after T2; any later edit to Servers/services/intakeFormLogic must be mirrored (see ruling 2) |
| T3 ↔ T4 | controller passes cleaned data to `calculateSubmissionRisk` | consistent |
| T3 ↔ T9 | same controller file and same test file `intakeForm.formLogic.test.ts`; T3's mock list already includes `getSubmissionByEntityQuery` | consistent |
| T5 ↔ T6/T7/T8/T9 | `formatCalculatedValue`, `describeFormula` (T5); `formatAnswer` appended T9; FieldType "calculated" + label maps (T5) | consistent |
| T5 ↔ T9 | `IntakeSubmission.data` (T5) read by modal (T9); `IntakeSubmissionField` extras (T9) | consistent |
| T7 ↔ T8 | FieldEditor (`allFields`, `earlierFields`, EditorSection from T7; rules/risk/errors T8); FieldCard (`fields` T7, `hasLogicError` T8); FormCanvas; index.tsx | consistent, edits are additive |
| T1 self | tests vs code | 30 cases pass (pre-run) |
| T2 self | tests vs code | 83 cases pass (pre-run) |
| T3 self | 8 tests vs controller edits | consistent; update test relies on existingForm before the new check (it is) |
| T4 self | 8 new tests vs scorer | hand-checked each expected score |
| T5 self | identity test vs `cp` + prettier | both packages prettier 3.9.9, same options except quoteProps (no mixed quoting in module) |
| T6 self | 4 tests vs page edits | relies on RHF unregister(keepValue) for hidden required fields — Review Focus 1 |
| T7 self | palette/formula tests vs code | parse-error position verified (12) |
| T8 self | VisibilityEditor tests vs code; builder save test reuses describe helpers | consistent |
| T9 self | server + card + modal tests vs code | modal is default export; chevrons already imported |
| T10 self | guide blocks vs file format | single-quoted strings, `\'` escapes used |

Ruling: Task 6 hint "Fill in <label> to calculate" is a template literal the i18n audit cannot see and is not translated — the public form has no runtime translation today and the label is author content — costs an English-only hint on non-English forms if wrong.
Ruling: from Task 5 on, any change to Servers/services/intakeFormLogic/*.ts must be copied to Clients/src/application/utils/intakeFormLogic/ in the same commit (the identity test enforces it) — carried in every dispatch from Task 5 — costs nothing.
Task 1: dispatched (BASE 54406f42a, implementer haiku)
Task 1: implementer DONE_WITH_CONCERNS (f756f7a45, 30/30; prettier rewrapped files — Task 5 copies committed files, not brief text); review dispatched
Task 1: ⚠️ resolved — test evidence is in the report (RED/GREEN, 30/30, build, format); client copy comes from committed files via cp in Task 5 (plan text already says cp)
Task 1: minor (deferred): roundHalfAwayFromZero fallback branch (exponent-notation inputs like 1e-7, >=1e21) has no fixture case
Task 1: minor (deferred): runner's (c: any) callbacks not covered by the single eslint-disable line
Task 1: minor (deferred): parse-failure positions not pinned for unclosed '{' at end and lone leading '-'
Task 1: complete (commits 54406f4..f756f7a, review clean)
Task 2: dispatched (BASE f756f7a45, implementer haiku)
Task 2: implementer DONE (0f7900742, 83/83); review dispatched
Task 2: ⚠️ resolved — controller ran the committed module against the committed fixture in scratchpad: 113/113 (formula+form+clean+hint+schema), so fixture values and prettier-rewritten code agree
Task 2: minor (deferred): validateSchemaLogic does not flag duplicate field ids (byId/position resolve to the last duplicate)
Task 2: minor (deferred): REQUIRED_ENTITY_FIELDS[entityType] plain-object lookup would throw for entityType "constructor" — safe today: create (ctrl:544) and update (ctrl:679) validate entityType against the enum first
Task 2: minor (deferred): validateSchemaLogic fixture compares only error field ids, not the reason
Task 2: minor (deferred): evaluateForm test does not assert effectiveAnswers directly
Task 2: minor (deferred): validate.ts imports sortFields from evaluate.ts (plan-mandated coupling)
Task 2: complete (commits f756f7a..0f79007, review clean)
Task 3: dispatched (BASE 0f7900742, implementer sonnet)
Task 3: implementer dispatch DENIED by auto-mode classifier ([Auto-Mode Bypass]); brief ready at task-3-brief.md; BASE 0f7900742 — waiting on user
Ruling (user-approved 2026-10-13): Tasks 3-10 implemented inline in the controller session (auto mode blocked the implementer dispatch); task reviews still go to agents when allowed, else inline and noted — costs the fresh-context-per-task isolation.
Task 3: implemented inline (b80d5de1f; 8/8 new, 92 suites green; build/format/api-drift clean); review dispatched
Task 3: review agent DENIED by auto-mode classifier — reviewed inline (user-approved fallback). Checks: no raw formData after validation in either handler (ctrl:1995/2064, 2352/2428 use cleanedData); existingForm (ctrl:683) precedes update logic check (ctrl:727); create with no schema → [] . Spec ✅, approved.
Task 3: minor (deferred): prepareSubmissionData logs a warning per submit for an unparseable stored formula (should be impossible after save checks)
Task 3: minor (deferred): unknown answer keys are now dropped on submit (spec-intended behaviour change; note in PR)
Task 3: complete (commits 0f79007..b80d5de, review clean, reviewed inline)
Task 4: implemented inline (249b04098; 22/22, 93 intake green; build/format clean); review dispatched
Task 4: review agent DENIED — reviewed inline. Checks: old includes/fieldMappings removed (no matches); tagged-first fallback at intakeRiskScoring.service.ts:303-304; whole-word escaped patterns at :295. Spec ✅, approved. (Per-task review agents now consistently blocked; reviewing inline for Tasks 5-10, final review will try an agent once.)
Task 4: minor (deferred): keyword regexes recompiled per call (~150/submission) — could precompile per config
Task 4: complete (commits b80d5de..249b040, review clean, reviewed inline)
Task 5: implemented inline, tests 101/101 (90 module + 11 formatter), typecheck 0, i18n 0 gaps, format clean — COMMIT BLOCKED: pre-commit lint-staged 'eslint --fix' crashes on Clients ('typescript-eslint does not support TS 7.0'); same on develop's main checkout; waiting on user. Plan defect fixed: Vitest it.each needs typed cases (Record<string, Array<Record<string, any>>>) instead of (c: any) callbacks.
Ruling (user-approved): Clients commits use --no-verify while typescript-eslint rejects TS 7.0 on develop; prettier/format-check, typecheck and i18n:audit:strict run by hand before each — costs unlinted Clients code until the tooling is fixed (eslint cannot run anywhere today).
Ruling: Task 5 plan defect — Vitest's it.each typing rejects (c: any) callbacks over an untyped source; cases typed as Record<string, Array<Record<string, any>>> with inferred callbacks — costs nothing (same assertions).
Task 5: reviewed inline — identity test (6 files byte-identical), parity test vs ENTITY_FIELD_MAPPINGS, optional-only type additions; typecheck 0. Spec ✅, approved.
Task 5: complete (commits 249b040..41295b4, review clean, reviewed inline)
Task 6: implemented inline; RED 4/4 for the right reasons (textarea rendered, no hint, payload wrong); GREEN PublicIntakeForm 5 files / 29 tests; typecheck 0, i18n 0 gaps, format clean. Review Focus 1 (hidden required field) and 4 (pre-filled hidden answers) pinned and passing.
Task 6: reviewed inline — hooks placed before early returns; payload built with cleanSubmission; unregister keepValue effect keyed on hidden-field list. Spec ✅, approved.
Task 6: minor (deferred): watch() re-renders the whole page on every keystroke (fine for intake-sized forms)
Task 6: complete (commits 41295b4..f4c276c, review clean, reviewed inline)
Task 7: implemented inline; RED (no Advanced button; FormulaEditor missing); GREEN builder 11 files / 67 tests; typecheck 0; i18n 9 strings added per language, 0 gaps; format clean.
Task 7: reviewed inline — calculated hides placeholder/guidance/validation/mapping; earlierFields from sortFields; FieldCard fields prop only caller FormCanvas. Spec ✅, approved.
Task 7: minor (deferred): placeholder "Type { to insert a field" is not picked up by the i18n audit (attribute string) and is untranslated
Task 7: complete (commits f4c276c..a11e63f, review clean, reviewed inline)
Task 8: implemented inline; RED (VisibilityEditor missing; invalid form saved); GREEN builder 12 files / 73 tests; typecheck 0; i18n 11 strings added per language, 0 gaps; format clean.
Task 8: reviewed inline — save block runs before setIsSaving; logic errors memoised on schema+entityType; editor gets only its field's errors; card outline uses theme error colour. Spec ✅, approved.
Task 8: minor (deferred): operator labels and visibility summaries are returned from functions/objects the i18n audit cannot see; "is", "includes", "Shown when … match" etc. may be untranslated at runtime unless the translator matches them
Task 8: follow-up — the Task 7 and 8 minors (audit-invisible strings) fixed: 17 strings added for de/fr/es (domTranslator matches exact trimmed text). Commit after e63983cb7.
Task 8: complete (commits a11e63f..HEAD, review clean, reviewed inline)
Task 9: implemented inline; RED server 1 failing (answered missing), client 2 failing (no Other answers, no calculated row); GREEN server formLogic 9/9, client 39 files / 493 tests; typecheck 0, build 0, format clean both packages.
Task 9: reviewed inline — card hasAnswer distinguishes stored null from missing key; modal reads sub.data (repository type now has data); formatAnswer shared; showOtherAnswers reset on open. Spec ✅, approved.
Task 9: minor (deferred): "Other answers (N)" (like the existing "Additional answers (N)") interpolates the count, so the audit cannot see it and the DOM translator cannot match it
Task 9: format gate slip — 2 test files committed unformatted (tail swallowed exit code); fixed by amend → bc44fd53f; gates now checked by exit code
Task 9: complete (commits 230da21..bc44fd5, review clean, reviewed inline)
Task 10: implemented inline; guide sections + scoring fix + use-cases.md note; mirrored to ~/website (not committed there); Clients typecheck 0, format-check 0. Both doc files were already non-prettier on develop; not reformatted.
Task 10: reviewed inline — dimension table matches DIMENSION_CONFIGS (keys, weights 20/20/15/15/15/15); new headings before entity-field-mapping. Spec ✅, approved.
Task 10: complete (commits bc44fd5..HEAD, review clean, reviewed inline)
ALL TASKS COMPLETE. Next: final verification gates, then final whole-branch review (try agent once, else inline).
Final review: agent dispatched (opus) on 58fb5ac1c..646da1230; full gates running in background
Final review (opus agent): With fixes. Important: (1) canvas array order vs `order` field disagree after deletes/adds/duplicates (index.tsx:213-229, FieldPalette.tsx:158); (2) VisibilityEditor row with removed/moved ref shows first earlier field (VisibilityEditor.tsx:101); (3) firstMissingVisibleInput names a calculated field for chained null (evaluate.ts:118-124). Minor: null condition crashes evaluation; unchecked tagged checkbox falls back (deliberate, PR note); LLM prompt shows "null" for calculated; decimals input accepts 2.5. Ledger triage: all deferred except T3 dropped-keys → PR note.
Clients full gates: typecheck 0, i18n 0, format 0, vitest 858 files / 8671 passed / 5 skipped.
Servers full gates (pre-fix, 646da1230): build 0, format 0, api-drift 0, npm run test 441 suites / 6325 passed / 5 skipped.
Final fix wave (inline): d725f238a — Important 1-3 + minors 4 (malformed rule), 6 (LLM null), 7 (decimals step), T2 constructor guard. New tests: fieldOrder.test.ts (2), VisibilityEditor removed-ref (1), fixture +4 cases (chained hint ×2, malformed rule, constructor). Servers focused 181/181, build 0, format 0; Clients typecheck 0, i18n 0, format 0, vitest 45 files / 529.
Ruling: final-review minor 5 (unchecked tagged checkbox falls back to all answers) — keep: unchecked and untouched cannot be told apart in the UI, so treating both as "no tagged answer" is consistent; PR note — costs a dimension scored from all answers when the author expected neutral.
Final fix wave: scoped re-review dispatched
Final fix wave re-review (sonnet agent): 7/7 ADDRESSED, no new Critical/Important.
Parked — decimals input's InputProps.inputProps replaces Field's own htmlInput props (aria-describedby/aria-invalid/autofill sx) on that one input — Ruling: keep for now; no helper or error text is wired to it, fix by adding a step prop to Field in a follow-up — costs those aria attributes on the decimals input.
Final review clean after one fix wave.
/code-review #1 (branch @d725f238a): 10 findings. Fixed in edb994e1f: #2 plurals (+cached patterns #9), #3 isEmptyAnswer in validateFormData, #5 hidden field unmounts at once (RED verified against old page), #8 withSequentialOrder uses sortFields. Full gates: Servers 441/6332, Clients 859/8679.
Ruling: /code-review #1 (tagged answers silence untagged ones for that dimension) — keep: it is the user's chosen design (tagged only, fall back when none); surfaced to the user — costs understated risk when a tagged answer has no keyword but free text does.
Ruling: /code-review #4 (interpolated strings untranslated) — keep: same as the earlier hint ruling and the existing "Additional answers (N)" pattern — costs English text in two places.
Ruling: /code-review #6 (watch() per-keystroke re-render), #7 (redundant formula parse for a warning) — defer as minors — costs some CPU on large forms.
Ruling: /code-review #10 (two copies vs shared/) — keep: user chose approach A (mirrored copies) over B (shared/ needs a Servers rootDir change) — costs double edits, enforced by the identity test.
/code-review #2 dispatched on edb994e1f
/code-review #2 (edb994e1f): 10 findings. Fixing: #1 unchecked tagged checkbox counts as the tagged answer (REVISES the earlier "keep" ruling on final-review minor 5 — spec says fallback only when no visible non-empty tagged field; false is non-empty), #2 OPERATORS_BY_TYPE own-property guard (+fixture), #3 isEmptyAnswer in card/modal (+card test), #4 index keys for error rows, #5 public form uses sortFields, #9 MAX_CONDITIONS / MAX_DECIMALS / DEFAULT_DECIMALS imported.
Ruling: /code-review #2-#10 (raw MUI Menu for the '{' field picker vs CustomizableButton+Popover) — keep: the house pattern is a dropdown button; this is a typeahead popup anchored to a text input, with no house equivalent — costs a bespoke menu style.
Ruling: /code-review #2-#6/#7/#8 (watch() perf, two copies, warn-only parse) — same as pass 1 rulings.
/code-review #3 (7a83d4d2d): fixed — operator change keeps the chosen value (withOperator), builder tolerates stored rules without a conditions array, scoring uses isEmptyAnswer ([] / whitespace are not tagged answers).
USER DECISIONS (2026-10-13): (a) tags = tagged first, fall back to all answers when the tagged answers match no keyword (supersedes "tagged only" and the pass-2 unchecked-checkbox change); (b) keywords match at word start (plurals + compounds count; "renamed" still excluded). Spec §7, user guide (mirrored to website), use-cases.md updated.
Deferred again (repeats): watch() perf, interpolated strings, warn-only parse, renumber helper, duplicated hasAnswer rule.
/code-review #3 fixes + decisions: 4f58dc332. /code-review #4 (4f58dc332): user decided — high-risk keywords set a floor (tags never hide high risk); fixed floor, whitespace-required on client, Publish logic check, decimals clearable, risk-step animation → 1dc9c6538. Full gates: Servers 441/6336, Clients 860/8686.
Ruling: /code-review #4 (compound words mid-word: "telehealth", "biomedical") — keep: word-start matching was the user's choice — costs missed mid-word compounds.
Ruling: /code-review #4 (literal colours in CalculatedFieldDisplay) — keep: plan Global Constraints let the public form keep its existing literal colours — costs drift from the theme on that page.
Commit 1dc9c6538 not yet through /code-review: the loop finds new items every pass; next pass left to the user.
Commit 1dc9c6538 pushed; workspace deleted after copying this ledger here (untracked).

## User review of the 13 rulings (2026-10-13, late)
Kept: 1 (English-only hint), 2 (copies change together), 3 (inline T3-T10), 4 (--no-verify, PR notes unlinted), 5 (it.each typing), 9 (watch()/warn parse deferred, not in PR body), 10 (approach A), 11 (MUI Menu picker), 13 (public form literal colours).
Superseded: 6 — by the user's scoring decision; stale comment at intakeRiskScoring.service.ts ~287 rewritten.
Fixed: 7 — decimals input uses Field min/max (no step prop needed; aria kept; test added). 8 — "Other answers"/"Additional answers" labels in own <span> so the DOM translator matches them; de/fr/es added; card tests updated. 12 — "telehealth", "telemedicine", "biomedical" added as high-risk keywords (data sensitivity + domain criticality); develop's substring matching scored these, word-start did not; test + spec sentence added.

## /code-review pass 6 (cd7d05a7d), user-approved triage
Fixed: non-string prefix/suffix rejected + formatter guard; riskDimension stripped from public payloads; null optional logic props = not set.
Kept (PR note): checked checkbox with negated label ("No biometric data…") scores its keywords — user's label-scoring decision.
Rejected: "unregister effect redundant" — proven needed by "submits right after a required field is hidden".
Already ruled: i18n template strings (r1), watch()/warn parse (r9), colours (r13). Skipped: duplicated submit-handler block (cleanup).

## Later passes (2026-10-13, evening)
- Pass 5 triage (user): floor from untagged answers only; drafts save with logic errors (active/publish strict, client+server); duplicate ids rejected; dimension options derived. Commit cd7d05a7d.
- Pass 6: affix type check, public payload strips riskDimension, null props = unset. e7f6159bb. AI scorer prompt uses option labels: c42294309.
- Pass 8: leftover conditions removable when nothing above; rules blocked on required-mapped fields; update skips logic check unless schema/entityType/status change. cdecf3d2c.
- Cutoff rule (user-approved): fix what a user or auditor would notice; defer internal tidiness.
- Deferred minors: toNumber accepts "0x10"/"1e3" via API; stored calculated values display with current format; duplicated submit-handler block; sortFields reuse in getSubmissionByEntity; unreachable doPublish guard.
- PR body must note: checked checkbox with negated label scores its keywords; Clients unlinted (TS 7); unknown keys dropped; scoring changes.
- PR #4969 opened (user asked). Pass 10 → a197ff4e6 (option values, formula picker focus, Publish anyway message). Pass 11 → 401bdceff (option check scoped to rule-referenced fields; null data guard). Pass 12: nothing new above cutoff. Pre-existing on develop, not this PR: FieldEditor 300 ms debounce drops edits when Save/Publish/field switch happens within it — candidate separate fix.
