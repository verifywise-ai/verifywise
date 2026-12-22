# Session handover: 2026-11-03, Shadow AI product bugs (paused)

**Status:** Safe to stop. The work is PAUSED by the user ("wait", during the v2.6.6 release). Next action: when the user resumes, check that each new review-fix test fails on the previous commit, run the full gates, re-review, then push.

## Verified state (2026-11-03)

| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-syslog`, `fix/shadow-ai-product-bugs` |
| HEAD | `039b63ec4` |
| Commits on top of develop (`d97356bcb`, which includes #5233) | 3: `a4b6e0273`, `214c5de63`, `039b63ec4` |
| Pushed | NO. The upstream is set to `origin/fix/shadow-ai-syslog-parser-followups` (the merged #5233 branch, wrong). Push with `git push -u origin fix/shadow-ai-product-bugs`. |
| Tree | clean |
| Gates on 039b63ec4 (targeted) | Servers jest 141/141 (shadowAi.ctrl, shadowAiGovernance, shadowAi.validator, shadowAiAlertNotification), `tsc --noEmit` 0, prettier clean. Clients typecheck 0, vitest 221/221 (ShadowAI pages + repository) |
| Gates on 214c5de63 (full) | Servers build/format/api-drift OK; unit 8725 pass, 3 fail (intake live-check prefill timeouts under load, 77/77 alone). Clients typecheck/i18n strict/format OK; vitest 9694 pass, 1 fail (RequestorApprovalModal, 3/3 alone) |
| NOT verified | full suites on 039b63ec4; that the 039b63ec4 tests fail on 214c5de63; /code-review of 039b63ec4; Semgrep |
| Processes | none started by this session |
| Agents | none running |
| Website mirror | `~/website/verifywise/content/user-guide/content/shadow-ai/{insights,ai-tools,rules}.ts` describe the FIXED behaviour, which is not released |

## What is done

- `a4b6e0273` fix: client sends `sort=risk` (server reads `sort`, not `sort_by`); Start governance turns `risk_assessment` into a model risk; blocked-attempt alert fires once per tool per batch. Each test fails on the prior code (checked).
- `214c5de63` docs: guide text for insights, ai-tools and rules; swagger documents `risk_assessment` and `risk_entry_id`.
- `039b63ec4` review fixes: governance owner must be an org member (`getUserByIdQuery(id, null, orgId)`), `recordEntityCreation("model_risk", ...)`, `, id ASC` tiebreaker in `getAllToolsQuery`, risk_name capped at 255, validator `optional({ values: "falsy" })` plus message after `isString`, client `DataSensitivity` union, 1 new locale key (en/de/fr).
- v2.6.6 GitHub release notes reworded (head section above the generated list); Discord text given to the user.

## What is next (when the user says resume)

1. Check that the new tests fail without the fix: `git stash`-style check per file against `214c5de63` (owner check: `shadowAi.ctrl.test.ts` "returns 400 when the governance owner is not in the organization"; validator tests; 255 cap test).
2. Full gates: `cd Servers && npm run build && npm run format-check && npm run check:api-drift && npm run test`; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npx vitest run`.
3. `/code-review` of `214c5de63..039b63ec4`, then Semgrep (same as CI, `--baseline-commit origin/develop`).
4. `git push -u origin fix/shadow-ai-product-bugs` (background). Ask before `gh pr create`.
5. After merge, the website mirror is correct. If it will not ship soon, revert the 3 website files to develop's versions.

## Decisions already made (do not relitigate)

- Bugs 1, 3 and 4 from the audit are in scope (user: "yes"). The other audit bugs are not.
- Governance risk: Security category, level from data sensitivity (Medium when only a description), owner = governance owner, due in 90 days, status Open, name "Use of <tool>". This follows the intake approval precedent (`services/intakeScoring/approvalRisks.ts`).
- Blocked alerts: one per tool per batch, consistent with the cross-batch cooldown key `ruleId:tool:toolId`. The alert names only the first user (review flagged it; accepted).
- Squid skipped lines must be counted somewhere visible if a skip is ever added (user ruling). There is no skip today.
- Email lowercasing needs no change (normalizeEvent already does it).

## Traps and hard-won facts

- A rejected Bash call can still have run partly: the python step in the stopped command wrote the validator test file. I told the user nothing ran; that was wrong. Check `git status` after any rejection.
- `git reset --hard` is blocked by the auto-mode classifier. Rebase by committing, then `git switch -c <new> <base>` and cherry-pick.
- The local branch `fix/shadow-ai-sort-governance-alerts` (`309114d9e`) is a stale duplicate of `a4b6e0273` based on develop. Delete it.
- Full-suite runs under load time out intake prefill tests and RequestorApprovalModal; rerun alone before calling it a regression.
- `model_risks.owner` is an INTEGER FK to users (the model types it as string).
- v2.6.6 was re-published by HarshP4585 on 2026-11-03; its list compares against v2.6.5 and includes #5165 to #5236. The in-app What's new entry (#5207) predates the later PRs.

## Open items

- Users/Departments tabs ignore the period (bug 2), plus audit bugs 5 to 9: not started, not blocking. List: memory `syslog-parser-followups.md`.
- No client-side 5000-character limit on the risk description (server returns 400): minor, not blocking.
- Website mirror ahead of the release (see above): blocking only if the website deploys before this branch merges.
