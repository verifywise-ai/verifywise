# SDD ledger — plan: /Users/gorkemcetin/verifywise-e23-pr2/docs/superpowers/plans/2026-11-22-pr2-osfi-e23-completeness-report.md

Spec: docs/superpowers/specs/2026-11-22-osfi-e23-mrm-completeness-report-design.md (§8). Branch feature/e23-mrm-completeness-report, base d1ce87d89a (plan commit), stacked on PR 1 #5469.
Explorer notes (code facts): /Users/gorkemcetin/verifywise-e23-pr2/.superpowers/sdd/2026-11-22-pr2-osfi-e23-completeness-report/explore-{pipeline,mrm,analyzers}.md

## Pre-flight scan
| Pair / task | Produces vs consumes | Finding |
|---|---|---|
| T1 → T4–T7 | T1 "declare section data types with fields from Tasks 4–7" | T1's implementer only sees its own brief → cannot know fields. CONFLICT |
| T1 → T12 | E23_PARAMETER_FIELDS | ok |
| T2 → T3 | validateReportParameters / validateScheduleConfig / rollingPeriod | ok |
| T2 self | computeNextRun "unknown frequency throws" | Scheduler tick may not isolate per-schedule errors; existing rows with odd frequency could break every schedule. CONFLICT with safety |
| T3 → T7 | sched.parameters_config / reportKind / templateId | ok |
| T3 ↔ T11 | TemplatesTab duplicate (T3 does, T11 verifies) | ok |
| T4 → T5/T6/T7/T8 | MrmModelFacts, buildMrmFleet, buildInventoryAppendix, METRIC_STALE_DAYS | ok |
| T5 → T6/T7/T8/T10 | evaluateE23Rules output, E23_RULES, coverage | ok |
| T6 → T8 | e23Text.ts created in T6, extended in T8 | ok (T8 says "extend") |
| T7 → T8/T9/T10 | ReportData sections + e23Glance + result.e23Glance | ok |
| T8 → T9 | renderers; T9 exports docx helpers | ok |
| T9 → T10 | fix-it document gains recommended actions in T10 | ok (T9 renders "not produced" line until T10) |
| T1 self | tests 18 entries = 13 + 5 | ok |
| T3 self | v1 routes + legacy reuse | ok |
| T5 self | computeNextReviewDue(tier, from) exists per explorer | ok |
| T12 self | migration inlines JSON; test compares with TS const | ok |

