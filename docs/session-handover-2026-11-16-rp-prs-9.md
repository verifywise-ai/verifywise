# Session handover — 2026-11-16 (Risks + Policies audit, part 9)

## Status

Safe to stop. No subagents or background commands are running. Next action: watch CI on #5415 (rerunning after the i18n fix 85b2fab756) and fix anything red; then PR K (decision 5).

## Verified state (checked at handover)

| Item | Value |
|---|---|
| PR J #5412 | MERGED by user 2026-11-16 (merge commit `b67a8ff4cf`) |
| #5415 (follow-up) | OPEN, base develop, branch `feat/use-case-delete-risk-warning`, worktree `~/verifywise-rp-j`, head `85b2fab756`, 0 unpushed, tree clean. CI before the last push: 26 pass, 1 fail ("Lint and Build" → step "i18n en.json check"), 4 pending (Coverage, E2E). Fixed in `85b2fab756`; CI on that commit NOT yet observed |
| #5415 local gates | Servers: build OK, format-check OK, unit 701 suites / 11430 passed / 5 skipped (agent, at b8abc4bb78), i18n:audit:strict exit 0, i18n:check-en OK, check:api-drift OK (992/992), test:ratelimit 174/174, prettier on 22 changed files OK, v1 project route tests 22/22 (at 85b2fab756). Integration (scratch DB `verifywise_it_rp_j`): riskVisibility 86/86; `risk\|Risk` 350 passed, 5 failed (all known develop failures); jira-assets isolation 4/4. Clients: typecheck 0, i18n:audit:strict 0 gaps, format-check OK, vitest 32 files / 318 tests. Semgrep 1.178.0: 0 findings |
| #5391 (PR I) | OPEN; CI 9 pass, 20 pending at handover. Owned by ANOTHER session working in `~/verifywise-rp-i` (it merged develop locally at `03f9197aa2`, then pushed). Don't touch it from here |
| Docker | Off (user shut it down for RAM). Postgres is native on localhost:5432 and still up; Redis may be down |
| Dev DB | Untouched. Integration runs used scratch DB `verifywise_it_rp_j` only |
| Main checkout | `~/verifywise` on develop; only this handover file added (untracked) |
| Website mirror | Uncommitted guide edits in `~/website/verifywise/content/user-guide/content/` (risk-management/risk-assessment.ts, ai-governance/use-cases.ts plus older sessions' edits). Never commit the website repo |

## What is done

- PR J tasks 3–4 and 3 review rounds: `4b9f522490`, `8ed30d5cf8`, `ff0e213217`, `fb2270e2fb`, `2a9db9bafe`, `8bf6cde490`, `28af7bf9b8`, `d1ccff3084`, `0f8be58ca3` → #5412 (merged).
- Use case delete safeguard (#5415): `74a88f8b89` (first dialog), `a968ea9001` (server-side v1 delete + rule change), `b8abc4bb78` (review fixes: all delete paths, advisor permission, row locking), `85b2fab756` (CI i18n fix).

## What is next

1. `gh pr checks 5415`. If red: `gh api repos/verifywise-ai/verifywise/actions/jobs/<job>/logs` (works while the run is in progress, unlike `gh run view --log`). Fix in `~/verifywise-rp-j`, then push.
2. PR K (decision 5, risk approval status), per `~/.claude/projects/-Users-gorkemcetin-verifywise/memory/risks-policies-audit-2026-11-14.md` and the audit page copy (path below).
3. Optional follow-ups (not started): the J2 list and follow-ups in `~/verifywise-rp-j/.superpowers/pr-j/ledger.md`.

## Decisions already made — do not relitigate

- **Risk visibility rule** (#5412): non-Admins see a risk that is unlinked, on an accessible use case, or that they own or approve. Hidden = missing, with existing status codes (J2). Rulings J1–J9 are in the ledger.
- **Archived + unlinked = Admin/owner/approver only** (user chose it 2026-11-16 over a flag column, hard delete or warn-only). It applies to ALL archived unlinked risks, including risks archived before the release. Accepted.
- **Use case delete:** new `DELETE /api/v1/projects/:id?archive_risks_linked_only_here=true|false` (required flag; true also needs `risks.edit`), atomic. Legacy `DELETE /api/projects/:id` is unchanged (frozen). The dialog defaults to archive. The advisor and Jira Assets always archive, and the advisor refuses without `risks.edit`. The demo driver doesn't archive.
- **Legacy contract objection** (raised by every /code-review round): treated as an access-control bug fix, with no new status codes. Stated in the PR bodies.
- **Advisor reads were pulled into PR J** (originally deferred). Analytics without a use case stays org-wide (J4).
- **Stop /code-review looping:** each round found about 10 new items. After 2–3 rounds plus fixes, ship.

## Traps and hard-won facts

- **CI runs `npm run i18n:check-en` in Servers**, and it fails on any bare or template-literal message in `STATUS_CODE[n](...)`. Agents skipped it, which caused #5415's red CI. Add it, plus `check:api-drift` and `test:ratelimit`, to the Servers gate list.
- **`npm run i18n:extract` re-sorts en.json**, picking up other PRs' key order and creating noise. To keep a diff small, add a key by hand at the end of en/de/fr.
- **Semgrep:** every scratchpad venv reports 1.156.0 unless its bin dir is FIRST on PATH; the package itself is 1.178.0. This session's venv: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/a6f78139-c25f-485a-a2aa-f5a6fdb9568f/scratchpad/semgrep-venv/bin`. Check with `PATH=<venv>/bin:$PATH semgrep --version`.
- **Servers `npm run test -- --maxWorkers=2` drops the flag** (`test` → `test:unit`). Use `npm run test:unit -- --maxWorkers=2`. `test:ratelimit` already sets `--runInBand`, so don't add `--maxWorkers`.
- **A subagent ran `pkill -f jest`**, killing jest machine-wide, while another session was testing in `~/verifywise-rp-i`. Every agent brief must say: never pkill/killall; kill only your own PID.
- **Integration env wrapper:** `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/a6f78139-c25f-485a-a2aa-f5a6fdb9568f/scratchpad/it.sh` (scratch DB `verifywise_it_rp_j`; reads the DB password at runtime). Always use `npm run test:integration -- --testPathPatterns=...`.
- **5 integration failures exist on develop:** riskLinks.debugSweep ×2 and dismissals ×1 (SuperAdmin gets 403 on riskLinks.admin), recomputeEngine ×1 and vendorRelated ×1 (score 3 vs 0). They are not caused by these PRs.
- **The first archive design was wrong** (an agent built it, and review round 1 caught it): the visibility rule ignored `is_deleted`, so "archive before delete" protected nothing, and the client-side archive could be cancelled halfway. Verify that a "privacy" option actually changes what the visibility rule returns.
- **Round 2's mapping narrowing filtered the fan-out copy, not the real use case** (`projects_frameworks` was joined on framework_id only), and round 3 caught it. Use each mapping's own `projects_frameworks_id`.
- **The handover's claim that the Semgrep venv was 1.178.0 was wrong** (it printed 1.156.0 without the PATH prefix).
- **The audit page artifact no longer opens.** Local copy: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/4ca708b2-bb74-4e82-8e46-142397a63d12/scratchpad/rp-audit/index.html`.

## Open items

- **#5415 CI on `85b2fab756` not yet observed.** Blocks the merge.
- **No restore action exists for archived project risks.** When one is added, restoring an unlinked risk makes it public again. Documented; not blocking.
- **Portfolio snapshot upsert** uses `ON CONFLICT (organization_id, snapshot_date)` with no unique index (migration 20260309200356), so it likely errors every time. Unverified at runtime; not blocking.
- **J2 follow-ups:** reports org section, deadlines, evidence hub, FRIA, approval names, home queue owned list. suggest-ai sends any use case's title and goal to the model without an access check. PUT runs the visibility rule 3 times. A data-layer mechanism (view or RLS) would cover all of these. Admin mapping fan-out. Not blocking.
- **Deadlock edge:** a risk update re-linking to a use case while that use case is being deleted makes Postgres abort one side, and the dialog shows "Try again". Not blocking.
- **Release notes / What's new:** stricter app risk import (#5391), risk visibility (#5412), archived unlinked risks hidden from non-Admins and the use case delete dialog (#5415). Due at next release.
