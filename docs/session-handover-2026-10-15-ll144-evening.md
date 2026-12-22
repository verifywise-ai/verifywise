# Handover — LL 144 bias module, plan 2 (2026-10-15 evening)

Source of truth: `.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/progress.md` (tail). This file summarises it.

## Status
Safe to stop. Next action: investigate the two open security findings on the Task 12c commits (Open items #1) BEFORE pushing them. (User's first ask next session is separate: review PR #4992.)

## Verified state (checked 2026-10-15, end of session)

| Item | Value |
|---|---|
| Branch | `feat/ll144-self-service-module` (upstream `origin/feat/ll144-self-service-module`) |
| HEAD | `b9723d335` |
| Unpushed | 3 commits: `9035a4f70`, `32c08cd7f`, `b9723d335` (Task 12c) — held back pending security findings |
| Tree | Only `.claude/settings.json` modified (never commit it). Untracked `Clients/dist-analyze/` (local build output, not ours) + many untracked docs/research files (pre-existing, leave) |
| Servers unit | `npx jest biasAudit NYC-Local-Law-144 stanceFileDeletePaths fileManager file.ctrl fileUpload reportRun modelLifecycle reporting auditLedger` → 78 suites, 1278/1278 |
| Servers integration | `npm run test:integration -- --testPathPatterns="bias-audit"` → 13/13 |
| Servers tsc / build / drift | tsc no errors; build OK; check:api-drift clean (856/856) |
| Clients | typecheck no errors; i18n:audit:strict 0 gaps (de/fr/es); `npx vitest run src/presentation/pages/BiasAudit` 13/13 |
| Clients format-check | NOT clean as a script — trips on untracked `dist-analyze/`; touched files prettier-clean |
| Full tenant-isolation suite | Last run (earlier this session): 2 failures unrelated to this branch — local test DB lacks column `type_of_high_risk_role` (migrated from another branch). Not re-run at end. |
| Running processes | None on 3000/5173/8000/8100. Postgres 5432 accepting connections. |
| ESLint | 0 errors on touched files (warnings pre-existing) — not re-run at end |

## What is done (plan 2)
- Tasks 1–10 + 9b: done in earlier sessions (see progress.md).
- Task 11 stance render/PDF: `f3fdbc6f4`, fixes `90966dc1d` — reviewed, re-reviewed, approved.
- Stance-PDF delete guard (all delete paths): `fbe4e5209`.
- Task 12 routes/controller/stance service: `b39af2596`, api docs `000c3a991`.
- Task 12 review + security fixes: `84473ac76`; tests `a5bb9453f` — re-review approved.
- Task 12c user decisions (UNPUSHED, UNREVIEWED): `9035a4f70` member access, `32c08cd7f` readiness wording, `b9723d335` education rewrite.

## What is next
1. Open items #1: find and fix the two security findings in `Servers/utils/biasAudit.utils.ts` and `Servers/services/biasAudit/profileService.ts` (12c). Then push.
2. Review Task 12c (subagent reviewer, opus) on `git diff a5bb9453f..HEAD`.
3. Run `/code-review` over ALL of plan 2 (since `ec989580f`). Never run in plan 2 — standing order was missed for Tasks 1–12. Fix findings.
4. Task 12b — out-of-scope "Scope determination" stance from the attested profile (ruling in progress.md, "Ruling (carry 8)"): migration adds nullable `profile_id` FK on `bias_audit_stances` + partial unique `(profile_id, version) WHERE run_id IS NULL`; utils query taking versions from the profile; `POST /profiles/:projectId/:frameworkId/stance` (`biasAudit.edit` + project access); compose out_of_scope path; tenant-isolation coverage. Spec: lines 704-712, 827-833.
5. Tasks 13, 13b, 14 (briefs in the sdd folder; T13/T13b amendments in amendments.md). Then plan 3 (`docs/superpowers/plans/2026-10-14-bias-module-generation.md`, 10 tasks, not started).
- Run `/code-review` after every task from now on.

## Decisions already made — do not relitigate
- Visibility: every bias-audit project endpoint (reads AND writes) = org Admin + project owner + members; others 404. `/questions` org-wide. SuperAdmin no in-org bypass (cross-tenant only). — user, 2026-10-15.
- Task 8 explainer "past engagement" stories → general warnings, no claims about past clients. — user (truthful copy).
- Readiness line = spec wording "not a finding of compliance". — user.
- Out-of-scope determinations DO produce a "Scope determination" PDF (spec 827 "Resolved: yes") → Task 12b.
- Stance PDFs are undeletable on every path (`assertFileDeletable` in both `deleteFileById`s + reporting; model lifecycle unlinks but SQL-excludes); project delete cascade removes them by design. Client may not set source `'Bias audit stance report'` (400).
- Customer-authored text in the stance sits in one `<span data-customer-text>` marker skipped by the whole-word vocabulary lint; never rewritten.
- 0.80 printed with provenance only when `threshold_source = 'convention'`.
- Dataset upload: route-specific multer, `.csv` + explicit CSV mime list (incl. `application/vnd.ms-excel`), 30 MB, memory only, SHA-256 over raw bytes. Shared `upload.utils` left untouched.
- Status contract for Task 13 client: no attested profile 404; attest with open veto 409; stance refusals 422; gone PDF 410; attest/confirm non-Admin 403.

## Traps and hard-won facts
- Memory note said plan 2 was parked at Task 5 — it was far stale; always read the progress.md tail first.
- Subagents can be stopped by a session restart and are NOT resumable after; their work sits uncommitted with no report. Verify the tree, then finish inline.
- Two `deleteFileById` exist (`utils/fileUpload.utils.ts`, `repositories/file.repository.ts`); `file.ctrl.ts postFileContent` deletes any ids in the request body. Guard-at-one-call-site is not enough.
- Jest 30: `--testPathPattern` is rejected; use `--testPathPatterns`.
- Several controller tests mock `custom.exception` / `STATUS_CODE` partially — `instanceof ConflictException` throws there; use `statusCode === 409`, and add 409 to the STATUS_CODE mock.
- Mocked unit tests missed a stray parenthesis in the shared access SQL; only the integration test caught it. Run the bias-audit integration test after any SQL change.
- Clients `npm run format-check` fails on untracked `Clients/dist-analyze/`; check touched files with `npx prettier --check`.
- The pre-commit hook regenerates swagger/endpoints; confirm tree is clean after commits.
- Background security review notifications give categories only, no details — you must find the issue yourself.

## Open items
1. **BLOCKING push of 12c:** security review on 12c — broken-access-control in `Servers/utils/biasAudit.utils.ts`; sibling-path gate parity in `Servers/services/biasAudit/profileService.ts`. Not investigated.
2. **BLOCKING plan close:** Task 12c unreviewed; `/code-review` never run on plan 2.
3. Not blocking: attest/derived-basis confirm return 403 to non-Admin before the member check (member rule unit-tested only); SuperAdmin unit-tested only.
4. Not blocking: leftover "prior report" anecdote comment at `Servers/structures/NYC-Local-Law-144/intake.questions.test.ts:139`.
5. Not blocking: CORS `exposedHeaders` for `X-Content-SHA256`/`Content-Disposition` absent — only matters for a cross-origin client (Task 13 uses same-origin `/api`).
6. Not blocking: deferred minors logged in progress.md (Task 11: categories/blank-field text not customer-marked; marker coverage test; Task 9/10 minors).
7. Not blocking: local test DB missing `type_of_high_risk_role` → 2 unrelated tenant-isolation failures; re-migrate test DB.
