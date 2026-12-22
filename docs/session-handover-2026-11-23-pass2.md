# Handover: vendor research pass 2 + LLM key check, 2026-11-23 (evening)

## Status
Safe to stop: no subagents running; both PRs pushed and CI green (#5517 pass=25, #5519 pass=25). Next action: build "option 3": warn in Research settings when the chosen research key only has GDELT and GDELT has been failing. The user said "go with your recommendation" (details under What is next).

## Verified state (checked at hand-off)
| Item | State |
|---|---|
| `~/verifywise-vendor-ux` on `fix/vendor-research-ux` | HEAD `b551476eb2`, 0 unpushed, clean (except gitignored `.env` copies), 10 commits behind develop |
| `~/verifywise-llm-key-verify` on `fix/llm-key-verify` | HEAD `cc41c982cc`, 0 unpushed, clean, 7 behind develop |
| PR #5517 (LLM key check) | OPEN; CI pass=25 skipping=2; mergeable showed UNKNOWN at the check |
| PR #5519 (vendor pass 2) | OPEN, MERGEABLE. CI history: run 1 failed CodeQL (fixed `d0b60d7c42`); run 2 failed 1/317 integration test (`vrdb.lookup.test.ts:252` still expected `eu_dg_comp` in coverage; fixed `b551476eb2`; local vrdb integration 5 suites / 36 tests pass). Run 3 on `b551476eb2`: **pass=25 skipping=2 (green).** |
| Static gates, both branches (run at handover) | Clients typecheck 0, format 0, i18n:audit:strict de/fr/es 0 gaps; Servers `tsc --noEmit` 0, format 0 |
| Semgrep 1.178.0 vs origin/develop | exit 0, 0 findings on both branches (vendor-ux checked at `12d8cd6a31`; the later commit is test-only) |
| Tests (by subagents, targeted, `--maxWorkers=2`) | vendor-ux: Servers `services/vendorResearch` 155/155 suites; Clients Vendors + NewVendor + utils 71 files / 2002 tests; NewVendor 36/36 after the last fix. llm-key: Servers llmKey* 9 suites / 128 tests, plus 40/40 llmKeyVerification after the ReDoS fix; Clients SettingsPage + AdvisorChat + repository 27 files / 350 tests. **Integration tests not run locally** (CI runs them). |
| Dev servers | backend :3000 and Vite :5173 run FROM `~/verifywise-vendor-ux`, as background tasks of this session. **They stop when this session ends.** Restart: `cd ~/verifywise-vendor-ux/Servers && npm run watch`, `cd ~/verifywise-vendor-ux/Clients && npx vite --host` |
| Dev DB | migrations applied up to `20261123180000-vendor-research-auto-on-create` (org toggle column). Org 1 (Acme Dev) now has LLM keys id 2 (Custom, Vercel AI Gateway, `anthropic/claude-haiku-5.5`, key from `~/mp/.env.local` `AI_GATEWAY_API_KEY`) and id 3 (Anthropic `sk-ant-usr-…`, the user's key, NOT workspace-scoped, so it fails without a workspace ID). Research settings for org 1: research key = id 2. Vendor 31 "Scale AI" was added; research runs 1 and 2 exist. |
| Peer session | ListAgents showed `verifywise-vendor-ux-cd` (started at handover, busy). It may be working in `~/verifywise-vendor-ux`; check before editing there. |

## What is done
- `bd3689b68d` per-org "Research new vendors automatically" switch (migration, API, modal, guide)
- `e80b9135e5` "Add an LLM key" link on Research findings, collapsible Identifiers, Blast radius labels and empty state
- `dcb1717aff` root cause: the loop prompt example had `kind` before `query`, so a schema-ordered decoder (gateway) dropped the query and every search was refused. Also the honest "news search was not available" wording. Prompt `vr-20`.
- `fcc8ecc81c` coverage skips lists not in the shipped manifest (no more eu_dg_comp warning); FedRAMP/C2PA as certification evidence; condensed "What it checked"
- `12d8cd6a31` code review fixes; ALL data source credits visible again (user decision)
- `d0b60d7c42` CodeQL test-helper fix
- `b551476eb2` integration test expectation: eu_dg_comp no longer in coverage
- PR #5519 opened (vendor pass 2)
- `c15b8871cf`, `9580330134`, `cc41c982cc` on fix/llm-key-verify: check keys with the provider on save (v1 routes), Anthropic Workspace ID field, password input, Advisor inline error, security fix (key required when provider/URL changes), ReDoS fix. PR #5517 opened.
- Guide files mirrored to `~/website/verifywise/content/user-guide/` (uncommitted, per rule): `content/settings/user-management.ts`, `userGuideConfig.ts` (2-line edit), `content/risk-management/vendor-risks.ts`

## What is next
1. Both PRs are green; the user merges them (never merge yourself).
2. **Option 3 (approved):** in `Clients/src/presentation/pages/Vendors/VendorResearchFindings/ResearchSettingsModal.tsx`, when the chosen research key is not an Anthropic key pointing at api.anthropic.com (same rule as `Servers/services/vendorResearch/searchEngineOf.ts`), warn in one line: news comes only from GDELT, which can refuse servers. Point to an Anthropic key (later: a search key). Strengthen the warning when the org's recent runs had all searches fail: the run's `searchUnavailable` / note `newsUnavailable` is in `summary.ts` and `researchAgent.ts`, so expose a boolean via `GET /v1/vendor-research/config` if needed. New branch off develop or on #5519 (ask the user if #5519 is still open). de/fr/es strings, `/code-review`, Semgrep.
3. **Option 2 (approved, next):** draft a terms and licence comparison for Brave Search API, Tavily and Exa: storing and showing results with quotes and credits, attribution rules, price and free tier. Write it as a doc for the user to decide; verify every claim from the live terms pages. Then build an org-level "Search provider" setting plus one engine implementing `SearchEngine` (`Servers/services/webResearch/webSearch.ts:50`). Priority: provider's own search > org search key > GDELT.
4. Option 1 (later): an OpenAI web search engine, ONLY after a person reads OpenAI's Service Terms in a browser (see the comment in `searchEngineOf.ts:14`).
5. After #5517 merges: the user can enter the workspace ID for their `sk-ant-usr` key in the new field, then re-run research on Scale AI with Claude's web search to judge real finding quality (never done yet).

## Decisions already made — do not relitigate
- AddNewRiskForm tab order: "Linked risks" before "Activity" everywhere, including project risks (user).
- Auto-research on vendor create: a per-org toggle, default ON; `VENDOR_RESEARCH_AUTO_RUN` stays a deployment kill switch (user).
- Data source credits: ALL stay visible, no fold behind a link (user; reverted in `12d8cd6a31`). Only the list NAMES fold behind "Show all lists".
- Fix for non-Anthropic keys getting no news: option 3 now, then option 2, option 1 after the terms read (user: "go with your recommendation").
- Key check runs only on `/api/v1/llm-keys` writes; legacy `/api/llm-keys` is a frozen contract and saves unchecked.
- Custom localhost endpoints (Ollama) cannot be checked (safeFetch blocks loopback) and need "Save anyway". Accepted.
- Old research runs keep their stored eu_dg_comp "not checked" row until re-researched (no read-time filter).
- PRs: the project CLAUDE.md requires explicit permission. The user gave it for #5517 and #5519; ask again for any new PR.

## Traps and hard-won facts
- **GDELT answers this machine with HTTP 429 even to a single request** (`curl "https://api.gdeltproject.org/api/v2/doc/doc?query=..."` → 429 after 12 s). Every non-Anthropic research run here gets no news. That is not a code bug.
- **Schema-ordered decoding:** an OpenAI-compatible gateway in front of Claude enforces the JSON-schema property order, so prompt examples must list fields in schema order (a test now pins this). Minimal probes without the example looked fine and hid the bug.
- **Browser snapshots capture secrets:** a Playwright snapshot stored the user's pasted key in plain text in `~/verifywise/.playwright-mcp/` (untracked; deleted). Don't type real keys through Playwright; add them with a script that reads env/files without printing (scratch `addGatewayKey.mjs`).
- The user's key (`sk-ant-usr-…`) was pasted into chat: it needs `anthropic-workspace-id`. **Remind the user to rotate it.**
- Pressing Escape on the New vendor modal (e.g. to close a dropdown) closes the whole modal and drops the input without a prompt. This is a pre-existing StandardModal behaviour, not fixed.
- `npm run watch` runs `migrate-db` on the dev DB at start.
- `/code-review <branch>` can hard-reset that worktree; don't edit there while it runs.
- Semgrep: use the venv at `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/2c591836-c292-43a2-97d0-0beef8e0e44a/scratchpad/semgrep-venv/bin` first on PATH and confirm `semgrep --version` = 1.178.0. Capture the real exit code (`; echo $?` right after semgrep, not after a pipe).
- CodeQL (CI only) caught 2 things local gates didn't: polynomial ReDoS `/\/+$/` on user input, and a partial regex escape in a test. Avoid building regexes from strings.
- The security review plugin's commit hook failed once with HTTP 401 (log: `~/.claude/security/log.txt`).

## Open items
- #5519 CI result after `d0b60d7c42`: unverified (blocking merge, not blocking work).
- Both branches are behind develop (10 / 7 commits); GitHub reports #5519 MERGEABLE. Not blocking.
- Pre-existing, outside scope, reported to the user, not fixed: heat map title case ("Very High", "Risk Levels") in the shared `RiskHeatMap`; the Risks tab shifts the tab bar about 90px; Insights caption text is 11px; the Escape-closes-modal data loss.
- `RunSummary.tsx:249` "How it was researched" still uses `fontSize: 12` (nit).
- The legacy PATCH `/api/llm-keys` still keeps stored headers on a URL change (pre-existing gap; v1 fixed).
- Cleanup when the user agrees: worktrees `~/verifywise-vendor-agents` (PR #5392 merged), later `~/verifywise-vendor-ux` and `~/verifywise-llm-key-verify` after merge; scratch DB `verifywise_it_vendor_agents`. Check for running processes first.
