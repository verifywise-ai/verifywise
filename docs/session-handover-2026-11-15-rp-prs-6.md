# Handover: risks + policies audit, PR G open (2026-11-15)

Follows `docs/session-handover-2026-11-14-rp-prs-5.md`. Audit page: https://claude.ai/artifact/DzZtdjgx9dzrGwiuG9Ynqb (PR order A→I).

## Status

Safe to stop: no subagents running, nothing uncommitted or unpushed. PR G is **#5384, OPEN**. CI is green (31 pass, 2 skipping). Next action: start PR H.

## Verified state

| Item | Value |
|---|---|
| Worktree | `~/verifywise-rp-g`, branch `fix/policy-approval-workflow`, tracks origin |
| HEAD | `86d8e1fa52`; 0 unpushed; tracked tree clean |
| Base | `origin/develop` `2a3ed8c341` (unchanged all session; no merge needed) |
| PR | #5384 OPEN, MERGEABLE. CI on 86d8e1f: first run had 1 failure (`Unit & Component Tests (shard 2/4)`, run 43673682675); rerun of that job passed → final `gh pr checks`: 31 pass, 2 skipping |
| Servers gates on 86d8e1f | build OK; `format-check` clean; `generate:swagger` + `generate:endpoints` no diff; unit 661/662 suites, 10460 passed, 5 skipped, 1 failed = flaky timeout in `extensions/jira-incidents/__tests__/client.test.ts` (untouched by branch; passes alone 14/14) |
| Clients gates on 86d8e1f | `typecheck` 0 errors; `i18n:audit:strict` DE/FR/ES 6761/6761, 0 gaps; `format-check` clean; full vitest 1017 files passed / 1 skipped, 11155 tests passed / 5 skipped |
| Integration (scratch DB `verifywise_it_rp_tenant`) | policyApproval, policySave, approval-workflows, file-manager: 4 suites, 60/60 on `01a1df0937` (server code unchanged since) |
| Semgrep 1.178.0 vs origin/develop | 0 findings (127 rules, 85 files) |
| Browser check | NOT done at any point |
| Dev servers | user's :5173 frontend up (200); :3000 backend 404 at check. None started by this session |
| Dev DB | untouched (integration used the scratch DB only) |
| PR F #5381 | OPEN (untouched) |
| SDD ledger | `~/verifywise-rp-g/.superpowers/sdd/pr-g-plan/progress.md` (source of truth; all briefs, reports, review diffs alongside). Deleting the workspace was denied by the permission prompt — left in place (git-ignored) |
| Integration runner | `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/fafd004e-71c4-4d4f-801d-3c4ce3339422/scratchpad/run-it.sh '<regex>'` (may be wiped; pattern in memory `local-integration-tests-scratch-db`) |
| Semgrep venv | same scratchpad `sgvenv/` (may be wiped; recreate: `python3 -m venv sgvenv && sgvenv/bin/pip install semgrep==1.178.0`, put `sgvenv/bin` first on PATH) |

## What is done (PR G, all on #5384)

- `2b5ce536b0`, `2befd775b0` Task 1: approval service, policy branches in approval utils, entity-delete column fix, generic POST /approval-requests refuses policy
- `978697a2ca`, `4daea82d62` Task 2: status gate on legacy create/update/bulk + advisor; lock-then-read
- `9c45535b93` Task 3: v1 `GET /policies/:id/approval`, `POST .../submit-for-approval`, `POST .../approve`; `/review/*` deprecated
- `71574a74cd` Task 4: editor approval section, status helper, Draft default, i18n (review: Approved, 0 Important)
- `73dd2428c7` Task 5: docs, user guide (website mirrored), integration test `Servers/tests/integration/policyApproval.test.ts`
- `5f3163190a`, `f49a056758` /code-review fix wave (8 of 10 findings): approver links `/approval-workflows?request=<id>`, unsaved edits kept through approval reloads, owner dirty-check, delete locks policy first, stale "Approved by" hidden, advisor withdraw = REST rules, advisor direct-approve pre-check, last_updated on approve
- `08393c371e`, `01a1df0937`, `86d8e1fa52` user-requested content lock: title + content_html locked while pending (400 field `title`/`content_html`, legacy PUT + advisor), snapshot in `entity_data`, editor read-only + note, save sends text only when changed
- PR body updated via `gh api -X PATCH` (includes release notes items and follow-ups)

