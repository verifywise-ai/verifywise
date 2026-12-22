# Session handover: 2026-11-09 PM, policy PDF, #5259, #5255 RACI

Supersedes `docs/session-handover-2026-11-09-guard-pr-ll144-merge.md`, except its "Traps" section and the LL144 items listed under Open items below.

**Status:** Safe to stop. Next action: run `/code-review low feature/raci-per-use-case-5255`, push that branch, then ask the user whether to open its PR.

## Verified state

Checked at the end of this session, unless the row says otherwise.

| Item | Value |
|---|---|
| `origin/develop` | `1c88ac72d` (#5291 merged) |
| PR #5292 policy PDF, `fix/policy-pdf-docker-chromium`, worktree `~/verifywise-policy-pdf` | OPEN, CLEAN, head `a41d46e95`, tree clean, 0 unpushed. CI: 22 pass, 1 skipped, 0 failed |
| PR #5293 AI app links, `feature/use-case-ai-app-link-5259`, worktree `~/verifywise-usecase-aiapp` | OPEN, CLEAN, head `3bc2ef166`, tree clean, 0 unpushed. CI: 31 pass, 2 skipped, 0 failed |
| #5255 RACI, `feature/raci-per-use-case-5255`, worktree `~/verifywise-raci` | head `cff1be738`, tree clean, 2 commits ahead of develop, **never pushed, no PR** |
| PR #5140 LL144 | OPEN, CLEAN. CI at `95f2c79f8`: 31 pass, 2 skipped, 0 failed |
| PR #5291 guard | MERGED |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, stale for LL144. Only `.claude/*` modified plus untracked docs |
| Ports 3000, 5173, 8000, 8100 | 0 listeners |
| Dev database `verifywise` | Not written to; read-only count query only |
| New scratch databases | `verifywise_it_aiapplink`, `verifywise_it_raci` |
| Agents from this session | None running |
| Peer session `verifywise-raci-d4` | Appeared busy just before this handover. Not started by this session. Check whether it touched `~/verifywise-raci` before continuing there |
| Docker test images | None left; build cache pruned |
| Disk | 6.4 GB free. Tight |

RACI gates at `cff1be738`. Semgrep was run by this session; the rest are from the implementer's report and were not re-run:

| Check | Result |
|---|---|
| Semgrep 1.178.0, baseline develop | 0 findings, 31 targets (run here) |
| Servers build, format, `i18n:audit:strict` | Pass |
| `generate:swagger`, `generate:endpoints`, `check:api-drift` | No diff, no drift, 912 endpoints |
| Servers unit | 577 suites, 9054 passed, 5 skipped, 0 failed |
| RACI integration, RLS off and on | 44/44 each |
| Tenant isolation, RLS off and on | 43 suites, 218/218 each (RLS on needed a rerun after exit 139) |
| Coverage audit | `"status": "ok"` |
| `externalOwner` + `user-deletion-fks` | 2 suites, 37/37 |
| Clients typecheck, `i18n:audit:strict`, format, build | Pass, 0 gaps |
| Vitest (`pages/ProjectView`, `tableExport`, neighbours) | 38 files, 368/368 |

#5293 gates at `3bc2ef166`, from the implementer's report plus CI: Servers unit 576 suites, 9020 passed, 5 skipped; integration RLS off and on 7 suites, 156/156 each; Vitest 128 files, 856/856; Semgrep 0 findings, 29 targets (run here).

**Not verified:** no person has opened the #5293 or RACI screens in a browser. Full Vitest and full integration suites were not run locally for RACI. `/code-review` has not run on RACI's `cff1be738`. The current `verifywise_app` role password is unknown (see Open items).

## What is done

- `5d6d8d3ed` policy export launches system Chromium in Docker.
- `f75121ecd` policy PDF render sanitizes, disables JavaScript, blocks requests except `data:` and two font hosts.
- `4f9447670` keeps base64 images in the PDF, on `img` only.
- `a41d46e95` develop merged into the policy branch. PR #5292 opened (user approved).
- `0a6d9f5b2`, `2c12079c0` #5259 backend and frontend.
- `63be2926b` #5259 copies only `framework_id IS NULL` models; history records `uc_id`, not titles.
- `3bc2ef166` #5259 nine review fixes. PR #5293 opened (user approved).
- `88b3340c8` #5255 RACI matrix.
- `cff1be738` #5255 ten review fixes, including `PUT` as `{ add, remove }` and the shared CSV formula guard.
- Dating the policy PDF failure: the same error on v1.9, v2.0, v2.0.1, v2.1, v2.2, v2.3 (amd64), v2.4, v2.5, v2.6, v2.6.6 (arm64 and amd64). Patch tags between those were not run.
- Grid Dynamics 12-month roadmap: short and medium term text written, below.

## What is next

1. Check whether peer session `verifywise-raci-d4` is working in `~/verifywise-raci`.
2. `/code-review low feature/raci-per-use-case-5255`. Do not run tests in that worktree during the review (see Traps).
3. Merge `origin/develop` into the RACI branch if it has moved, then push: `git -C ~/verifywise-raci push -u origin feature/raci-per-use-case-5255`. Run the push in the background.
4. Ask the user "Should I open a PR for #5255?". Tell them about the two user-visible questions under Open items (task link meaning, CSV `-` placeholders). Body: summary only, `Closes #5255`, unassigned, no test plan, no mention of AI tooling.
5. Browser-check #5293 and RACI. #5293: "Linked AI apps" card at narrow widths, modal with a long title, AI app section with many chips. RACI: toggling a cell, clearing someone's last role, Add person, Export, a pending or rejected use case, an external-owner use case, narrow widths, a de/fr/es session.
6. Guard follow-up is unblocked now #5291 has merged. Scope in `docs/session-handover-2026-11-09-guard-pr-ll144-merge.md`, What is next, step 5.
7. Before release and cleanup: steps 6 and 7 of that same handover. Add `-policy-pdf`, `-usecase-aiapp`, `-raci` and the two new scratch databases to the cleanup list.

### Roadmap text for the Grid Dynamics document

Delivered to the user. Their pasted document had empty Short, Medium and Long term sections; Long term was not requested.

**Short term**

1. **Risk libraries in the policy manager.** Add the IBM AI Risk Atlas, MIT AI Risk Repository and OWASP Top 10 for LLMs to an AI risks tier in the policy manager. When a use case is added, people see only the risks relevant to it, with mitigation advice next to each. (#5244)
2. **Check new use cases before approval.** Each new use case is checked automatically against all policies and risks. The approver sees the matches before deciding. (#5245)
3. **Check current use cases when something new is published.** A new risk or policy is checked against all current use cases. The owners of affected use cases are notified. (#5246)
4. **Re-check when a use case changes.** Matching runs again when the model, vendor or data changes, or when the use case goes live. The owner sees any new matches. (#5248)
5. **Separate routine review from urgent alerts.** New risk categories go to a monthly review queue. Specific vulnerabilities, such as a model exploit, raise an immediate alert for systems in the inventory only. (#5247)

**Medium term**

1. **AI vendor risk management.** A research agent checks each vendor against the public web and official lists: CISA KEV, the CVE List, plus OFAC, UK and EU sanctions. Each finding cites its sources and carries a credibility label. A person decides what enters the risk register. (PR #5208)
2. **Policy enforcement across the product.** Each policy applies at the points chosen for it: Intake, Evaluations, AI Gateway, AI Detection or Training. All of them read their rules from the policy manager. (#5241)
3. **Policy templates and guided setup.** The policy manager comes with templates. An onboarding step picks the applicable laws, standards and risk categories. (#5242, #5243)
4. **Rejections with reasons.** A rejection needs a reason and a suggested fix. AI proposes both from the risk score and the matching policies. The reviewer can edit them before the submitter sees them. (#5249)
5. **One guided way to add use cases.** Settle whether every new use case goes through intake or the inventory gets a similar guided path for experts, then build it, including for admin-added and AI-detected use cases. (#5250)

Raised with the user, no reply yet: #5240 (three-tier policy model) is a prerequisite of short-term items 1 and 2. Short-term item 5's urgent alerts need a vulnerability data source, which PR #5208 holds, so the recommendation was to keep the monthly queue in short term and move immediate alerts to medium term. PR #5208 was closed unmerged on 2026-11-01 with no reason given, none of it is on develop, and branch `feature/vendor-agents-and-risk-page` exists; ask Halit Ozger why before promising it to the customer.

## Decisions already made (do not relitigate)

- Fix the policy export: approved by the user.
- Eight unverified LL144 findings and the LL144 product and legal calls: **user deferred both ("leave it for later")**. Do not raise them unprompted as next steps.
- #5292 and #5293 opened with user approval. #5255's PR is **not** approved yet.
- #5259 uses separate v1 endpoints filtered by visibility with `hidden_count`, because legacy contracts are frozen and AI app detail is readable org-wide.
- #5259 model copy reads `framework_id IS NULL`, matching the Linked models tab; framework rows carry an arbitrary `project_id` (`createNewModelInventoryQuery`, `LIMIT 1`).
- History stores `uc_id`, never the title: that history is readable by people who cannot see the use case.
- Pending, rejected and organizational use cases cannot be linked or used to create an AI app; server-enforced.
- `getAiAppUseCasesQuery` keeps three queries; `COUNT(*) OVER ()` would count only rows after the visibility filter.
- RACI: stored rows are overrides on derived roles (effective = derived + assigned - removed). One row per person and role. `user_id` foreign key now, `group_id` comes with #5253. Approvers are C, never A. External owner is a read-only derived A row. Only tasks not Completed or Deleted give R.
- RACI `PUT` takes `{ add, remove }` so a stale tab cannot remove a role it never saw.
- Explicit `sequelize.transaction` in new code is left as is: see the RLS item under Open items.

## Traps and hard-won facts

- `/code-review` printing `(none)` means no findings. It looked like a failed run because it took 4 seconds with 1 tool call; the transcript shows it did read the diff.
- `/code-review` was confidently wrong once: it flagged `Overview/index.tsx:370` as a possible crash, but line 243 returns early when `project` is missing.
- My #5259 spec was wrong on the model source; the implementer caught it. Check what the UI's own query does before specifying a copy.
- The issue texts for #5259 and #5255 were wrong in several specifics (`LinkedModels`, `project_members`, "mirrors" a table without `organization_id`, one role per person). Tasks have no use-case `entity_type`: `VALID_ENTITY_TYPES` lacks it, and RACI resolves framework entities through `projects_frameworks`.
- Making a dead code path work can expose it. The policy export had never run in Docker, so fixing the launch made unsafe rendering reachable. Check what a fix turns on.
- `npx playwright install` removed build 1248 as "unused" when installing 1254. Local PDF generation on Playwright 1.64 (main checkout, `~/verifywise-ll144-review`) needs a reinstall there.
- v1.9, v2.0 and v2.0.1 images are under `ghcr.io/bluewave-labs/verifywise-backend`; v2.1 onward under `verifywise-ai`. v2.3 has no arm64 build. `gh` lacks `read:packages`; list tags with an anonymous registry token.
- Docker builds cost about 3 GB of build cache each; disk fell to 4.6 GB mid-session. `docker builder prune -f` recovers it.
- Integration runs with `DB_APP_PASSWORD` set can reset the cluster-wide `verifywise_app` password when migrations run on a new database. Use the dev `.env` value.
- Exit 139 right after migrations under Node 24 is a crash, not a test failure; rerun.
- The automated security review finds real issues on commit; three in this session were valid (PDF render, history titles, CSV formulas).
- Agent calls can be refused because a hook rewrites their input; re-issue with the exact quoted input once.

## Open items

| Item | Blocking? |
|---|---|
| RACI not reviewed at `cff1be738`, not pushed, no PR | Blocks #5255 |
| RACI task link meaning: tasks count through framework controls of the use case (`TASK_ENTITY_TABLES`, `projects_frameworks`); `vendor`, `model`, `policy` links are ignored. User has not confirmed | Should be confirmed in the PR ask |
| CSV guard applies to every table export: a lone `-` becomes `'-`, and `+1 555 0100` gains a leading quote. Consider exempting a bare `-` | Decide before #5255 merges |
| Browser check of #5293 and RACI | Before release |
| `agent_create_policy`, `agent_update_policy` (`Servers/advisor/functions/policyFunctions.ts:595`, `:630`) store unsanitized HTML. PDF is safe; UI and other readers not assessed | Not blocking #5292; separate fix |
| RLS enforcement: 216 explicit `sequelize.transaction()` calls in 82 files bypass the request's scoped connection (`enableRlsQueryScoping` skips queries with their own transaction). With `RLS_ENFORCEMENT_ENABLED=true` and a non-bypass role they would see no rows. Includes #5293 and RACI | Not blocking (flag off by default); blocks turning enforcement on |
| `verifywise_app` password may hold the CI value. Dev has no `DB_APP_USER`, so nothing uses it. Restore with `ALTER ROLE` if wanted; user not yet told | Not blocking |
| Policy PDF: remote images no longer render | Accepted; in the PR body |
| `eu_assessment` offered by the task picker but dropped by the backend allow-list | Not blocking; existing bug |
| Inline policy PDF fix not tested on a live deployment | Before release |
| LL144 decisions and eight findings | Deferred by user; blocks shipping LL144 |
| Items from the previous handover: stance PDF read from a real run, Edit layout modal, external owner form, real external owner email | Unchanged |
