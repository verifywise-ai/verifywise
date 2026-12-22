# Handover: GDELT warning, search terms, Brave search, 2026-11-23 (night)

## Status
Safe to stop. Next action: run `/code-review` on `feat/vendor-research-brave-search` (`~/verifywise-brave-search`), fix its findings, push, then ASK the user before opening the PR.

## Verified state (checked at hand-off)
| Item | State |
|---|---|
| `~/verifywise-brave-search` on `feat/vendor-research-brave-search` | HEAD `986f2eb330`, pushed (0 unpushed), clean except untracked plan `docs/superpowers/plans/2026-11-23-brave-search-engine.md` (keep it untracked or commit it, user's call). Stacked on #5522. NO PR yet. |
| `~/verifywise-news-warning` on `feat/vendor-research-news-warning` | HEAD `ee711c0e38`, 0 unpushed, clean. PR #5522 OPEN, base `fix/vendor-research-ux` (#5519). |
| `~/verifywise-llm-key-verify` on `fix/llm-key-verify` | HEAD `c7e14058df` (develop merged in, locale conflicts resolved by keeping both sides), 0 unpushed, clean. PR #5517 MERGEABLE, CI was re-running at last check. |
| `~/verifywise-vendor-ux` (#5519) | not touched this session. |
| Brave branch gates (run 2026-11-23) | Clients: typecheck exit 0; i18n:audit:strict DE/FR/ES 6843/6843, 0 gaps; format-check clean. Servers: `tsc --noEmit` clean; format-check clean. Semgrep 1.178.0 `--baseline-commit origin/develop` exit 0, no findings. Targeted tests by task agents: T3 187 suites / 19,882 tests; T4 361 files / 5,608 tests; SearchKey 13/13 after the last fix; trace+pipeline 316/316. **Full Servers unit suite: see the line added at the end of this file** (it was running at write time). |
| Integration tests (`tests/integration`) | NOT run locally for the Brave branch. CI runs them. No isolation test for `/search-key` yet (table already registered). |
| Migrations | Two new ones on the Brave branch, NOT run on the dev DB: `20261123192637-vendor-research-brave-key.js` (column `brave_api_key_encrypted`), `20261123195134-vendor-research-search-engine-brave.js` (CHECK adds 'brave'). |
| Dev servers | Not started from any of these worktrees this session. The vendor-ux servers from the previous handover died with that session. |
| Subagents | none running (ListAgents shows only peer sessions mp-a2, verifywise-7e, verifywise-10, whip-office-05, which are other work). |

## What is done
- #5517: develop merged, locale conflicts resolved, pushed (`c7e14058df`).
- Option 3 (GDELT warning): `344dd53116`, `ee711c0e38` (review fixes: judge "no news" from category_summary notes because `search_engine` is null when no search answered). PR #5522 opened (user approved).
- Search API terms comparison: `docs/research/2026-11-23-search-api-terms-comparison.md` (untracked). Note: its "8 searches per run" cost figures are WRONG (a run makes 20 to 30); fix if reused.
- Explainer deck: https://claude.ai/artifact/WbchArQtaudoBPkcPwHrb9 (private; sources in untracked `docs/research/search-deck/`). Its "Cost of one run (8 searches)" row is wrong too (should be 20 to 30 searches, about 10 to 15 cents on Brave).
- Brave search, branch `feat/vendor-research-brave-search`:
  - `a1a4db2ede` T1 key storage + `GET/PUT/DELETE /v1/vendor-research/search-key` + key check (`braveKeyCheck.ts`)
  - `05575933df` T2 engine `Servers/services/webResearch/braveSearch.ts` (LLM Context for web, News search for news)
  - `52a4d4fd3b` T3 wiring (Claude > Brave > GDELT) and keeping Brave text out of storage
  - `ab370ffbe2` trace: blank model thoughts on Brave runs
  - `c5c3fe0292` T4 frontend (Settings → API keys "Search API key", Research settings lines, run summary, withheld sources)
  - `180bb59c98` T5 docs (vendors.md, web-research.md, guide vendor-risks.ts + organization-settings.ts)
  - `986f2eb330` cost note: "about 20 to 30" searches a run
- Website mirror (uncommitted, per rule): `~/website/verifywise/content/user-guide/content/risk-management/vendor-risks.ts` (option 3 sentence + Brave paragraphs), `content/settings/organization-settings.ts` (new Search API key section).

## What is next
1. Confirm the full Servers unit run result (end of this file). If anything fails, fix on the Brave branch.
2. `/code-review medium feat/vendor-research-brave-search`. Do not edit the worktree while it runs. Fix, commit, re-run gates (commands below), push.
3. Ask the user: "Should I open the PR?" Base it on `feat/vendor-research-news-warning` (stacked like #5522 on #5519). Body: summary only, no test plan, no assignee, no AI mention.
4. Gates: `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check`; `cd Servers && npx tsc --noEmit -p . && npm run format-check && npm run test:unit -- "vendorResearch|webResearch|shadowAiIngestion.route" --maxWorkers=2`; Semgrep venv: `PATH=/private/tmp/claude-501/-Users-gorkemcetin-verifywise/4bfc7264-0e25-4cbc-9b99-69fc9deb835d/scratchpad/semgrep-venv/bin:$PATH semgrep scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop` (check `semgrep --version` = 1.178.0; scratchpad may be wiped; rebuild with `python3 -m venv … && pip install semgrep==1.178.0`).
5. To try it live: run the two migrations (`npm run watch` from the Brave worktree runs migrate-db on the dev DB), add a real Brave key in Settings → API keys, pick the Vercel gateway key (id 2) as research key, re-run research on vendor 31 Scale AI, and check that no Brave text is in `vendor_research_runs.evidence` / `vendor_risk_findings.sources`.

## Decisions already made — do not relitigate
- Search order: provider's own search (Claude) > org's Brave key > GDELT. GDELT stays as last fallback so orgs without a key lose nothing (my call, told the user).
- Brave chosen by the user over Tavily, on the standard plan, with this compliance design: Brave output (titles, snippets, LLM Context passages) is used during the run only and never stored. Stored: our own page reads (own title, excerpt, quote found on the page), LLM-written finding text, and for an unreadable page the link only with `quote_withheld: true` and the caption "Based on a search excerpt; the source page could not be read." User accepted the residual risk that a link first learned from Brave counts as "in part" a Search Result.
- The Brave key is also Claude's fallback when Claude's search is refused.
- The UI must say a non-Anthropic research key needs a Brave key for reliable news (done in Settings section, Research settings, guide).
- Model thoughts are blanked in the trace of Brave runs (they can copy search text).
- Live eval (`eval/live.ts`) never searches with Brave (it records answers to files).
- #5522 based on `fix/vendor-research-ux` so it shows only its own diff.
- Exa self-serve terms ban storing/displaying results; Brave standard terms allow transient storage only; Tavily allows storage. Verified against live pages 2026-11-23.
- PRs need explicit user permission each time (project CLAUDE.md). The user approved #5522; NOT yet the Brave PR.

## Traps and hard-won facts
- `vendor_research_runs.search_engine` is written only when a search was answered, so it is NULL on exactly the runs whose search failed. Never filter "failed news" runs by it.
- Single-quoted strings: an apostrophe broke the guide `.ts` file once and `swagger.yaml` once. In guide files use `\'`, in single-quoted YAML use `''`. `generate:swagger` fails with a ParseException when this happens and prints only `}` as the last line; check the exit code.
- `generate:endpoints` output (`docs/api-docs/src/config/endpoints.ts`) is not prettier-clean on develop either; not gated, leave it.
- Semgrep: the venv binary reports 1.156.0 unless the venv `bin` is FIRST on PATH (the wrapper resolves `semgrep-core` via PATH). Then it reports 1.178.0.
- The Artifact publish tool only reads from the working directories, not this session's scratchpad path shown in the system prompt; the deck files were therefore placed in `docs/research/search-deck/`.
- A route test (`routes/v1/__tests__/shadowAiIngestion.route.test.ts`) mocks the whole vendorResearch controller; every new handler must be added there or the suite dies with "argument handler must be a function".
- "About 8 searches a run" was my error (8 = model-asked search cap). Runs also make 8 to 11+ routine searches (`planSearches`, `gather: true` in job.ts): 20 to 30 total.
- Brave docs: an invalid key returns JSON `error.code = SUBSCRIPTION_TOKEN_INVALID` (status 422 per a community post; 401/403 also handled). `guardedFetch` cannot send custom headers and drops non-200 bodies, so Brave uses `safeFetch`.
- `llm_keys.key` is stored in PLAINTEXT (not encrypted). The Brave key is encrypted (`encryption.utils`). There is no `/api/v1/llm-keys` on develop; it comes with #5517.
- de/fr `Servers/locales` have 7 duplicate keys on develop already (Slack/share-link strings); not ours.

## Open items
- Code review of the Brave branch not yet run. BLOCKING the PR.
- Full Servers unit run result: see below. BLOCKING if it failed.
- No integration isolation test for `/v1/vendor-research/search-key`. Not blocking (table registered); worth adding.
- Brave price for LLM Context: per the docs agent it is the $5/1k Search plan with no token charge; not confirmed on the plan page itself. Not blocking.
- Never exercised against the real Brave API (no key here). Not blocking the PR; blocking "done" in the real sense. Step 5 above.
- Terms doc and deck say "8 searches" in cost rows: fix before sharing. Not blocking.
- Remind the user to rotate the `sk-ant-usr` key pasted in chat earlier.
- From the previous handover, still open: #5519 and #5517 await the user's merge; website mirrors uncommitted; `RunSummary.tsx:249` fontSize 12 nit; pre-existing heat map title case, Escape-closes-modal data loss.

## Full Servers unit run (Brave branch, HEAD 986f2eb330)
`NODE_OPTIONS=--max-old-space-size=6144 npm run test:unit -- --maxWorkers=2`: Test Suites 1 failed, 1016 passed, 1017 total; Tests 1 failed, 5 skipped, 34000 passed, 34006 total. The failure is `services/webResearch/__tests__/pdfText.test.ts` (took 20 s under load). Re-run alone: 121/121 passed. The branch makes no changes to `pdfText.ts` or its test (`git diff origin/develop` empty for both), so it is a load/timing flake, not a regression. Not blocking.
