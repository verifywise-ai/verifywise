# Handover 2026-11-28: guide audit, security fixes, docs overhaul (parked)

## Status
Safe to stop. Next action: fix the HIGH product bugs found by the guide audit, one PR each, starting with post-market monitoring never activating (see "What is next").

## Verified state (2026-11-28, checked at handover)
| Item | Value |
|---|---|
| Main checkout `~/verifywise` | `develop` at `dd0a4029e0`, BEHIND origin/develop (`12bb3b2084`); not pulled. ` M .claude/settings.json`, ` D .claude/scheduled_tasks.lock` pre-existing, not mine |
| My worktrees | all removed (cache-scope, sso, guide-fixes, docs-design, docs-p0, audit snapshot, naii-rollup). Remaining worktrees (`-5260`, `-demo-combined`, `-ll144-int`) are older, not from this session |
| PR #5574 `fix/user-guide-broken-links` | OPEN, head `8418887730`, MERGEABLE, checks 17 pass / 2 skipping |
| PR #5575 `fix/dashboard-cache-scope` | OPEN, head `ad2145f7d2`, MERGEABLE, 17 pass / 3 skipping |
| PR #5576 `fix/sso-state-nonce-pkce` | OPEN, head `c286376d4c`, MERGEABLE, 25 pass / 2 skipping |
| PR #5577 `docs/user-guide-accuracy-nov-2026` | OPEN, head `4ee0b3ad94`, MERGEABLE, 6 pass / 1 skipping |
| PR #5566 (earlier session) | OPEN, 17 pass / 2 skipping |
| Branch `docs/docs-platform-design` | pushed, `c20f126547`, NO PR (parked design) |
| Local gates | run per branch before each push (Clients typecheck/i18n:audit:strict/format-check/build + vitest; Servers build/format-check/jest subset; Semgrep 1.178.0 baseline origin/develop exit 0). NOT re-run at handover (worktrees removed); CI above is the current signal |
| Ports | 3000 = node pid 82457 (another project's server, not VerifyWise); 5173/8000/8100 free; brainstorm companion server stopped |
| Dev DB | not touched this session |
| Website `~/website/verifywise` | `main` at `e6213e7c`, in sync with `github/main`. Uncommitted: `generating-reports.ts` (#5566 text, held back until #5566 merges) and `scripts/validate-blog.js` (not mine). Production deployed 2026-11-28 from `e6213e7c` via `vercel --prod` |
| Subagents | none running |

## What is done
- PR #5573 NAII sub-pillar roll-up: merged by user; website guide deployed.
- PR #5574: broken in-app guide paths, 40 fallback icons, collection-only path bug, `#section` inline links, `contentIntegrity.test.ts`.
- Website `e6213e7c`: inline `[[..]]` links render, sitemap lists 137 guide URLs, per-page og tags; deployed.
- PR #5575: browser caches scoped to user+org and cleared at session start/end; JWT base64url decode fix; drafts per user with 30-day expiry; recents guard against session switch (`5b50d26ae4`, `92eca3a4e1`, `7f91d3d990`, `ad2145f7d2`).
- PR #5576: Microsoft SSO state/nonce/PKCE; popup message source check; no URL error text; popup-closed reset (`65fc3a15de`, `fca0bff52b`, `c286376d4c`).
- Guide audit: 123 reports (122 articles + hidden prompts), ~247 ❌ / 331 ⚠️ / 20 ❓.
- PR #5577: fixes for 110 articles (`c365cfb9e2`, `4ee0b3ad94`).
- Docs platform design: `docs/superpowers/specs/2026-11-28-docs-platform-design.md` + mockups on branch `docs/docs-platform-design` (`c20f126547`), PARKED.

## What is next
1. Product bugs from the audit, in this order, each a branch + worktree off origin/develop + PR (user said "Yes", 2026-11-28):
   1. **PMM never activates**: `Servers/utils/postMarketMonitoring.utils.ts:63-90` (`createPMMConfigQuery` omits `is_active`, column default FALSE); also flag/completion emails never enqueued (`Servers/services/postMarketMonitoring/pmmScheduler.ts:192,219,248`). Then update `shared/user-guide-content/content/compliance/post-market-monitoring.ts` (it currently tells users to reload and toggle again).
   2. **MCP proxy Mask forwards PII unmasked**: `AIGateway/src/routers/mcp_proxy.py:288-349`; and PII rule with no entities treated as mask even when action is Block (`AIGateway/src/services/guardrail_service.py:155-157`). Update `ai-gateway/mcp-guardrails.ts`.
   3. **Missing permission checks**: automations write routes (`Servers/routes/automation.route.ts:25-38`), org logo (`Servers/routes/aiTrustCentre.route.ts:64,82`), MRM ingestion tokens (`Servers/routes/mrm.route.ts:70-73`), CE marking PUT (`Servers/routes/ceMarking.route.ts:11-26`), legacy policy review approve/reject (no `authorize`), `GET /api/tokens`, gateway `discover-oauth` lacks `require_admin`. Update the articles that now say "any signed-in user" (developers/automations-api, integrations/automations, settings/organization-settings, compliance/ce-marking).
   Full list with file refs: memory file `code-bugs-from-guide-audit-2026-11-28.md`; per-article evidence: `~/verifywise-private/audit-2026-11/<collection>/<article>.md` (private, never commit: describes unfixed gaps).
2. After #5577 merges: mirror changed guide files to `~/website/verifywise/content/user-guide/` (never blind-copy: website keeps `../../contentTypes` imports and `regulations-tracker`), commit on website `main`, push to `github`, deploy with `vercel --prod` from a clean `git worktree add --detach` of the website (copy `.vercel/project.json`). User explicitly authorized committing and deploying the website on 2026-11-28.
3. After #5574 merges: hide `ai-governance/governance-os` (routes commented out) like `ai-gateway/prompts`, and repoint/remove the GovernanceOS pages' help links so `contentIntegrity.test.ts` stays green.
4. After #5566 merges: commit + deploy the held-back website `generating-reports.ts`.
5. Docs platform overhaul: PARKED; raise again (see Decisions).

## Decisions already made — do not relitigate
- Docs overhaul architecture leaning option C (docs app in monorepo, shared renderer, served at `verifywise.ai/user-guide` via website rewrite, deploy from `master`) — user PARKED the decision after asking for cons; must be raised again later. Already decided within it: keep the URL; docs hotfix PRs may go straight to `master` then merge back; content rewrite = one PR per collection, user reviews each; diagram style = vertical stacked cards at every width, plain full sentences; custom SVG icons per sidebar item for DOCS ONLY.
- Screenshots: capture from local Meridian org 2; every visible name a realistic fictional person; never the user's name.
- SSO endpoint stays at `POST /api/users/login-microsoft` (security fix on legacy surface); old-bundle tabs get a 400 until reload — accepted.
- Legacy-format risk-analysis drafts are dropped once after upgrade — accepted (can't attribute an author).
- `reporting/generating-reports` belongs to #5566; don't edit it elsewhere.
- Audit reports and the bug list stay OUT of the public repo.

## Traps and hard-won facts
- Website deploys are CLI only (`vercel api /v13/deployments/<url>` showed `source: cli`, no git sha). `vercel --prod` uploads uncommitted files, so always deploy from a clean detached worktree and include every mirrored file the current prod has, or you roll pages back.
- The auto-mode classifier blocked `gh pr create` once and `vercel --prod` of uncommitted website code once; both went through after explicit user approval.
- zsh doesn't word-split `$VAR` file lists: `git add -- $FILES` staged nothing. Use `tr '\n' '\0' | xargs -0`.
- `semgrep ... | tail` reports tail's exit code; capture semgrep's exit directly.
- I removed `~/verifywise-cache-scope` while `lsof` still showed a Claude process cwd'd there (it had already exited). Check lsof output BEFORE chaining `git worktree remove`.
- Subagent hit a network error mid-gate; its edits were intact but uncommitted — resumed it via SendMessage.
- The April 2026 audit is NOT a reliable baseline: it marked iso-42001 and post-market-monitoring clean and introduced wrong NIST subcategory counts.
- "SSO branch lacks state/nonce, fix before merge" memory was stale: #3905 merged in May, the gap was live in develop.
- One auditor's report write was refused by a harness guard (filename `reports.md`); content was recovered from its message.
- PR #5577 vs #5574 conflict: hiding governance-os in #5577 would break #5574's link test after both merge — reverted the hide in #5577.

## Open items
- Product bugs above (not blocking the PRs; HIGH: PMM, MCP mask, permission gaps).
- Out-of-date screenshots (ISO 42001 control drawer shows an EU AI Act modal, policy editor, policy list, dashboard, API key form, org settings) — not blocking.
- `reporting/dashboard-analytics` should eventually merge into `getting-started/dashboard` (2 articles link to it) — not blocking.
- #5576 not tested against a real Entra tenant — verify on a test tenant after merge.
- Root `CLAUDE.md` and `Servers/structures/index.ts` say 24 bundled frameworks; there are 25 (NAII) — not blocking.

## In flight at handover time
- Started right after this handover (user said yes): PMM fix implementer, branch `fix/pmm-activation`, worktree `~/verifywise-pmm`. It STOPS if the session ends. Resume from its brief at `~/verifywise-private/pmm-fix-brief.md` plus the worktree's uncommitted diff / commits.

## Update (later on 2026-11-28)
- PR #5579 `fix/pmm-activation` OPEN (4 commits, head e97829759a; code-reviewed; Semgrep exit 0; Servers jest PMM 19 suites 314/314, scratch-DB integration 7 suites 346/346, Clients gates exit 0). Merge #5577 first, then rebase #5579 (both edit the PMM guide article). Worktree removed.
- Report PDF SSRF (main generator) moved ahead of the MCP mask fix: implementer running on `fix/report-pdf-external-requests` (worktree `~/verifywise-report-pdf`); STOPS if the session ends; brief at `~/verifywise-private/report-pdf-fix-brief.md`. Do NOT describe this unfixed issue in public PR text or commits until fixed (the classifier blocked one PR body for this).
- Then: MCP proxy Mask fix, then permission checks.
- PR #5580 `fix/report-pdf-external-requests` OPEN (head ff5e6efa12; code-reviewed; Semgrep exit 0; reporting 62 suites/1100, policies 3/126, utils 6/110, intake 17/477). Worktree removed. The report-generator gap is now closed in a PR.
- Next: MCP proxy Mask fix (AIGateway, Python), then permission checks.
- MCP mask fix implementer RUNNING on `fix/mcp-proxy-guardrail-mask` (worktree `~/verifywise-mcp-mask`); STOPS if the session ends; brief `~/verifywise-private/mcp-mask-fix-brief.md`.

## Update (evening 2026-11-28)
- MERGED by user: #5575 (caches), #5576 (SSO), #5577 (guide accuracy).
- #5579 had conflicts twice (guide article vs #5577; Servers/locales vs #5576): resolved by merging develop (no force push): `3a4815962b`, `5e68fe048f`; MERGEABLE; Servers build 0 TS errors, i18n:check-en OK, i18n:audit:strict exit 0.
- #5574 conflict (endpoints/playground Prompts links vs #5577) resolved in merge `817052c4a2` taking #5577's replacement links; merged state: Clients vitest 52 files / 624 tests (incl. contentIntegrity), typecheck exit 0; MERGEABLE.
- #5580 MERGEABLE.
- Website: #5577 mirrored (109 articles + 2 config edits; each file keeps the website's import line; ai-detection/settings was stale and is now current) → commit `a1c45547` on main, pushed, deployed READY from a clean worktree. Still held back: generating-reports.ts (#5566), scripts/validate-blog.js (not mine).
- MCP mask fix: `ad123a0430` on `fix/mcp-proxy-guardrail-mask` (worktree `~/verifywise-mcp-mask`), 1104 AIGateway tests pass; implementer now doing: fail-closed masking (security scan finding), top-level scalars in re-scan, masked copy for approval storage, merge develop + resolve mcp-guardrails.ts hunk by hunk. Then: code review, Semgrep, PR (neutral wording), mirror its guide sentence to the website after merge.
- After #5574 merges: hide governance-os article + repoint its help links.
- Then: permission checks PR.
- Trap: `git checkout -m <file>` re-creates conflict markers labelled `ours`/`theirs`, not `HEAD`/`origin/develop`. `git checkout --ours <file>` takes the WHOLE side and drops the other side's non-conflicting changes — never use it to resolve a doc file.
