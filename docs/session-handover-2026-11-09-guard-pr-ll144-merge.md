# Session handover: 2026-11-09, guard PR, LL144 merge, #5290 check

Supersedes `docs/session-handover-2026-11-08-access-guard-ll144.md`, except its "Decisions needed from the user" table and "Traps" section, which still apply and are referenced below.

**Status:** Safe to stop. Next action: answer "since when was it failing?" for the policy PDF export (see What is next, step 1), then check CI on #5140 at `95f2c79f8`.

## Verified state

| Item | Value |
|---|---|
| `origin/develop` | `9ad4e33b2` (#5290 merged 2026-11-09 11:44 UTC, no reviews) |
| PR #5291 `fix/project-access-guard`, worktree `~/verifywise-project-access` | OPEN, MERGEABLE, head `6e2972df7`, tree clean. CI: 22 success, 1 skipped, 0 failed |
| PR #5140 `feat/ll144-generation`, worktree `~/verifywise-ll144-int` | OPEN, MERGEABLE, CLEAN, head `95f2c79f8`, tree clean, 0 unpushed, 0 behind / 253 ahead of develop. **CI on this head not checked** |
| `fix/ll144-review-findings`, worktree `~/verifywise-ll144-review` | `801f4d6d9`, now fully contained in #5140 |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, stale for LL144. Only `.claude/*` modified plus the usual untracked docs. Do not review or edit LL144 here |
| Ports 3000, 5173, 8000, 8100 | nothing listening |
| Dev database `verifywise` | not touched |
| Scratch databases | `verifywise_it_dashprefs`, `_extowner`, `_patchauth`, `_projaccess`, `_ll144review`, `_ll144int` |
| Agents and background tasks | none running |
| Disk | about 15 GB free |

Gates, from logs (exit 0 unless stated):

| Branch and commit | Result |
|---|---|
| Guard `6e2972df7` | Servers unit 576 suites, 9020 passed, 0 failed, 5 skipped (needs 8 GB heap). Build, format, `generate:swagger`, `generate:endpoints` clean, no diff. Semgrep 1.178.0: 0 findings at `9c1fe5ba8`. Branch has no Clients diff, so client gates were not run locally |
| LL144 `95f2c79f8` | Servers unit 640 suites, 10572 passed, 0 failed, 5 skipped. Vitest 963 files, 9984 passed, 0 failed, 5 skipped. Tenant isolation RLS off 43 suites / 247 passed; RLS on 43 / 247. `file-manager` + `approval-workflows` 2 / 39. Coverage audit `ok`. Semgrep 1.178.0: 0 findings, 274 files |
| LL144 static | Servers build, format, generators and Clients build at `e0322f998`; Clients typecheck, `i18n:audit:strict` (100% de/fr/es), format at `acd49dbbf` |

**Not verified:** CI on #5140's new head. No person has opened the merged LL144 pages or a stance PDF. The last low `/code-review` on LL144 was a partial pass (16 files of a 1.9 MB diff). Items from the 2026-11-08 "not verified" list (Edit layout modal, external owner form, real external owner email) are still open.

## What is done

- `9c1fe5ba8` guard: rejects unsafe ids (400), test renamed, denial logging documented. `/code-review` medium then low on the guard.
- `6e2972df7` develop merged into the guard. PR #5291 opened (user approved).
- `1674dc4e5` review fixes merged into `feat/ll144-generation`; API moved to `/api/v1/bias-audit` including the client.
- `8dff6a3a4` develop merged; 253 strings per language moved into `Clients/src/i18n/modules/biasAudit.ts`.
- `e0322f998` API docs regenerated.
- `acd49dbbf` run page shows why a table has no impact ratio, and labels `test_stated`.
- `95f2c79f8` merged tests aligned; advisor checks the file before the folder. Pushed to #5140 (user approved).
- #5290 checked; result below.
- Policy PDF failure confirmed on the real v2.6.6 image.

### #5290 result

No outright break found. Description is wrong in two places: it does change production code (`Clients/src/application/utils/richTextSanitizer.ts`), and `jsdom` is a runtime dependency (`policyExporter.ts`). In real Chromium the sanitizer let no disallowed property through. Behaviour changes: colour set with the `background:` shorthand is now dropped; `!important` survives. Low impact. `:scope > li` and `th, td` still work on jsdom 31. Playwright 1.65 with Alpine's Chromium was not tested.

## What is next

1. **Task from the user: "since when was it failing?"** (the policy PDF export failure, confirmed on v2.6.6). Leads, not conclusions: `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD` came into `Servers/Dockerfile` in `950fb5b18` (2025-12-14); policy export was added in `9ab54381e` (2026-01-09), and `chromium.launch` there has no `executablePath`. That suggests it never worked in the Docker image, but confirm by running the check below on the oldest published image containing the export and on a few in between. Delete images afterwards; each is about 3 GB.
   ```bash
   docker pull ghcr.io/verifywise-ai/verifywise-backend:<tag>
   docker run --rm --network none --entrypoint node -e NODE_ENV=production -e DB_HOST=localhost -e DB_PORT=5432 -e DB_USER=x -e DB_PASSWORD=x -e DB_NAME=x -e JWT_SECRET=x -e REFRESH_TOKEN_SECRET=x -e 'ENCRYPTION_KEY=default-key-change-this-in-production-32chars!!' ghcr.io/verifywise-ai/verifywise-backend:<tag> -e 'require("./dist/services/policies/policyExporter").generatePolicyPDF("T","<p>x</p>",1).then(b=>{console.log("OK",b.length);process.exit(0)},e=>{console.log("FAILED",e.message.split("\n")[0]);process.exit(0)})'
   ```
   List tags with `gh release list --repo verifywise-ai/verifywise --limit 100`.
2. Check CI on #5140: `gh pr checks 5140`. Confirm `headRefOid` is `95f2c79f8` first.
3. Ask the user whether to fix the policy export: about three lines in `getBrowser()` (`Servers/services/policies/policyExporter.ts:45`), copying `Servers/services/reporting/pdfGenerator.ts:26-36`. Separate branch off develop. Not yet approved.
4. Ask the user to triage the eight LL144 findings under Open items, and the LL144 decisions in the 2026-11-08 handover's table.
5. Guard follow-up (direction approved), new branch off develop once #5291 merges:
   - Widen the access rule to assignees of a task linked to the use case, then guard `GET /api/projects/:id`. Task emails link from `Servers/services/inAppNotification.service.ts:334`.
   - Guard CE marking `PUT`, PMM `start-cycle`, FRIA `PUT`, `POST /frameworks/toProject`, `DELETE /frameworks/fromProject`, and reads `calculateProjectRisks`, `calculateVendorRisks`, `compliance/progress/:id`, `assessment/progress/:id`, `complainces/:projid`, `GET /:id/eu-ai-act-classification`.
   - `requireProjectAccess` reads only `req.params`; frameworks need it to read query or body.
6. Stance PDF read from a real run: first `cd Servers && npx playwright install chromium-headless-shell` (needs build 1254 after #5290). Check `noComparison`, blank-score counts, `test_stated`, unmatched-value note.
7. Before release and cleanup: steps 4 and 5 of the 2026-11-08 handover. Add `-ll144-int` and `verifywise_it_ll144int` to the cleanup list.

## Decisions already made (do not relitigate)

- #5291 opened, user approved. Unassigned, summary only.
- Other routes go in a follow-up PR, not #5291 (user).
- `GET /api/projects/:id`: allow assignees of a linked task, then guard (user).
- LL144 review fixes merged and pushed to #5140 before the legal questions are answered; those block shipping, not the merge (user).
- Advisor file tools keep #5140's version (allowlist, `RETURNING`, visibility in SQL) plus the folder validation. The fix branch's `isHiddenFile` and `assertFileVisible` are dropped as redundant.
- Stance delete 409 dropped: a stance PDF answers as a missing file; nothing raises the 409.
- Bias audit API stays at `/api/v1/bias-audit`, client included.
- A refused `GET` reaching only the file log is accepted and documented; that is how `logFailure` treats reads across the repo.
- All decisions in the 2026-11-08 handover still stand.

## Traps and hard-won facts

- **`/code-review <branch>` hard-reset the worktree that held that branch** (`reset` to develop and back at 08:06, visible in `git reflog`) during a Jest run. It produced false `ENOENT` failures on tracked files. Do not run a review while tests run there.
- **Backend `npm run test` runs out of memory at 4 GB** (`exit 134`, no totals). Set `NODE_OPTIONS=--max-old-space-size=8192`. A CI comment records this; it is not caused by #5290.
- Parallel runs produced false failures: `SsoConfigTab` timed out and the 413 upload test failed. Each passed alone. Run suites one at a time.
- zsh does not word-split `$var`: a loop over `"npm ci"` exits 127. Use `eval` or a bash script.
- **A branch's "no client calls it yet" can expire on merge:** the fix branch's API move would have made every LL144 page 404 on #5140, with no conflict. Likewise `noComparison` and `test_stated` had no client handling.
- Develop moved 16,000 lines of `translations.ts` to `modules/common.ts`. Compare keys per language to find strings only a branch has.
- A test can pass without checking anything: the lifecycle "records nothing" test passed only because its old mock made the visibility check fail.
- `git rev-parse --short a b` fails with "Needed a single revision".
- Develop can move during a session: it went 31 commits ahead between two checks. Re-check before opening a PR.

## Open items

| Item | Blocking? |
|---|---|
| Policy PDF export fails in the Docker image: real v2.6.6 arm64 tested, a launch with `executablePath` in the same image works. amd64 and live deployments untested | Not for these PRs; production bug, fix not approved |
| LL144 decisions in the 2026-11-08 table (reference rate, 2% exclusion, allowlist, `test_stated`, § 5-302(b)) | Blocks shipping LL144 |
| CI on #5140 at `95f2c79f8` | Blocks merge |

Eight LL144 findings from `/code-review` medium, read from code only and **not verified**, older than this merge:

| Finding | Blocking? |
|---|---|
| `docker-compose.yml:96`: `BIAS_AUDIT_LLM_*` only in `Servers/.env.example`, so corpus generation answers 503 in containers; Helm and k8s too | Likely blocks shipping generation |
| `Servers/services/biasAudit/generation/generationJob.ts:140`: worker has no `app.current_org`, so generation may never succeed under RLS | Likely blocks shipping generation |
| `generation/releaseGates.ts:56`: tier mix per cell not checked after invalid records drop | Validity; triage |
| `runService.ts:182`: `loadRunCorpus` does not check the corpus's profile version | Validity; triage |
| `runService.ts:425`: corpus run refuses blank scores, which the knockout stance text allows | Triage |
| `datasetParser.ts:146`: duplicate column headers silently use the first | Triage |
| `controllers/biasAudit.ctrl.ts:699`: `writeChunk` can hang after a client disconnect | Not blocking |
| `generationJob.ts:194`: one worker across all organizations; a corpus can hold it for hours | Not blocking; capacity |

Other items:

| Item | Blocking? |
|---|---|
| `engine/fairnessMetrics.ts:53`: `Boolean("0")` is true. The run service, controller and parser do not reference this path, so it looks unreachable from uploads | Not blocking |
| Guard: UI still offers actions non-members are refused (`UseCaseLifecyclePanel.tsx:49`, `ProjectSettings/index.tsx:1726`); check runs outside the write transaction | Not blocking |
| #5290 sanitizer: `background:` shorthand colour dropped, `!important` kept | Not blocking |
| Remaining rows in the 2026-11-08 open items | Unchanged |
