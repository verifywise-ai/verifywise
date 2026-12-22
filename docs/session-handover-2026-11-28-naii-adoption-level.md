# Handover 2026-11-28: Saudi NAII adoption level (PR #5572, merged)

## Status
Safe to stop. Next action: wait for the user's answer on sub-pillar roll-ups (see Open items). Nothing is in flight.

## Verified state (2026-11-28)
| Item | Value |
|---|---|
| PR #5572 `fix/naii-official-questions` | MERGED into develop as `08f0446702` (merged by the user) |
| Branch HEAD at merge | `081a249866`, 0 unpushed, tree was clean |
| PR checks at last look | 25 pass, 3 skipping, 0 fail |
| Worktree `~/verifywise-naii-questions` | REMOVED 2026-11-28 (no processes used it). Local branch `fix/naii-official-questions` still exists (merged; safe to `git branch -d`) |
| Main checkout `~/verifywise` | on develop at `dd0a4029e0`, BEHIND origin/develop (`08f0446702`); not pulled |
| VerifyWise dev servers | NOT running (3000 is held by another project's `next-server`, `~/checkmate-web`; 5173/8000/8100 free) |
| Dev DB `verifywise` | migration `20261127120000` applied (column `saudi_naii_domains.adoption_level`); NAII added to org 1 project 46 for the demo; domain impl id 3 (Budget) = level 3. Deliberate demo data, not a baseline violation |
| Subagents | none from this session |

Gates run before the last push (on `081a249866`): Servers build 0 `error TS`, format-check clean; Clients typecheck exit 0, i18n:audit:strict 0 gaps de/fr/es, format-check clean, build exit 0; Servers unit (15 suites) 349/349; Clients vitest Generic page + drawer 30/30 (90/90 on the wider set before the review fix); integration on scratch DB `verifywise_it_naii_levels`: 9 suites 454/454, then 4 suites 23/23 after the review fix; NAII isolation with RLS on 4/4; Semgrep 1.178.0 `--baseline-commit origin/develop` exit 0.

## What is done
- `e0664c097c`, `efadf0ae8a` SDAIA appendix questions and evidence for all 23 domains (previous session).
- `9cf1ce98bb` adoption level per domain: `FrameworkStructure.adoption_levels` flag (NAII only), migration `20261127120000-add-adoption-level-to-saudi-naii.js`, tree/impl read, PATCH write with 400 on invalid, drawer select, "Level N" row badge, PDF/DOCX report column, swagger + api-docs, guide (mirrored to website, not deployed), de/fr/es, tests.
- `081a249866` review fixes (6 nits): drawer resets the level per row, migration hard-codes `saudi_naii_domains`, one `validateAdoptionLevel` helper, `BUNDLED_IMPL_RULES` vs `IMPL_RULES` (imported has no level), numeric `levelChanged`, `adding-new-framework.md` section.
- Design note: `docs/superpowers/specs/2026-11-27-naii-adoption-level-design.md` (in develop).

## What is next
1. User's answer on roll-ups (below). If they want it: show on each sub-pillar heading in `Clients/src/presentation/pages/Framework/Generic/index.tsx` (AccordionSummary, ~line 505) a coverage count ("2 of 3 domains assessed") and range ("levels 2 to 4"), computed client-side from `l1.children[].adoption_level`; optionally the same per group in the report (`collectors/frameworkRequirements.ts` group rollup). New branch off develop in a fresh worktree with its own `npm ci`.
2. Optional: `git -C ~/verifywise pull` (develop is behind), `git branch -d fix/naii-official-questions`.
3. Website guide `content/user-guide/content/compliance/adding-frameworks.ts` is mirrored but undeployed (deploy = `vercel --prod` from a clean website worktree; user's call).

## Decisions already made (do not relitigate)
- One adoption level per domain, Development and deployment included (user: "go with your pick"), though SDAIA scores AP.1.1-1.4 separately.
- No overall NAII score, no average: SDAIA publishes no domain weights.
- Level is a self-assessment, labelled with the index document's names ("3: Managed"); appendix names stay in the guide table only.
- Level only on level 2 rows of frameworks with the flag; other frameworks reject the field with 400.
- Earlier NAII decisions (titles from the index doc, appendix Impact thresholds, criteria column wins) are in `docs/session-handover-2026-11-27-naii-adoption-level.md`.

## Traps and hard-won facts
- `Servers/locales/{de,fr}.json` contain DUPLICATE keys; a JSON load/dump silently drops ~7 lines. Append keys as text. There is no `es.json` on the backend.
- `report-pdf.ejs` general reports are snapshot-tested byte for byte: a `<% if %>` on its own line adds whitespace. Attach conditionals to the end of the previous line.
- `reportPdfTemplate.test.ts` renders the EJS with its own data, so any helper passed by `pdfGenerator` (e.g. `adoptionLevelLabel`) must also be added to the test's `render()`.
- The frontend i18n audit does not scan plain constants files: strings in `application/constants/adoptionLevels.ts` had to be added to `i18n/modules/frameworks.ts` by hand (audit showed only "Adoption level:" missing).
- `npm start` in Servers runs `migrate-db`, so starting a branch backend applies its migrations to the dev DB.
- Playwright MCP may only write screenshots under `~/verifywise` (e.g. `.playwright-mcp/`), not the scratchpad.
- The global `semgrep` is 1.156; CI pins 1.178.0 (venv in a session scratchpad; recreate when gone).

## Open items
- Asked, unanswered: show coverage + level range on sub-pillar headings? (not blocking)
- Report column verified by unit tests only; no report was generated in the browser (not blocking).
- Development and deployment drawer still lists 8 questions and 37 evidence bullets flat (UX follow-up, not blocking).
- Screenshots of the demo: `.playwright-mcp/naii-1-select-open.png`, `.playwright-mcp/naii-3-row-badge.png` (untracked).