## What is next

1. (Done) CI green on #5384. Optional before merge: browser check of the editor approval section and content lock. The user merges.
2. PR H (policy integrity/history/advisor paths): includes advisor policy create with no tags failing on Sequelize `ARRAY[]`, bulk archive/set_reviewer writing no policy history, `get_policy_review_status` advisor tool unimplemented. Scope list in `docs/session-handover-2026-11-14-rp-prs-4.md` and the audit page. New worktree off `origin/develop`.
3. PR I (copy/docs; R-L1 needs decision 5, R-M9 needs decision 3 — ask the user).
4. At next release: release notes from #5379/#5381/#5384 "Release notes items" + What's new (de/fr/es).

## Decisions already made — do not relitigate

- **User 2026-11-15: "fix it now"** — policy title and content are locked while an approval request is pending; submit snapshots title + content_html into `entity_data`. Other fields (tags, owner, reviewers, review date) stay editable.
- Usable workflows only (active, every step ≥1 approver); seeded "Policy Approval" workflows without approvers are ignored. Admin direct approve only without a usable workflow.
- Status changes blocked while pending (not auto-withdrawn).
- A requester who is also the workflow's approver may decide their own request (workflow configuration).
- Legacy status gate, content lock and POST /approval-requests policy refusal count as bug fixes on frozen endpoints; called out in release notes.
- `/review/*` deprecated, behaviour unchanged, removal later.
- Standing: open PRs without asking once /code-review addressed + gates + Semgrep pass; never merge.
- All earlier decisions in prs-3/4/5 handovers stand.

## Traps and hard-won facts

- Exit 139 (segfault) from both `npm run test:integration` and the full Servers jest run happened once each this session before any test ran; a plain rerun passed. Not a test failure.
- Full Clients vitest takes >10 min locally: run it with `run_in_background`, not a foreground 600 s timeout.
- CI vitest shards use a blob reporter: a failed shard's log shows only console noise and `exit code 1`, not the failing test name.
- The fix-wave subagent died on an API timeout right before committing; its edits were intact in the tree and resuming it via SendMessage worked. Check `git status` before assuming lost work.
- `rm -rf` of the SDD workspace is denied by the permission prompt — don't retry it.
- `/code-review` found two real defects that four task reviews missed (dead approver link route; advisor Admin sign-off wasted). Task reviews are scoped; the whole-branch review is worth running.
- TipTap v3 `setContent` emits an update by default; the editor only calls it for DOCX import (intended). Initial content via `useEditor({content})` fires no `onUpdate`.

## Open items

- CI shard 2/4 on #5384 failed once and passed on rerun of the same sha (flaky; failing test never identified because of the blob reporter). Not blocking.
- No browser check of the editor approval section or the content lock — not blocking, recommended before merge.
- Parked (follow-ups, listed in PR body): requester/file approver emails in `notification.service.ts` link to dead `/approval-requests/<id>` (pre-existing, all entity types; policy delete rejection now also sends one); delete-vs-decision lock-order inversion can 500 one side of a rare race (data consistent).
- Parked minors: success log before outer commit; approve ctrl re-queries entity info; pending query duplicated in status utils; unneeded lock on null status; untested unreachable bulk branch; policyApproval.ctrl imports policy.ctrl; swagger generator rewrites "**Deprecated.**" prefix; ctrl test relies on NaN-in-Set default mock quirk; `assertPolicyTextChange` exported but internal.
- Flaky: `Servers/extensions/jira-incidents/__tests__/client.test.ts` "retries once after a short Retry-After" times out at 5 s under full-suite load (not ours).
- Leftovers: worktrees `~/verifywise-rp-e` (merged), `~/verifywise-audit-rp`; #5140 LL144 open.
