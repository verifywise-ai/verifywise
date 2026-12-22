# Handover 2026-11-27: Saudi NAII official questions → next: adoption level

## Status
Safe to stop. Next action: implement a per-domain SDAIA adoption level (0-5) for Saudi NAII (framework 30) on top of `fix/naii-official-questions`. The user said "let's implement this". The PR for the branch is NOT open: the user was asked "Should I open the PR?" and has not answered.

## Verified state (2026-11-27, after the last commit)
| Item | Value |
|---|---|
| Worktree | `~/verifywise-naii-questions`, branch `fix/naii-official-questions` (off origin/develop `bcbee4d2b0`) |
| HEAD | `efadf0ae8a` |
| Unpushed commits | 0 (pushed to origin) |
| Tree | clean, 0 untracked |
| PR | none (`gh pr list --head fix/naii-official-questions` → `[]`) |
| Servers jest (`saudiNaii frameworkTextRevisions frameworkTextSync`) | 4 suites, 93/93 passed |
| Servers build | 0 `error TS` |
| Servers format-check | clean |
| Clients typecheck | exit 0 |
| Clients i18n:audit:strict | ES 6867/6867, 0 gaps (de/fr also clean) |
| Clients format-check | clean (run before the 2nd commit, which only touched the guide text) |
| Semgrep 1.178.0, CI rulesets, `--baseline-commit origin/develop` | exit 0, no findings |
| Integration tests (`tests/integration/framework-text-sync.test.ts`, NAII isolation) | NOT run locally; CI will run them |
| Dev servers 3000/5173/8000/8100 | none running |
| DB | not touched (text-only change, no migration) |
| Website `~/website/verifywise` | `content/user-guide/content/compliance/adding-frameworks.ts` mirrored, uncommitted (the website is not git-deployed; many other guide files there are also modified by earlier sessions, so leave them) |

Node modules are installed in both `Servers/` and `Clients/` of the worktree (own `npm ci`, not symlinked).

## What is done
- `e0664c097c` Every NAII domain now has SDAIA's appendix question(s) with ids AI.AQ.* (26 questions), the requirements for levels 3/4/5 as questions, and the level 3-5 evidence with SDAIA codes. Impact level-5 thresholds are corrected. textRevision 2. The docs and guide claim "questionnaire unpublished" is removed.
- `efadf0ae8a` Fixes for the /code-review nits: AP.1-AP.6 evidence numbering explained, a test that each evidence code belongs to its domain, Impact descriptions made consistent, the guide level table shows both name sets, the Operational resilience summary.

## What is next: adoption level per domain
Goal: an entity can record "Budget: level 3" (0-5) on each NAII domain and see it in lists and reports, next to the existing status. The level descriptions are already in each domain's questions ("Level 3: ...").

Start with the brainstorming skill (a new feature: data model plus UI decisions), then a plan. Facts to start from:
- NAII is a **registry framework** (generic). The impl table is `verifywise.saudi_naii_domains`, created by `Servers/database/migrations/20261126211629-add-saudi-naii-framework.js`, with the same shape as every bundled framework: `status, owner, reviewer, approver, due_date, implementation_description, auditor_feedback, ...`. No framework has a maturity or level column today (`git grep -i "maturity_level|adoption_level"` → nothing).
- Shared code paths: `Servers/utils/frameworkRegistry.utils.ts` (seeding/CRUD), `Servers/structures/types.ts` (`FrameworkStructure`; good place for an opt-in flag, e.g. `adoption_levels`), the drawer `Clients/src/presentation/components/Drawer/GenericFrameworkDrawer/index.tsx` + `Drawer/shared/StructInfoPanels.tsx`, the page `Clients/src/presentation/pages/Framework/Generic/index.tsx`.
- Any new column needs: a migration (ALTER the impl table; check the `20260805*` registry migrations so a fresh DB gets it too), the tenant isolation registry (`Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts`, `saudi-naii.isolation.test.ts`), swagger + `npm run generate:swagger` / `generate:endpoints` only if routes change, reports (`Servers/services/reporting/dataCollector.ts`), the user guide (`shared/user-guide-content/content/compliance/adding-frameworks.ts`, "VerifyWise tracks the status ... does not calculate this level" must change) mirrored to the website, and de/fr/es strings.
- Level names for the UI: the index document uses 0 Absence of capabilities, 1 Establishing, 2 Activated, 3 Managed, 4 Excellence, 5 Pioneer; the appendix uses Foundation/Activation/Enablement/Distinction/Pioneering. The guide table already shows both.
- Development and deployment has 4 SDAIA questions (AP.1.1-1.4), each scored separately by SDAIA. Decide whether this domain takes one level or four. Raise this in brainstorming; it is a user call.
- Do NOT compute an overall NAII score: SDAIA does not publish domain weights.

