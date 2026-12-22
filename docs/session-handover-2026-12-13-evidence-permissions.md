# Handover 2026-12-13: evidence permissions (after #5709) and #5636

> Superseded for status and next steps by `session-handover-2026-12-13-evidence-and-advisor.md`.

## Status

Safe to stop. Single next action: run `/code-review high` on commit `c5cb3c81ac` (branch `fix/evidence-ai-and-file-read-access`), fix what is real, push, open the PR.

## Verified state

| What | Value |
|---|---|
| Worktree | `/Users/gorkemcetin/verifywise-evidence-reads` (own `npm ci`, mine) |
| Branch / HEAD | `fix/evidence-ai-and-file-read-access` / `c5cb3c81ac`, from `origin/develop` `7b96795d33`, 0 behind |
| Unpushed | 1 commit; the branch is not on GitHub, no PR |
| Tree | clean |
| tsc / build / format / i18n strict (Servers) | exit 0 / 0 / clean / 0 |
| API generators (swagger, endpoints) | no diff |
| Integration `tenant-isolation/(file-\|evidence-ai)` | 34 passed of 34, RLS off and RLS on |
| Related unit tests | 25 suites, 848 passed |
| Semgrep 1.178.0 | 0 findings |
| Dev servers | :3000 and :5173 answered earlier today and did not answer at the last check; this session never started or stopped them |
| #5636 | `034060bb02` pushed; MERGEABLE, CI all pass (2 jobs skipped by design); merge BLOCKED only by CHANGES_REQUESTED |
| #5636 and `c5cb3c81ac` | trial merge has no conflict |
| Scratch DB | `verifywise_it_evidence_reads` exists (mine, drop at the end) |
| Background tasks / subagents of this session | none running |

tsc and the 848 unit tests were re-run on the committed `c5cb3c81ac`. The integration runs were made just before the commit; only a comment was re-wrapped after them.

NOT done: code review of `c5cb3c81ac`; full Servers unit suite on this branch; Clients gates (no Clients change); CI.

## What is done

- #5708 MERGED: files link only within the organization.
- #5709 MERGED (`7b96795d33`): role and use case check on `/files/attach`, `/attach-bulk`, `/detach`.
- #5636 (author Br0wnHammer, branch `perf/eliminate-controller-n-plus-one-queries`): develop merged in as `034060bb02` and pushed. The text conflict was one comment in `evidenceFiles.utils.ts`. Beyond the conflict, `createFileEntityLinksBatch` (evidence hub links) had lost #5708's check that a file is the organization's; it is back, still in one INSERT, with a test in `batchedWrites.test.ts`. Medium review of that change: no findings in it. Worktree and scratch DB removed.
- `c5cb3c81ac` (local):
  - `POST /evidence-ai/suggestions/:fileId/apply` also takes `framework.edit`. 400 for a malformed suggestion or a framework other than `eu_ai_act` / `iso_42001`; a control the framework does not have is skipped.
  - `POST /evidence-ai/analyze/:fileId` links its suggestions only for a caller with `framework.edit`. For anyone else the analysis is stored, nothing is linked.
  - `GET /files/entity/...` takes read access to the requirement's use case. Links with no use case requirement (FRIA, models, template controls) list only files the caller can open.
  - `GET /files/by-projid/:id` runs `requireProjectAccess("id")`.
  - Tests: new `file-list-access.isolation.test.ts`, additions in `evidence-ai.isolation.test.ts` and `evidenceAi.ctrl.test.ts`. 5 of the new checks failed before the fix.
  - Docs: `evidence.md`, `use-cases.md`, `file-storage.md`.

## What is next

1. `/code-review high c5cb3c81ac` (no tests or edits in that worktree while it runs: it can reset the worktree). Fix, re-run the tests below, commit.
2. Push in the background, open the PR against develop. No test plan, no assignee, no mention of AI tooling, no description of unfixed gaps.
3. Watch CI including CodeQL. Report to the user; the user merges.
4. Cleanup: `git worktree remove ../verifywise-evidence-reads`, `DROP DATABASE verifywise_it_evidence_reads`, update memory file `file-organization-check-5708.md`.
5. Tell the user two things they have not been told in a final report: the Analyze button no longer links evidence for Reviewers, and suggestions have no use case to check (see below).

Integration runner (also at `/private/tmp/claude-501/s/276565403323/scratchpad/it3.sh`, which can vanish):