Ruling: T1 declares only the types it owns (parameters, request/metadata/result fields, catalog kinds); Tasks 4–7 each declare their own section data types in i.reportGeneration.ts and add them to ReportData.sections — briefs are task-scoped — cost if wrong: types land one task later, no rework.
Ruling: T2 keeps the existing monthly fallback for an unknown stored frequency, with a logger.warn, instead of throwing; new bad input is rejected by validateScheduleConfig — a throw could stall the scheduler tick for every org on legacy rows — cost if wrong: an odd legacy row keeps running monthly.
Note T1: E-23 keys have SECTION_LABELS but no SECTION_INSTRUCTIONS (generic instruction applies) — T10 decides.
Task 1: complete (commits d1ce87d..66c333d, review clean; minors: quarterly handled in T2, kindViolations wiring in T3)
Ruling: T2 rollingPeriod = start: runDate minus one interval (month math clamped to month end), end: runDate minus one day — the plan formula (end − interval + 1 day) overlaps consecutive 1st-of-month runs (07-01 → 05-31…06-30); the new rule gives calendar months/quarters for 1st runs and never overlaps runs on the same day-of-month — cost if wrong: run-on-31st periods start on the clamped day (03-31 → 02-28…03-30).
T2 fix round 1: 9aa1250127 (rolling period ruling + 3 minors); scoped re-review dispatched
T2 re-review round 1: 4/4 ok; NEW Important: fallback warn assertion vacuous (test :58, no mockClear) — fix round 2 queued after PR1 partial-failure agent finishes (one test runner at a time).
T2 fix round 2: 1b5962ff19, controller-read scoped re-review OK (mockClear + specific message; undefined anchor silent)
Task 2: complete (commits 66c333d..1b5962f, review clean after 2 rounds)
PR1 merged into PR2 branch at 5bb88b23da (partial-failure notices: reason collection_failed + noticeText.ts). Task 3 BASE=5bb88b23da
Ruling: T3 last-parameters must apply viewerVisibilitySql(viewer) like listRunsQuery/canViewRunQuery — security review + implementer flagged cover-page names leaking from runs the caller cannot open — cost if wrong: prefill empty for some users.
T3 review: Needs fixes — Important: last-parameters ignores run visibility. Minors noted.
Ruling: kind osfi_e23 runs must be scope "organization" (400 otherwise; also enforced for schedules) — spec 8.8 supportedScopes organization + 8.9 Admin-only; supported_scopes is not enforced anywhere, and a project-scope kind run would collect org-wide MRM data — cost if wrong: Editors cannot run a project-scoped E-23 report (spec never offered one).
Ruling: parameters_config.kind must be absent or a known kind (E23_KIND) — unknown kinds would silently unlock nothing but confuse; cost: one 400 path.
Ruling: last-parameters prefill drops isFinal like the period — a final run must not prefill the next as final (draft is the safe default per spec 8.1).
T3 fix round 1: cd7364652b, scoped re-review 5/5 OK (minor: legacy project-scope E-23 schedule cannot exist — feature is new)
Task 3: complete (commits 5bb88b2..cd73646, review clean after 1 round)
Task 4 BASE=cd7364652b
T4 impl d3b993087f; decisions: retired excluded from activity; exception strings Untiered/Overdue validation/No owner role/Open critical or high finding; helpers isOpenFinding,isCriticalOrHigh,isValidationOverdue,hasRecentMetric exported from e23/mrmFleet.ts for T5/T6
T4 fix round 1: 279c5e71a6, controller-read scoped re-review OK; evidence recorded (isolation 6/6, deletion spot-checks fail as expected)
Task 4: complete (commits cd73646..279c5e7, review clean after 1 round)
Task 5 BASE=279c5e71a6
T5 impl 1685b06064; decisions: C3 tiered-only both parts; dataCondition plain-English from spec; C12 strict <; examples case-insensitive sort
T5 review: Approved, minors only. Carry to T8: (a) scope-and-method states C3 flag clause covers tiered models only (untiered → C2); (b) E23 fired.requirementTitle already contains the number — don't print number twice. Minor polish (wording C5/C13, matching edge tests, tier1/critical/C13-silent tests, reuse time helper) sent back to implementer.
T5 polish: 79a412ca32 (minors). Note for final review: C5 finding text is a fragment ('1 model whose latest validation…') — make it a sentence like the others; renderers trim requirementTitle.
Task 5: complete (commits 279c5e7..79a412c, review clean)
Task 6 BASE=79a412ca32
T6 polish: b20648adf1 (controller-read re-review OK)
Task 6: complete (commits 79a412c..b20648a, review clean)
Task 7 BASE=b20648adf1
Ruling: T7 a collectMrmModelFacts failure → collection_failed notices (detail 'Model risk management data') for each selected MRM-dependent section, glance mrmUnavailable flag — follows the user's PR 1 decision (report shows where it failed instead of failing whole) — cost if wrong: a run with no MRM data still goes out, clearly marked.
Ruling: T7 preview path getReportData has no route/controller caller — out of scope; no E-23 preview — cost if wrong: a later preview feature must pass reportKind.
T7 review: Needs fixes — Important: glance can't tell not-checked from 0 (availability flags + no fake deltas). Also fixing: e23Contradictions/e23FixItList collection_failed notice when E-23 failed; utils→services import. Carry to T8: frameworkRequirements no_framework_target wording when only E-23 is missing should read 'OSFI E-23 is not on file' for kind runs.
T7 fix round 1: 1dea1cfde1, scoped re-review 3/3 OK
Task 7: complete (commits b20648a..1dea1cf, review clean after 1 round)
Task 8 BASE=1dea1cfde1
T8 impl 5790ebcc2d..a7af3dd04e; review Approved (minors 1–5); polish sent: stub heading for failed sections, PDF footer parity, title two-tag form, bullet helper.
T8 polish: f240f80f43 (snapshot unchanged)
Task 8: complete (commits 1dea1cf..f240f80, review clean)
Task 9 BASE=f240f80f43
Security review T9 (companion uploaded with project_id null under 'All reports'): acknowledged, no change — E-23 runs are org-scope only (T3 ruling) and viewerVisibilitySql shows org-scope runs to every org member, so File Manager exposure = run-history audience; formal reports already stored identically; spec 8.6 'uploaded the same way as today's single file'. Revisit if project-scoped kinds are ever allowed.
T9 impl 68b62d82a5; review Approved (minors). Ruling: drop the late-failure companion clean-up — failure is after delivery, deleting only the internal list inverts both-or-neither — cost: orphan files on a DB failure at the very end. Fix round sent (cleanup, not-on-file for fix-it, download error toast, CSS dup). Hardcoded English labels kept (page has no i18n).
T9 fix round: db2563eb4a (4 fixes, gates green)
Task 9: complete (commits f240f80..db2563e, review clean)
Task 10 BASE=db2563eb4a
Task 10: DISPATCHED (base db2563eb4a, opus). Full dispatch saved in task-10-dispatch.md. If the session ended before its report: check `git log db2563eb4a..HEAD` and `git status` in ~/verifywise-e23-pr2, then review (if committed) or re-dispatch from task-10-dispatch.md.
Remaining after T10: T11 (wizard report details + quarterly UI), T12 (seed migration, docs, guide), then final whole-branch review (opus) → fix wave → gates + Semgrep → /code-review → push → PR stacked on #5469.
Task 10 RE-DISPATCHED 2026-11-22 (first run left no commits; base db2563eb4a)
Agent ID for T10 re-run: a889e84cafee5fced (session 2026-11-22 evening)
Correction: the original T10 agent a944d3de718d3c0f7 survived /clear and is still running (edits live at 19:28). Re-dispatch a889e84cafee5fced made NO edits and stood down. Wait for a944d3de718d3c0f7's report. Trap: /clear does not stop background subagents — check ListAgents before re-dispatching.
T10 impl fbdf123fd2 (agent a944d3de718d3c0f7); review dispatched
T10 review: Needs fixes — Important: (1) position enforcement skipped when model paraphrases/shortens group (provenance substring passes, coverageOf null = no constraint); (2) fix-it rows/owners + "say what closes each" summary reach executiveSummary/keyFindings in the formal report.
Ruling: T10 #1 fail closed — a principles row whose group resolves to no known E-23 group (when contradictions are available) is set to "not assessable" and recorded in position_corrections — spec 8.5 "enforced in code" + §3 no unsupported claims — cost if wrong: a legit paraphrased group loses a "consistent" rating.
Ruling: T10 #2 spec 8.5 vs 8.6 — formal-report analyzers (executiveSummary, keyFindings, e23Gap) get only fix-it severity/total counts: no item rows, owners, "closes when" text, or the "Fix-it list (internal document)" label; the full fix-it summary/rows go to recommendedActions only — 8.6 moved recommended actions out of the formal report precisely because they name owners and read as a to-do list; 8.5's "receive the new sections" is satisfied by counts — cost if wrong: executive summary is less specific about remediation.
Task 10: minor (deferred): requirementNumber duplicated in e23Gap.ts and contradictionRules.ts:212 — export one.
Task 10: minor (deferred): fixItView AI note and formalView "Position by requirement group" title not in e23Text.ts; CLOSES_WHEN_PREFIX doc comment inaccurate.
Task 10: minor (deferred): wizard can submit stored e23Gap:true for non-kind templates (harmless; filter or comment).
Task 10: minor (deferred): client E23_POSITION_LABELS hand-copied from server; no drift test.
T10 fix round 1 dispatched to a944d3de718d3c0f7 (FIX_BASE fbdf123fd2)
T10 fix round 1: dd6d097cb5 — re-review 2/2 ADDRESSED, no new breakage.
Task 10: minor (deferred): formal path relies on e23FixItList being the only carrier of fix-it text (INTERNAL_ONLY_SUMMARIES); a future section carrying fix-it text would bypass it.
Task 10: complete (commits db2563e..dd6d097, review clean after 1 round)
Task 11 BASE=dd6d097cb5
Ruling: T11 wizard locks scope to organization for kind templates — server 400s otherwise (T3 ruling) — cost if wrong: none beyond UI.
T11 dispatched (opus) agent a2fa2101adde88cb4, base dd6d097cb5
T11 impl cd34a37c69 (DONE_WITH_CONCERNS: prefill order, period clamp, UTC today, errors only on touched fields, v1 toast suppression, no browser check).
Ruling: T11 prefill — last-parameters wins over signed-in user/org name for every field it carries — spec 8.7 "Remember for next time" prefills from the org's last run; the 8.1 table column is the first-run default — cost if wrong: a different Admin sees the previous preparer's name and must retype it.
T11 review: Approved, minors only.
Task 11: minor (deferred): schedule-mode period sentence uses frequency before the Schedule step (shows recommended_frequency) — T12 seed sets quarterly; consider repeating it on Schedule/Review.
Task 11: minor (deferred): untouched blank required field blocks Next with no message (e.g. accountable executive on first run) — show all errors on attempted advance.
Task 11: minor (deferred): defaultAnchorMonth local month vs todayIso UTC.
Task 11: minor (deferred): useOrganizationName lives in useReporting.ts; GetMyOrganization already used directly elsewhere.
Task 11: minor (deferred): useLastReportParameters/useOrganizationName have no hook tests.
Task 11: minor (deferred, scope): schedule edit dialog cannot change reportParameters — spec 8.1 "emails drafts until someone deliberately sets it to final" only settable at create.
Task 11: complete (commits dd6d097..cd34a37, review clean)
Task 12 BASE=cd34a37c69
T12 dispatched (opus) agent a9e51d235c73be678, base cd34a37c69
T12 impl 0bdbeb7312 (DONE_WITH_CONCERNS: schedule_defaults anchorMonth 1, sections core:false, reporting.md '13-section' stale, website index+userGuideConfig registration)
T12 review: Needs fixes — Important: guide claims cover says "not an OSFI assessment" (only Scope and method + sign-off do); guide says Scope step has nothing to choose (Frameworks select still matters; removing E-23 → not-on-file).
Task 12: minor (deferred): reporting.md:1057,1103 "13-section taxonomy" stale (catalog has 18).
Task 12: minor (deferred): guide "rule only fires when records show the opposite for at least one model" — C1 fires on empty inventory.
Task 12: minor (deferred): frameworkSelection.ts:8 header "four built-in frameworks" stale.
T12 fix round 1 dispatched to a9e51d235c73be678 (FIX_BASE 0bdbeb7312)
T12 fix round 1: 49eac016e8 — controller-read scoped re-review 2/2 ADDRESSED, website copy cmp identical.
Task 12: complete (commits cd34a37..49eac01, review clean after 1 round)
Merged origin/develop (incl. #5469 merged) at d53718778d; conflicts routes/v1/index.ts (kept both) + swagger regenerated. PR 2 now targets develop directly (PR1 merged).
Final whole-branch review dispatched (opus) agent acf810c9c95eced0d, range origin/develop 30dc8b891f..d53718778d
Final review: With fixes — Critical: recommended actions print in formal E-23 report via aiSummaries.recommendations (EJS + DOCX exec summary), fixture vacuous. Minors: C5 fragment, board names via AI, last-parameters success-only, e23Gap abstains without frameworkRequirements. Triage: fix-before-merge T10 requirementNumber dup, T10 e23Text strings, T11 silent Next, T12 13-section, T12 C1 guide wording; can-wait the rest.
Ruling: final wave includes all four review minors — M2 is spec §9 (board omits model names), M3/M4 are user-visible regressions cheap to fix in the same wave — cost if wrong: a slightly larger fix diff.
Ruling: can-wait deferrals stay deferred (stored e23Gap on non-kind templates, client label pin test, INTERNAL_ONLY_SUMMARIES allowlist, period sentence pre-Schedule, anchorMonth local/UTC, useOrganizationName placement + hook tests, frameworkSelection.ts header) — reviewer triage; none user-visible on the seeded template — cost if wrong: small follow-ups.
Ruling: schedule edit cannot change reportParameters (draft→final) — not in this PR's plan; flag to user as a follow-up — cost if wrong: users delete/recreate a schedule to switch to final.
Final fix wave dispatched, base d53718778d, findings in final-fix-wave.md
Final fix wave agent a941831d43aad2663 (opus)
Final fix wave: ccf7143a72, f95d582e45, 26a5297550 (full unit 791 suites green per fixer)
Final fix wave re-review: 10/10 ADDRESSED, no new breakage. Integration (scratch DB) report pattern: 10 suites / 62 tests pass incl. M3.
Ruling: board runs with general models/modelRisks sections or riskAnalysis/complianceGap/vendorRisk analyzers on can still name models — outside spec §9 board table and off in the E-23 template — note in PR as follow-up — cost if wrong: a customised board report names models.
Gates: Semgrep 1.178.0 CI rulesets baseline origin/develop 0 findings; Servers build+format OK; Clients typecheck/i18n strict 0 gaps/format/build OK; full Servers unit 791 suites green (fixer, HEAD 26a5297550); full Clients vitest running; customer/competitor grep clean.
Clients vitest full: 1053 files / 11540 tests pass. /code-review launched on branch (background).
/code-review (high): 5 important + 3 nit. Fixing R1 timezone period, R2 companion link lost on late failure, R3 multi-pairing duplication, R4 parameters_config write validation, R5 v1 route tests (nit, CLAUDE.md rule), R6 translated schedule messages (nit, CLAUDE.md rule).
Ruling: /code-review companion-in-File-Manager finding parked — T9 security ruling stands: E-23 runs are org-scope, viewerVisibilitySql shows org-scope runs to every member, so File Manager audience = run-history audience — cost if wrong: a member sees the internal list in File Manager.
Ruling: /code-review legacy-contract finding parked — legacy /api/reporting controllers now accept reportParameters/quarterly/parameters_config and refuse kind-gated sections; the client duplicates templates via the legacy template create (no v1 template create exists), and the kind guard protects the new sections from being generated outside an E-23 template; existing valid legacy requests behave as before — cost if wrong: violates Servers/CLAUDE.md "legacy frozen"; fix would be v1 template routes + legacy adapters in a follow-up. Flag to user.
Ruling: R3 multi-pairing dedupe — one item per (source, requirement number), worst severity; requirement done only if done in every pairing — conservative for an examiner — cost if wrong: a requirement done in the org project but open in a use case shows as open.
code-review fixer agent adebbd29813c51567 (opus), base 26a5297550
code-review fixes: 9a70e3ddfc..03b8678b4f (R1–R6 confirmed real; R4 options are {value,label}); full unit 794 suites green
code-review fixes re-review: R1–R6 ADDRESSED, no new breakage. Out-of-scope but user-visible: formal completeness paragraph (e23/formalView.ts:325) prints pooled rollup while glance is deduped → two different numbers in one document with multiple E-23 pairings.
Ruling: fix the E-23 completeness paragraph to the deduped figures (same as glance) before push — a report contradicting itself in front of an examiner is worse than one more small fix — cost if wrong: none.
Deferred follow-ups: older validateScheduledReportInput/frameworkSelectionErrors messages English-only (develop debt); 7 duplicate locale keys predating this PR; fired-rule fix-it items name only first owner.
Website: USER asked to commit/publish the E-23 guide. Committed only osfi-e23-report.ts + index.ts + userGuideConfig.ts as 8a461e1c on main, pushed. Prod deploy (vercel --prod, per website CLAUDE.md) DENIED by permission classifier; clean deploy worktree at scratchpad/web-deploy (detached 8a461e1c) awaits the user's own deploy; remove it after (git -C ~/website/verifywise worktree remove).
Website deployed by user from clean checkout (verifywise project, READY); /user-guide/reporting/osfi-e23-report 200. Deploy worktree removed.
HANDOVER 2026-11-22 22:00: completeness fix UNCOMMITTED in tree (formalView.ts, glance.ts, dataCollector.e23.spec.ts) by adebbd29813c51567, waiting for full integration run (bg badwmqu7p, jest pid 76588, running 46 min, scratch DB verifywise_it_e23report). Brief saved: completeness-fix-brief.md. After: controller-read re-review, full Servers unit, Semgrep, Clients build, push, PR to develop.
Completeness fix: 36312c45bb (shared e23RequirementCounts in glance.ts used by formalView); controller-read re-review OK; full unit 794 suites / 13245 pass / 5 skipped (fixer).
Full integration run (all 105 suites, one DB, runInBand, 75 min): 12 suites FAIL — caused by leftover cross-suite state, not this branch: modelRiskFormula passes alone; approval-workflows 17/17 passes on a fresh scratch DB. CI only runs tenant-isolation + a named root list. Now running CI's exact commands on a fresh scratch DB.
Semgrep final head 36312c45bb: 0 findings. CI tenant-isolation matrix (fresh scratch DB): 66 suites / 374 tests pass. develop moved +35 (PRs #5478–#5496, incl. dependabot); dry-run merge clean; merge after CI root-list integration run (bg beu00hr7b), then re-gate.
Merged develop again at 15895820a9 (clean; Clients deps xyflow 13, jest-dom 8 → npm ci). CI root-list integration on fresh DB: 23 suites / 248 pass. Final Servers gates running (bg b83dathpl). PR body drafted at scratchpad/pr2-body.md.
User merged #5499 (xyflow revert), #5497, #5477. Stopped Clients gates on xyflow 13; merged develop again at a6f3785fe5 (clean; locales auto-merged, valid, dup count unchanged 7). Full gates re-running (bg bmkxh0d1b).
PR 2 OPENED: #5501 (head 8fedd29a2c). Done.
