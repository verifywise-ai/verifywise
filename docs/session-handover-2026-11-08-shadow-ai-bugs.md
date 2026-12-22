# Session handover: 2026-11-08, Shadow AI product bugs (still paused)

Supersedes `docs/session-handover-2026-11-03-shadow-ai-bugs.md`.

**Update, later on 2026-11-08: steps 1 to 6 are done.** Branch pushed at `5c4efcf03`, 7 ahead and 0 behind develop. Gates exit 0: Servers build, format, API drift, unit tests 8862 passed, 0 failed, 5 skipped; Clients typecheck, i18n strict, format, vitest 9707 passed, 0 failed, 5 skipped. Semgrep 1.178.0: 0 findings. 4 of the `039b63ec4` tests fail on `214c5de63`, as they should. /code-review: 4 findings fixed (array `data_sensitivity`, `risk_entry_id` left NULL, 409 for an already governed tool, client 5000-character check). Not changed: alert naming only the first user (already ruled on), locale keys (existing convention), server validation of `sort`, two duplication notes. Not run: integration tests; a browser check. The 409 check has no row lock, so two truly simultaneous requests can still both pass. Next action: the user decides on `gh pr create`. Everything below is the earlier state.

**Status:** Safe to stop. Next action: apply the unsaved falsy-description fix in `Servers/services/shadowAiGovernance.ts` (step 1 below).

## Verified state (2026-11-08)

| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-syslog`, `fix/shadow-ai-product-bugs` |
| HEAD | `039b63ec4` |
| Against `origin/develop` | 3 ahead, 14 behind |
| Pushed | NO, no remote branch exists. Local upstream wrongly points at `origin/fix/shadow-ai-syslog-parser-followups`. |
| Tree | clean (0 entries in `git status --short`) |
| Servers targeted jest on 039b63ec4 | 4 suites, 141/141 (shadowAi.ctrl, shadowAiGovernance, shadowAi.validator, shadowAiAlertNotification) |
| Servers full unit jest on 039b63ec4 | 8732 passed, 0 failed, 5 skipped, 8737 total. 558 of 560 suites pass. The 2 "failed" suites are `controllers/__tests__/helpers/test-helper.ts` and `services/__tests__/helpers/incidentFixtures.ts` ("must contain at least one test"), caused by my raw `npx jest` command (see Traps). `npm run test` ignores `/helpers/`. |
| Servers `tsc --noEmit` | exit 0 |
| Clients `npm run typecheck` | exit 0 |
| NOT run on 039b63ec4 | Servers build, format-check, check:api-drift; Clients i18n:audit:strict, format-check, full vitest; /code-review of `214c5de63..039b63ec4`; Semgrep; `npm run test:integration` |
| NOT verified | that the 039b63ec4 tests fail on 214c5de63 (both attempts failed, see Traps); whether the branch merges cleanly with develop's 14 new commits; whether the website has deployed the mirrored guide pages |
| Ports 3000, 5173, 8000, 8100 | nothing listening |
| Database | not touched. Integration tests stayed excluded in every run. |
| Agents and background tasks | none running from this session |

## What is done

- `a4b6e0273` fix: client sends `sort=risk`; Start governance creates a model risk; blocked-attempt alert fires once per tool per batch.
- `214c5de63` docs: guide text for insights, ai-tools, rules; swagger for `risk_assessment` and `risk_entry_id`.
- `039b63ec4` review fixes: owner must be an org member, `recordEntityCreation`, `id ASC` tiebreaker, risk_name cap 255, validator `optional({ values: "falsy" })`, client `DataSensitivity` union, 1 locale key.
- Throwaway worktree `sa-old` removed (`git worktree list` has no entry).

Done this session, outside the branch (no commits):

- LinkedIn image: `~/Desktop/verifywise-2.6.5-2.6.6-linkedin.png` (also the earlier `verifywise-2.6.6-linkedin.png`). Source `card.html` and `render.js` are in the session scratchpad and are disposable.
- LinkedIn post text and the intake post were delivered in chat only. They are not saved to a file.

## What is next

1. In `Servers/services/shadowAiGovernance.ts`, function `buildGovernanceModelRisk`, replace the first two lines. This was never saved (the Edit failed, the tree is clean).

   ```ts
   // The validator skips falsy values such as 0 or false, so read strings only.
   const sensitivity = assessment?.data_sensitivity || undefined;
   const description =
     typeof assessment?.description === "string" ? assessment.description.trim() : "";
   ```

   Add a test in `Servers/services/__tests__/shadowAiGovernance.test.ts`: `{ description: 0 as unknown as string }` and `false` return `null`. Without the fix, `.trim()` on a number throws and the endpoint returns 500 instead of a 400 or a no-risk result. Commit it.
2. Check the 039b63ec4 tests fail on the old code. Create a detached worktree at `214c5de63`, symlink `Servers/node_modules` from `~/verifywise-syslog`, copy in the 3 test files from `039b63ec4` (`controllers/__tests__/shadowAi.ctrl.test.ts`, `middleware/validators/__tests__/shadowAi.validator.test.ts`, `services/__tests__/shadowAiGovernance.test.ts`), then run with the patterns FIRST:
   `npx jest shadowAi.ctrl shadowAi.validator shadowAiGovernance --maxWorkers=2 --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/`. Remove the worktree after.
3. Merge `origin/develop` (14 commits behind).
4. Full gates, one at a time: `cd Servers && npm run build && npm run format-check && npm run check:api-drift && npm run test`; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npx vitest run`.
5. `/code-review` of the branch against develop, fix, then Semgrep (same as CI, `--baseline-commit origin/develop`).
6. `git push -u origin fix/shadow-ai-product-bugs` (background). Ask before `gh pr create`.