Branching: either continue on `fix/naii-official-questions` (one PR) or branch off it. Ask the user if unclear, together with the open "open the PR?" question.

## Decisions already made (do not relitigate)
- The 115-page appendix (`~/Desktop/NAII -EN- 1.pdf`) is official SDAIA material from sdaia.gov.sa (user confirmed). Reproducing its questions and evidence in the product is fine.
- Domain titles stay as in the public index document (`~/Desktop/NAII.pdf`, SDAIA-P123 v1, May 2025), not the appendix's alternates (Organizational enablement, Quality & integrity, Operational flexibility, Team size & diversity, Career stability). Renaming titles would also break text-sync position matching.
- Impact thresholds follow the appendix (what SDAIA scores), not section 3.2.1 of the index document.
- Employee productivity keeps SDAIA's literal wording ("workforce" at level 4, "more than 15% to 20%" at level 5). A review nit asked to normalize it; it was rejected as a misquote.
- Where the appendix's evidence column and criteria column number an item differently, the criteria column wins (HC.1.4.4-1.4.6, IN.3.5.4-5.5).
- No overall score is calculated (no published weights).

## Traps and hard-won facts
- Text changes to a registry framework need: edit `*.structure.ts`, bump `textRevision`, run `npm run framework-text:record` in Servers. If you record, then change the text again on the SAME unmerged branch, the script refuses ("still 2; set it to 3"). Fix: `git checkout origin/develop -- Servers/structures/frameworkTextRevisions.json` and record again. Don't burn a revision.
- Adding, removing or reordering items needs a migration (the text sync matches by position). A new column also needs a migration.
- Run Servers jest subsets ONLY as `./node_modules/.bin/jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --forceExit --maxWorkers=2 <pattern>`; `npx jest <pattern>` can wipe the dev DB.
- Semgrep: the global `semgrep` on PATH is 1.156; CI pins 1.178.0. A venv with 1.178.0 was created in this session's scratchpad (it will be gone after a reboot). Recreate with `python3 -m venv <dir> && <dir>/bin/pip install semgrep==1.178.0`, put `<dir>/bin` FIRST on PATH, and confirm `semgrep --version`.
- PDF extraction: `pdftotext -layout` interleaves columns; plain `pdftotext` (raw) is better for evidence lists, but line-break hyphens split words ("follow- up"). The appendix has inconsistent numbering in places.
- The project CLAUDE.md says to never open a PR without explicit permission. An older memory note says "PRs: don't ask"; CLAUDE.md wins, so ask.
- A `ScheduleWakeup` fallback was set for about 22:57 (prompt: check the code review, then push and PR). That work is done; if it fires, just ignore it. Do NOT open the PR from it.

## Open items
- PR for `fix/naii-official-questions` not opened; waiting for the user's yes. Blocking for merge, not for starting the next task. The body is drafted in this session's scratchpad (lost after /clear). Regenerate it from the two commit messages.
- Integration tests not run locally (framework-text-sync, NAII tenant isolation). Not blocking; CI covers them.
- Website mirror of `adding-frameworks.ts` is uncommitted and not deployed (deploy is `vercel --prod` from a clean worktree; the user decides).
- Development and deployment drawer shows 8 questions and 37 evidence bullets in one flat list. A UX follow-up, not blocking.
- Do not market NAII as fully on par with SDAIA's index until adoption levels exist.
