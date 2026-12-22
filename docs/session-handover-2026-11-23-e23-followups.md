# Handover: OSFI E-23 follow-ups and cleanup (2026-11-23)

Previous context: `docs/session-handover-2026-11-22-e23-pr2.md` and the ledger `docs/e23-pr2-sdd-ledger-2026-11-22.md` (rulings T1–T12, review history). Both untracked.

## Status
Safe to stop. Nothing is running. The E-23 report is done and merged. The next session starts with a **question to the user** (see "What is next", step 1), then cleanup, then two follow-up fixes.

## Verified state (2026-11-23)
| Item | Value |
|---|---|
| PRs | #5469, #5501 and #5507 all MERGED into develop. origin/develop HEAD is ec72460562. |
| Worktree `~/verifywise-e23-pr2` | branch `fix/e23-validated-label` @ 8d62b0b03b (merged via #5507), tree clean, in sync with origin |
| Worktree `~/verifywise-e23-report` | branch `feature/report-bundled-frameworks` @ a2c04245e1 (merged via #5469). Holds an old sdd folder `.superpowers/sdd/2026-11-22-pr1-bundled-framework-report-section/` |
| Local branch | `backup/report-bundled-frameworks-pre-reword`: holds un-reworded customer text in a spec line. **Never push**; delete it. |
| Scratch DBs | `verifywise_e23_sample` (Kestrel Bay seed, sample org, copy of the encrypted LLM key, model claude-sonnet-5-5) and `verifywise_it_e23report` (integration tests). Both test-only. Dev DB `verifywise` untouched (one read-only SELECT of llm_keys, with approval). |
| Samples | `~/Desktop/Kestrel-Bay-E23-sample/`: 8 files plus README.md, final, generated on 8d62b0b03b. Keep. |
| Sample scripts | `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/220b79ff-0f7e-4251-b58b-ab02a96fe3dd/scratchpad/e23-sample/` (seed.js, reset.js, generate.js, copykey.js, migrate.js, env.js). The session scratchpad can be wiped at any time. |
| Running | No subagents, no background tasks, no dev servers from this work. |
| Website | `~/website/verifywise` main at 8a461e1c (E-23 article), deployed and live. User-owned uncommitted edits to `generating-reports.ts` and `adding-frameworks.ts`: leave them. |

## What is done
- E-23 completeness report: #5469 (framework requirements section), #5501 (E-23 report, T1–T12 plus fix waves: AI guard, plain headings, aligned count tables), #5507 (passed-only validated counts, "Last validation not passed" row, label fixes). All merged.
- Website guide article published (8a461e1c).
- Dependabot: #5476, #5475, #5473, #5489 and #5488 merged by the user; #5474 (transformers) closed, since it can't install while huggingface-hub is pinned for deepeval.

## What is next
1. **ASK THE USER FIRST.** Their last message quoted three follow-ups and said "fix those 2":
   (a) a schedule can't be switched from draft to final after creation (the edit dialog can't change reportParameters);
   (b) the legacy `/api/reporting` template and schedule controllers now accept the new fields (parameters_config, reportParameters, quarterly) and refuse kind-gated sections. A proper fix needs v1 template routes (create, update, duplicate) so the legacy contract can be frozen again (Servers/CLAUDE.md rule);
   (c) the AI-text guard still rejects some correct derived figures (for example "55.4 percent", "It does not certify anything…"); the retry recovers them, at the cost of an extra LLM call.
   Ask which two. Don't guess.
2. **Cleanup, which the user asked for** ("remove the leftovers"):
   - `dropdb verifywise_e23_sample` and `dropdb verifywise_it_e23report`. Confirm the names; never touch `verifywise`. Dropping the sample DB means the samples can't be regenerated without re-seeding.
   - Remove the worktrees: `git -C ~/verifywise worktree remove ~/verifywise-e23-pr2` and `.../verifywise-e23-report`. First check that no process uses them (`pgrep -fl verifywise-e23`). Memory says never remove a worktree another session may use. Both branches are merged.
   - Delete the local branches `backup/report-bundled-frameworks-pre-reword`, `feature/report-bundled-frameworks`, `feature/e23-mrm-completeness-report` and `fix/e23-validated-label` (all merged except the backup, which must never be pushed). Use `git branch -D` only after checking.
   - The permission classifier blocked `rm -rf` in this session even with user approval. If deletes are blocked, give the user the exact `!` commands to run.
3. Then the two chosen fixes, each on its own branch off develop in a new worktree: superpowers flow, then /code-review, gates, Semgrep, push, PR (summary only, no test plan, unassigned).

## Decisions already made (do not relitigate)
- All rulings in `docs/e23-pr2-sdd-ledger-2026-11-22.md`.
- Section headings are plain (no grey card, no rail) in ALL reports, sentence case. User choice.
- Validation coverage rows are mutually exclusive, summing to models in scope. Only validated or validated_with_findings outcomes count as validated; not_validated has its own row.
- The AI guard applies to E-23 kind runs only; general reports have no guard and unchanged prompts.
- Website guide published (user asked). /humanizer on the guide: "no need for now".
- Samples use the fictional "Kestrel Bay Financial Group", examiner plus board, final, AI on, generated by the real runTemplateNow on a scratch DB.

## Traps and hard-won facts
- **/clear does not reliably stop background subagents.** A T10 agent kept editing after /clear. Run ListAgents before re-dispatching.
- **Tests must be timezone and locale independent.** CI runs UTC/en-US; this Mac is Toronto/en-CA. Two CI failures came from snapshots and dates recorded locally. Run reporting tests with TZ=UTC before pushing.
- `npx vercel --prod` uploads uncommitted files. Deploy from a clean worktree. `~/website` (the parent folder) is a DIFFERENT Vercel project ("website") from `~/website/verifywise` ("verifywise"), and the user once deployed the parent by mistake.
- The full integration suite in one DB (all 105 suites, `--runInBand`, about 75 minutes) produces cross-suite FAILs. CI only runs `--testPathPatterns=tenant-isolation` plus a named root list (see .github/workflows/backend-checks.yml). Run those on a fresh DB.
- Gitleaks `generic-api-key` flagged the section key `e23Contradictions`; it's allowlisted as an exact literal in `.gitleaks.toml`. New mixed-case keys with digits may trip it too.
- The only local LLM key is an Anthropic key in the dev DB `llm_keys`. Claude Haiku 4.5 made compliance claims and wrong numbers despite prompt rules; the code guard plus Sonnet 5.5 fixed it.
- `/code-review` findings arrive unverified: R4's "options as strings" was wrong. Have the fixer confirm each finding first.
- Never `npx jest` in Servers. Never the Sequelize CLI (it reads .env, the dev DB).

## Open items
- Waiting on the user: which two of (a), (b), (c) to fix. Blocking for step 3.
- Not blocking:
  - the E-23 PDF "E-23 program completeness" heading can sit alone on a near-empty page (chart page break);
  - the completeness "overdue" check uses server-local "today" (shared with general reports);
  - general-report keyFindings latent section-key/label mismatch (never fails today);
  - older schedule and framework-selection messages are English only;
  - "What's new" entry at release.
