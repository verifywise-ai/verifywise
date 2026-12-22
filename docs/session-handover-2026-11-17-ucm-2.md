# Session handover — 2026-11-17 (Use cases + Models audit, PRs B–D), second

Replaces `docs/session-handover-2026-11-17-ucm.md` for everything after PR A.

## Status

PR D's round-1 fix agent was still RUNNING in `~/verifywise-ucm-d` when this was written. It stops if the session ends. Next action: finish PR D round 1 (from the brief below if the agent stopped), rerun the gates, run review round 2, push, open PR D.

## Verified state (2026-11-17, checked at handover)

| Item | Value |
|---|---|
| develop | `origin/develop` 46f2f47917 (unchanged all session) |
| Audit page | https://claude.ai/artifact/TAkSqENNQuFK7viiQhBMNq. Text dump: session ab7664a2 scratchpad `audit.txt`; source session 07f78310 scratchpad `ucm-audit/page/index.html` (findings in the JS array at line ~266) |
| PR A #5424 | OPEN, `fix/use-case-child-access` 80e837bf77, pushed, CI 22 success / 1 skipped, MERGEABLE |
| PR B #5425 | OPEN, `fix/use-case-approval-workflow` 81f251f47c, pushed, CI 31 success / 2 skipped, MERGEABLE. My gates: Servers build/format/i18n/drift 993 OK, Clients typecheck/i18n OK, Semgrep 0, IT 4 suites 237/237, vitest 24/24 |
| PR C #5426 | OPEN, `fix/model-tenant-checks` b8107a4854 (19 commits), pushed, CI 31 success / 2 skipped, MERGEABLE. 3 review rounds done (cap reached). Agent-run gates: unit 11985 passed, IT 74 + 22 + tenant-isolation 329, Clients typecheck/i18n/format OK, vitest 196, Semgrep 0 |
| PR D | `fix/use-case-settings-history`, worktree `~/verifywise-ucm-d`, NOT pushed, no PR. HEAD 23e6b1eceb (14 commits). Gates at 50b687f38a (before round-1 fixes), run by me: unit 716 suites / 11863 passed / 5 skipped; IT `useCaseSettingsHistory\|projects\|useCase\|changeHistory\|lifecycle` 10 suites 71/71; tenant-isolation 59 suites 329/329; Semgrep 0; Clients typecheck exit 0, i18n 0 gaps, format clean. Round-1 fix commits after that: NOT gated yet |
| Running | Subagent: PR D round-1 fixer (started ~8 min before handover). No jest/vitest of ours (the vitest processes on :55432/:55442 belong to other projects). :3000/:5173 not checked, not needed |
| Peer session | `verifywise-ucm-d-c3` (interactive) appeared in ListAgents at handover. Name suggests it is in `~/verifywise-ucm-d`. Not started by this session. Check before editing that worktree: two writers in one worktree collide |
| Website repo | Uncommitted (user commits): `ai-governance/{approval-workflows,use-cases,share-links,intake-forms,linked-models,model-inventory}.ts`. Mine this session: share-links.ts (PR C row), use-cases.ts (PR D: line 177 history sentence + Settings paragraph). Others from PR A/B sessions. Stray `*.orig` files are not mine |
| Dev DB | Not touched this session |
| Scratch DBs | `verifywise_it_pmm`, `_ucm_a`, `_ucm_b`, `_ucm_c`, `_ucm_d` (drop after merges) |

## What is done

- PR B #5425 opened (body: U-H2/U-M2/U-L1, decisions 1, 2, 13, follow-ups); body corrected via `gh api -X PATCH` (form handles 400/403, not 409).
- PR C: review round 1 → 7 fixes (b27e0e60ff, 4a791a9ed2, af5420ec17, d4ad79d53f, 9f4870e8ac, e4bc30a278, 132c45b7f5 evidence deny-by-default); round 2 → 3 fixes (29e9ad5631, e606424c7d, b8107a4854). #5426 opened.
- PR D built: 63871ce129 history, 60c73601b7 server stamps, e3a0d1b91f stats, 9619c65ab4 dates, 9ef25ae246 Settings changed-only, 7b0f50e3f3 IT, 190972b00b docs, df76e32385 style; mine: a76b8a68fa ProjectForm edit keeps classification, 50b687f38a format with prettier 3.10.1.
- PR D round 1 (agent, in progress): db52c864e6 (item 1), cf8b6dd15a (items 2, 3), da0b6fc962 (item 4), 23e6b1eceb (item 5).

## What is next

