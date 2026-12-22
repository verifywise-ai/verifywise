# Handover 2026-11-28 (night): security bug fixes after the guide audit

Supersedes `docs/session-handover-2026-11-28-guide-audit-security.md` (still useful for background).

## Status
Safe to /clear: no subagents or background tasks running. Next action: apply 3 decided fixes to the MCP mask branch (brief: `~/verifywise-private/mcp-mask-remaining-brief.md`), then gates, Semgrep, push, PR.

## Verified state (checked at handover)
| Item | Value |
|---|---|
| origin/develop | `35b55c7f85` (#5576 merged) |
| Main checkout `~/verifywise` | develop at `dd0a4029e0` (behind, not pulled); pre-existing ` M .claude/settings.json`, ` D .claude/scheduled_tasks.lock` (not mine) |
| MCP mask branch | `fix/mcp-proxy-guardrail-mask`, worktree `~/verifywise-mcp-mask`, HEAD `155af2b2cc`, 8 commits ahead, tree clean, NEVER pushed. Last full AIGateway CI pytest list: 1169 passed (at `ac669360ed`; the later commit is docs only). Clients typecheck/i18n:audit:strict/format-check exit 0 at `ac669360ed` |
| PR #5574 guide links/icons | OPEN, MERGEABLE, head `817052c4a2`, 17 pass / 2 skipping |
| PR #5579 PMM | OPEN, MERGEABLE, head `5e68fe048f`, 25 pass / 2 skipping |
| PR #5580 report PDFs | OPEN, MERGEABLE, head `ff5e6efa12`, 19 pass / 1 skipping |
| PR #5566 (older session) | OPEN, 17 pass / 2 skipping |
| Merged today | #5573, #5575, #5576, #5577 |
| Website `~/website/verifywise` | main `a1c45547` = github/main = production (deployed READY). Uncommitted, deliberately: `generating-reports.ts` (wait for #5566), `scripts/validate-blog.js` (not mine) |
| Ports | 5173 node, 8000/8100 Python running — NOT started by this session (another worktree `~/verifywise-license` appeared). 3000 another project |
| Dev DB | not touched this session |
| Subagents / background tasks | none |

## What is done
- #5574 broken guide links + icons + link test (merge of develop `817052c4a2` resolved Prompts-link conflicts).
- #5575 browser caches scoped (MERGED). #5576 SSO state/nonce/PKCE (MERGED). #5577 guide accuracy, 110 articles (MERGED; website mirrored + deployed `a1c45547`).
- #5579 PMM: activation, all lifecycle emails, flag path, locks, deletes 404, zero values, PDF logo data-URI only (two develop merges `3a4815962b`, `5e68fe048f`).
- #5580 report/policy PDFs load no external resources; cover logo always embedded (Settings upload, SVG ok, 5 MB).
- MCP mask branch (unpushed): proxy masks forwarded arguments, fail-closed checks, no blind approvals, masked audit/approval/result storage on proxy and hook, size limits, approval regex regression fixed.

## What is next
1. MCP mask: 3 fixes in `~/verifywise-private/mcp-mask-remaining-brief.md` (monitor keys never altered/blocked; object keys checked again → refuse in enforce; clean_cut window bug). Then AIGateway CI pytest list, Clients gates if guide touched, Semgrep (venv: `python3 -m venv` + `pip install semgrep==1.178.0`, bin FIRST on PATH, `--baseline-commit origin/develop`), push (user OK'd pushing the existing history as is), PR with neutral wording. Mirror its guide sentences to the website after merge.
2. After #5574 merges: hide `ai-governance/governance-os` (routes commented out) like `ai-gateway/prompts`, and repoint/remove GovernanceOS help links so `contentIntegrity.test.ts` stays green.
3. After #5566 merges: commit + deploy the held website `generating-reports.ts`.
4. Permission checks PR (automations write routes, org logo, MRM ingestion tokens, CE marking PUT, legacy policy review approve/reject, `GET /api/tokens`, gateway `discover-oauth`); update the guide articles that now say "any signed-in user".
5. Remaining product bugs: memory `code-bugs-from-guide-audit-2026-11-28.md` (copy at `~/verifywise-private/code-bugs-from-guide-audit-2026-11-28.md`).
6. Docs platform overhaul: PARKED, must be raised again (branch `docs/docs-platform-design`, no PR).

## Decisions already made — do not relitigate
- Monitor-only keys are never altered or blocked (develop design); their audit copy is still stored masked.
- Enforce keys fail closed: unmaskable match, key match, number match, unchecked rule, or over `MCP_MASK_MAX_CHARS` (200k) / `MCP_MASK_MAX_LEAVES` (1000) → refuse (-32003, blocked, reason).
- No cross-value JSON leftover check (it refused legitimate calls).
- PII "rule action wins for unlisted entities" applies to MCP rules only; LLM gateway unchanged.
- No blind approvals: if arguments can't be masked for review, no approval request is created.
- The 50k input-scan cap for BLOCK rules is a separate product decision (scanning everything would refuse >200k calls for orgs with block rules); keep it out of public text until decided.
- Website: I may commit and deploy it (user, 2026-11-28); deploy with `vercel --prod` from a clean detached worktree of the commit.
- Merge order: done for #5577/#5579. PR text must never describe an unfixed security gap.

## Traps and hard-won facts
- The auto-mode classifier blocked: a PR body naming an unfixed SSRF (correct), and a history squash ("undermining oversight") — ask the user before rewriting history.
- `git checkout --ours <file>` takes the WHOLE side and drops the other side's clean hunks; resolve hunk by hunk. `git checkout -m` re-creates markers labelled `ours`/`theirs`.
- Backend CI (`backend-checks.yml`) has no Chromium: Chromium tests must skip visibly, never fail on CI.
- Website mirror: keep each file's website import line (`../../contentTypes`); website has a `regulations-tracker` section; check website copies against the pre-change develop version before overwriting.
- Security scan reruns on every commit; each MCP round produced new findings — the window-chunking design was the main source and was removed.
- Review agents and the security scan disagreed on usability vs fail-closed; the user chose fail-closed for enforce keys, monitor never altered.

## Open items
- MCP mask 3 fixes (blocking that PR).
- Unverified: #5576 against a real Entra tenant; PMM emails end to end in a running stack; report covers with real uploaded logos.
- Out-of-date screenshots (ISO 42001 control drawer, policy editor/list, dashboard, API key form, org settings) — not blocking.
- Root `CLAUDE.md` and `Servers/structures/index.ts` say 24 bundled frameworks; there are 25 — not blocking.