## Decisions already made (do not relitigate)

- Bugs 1, 3 and 4 from the audit are in scope (user: "yes"). The others are not.
- Governance risk: Security category, level from data sensitivity (Medium when only a description), owner = governance owner, due in 90 days, status Open, name "Use of <tool>". Follows `services/intakeScoring/approvalRisks.ts`.
- Blocked alerts: one per tool per batch, consistent with the cooldown key `ruleId:tool:toolId`. Naming only the first user was reviewed and accepted.
- Keep `values: "falsy"` in the validator, so API callers can send `""`. Harden the service instead.
- Squid skipped lines must be counted somewhere visible if a skip is ever added (user ruling). There is no skip today.
- Email lowercasing needs no change (`normalizeEvent` already does it).
- Release image stays at 4 feature lines with no extra copy (user: "no noise"). It is rendered from HTML with the real logo, so the text is exact.

## Traps and hard-won facts

- **`--testPathIgnorePatterns` swallows file patterns placed after it.** `npx jest --testPathIgnorePatterns=/tests/integration/ shadowAi.ctrl` treats `shadowAi.ctrl` as an ignore pattern and runs the whole suite EXCEPT those tests. That is why the 2026-11-02 "old code" check ran past 300s and never answered anything. Put patterns first.
- **The command-line flag replaces the `/helpers/` ignore in `jest.config.js`**, so helper files show as failed suites. Pass both flags, or use `npm run test`.
- Running jest, `tsc` and the Clients typecheck at once ended in exit 137 (killed); free memory is low on this machine. Run gates one at a time with `--maxWorkers=2`.
- `git checkout <sha> -- <files>` followed by `git checkout HEAD -- Servers` is denied by the auto-mode classifier, as is `git reset --hard`. Use a throwaway detached worktree. After any denial, check `git status`, because a rejected command can have partly run.
- The Edit tool refuses a file not yet Read in the session. That is how the step 1 fix was lost.
- Full-suite runs under load time out intake prefill tests and RequestorApprovalModal; rerun alone before calling it a regression.
- `model_risks.owner` is an INTEGER FK to users (the model types it as string).
- `getUserByIdQuery(id, null, orgId)` returns `undefined` when the user is not in the org (the signature says `UserModel`).
- The local branch `fix/shadow-ai-sort-governance-alerts` (`309114d9e`) is a stale duplicate of `a4b6e0273`. It can be deleted.
- Facts for marketing copy: the EU AI Act level shown to applicants comes from the rule-based questionnaire. AI produces the risk score (5 runs, median, rule minimum as floor), up to 10 suggested risks, "Check my answers" hints and document prefill. Better Auth is not used; auth is `jsonwebtoken`, `passport-jwt`, `bcrypt`, MSAL, `google-auth-library`.
- Pull counts are on the ghcr.io package pages only (2026-11-08: ai-gateway 12.9K, backend 9.48K, frontend 8.57K, eval-server 7.96K). The packages API returns no counts and the `gh` login lacks `read:packages`. My deployment estimate (100 to 400 self-hosted) is a guess, not a measurement.

## Open items

- Falsy description returns 500: known defect on this branch, fix in step 1. **Blocking the push.**
- Full gates, /code-review and Semgrep not run on the final code. **Blocking the PR.**
- Tests not yet shown to fail without the 039b63ec4 fixes. **Blocking the "done" claim, not the code.**
- Website mirror `~/website/verifywise/content/user-guide/content/shadow-ai/{insights,ai-tools,rules}.ts` describes unreleased behaviour. Blocking only if the website deploys before this branch ships. If it will not ship soon, revert those 3 files.
- Users/Departments tabs ignore the period (bug 2) and audit bugs 5 to 9, listed in memory `syslog-parser-followups.md`. Not started, not blocking.
- No client-side 5000-character limit on the risk description (server returns 400). Minor, not blocking.
- An image was published on ghcr about 3 hours before a check on 2026-11-08, although `docker-image.yml` runs only on release. Unexplained, not blocking.