1. PR D round 1. If the agent finished, read its report. If it stopped: `cd ~/verifywise-ucm-d && git status && git log 50b687f38a..HEAD`, then finish the remaining items from `.superpowers/ucm-d/review-fix-round1-brief.md` (items 6–9 were pending), with a FRESH agent fed that brief plus the uncommitted diff.
2. Run the PR D gates (list in the brief). IT wrapper: `zsh ~/verifywise-ucm-d/.superpowers/ucm-d/it-ucm-d.sh "<regex>"` (copy of the session ab7664a2 scratchpad script).
3. `/code-review high fix/use-case-settings-history`, review round 2 only on commits after 50b687f38a. Fix, then stop (cap 2–3 rounds).
4. `git push -u origin fix/use-case-settings-history`, then open PR D. Body: U-H3, U-M3, U-M4, U-L2, U-L10; decision 13 (server stamps on legacy too); stats keeps 202 on legacy (no v1 stats route).
   - Merge note: conflicts with #5425 on the history line in `Servers/services/useCase.service.ts`. Resolve as `trackUseCaseChanges(existingUseCase, writtenValues(useCase, input), { organizationId: ctx.organizationId, transaction })`.
   - Follow-ups: normalise start_date at write time; ProjectForm list lacks GPAI/General Risk (#5425's file); `CreateProjectForm` (test-only) still sends last_updated; Jira Assets sync + advisor create stamp only last_updated.
5. Then PRs E–H from the audit page: E (bundled frameworks + advisor use case writes U-M1 U-M6), F (model integrity minus M-H4), G (model validation/one write path + decisions 9, 10, 12), H (notifications/roles/copy/docs + decisions 3, 4, 6). One worktree off develop each, `fix/...` branch, `node_modules` symlinked to `~/verifywise-ucm-c` (NOT `~/verifywise-audit-rp`), `.env` copied from `~/verifywise-ucm-b/Servers/.env`, its own scratch DB wrapper.

## Decisions already made — do not relitigate

- All 13 audit decisions accepted as written (user, 2026-11-17).
- Access-control/tenant fixes go on legacy unversioned routes too; only NEW contract shapes are v1-only. Applied in PR C: the use case access check is on legacy `/api/modelInventory` and the v1 model-inventory copies were REMOVED (unchanged contract → no v1 copy). Reviewers will cite "legacy surface is frozen". Dismiss it; the PR body says so.
- PR C evidence writes: model.edit OR training.edit OR risks.edit baseline + per-link key on stored row and body + org check on link ids + body whitelist. Evidence is shared with training (`NewTraining`), so model.edit alone was wrong.
- PR C migration: delete cross-org framework links, dedupe on (model, framework), null project_id, partial unique index. The advisor's "under use case #X" framework links lose the use case: accepted, can't be told apart.
- Dataset writes need model.edit (no dataset key exists; bulk upload has its own extension key).
- PR D stats: updater lookup stays org-scoped (older rows could hold a client-set last_updated_by); legacy keeps 202.
- PR D ProjectForm edit (org-wide framework form only, used by Framework page + Framework Settings) must not send classification fields when EU AI Act isn't selected.
- Follow-up, not in C: the advisor's `agent_link_model_to_project` skips the use case access check after approval. Fix after #5424 merges, using its `actingProjectViewer`.
- Code review: stop after 2–3 rounds and ship. Open PRs without asking once reviewed + gates green (memory `feedback_pr_permission`).

## Traps and hard-won facts

- **Stale prettier:** `~/verifywise-audit-rp` node_modules has prettier 3.9.10; the repo pins 3.10.1. Worktrees symlinked there show 2 false `AddNewRiskForm/*/index.md` warnings and format files wrongly. Use `~/verifywise-ucm-c` node_modules (a real npm ci). PR B was gated on the stale one, but its CI is green.
- **Memory:** a full server unit run was killed for low memory while other sessions ran vitest. Run gates strictly one at a time; rerun once if killed.
- **Untrusted subagent claims:** the PR C fix agent reported the riskLink failures as "matching the ~5 on develop" without rerunning develop. That is unverified (in the #5426 body as such).
- **Review findings that were wrong or out of scope:** "legacy frozen" (dismissed by ruling); notifier `getUserById` scope (follow-up). Everything else in the 4 review rounds was real.
- **Automated security review** fires on each commit and flagged a real gap (evidence routes with no permission at all). Route such findings to the active fix agent with SendMessage.
- **`gh pr edit` fails on this repo.** Use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.
- **Website mirror:** website files already hold other PRs' uncommitted text. Apply only your changed lines by hand, never copy the file. The website imports differ (`../../contentTypes`).
- **Old agents:** ListAgents shows agents from before `/clear` (e.g. "PR I review fix wave 2", started a day earlier). Not part of this work; ignore their notifications.

## Open items

- PR D round-1 items 6–9 and all post-50b687f38a gates — BLOCKING PR D.
- PR D review round 2 — blocking PR D.
- Advisor `agent_link_model_to_project` use case check (after #5424) — not blocking.
- riskLink 5 IT failures (debugSweep ×2, vendorRelated, recomputeEngine, dismissals): not verified on develop — not blocking (CI green on #5426).
- Website commits for the 6 guide files — user, not blocking.
- Scratch DBs + worktrees `~/verifywise-ucm-{a,b,c,d}`, `~/verifywise-pmm-fix` cleanup after merges — not blocking.
- Peer session `verifywise-ucm-d-c3`: unknown owner/purpose. Check before touching `~/verifywise-ucm-d`.