```bash
#!/bin/bash
# usage: it3.sh off|on [--testTimeout=60000] '<regex>'
cd /Users/gorkemcetin/verifywise-evidence-reads/Servers || exit 1
while IFS='=' read -r k v; do case "$k" in DB_HOST|DB_PORT|DB_USER|DB_PASSWORD) v="${v%\"}"; export "$k=${v#\"}";; esac; done < /Users/gorkemcetin/verifywise/Servers/.env
export DB_NAME=verifywise_it_evidence_reads NODE_ENV=test SUPERADMIN_EMAIL=super@local.dev SUPERADMIN_PASSWORD='Super123!' JWT_SECRET=test-jwt REFRESH_TOKEN_SECRET=test-refresh ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!' DB_APP_PASSWORD=test-app-role-password-for-ci
if [ "$1" = on ]; then export RLS_ENFORCEMENT_ENABLED=true DB_APP_USER=verifywise_app; fi
shift
node --max-old-space-size=8192 node_modules/jest/bin/jest.js --config jest.config.js --globalSetup="<rootDir>/tests/integration/globalSetup.js" --testMatch="**/tests/integration/**/*.test.ts" --runInBand --forceExit "$@"
```

## Decisions already made, do not relitigate

- User (2026-12-13): do both the suggestions fix and the file list fix on one new branch, and Reviewers may no longer apply suggestions.
- Mine, following from that: Analyze must not link for a Reviewer either, or the apply check is pointless. Not yet put to the user.
- No use case check on suggestions: `control_id` is a template id (`controls_struct_eu` / `annexcategories_struct_iso`), the same for every use case. File access is already checked by `requireFileAccess`.
- Unresolvable entity lists are filtered by file access, not refused, so FRIA and model lists keep working.
- Standing: never merge PRs; run a code review before each PR; one build or test job at a time.

## Traps and hard-won facts

- EU AI Act template controls 1 to 5 (18 of 103 in all) moved to EU AI Act (organization), so `control_id: 1` is not a valid EU AI Act control. The old test used it.
- `--testPathPatterns='evidence'` matches the worktree folder name and runs every test. Use `--runTestsByPath` with a file list.
- zsh does not split `$F` into words: pass file lists through `xargs` or a bash script.
- Node segfaults at times on this machine (exit 139, twice today, load 50 to 88). Rerun; it passed unchanged.
- A new worktree needs `npm run build:tokens` in Servers before `tsc`.
- `swagger.yaml` and `docs/api-docs/src/config/endpoints.ts` are generated; never hand-edit.
- CodeQL flagged a `Map.get()` function call in #5709; `typeof resolve === "function"` cleared it. Keep that check in `useCaseOfFileLinkTarget`.
- Never run plain `npx jest` in Servers: it can wipe the dev database.
- Statement-count tests (`*.batched.test.ts`) fail by exactly 2 with RLS on, because START and COMMIT are not counted there. CI runs them with RLS off only. `framework-text-sync` fails on a second run against the same scratch DB. Neither is a regression.
- `logoDataUri.test.ts` fails locally at random ("Maximum call stack size exceeded"); it passes in CI.
- Another session (Copilot usage) runs tests in `~/verifywise-copilot-usage`. Leave its processes alone.

## Open items

Not blocking this branch, each waits for the user's choice:

- Links stored across organizations before #5708 need a migration that deletes rows.
- Advisor: file read tools and model attach/detach tools ignore use case access, its attach/detach tools check no permission key, and it can move an organization-wide file into a use case.
- `fileAccessPredicate` leaves out group members, so they cannot download files others uploaded to their use case.
- `safeLogoDataUri` regex can overflow the stack near 5 MB.
- Since #5709 only an Admin can detach an AI-suggested template link (`entity_type` `control`); an Editor who applied one cannot undo it. No screen offers either action.
- No screen calls the apply route, so after a Reviewer's analysis an Editor has to run Analyze again (or call the API) for the file to count in Evidence coverage.
- #5636: needs Muhammad's new review. Nobody has told them about `034060bb02`; the last comment there (2026-12-12) already asks for another review. BLOCKING for that PR only. The user merges.
- Advisor `agent_create_evidence` model check: FIXED on `fix/advisor-evidence-model-check` (`6a1bbbbd68`), PR opened 2026-12-13.
- Advisor evidence tools (`advisor/functions/evidenceFunctions.ts`): create, update and delete check no permission (REST: `canWriteEvidence`, 403), and store `description` without `sanitizeUserHtml`. `agent_update_evidence` sends only the changed fields to `updateEvidenceByIdQuery`, which writes every column: read from the code, not run, it looks like it clears the model, risk and training links.
- Advisor dataset tools (`datasetFunctions.ts:222`, `agent_register_dataset`, `agent_link_dataset_to_model`) and `agent_attach_file_to_model` (`modelInventoryFunctions.ts:780`) take a `model_id` without `assertModelInOrganization`; the link tool does not check `dataset_id` either.
- Free-text scorer JSON verdict (#5704) still has no test with a live judge.
