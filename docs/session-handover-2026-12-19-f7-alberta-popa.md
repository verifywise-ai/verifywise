# Session handover 2026-12-19: F7 Alberta POPA framework

## Status
Safe to stop. F7 is finished: PR #5792 merged and the guide is live. Next action: start the next RFI gap task, B4b (WORM storage), from ~/Desktop/ATB-RFI-27.62-gaps.md ("Update 2026-12-18" priority list).

## Verified state (2026-12-19)
| Item | State |
|---|---|
| PR #5792 | MERGED 2026-12-19T05:16:27Z, merge commit b9e511d1f8; branch head e7fe7b011c; checks 26 SUCCESS, 2 SKIPPED |
| Branch feat/alberta-popa-framework | deleted on remote (by merge) and locally |
| Worktree ~/verifywise-popa | removed |
| Scratch DB verifywise_it_popa | dropped |
| Website ~/website/verifywise | github/main = bea25a98 (POPA guide), deployed with vercel --prod, aliased to verifywise.ai; page shows "Alberta Protection of Privacy Act (POPA)". Guide files adding-frameworks.ts and assessments.ts identical to origin/develop |
| Website uncommitted | app/user-guide/[collectionId]/page.tsx, scripts/validate-blog.js: NOT mine, left alone |
| ~/verifywise checkout | develop; .claude/settings.json modified and .claude/scheduled_tasks.lock deleted were there before this session, not touched |
| Running agents/background tasks | none from this session |
| Dev DB / demo | not touched |

Gates run before push (on e7fe7b011c): Servers build OK, format-check OK, check:org-scope passed (128 baseline), auditTenantIsolationCoverage "status": "ok"; jest structure tests 59/59, related unit tests 256/256 (13 suites); integration on scratch DB 12/12 (alberta-popa + saudi-naii isolation, framework-text-sync); migration up() on a DB without POPA seeded 7 groups / 29 requirements, second run skipped; Clients typecheck OK, format OK, positionPrefix test 3/3, build OK; Semgrep 1.178.0 baseline vs origin/develop: 0 findings; /code-review (high): no important findings. Not done: no click-through in the running UI.

## What is done
- e7fe7b011c (merged in b9e511d1f8): Alberta POPA as bundled framework 31, organization level. Structure Servers/structures/Alberta-POPA/alberta-popa.structure.ts, migration 20261218204947-add-alberta-popa-framework.js, tests structures/__tests__/albertaPopa.structure.test.ts and tests/integration/tenant-isolation/alberta-popa.isolation.test.ts, badge, docs, user guide.
- Website bea25a98: guide mirror, deployed before merge at the user's request.

## What is next
- RFI gap list order: B4b WORM storage > E3 SIEM export > B4c restricted raw-prompt store > C2 Vertex > G1 Google ADK > G2 tool manifest checks > B2 A2A logging > G3 anomaly detection > E5/E2/E1 > G4 Cowork. F7 is the last one and is now done. Tick F7 in ~/Desktop/ATB-RFI-27.62-gaps.md (not done yet).
- Optional follow-up: a POPA to OSFI E-23 / NIST AI RMF crosswalk via `<key>.related.ts` + Servers/structures/relatedRequirements.ts (the prospect follows all three).

## Decisions already made: do not relitigate
- Id 31, organization level, two levels (Part/Division group, requirement): same as Quebec Law 25.
- 7 groups / 29 requirements; Part 2 (archives) left out; Parts 5 to 7 kept only as the duties they put on the public body.
- Titles carry the official section refs ("s. 5(2) ...", "Reg. s. 6(1)(d) ..."), so alberta_popa is in FRAMEWORKS_WITH_OWN_NUMBERING.
- Questions and evidence are VerifyWise guidance (no official questionnaire exists); said in the seed description and the guide. Same approach as NAII.
- No crosswalk in this PR.
- Badge: generic padlock + "POPA", no Alberta government marks.
- The user approved opening the PR and deploying the guide before merge (2026-12-18).

## Traps and hard-won facts
- zsh does not word-split `$VAR`: a `for f in $files` loop got one long filename and silently changed nothing. Use `xargs` or `${=VAR}`. Unquoted `--include=*.test.ts` is glob-expanded by zsh: quote it.
- Source text: the King's Printer PDFs (https://kings-printer.alberta.ca/documents/Acts/p28p5.pdf, .../Regs/2025_143.pdf) + `pdftotext -layout` gave exact wording. Search excerpts were wrong in three places I had paraphrased: s.15 covers disclosure to non-public bodies (and Commissioner approval), the $1M fine covers s.60(1)(c)-(e), and the order power is s.42, not s.27.
- Reg s.1(b) treats financial information as high sensitivity, so for a bank the Reg s.6(2) extras and PIA submission (Reg s.7(5)(a)) apply.
- PMP duty became mandatory 11 June 2026 (s.25(5)).
- Since the NAII commit, new org tables must also go into Servers/scripts/orgScope/orgScopedTables.json (CI fails otherwise). The NAII commit is still a good template otherwise (1b31af5a59).
- Adding a framework changes the "5-28, 30 and 31" range and a GitHub anchor (#bundled-frameworks-ids-528-30-and-31) across ~14 docs; grep for the old range.
- Prettier rewrites the structure file; the text-revision fingerprint is content-based, so it still matched after formatting.

## Open items
- Not blocking: no UI click-through done (generic page; API covered by the isolation test).
- Not blocking: F7 not yet ticked in the Desktop gap file.
