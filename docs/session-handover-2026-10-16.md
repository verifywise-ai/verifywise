# Handover — 2026-10-16

Covers four workstreams from one session: LL 144 bias module (paused), evidence-AI access fix (paused), the AI Gateway / Agent Control slide deck (done, live), and the PR #4992 review (done, findings not posted).

## Status

Safe to stop. Next action: in `/Users/gorkemcetin/verifywise` (branch `feat/ll144-self-service-module`), make the uncommitted WIP pass `npx jest file.ctrl`, finish round-2 fixes #5 and #6, then review and push. Ledger: tail of `.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/progress.md`.

## Verified state (checked 2026-10-16, end of session)

| Item | Value |
|---|---|
| LL144 repo | `/Users/gorkemcetin/verifywise`, branch `feat/ll144-self-service-module`, HEAD `b39546f17`, **10 commits unpushed** (`491a1dd8f..b39546f17`) |
| LL144 tree | **Not clean**: 10 modified files (WIP, see Open items 1) + `.claude/settings.json` (never commit) |
| LL144 gates on WIP | Servers `tsc --noEmit`: 0 errors. `npx jest biasAudit fileUpload file.ctrl fileManager virtualFolder evidenceAi`: 31 suites, **661/662, 1 FAIL**: `file.ctrl › attachFileToEntity › should return 500 on error`. Integration tests NOT run on the WIP. Last green on committed `b39546f17`: not re-verified this session after round 2 |
| Evidence-AI worktree | `/Users/gorkemcetin/verifywise-evidence-ai`, branch `fix/evidence-ai-file-access`, HEAD `cc29fdd70` (pushed, 0 unpushed). **Not clean**: 14 modified + 2 untracked test files (stopped review-fix agent's WIP). `node_modules` in Servers/Clients are symlinks to the main checkout; `.env`/`.env.test` copied in |
| Evidence-AI gates on WIP | Servers tsc: 0 errors. `npx jest evidenceAi fileUpload fileAccess file.ctrl advisor`: 35 suites, **419/420, 1 FAIL**: `analyzeFile visibility and private analyses › lets the author re-run their own private analysis`. Clients typecheck: 0 errors. Integration NOT run on the WIP |
| Website repo | `/Users/gorkemcetin/website/verifywise`, `main` at `b66fd282`, up to date with `github/main`. 11 uncommitted user-guide edits under `content/user-guide/` (not ours; deliberately not deployed) |
| Live deck | https://verifywise.ai/ai-gateway-agent-control serves `b66fd282`; verified in browser: slide fills 1512px window, motion plays to rest, button on one line |
| Running processes | Listening: 3000 backend (`npm run watch`), 5173 frontend, 8000 EvalServer, 8100 AI Gateway, 6379 Redis (`brew services`, persists), 3015 deck `hyperframes present`. All but Redis were started from this session and may die with it |
| Test DB | Not checked. Known: missing column `type_of_high_risk_role` → 2 unrelated tenant-isolation failures |

## What is done

- PR #4992 (Advisor NIST org progress) reviewed with `/code-review`: 10 findings, top one = demo-data org project `is_demo` excluded → NIST "not configured". Reported to user, **not posted** to the PR.
- LL144 security fixes: `129ae95a9` (bare `id` in PROJECT_MEMBER_SQL made member check always true; `/questions` member-gated), `dca87f707` (run-id paths answer like a missing run), `08c519d41` (stance PDFs off generic file routes) — pushed.
- LL144 review round 1 (`/code-review` plan 2) fixes #1–#9: `491a1dd8f`..`a4051902e` — **unpushed**.
- LL144 review round 2 fixes #1, #2, #7: `5aa82ab84`, `3fc6583b8`, `b39546f17` — **unpushed**.
- Evidence-AI file access: `cc29fdd70` on `fix/evidence-ai-file-access` (requireFileAccess on 4 routes, file.contribute on analyze/apply, client hides analyze) — pushed, no PR.
- Slide deck built: `~/Desktop/verifywise-ai-gateway-deck/` (index.html, BRIEF.md, README.md, package.json). Speaker notes: `~/Desktop/verifywise-ai-gateway-speaker-notes.txt`.
- Website deck fixes deployed: `7c9c67ac` (nav.js stops at rest frames; nav.css pins #root 1920×1080), `448f7ad2` (committed missing `components/platform/llm-evals-grid.tsx`, main could not build), `b66fd282` (button no-wrap, 340px).
- Local VerifyWise started via `/run-verifywise`; Redis started with `brew services start redis`.

## What is next

1. LL144 (`/Users/gorkemcetin/verifywise`):
   - Read the WIP diff (`git diff`). It implements round-2 fix #3 (one "visible files" SQL predicate excluding the stance source, applied to file-manager lists, by-projid, virtual folders uncategorized/list/assign, evidence-AI analyze lookup) and #4 (`refuseStanceFile` on DELETE `/file-manager/:id` → 404). Verify it does that.
   - Fix `file.ctrl › attachFileToEntity › should return 500 on error` (`cd Servers && npx jest file.ctrl`).
   - Do round-2 #5: close `getSharedBrowser` in `Servers/index.ts` shutdown; fix close-during-launch leak in `Servers/utils/pdfBrowser.utils.ts`; update `docs/technical/infrastructure/pdf-generation.md`.
   - Do round-2 #6: move `pmmPdfGenerator.ts` and `policyExporter.ts` onto `getSharedBrowser`/`closeSharedBrowser`.
   - Gates: `cd Servers && npm run test`, `npm run test:integration -- --testPathPatterns="bias-audit"`, `npx tsc --noEmit && npm run build && npm run check:api-drift`, Semgrep (see Traps). Then `/code-review` on `dca87f707..HEAD`, push.
   - Then Task 12b (out-of-scope "Scope determination" stance from attested profile; ruling "carry 8" in the ledger), Tasks 13, 13b, 14, plan 3.
2. Evidence-AI (`/Users/gorkemcetin/verifywise-evidence-ai`): finish the stopped agent's WIP (fixes 1–6 listed in Decisions), fix the failing `analyzeFile … re-run their own private analysis` test, run integration `--testPathPatterns="evidence-ai.isolation"` (only when no other agent uses the test DB), `/code-review`, push. No PR without explicit ask.
3. Ask user: post the PR #4992 findings as review comments? (not yet asked).

## Decisions already made — do not relitigate

- Bias-audit visibility: every project endpoint = org Admin + project owner + members, others 404; no SuperAdmin in-org bypass (user, 2026-10-15).
- `/questions?projectId=` is member-gated: it reveals saved answers (evidence; supersedes the earlier "org-wide" note).
- Stance PDFs reachable only through `GET /api/bias-audit/stances/:id/download`; excluded from generic file routes and lists; `generated_by` keeps download after removal from the project (user, 2026-10-16).
- Readiness line keeps "not a finding of compliance"; the "not a finding about the tool" disclaimer stays dropped (user).
- Round-2 review rulings: fix #1–#7, #9, #10; decline #8 (extra PK SELECT in guard). Round-1 #4 (out-of-scope stance) → Task 12b; #5 (generated_by) declined by user decision.
- Evidence-AI: `/quality-scores` must be filtered per user (else it bypasses the fix). `/gaps` org-wide vs per-user: **user's call, still open**.
- Evidence-AI deferred (separate work): `auth.middleware` defaults role to "SuperAdmin" when token lacks roleName; applySuggestions doesn't validate control ids.
- Deck: HyperFrames slideshow (no "Claude Motion" skill exists), interactive only, **no video export** (user). Buyer audience, "front door" story, VerifyWise branding. All copy humanized (no dashes, ≤1 "and" per sentence, no serial comma).
- Slide 10 checkpoint is a VerifyWise box with the mark inside and "VerifyWise" above (user).
- Website deploys: from a clean worktree of `main` so the 11 uncommitted user-guide edits stay unpublished (user chose this). Website `CLAUDE.md` (commit to main, `vercel --prod`, Vercel not linked to GitHub) outranks the global "never vercel --prod".

## Traps and hard-won facts

- `hyperframes present` navigation is pure seek (`playTo(e){this.player.seek(e)}`), so timeline motion never plays. The deck uses a "smooth seek": an empty registered `driver` timeline at `window.__timelines.root`, a separate unregistered `vis` timeline, and a ticker that tweens `vis.time()` to the driver's time.
- Multiple top-level compositions with per-scene timelines do NOT work in present mode (only the first is driven). Use one root composition plus explicit `startTime`/`endTime` per slide in the island.
- Present mode does not hide inactive slides; the deck's `show()` sets visibility itself. `window.__timelines` must be created by the composition (`window.__timelines = window.__timelines || {}`) since present serves the raw file.
- `hyperframes present` reads the slide island once at startup: restart after changing slides/notes/hotspots. Composition edits only need a reload.
- Headless Playwright screenshots can show stale frames until a `page.evaluate` runs; evaluate first, then screenshot. Playwright MCP can only save screenshots under `/Users/gorkemcetin/verifywise/.playwright-mcp/`.
- The audience-mode hotspot is invisible; the deck draws its own "How do apps connect?" button under the region.
- Website `nav.js` (web navigation) originally seeked to slide start + 1.25s (froze mid-entrance) and nav.css set body 100% after the deck CSS, shrinking #root then scaling it twice (cropped right side). Both fixed. If index.html is regenerated from the Desktop source: add `<base href="/ai-gateway-agent-control/" />`, strip `"notes"` from the island, link nav.css + nav.js.
- `npx vercel --prod` uploads the working folder, not git: it would publish uncommitted files. Deploy from a clean `git worktree add --detach <path> <sha>` + copied `.vercel/`. Website `main` failed a clean build once because a committed page imported an uncommitted component; scan for that before deploying.
- Website `npx tsc --noEmit` has 15 pre-existing errors (4 blog page templates, 1 uncommitted user-guide file, 10 `remotion/`), unrelated to deck work.
- Changing a CSS `animation-name` on some elements restarts their clock out of sync with the rest; switch all siblings together (deck slide 10 uses `stream2`).
- Integration tests share one test DB: never run two integration runs (two agents, or agent + worktree) at once. `--testPathPatterns="evidence-ai|evidence-hub"` matched the whole suite (783 tests).
- `riskLinks.recomputeEngine` and `riskLinks.vendorRelated` integration tests fail on develop code too (seen in the evidence-ai worktree); not caused by our changes.
- The first `userCanAccessProjectQuery` passed `PROJECT_MEMBER_SQL("id")`; a bare column binds to `p.id` inside the subquery → always true. Unit tests with mocks missed it; only an integration case with a member of another project caught it.
- Semgrep gate: scratchpad venv with `semgrep==1.178.0` was session-scoped; recreate per `feedback_semgrep_before_push.md`.
- The auto-mode classifier once blocked a read-only `ls/git log` on the website deck folder as "Production Deploy".
- Background security-review notifications give categories only; find the issue yourself.

## Open items

1. **Blocking LL144 push**: uncommitted WIP for round-2 #3/#4, one failing unit test, integration not run, #5/#6 not done, round-2 fixes not yet reviewed.
2. **Blocking evidence-AI PR**: uncommitted WIP for review fixes 1–6 (quality-scores filter, advisor analyze_document check, org-level NULL org_id regression in canUserAccessFile, client permission hook + bulk error toast, translated denials + logFailure, visibility validation / private analysis overwrite), one failing test, integration not run.
3. Not blocking: `/gaps` org-wide vs per-user — user decision pending.
4. Not blocking: PR #4992 findings not posted; ask user.
5. Not blocking: Desktop deck folder is the only full source (not in git); user asked whether to delete it; offered to move it into the website repo (unanswered).
6. Not blocking: services on 3000/5173/8000/8100/3015 were started from this session and may stop when it ends; Redis persists via brew services.
7. Not blocking: local test DB missing `type_of_high_risk_role` (2 tenant-isolation failures); re-migrate.
8. Not blocking (from earlier handover): attest/derived-basis member rule unit-tested only; stale "prior report" comment `Servers/structures/NYC-Local-Law-144/intake.questions.test.ts:139`; CORS exposedHeaders for stance download.
