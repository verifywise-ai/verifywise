# Handover: phase 3 Home queue, all tasks + reviews done, PR not opened (2026-11-14, session 2)

## Status
Safe to stop. No agents are running. Next action: add the sidebar row-height commit (32px → 30px, new look only) to `feature/phase3-home`, check it in a browser, then open the phase 3 PR.

## Verified state
| Item | Value |
|---|---|
| Branch / worktree | `feature/phase3-home` in `~/verifywise-phase3-home` |
| HEAD | `48446b743` docs(home): exact wording for risks needing attention |
| Unpushed | 0 (pushed) |
| Tree | clean except untracked `docs/superpowers/plans/2026-11-14-home-queue.md` (never commit). Also ignored or excluded: `Servers/.env` (PORT=3003 copy of the main .env, gitignored) and `Clients/vite.config.preview.ts` (excluded in `.git/info/exclude`) |
| develop merged in | yes, `581e3d082` (merge commit `6c9e9760c`) |
| Gates at `c0f02b10c` (implementer-run, last code commit) | Clients: typecheck clean, i18n:audit:strict 0 gaps, format-check clean, vitest 1003 files / 10958 pass / 5 skip. Servers: build ok, format-check clean, jest unit 629 suites / 9988 pass / 5 skip. Integration `home-queue` (scratch DB `verifywise_it_phase3home`): 2 suites / 17 pass. Semgrep 1.178.0 + CI rules + `--baseline-commit origin/develop`: 0 findings. `48446b743` changes only guide text after that. |
| Reviews | Tasks 1–7 each passed a task review; final whole-branch review (Opus) "ready after fixes", fix wave re-reviewed clean; `/code-review` medium run on `147f761f1`, 8 of 10 findings fixed in `c0f02b10c` (2 deliberately skipped, see ledger) |
| Processes | :3003 backend (`node dist/index.js` in this worktree, dev DB `verifywise`; dist is STALE, built before Task 7, so rebuild + restart before the next browser check) and :5177 Vite (`npx vite --config vite.config.preview.ts`). Both were started by this session and stop when it ends. Also running, not ours: :5175 / :5176 previews (phase 1/2 worktrees), Checkmate dev on :10001. User's main stack :3000 / :5173 is DOWN |
| DB | no writes to the dev DB by this work (browser check was read-only plus a login) |
| Website guide | `~/website/verifywise/content/user-guide/`: `getting-started/home.ts` (new), `userGuideConfig.ts`, `content/index.ts` (2-line patch) mirrored, uncommitted there by design |
| Agents | none running |

## What is done
- Ledger (source of truth): `~/verifywise-phase3-home/.superpowers/sdd/2026-11-14-home-queue/progress.md`.
- Task 3 fix `ec3842d7c` (risks table was `project_risks` → `risks`; real-DB integration test). Vendor rule `e16a20544` then `9e5ebe345` (Reviewed vendor drops out only after its review date; gateway count short-circuit).
- Task 4 `9259c5341` counts + two-org isolation test.
- Task 5 `6ce8d5e1b`, `11848f3a5` (`?request=` deep link), `3c4a9ae1d` fixes.
- Task 6 `5c58a3ade` Home page, Get started tab, `/start-here` redirect (new look), sidebar Home → `/home`. Browser check passed (screenshots `~/verifywise/.playwright-mcp/phase3-*.png`).
- Task 7 `f719c68c7` fixes, `4f555f816` docs (guide article, `docs/technical/domains/home-queue.md`, CLAUDE.md rows, swagger/endpoints), `e749b01c9` wording.
- Final review fix wave `7eef197ba`, `147f761f1`. `/code-review` fixes `c0f02b10c`. Guide wording `48446b743`.
- Vendor reminder PR DROPPED by the user: local branch `fix/vendor-review-reminder-status` `109be7835`, never pushed, worktree removed.
- Style guide for Checkmate written: `~/Desktop/verifywise-style-guide-for-checkmate.md`.

## What is next
1. **Row height (user request, goes INTO the phase 3 PR):** in `~/verifywise-phase3-home`, `Clients/src/presentation/components/Sidebar/SidebarShell.tsx` `SidebarItemRow` `height: "32px"` (~line 230) → 30px when `!isClassicUi()`; classic stays 32px. Applies to items and sub-items. Run the Sidebar/UnifiedSidebar vitest + typecheck + format-check; commit `style(sidebar): 30px rows in the new look`.
2. Browser check: `cd ~/verifywise-phase3-home/Servers && npm run build`, restart `node dist/index.js` (port 3003 from Servers/.env), Vite `cd ../Clients && npx vite --config vite.config.preview.ts --port 5177 --strictPort`; log in with the dev account; check the rows and `/home`.
3. Semgrep (venv bin first on PATH, `semgrep --version` = 1.178.0), push, then **open the phase 3 PR** to develop (user standing order: open it yourself once reviewed + gates + Semgrep; no test plan section; unassigned; never merge). The PR body should list the rulings (`grep Ruling progress.md`, 21 lines).
4. **AI Trust Index sidebar entry (separate PR):** worktree `~/verifywise-ati-nav`, branch `fix/sidebar-trust-index-entry` off develop `581e3d082`, no node_modules yet (`npm ci` in Clients; never symlink). In `Clients/src/presentation/components/UnifiedSidebar/navConfig.ts` move Browse / Tracked / Trust Index settings out of Inventory's "AI Trust Index" section into a new Record item directly below Inventory: `{ id: "ai-trust-index", label: "AI Trust Index", icon: "ai-trust-index", children: [...] }` (keep the paths, matchPrefixes, countKey, and the `aiTrustIndex.admin` gate). Update navConfig tests and the nav inventory fixture. Fix the guide lines `shared/user-guide-content/content/ai-trust-index/dashboard.ts:98` and `getting-started/dashboard.ts:316`, then mirror them. Gates, `/code-review`, Semgrep, PR. It will conflict lightly with phase 3's navConfig change (Home path); whichever merges second resolves it.
5. After the PR: delete the plan workspace per the SDD skill only once its rulings are in the PR body.

## Decisions already made — do not relitigate
- User delegated phase 3 product calls; rulings are in the ledger (`grep Ruling`). Phase 3 = Home action queue.
- **Vendor rule (user):** the vendor reminder PR was dropped. Home hides a vendor only when it is `Reviewed` AND its review date has passed (`(review_status IS DISTINCT FROM 'Reviewed' OR review_date >= today)`). Reason: the existing reminder fires only on the exact day, and marking Reviewed plus setting next year's date in one save is the normal flow.
- **Row height 30px goes into the phase 3 PR** (user); the **ATI entry is its own PR** (user said only the row height goes into phase 3).
- AI on the record excludes `rejected` agents (reversed an earlier ruling after `/code-review`). The label "Untreated risks" became "Risks needing attention" (the count id `untreatedRisks` is unchanged).
- Prompts count is omitted when no gateway key is configured; null ("—") only when a configured gateway fails.
- Skipped on purpose: the approvals second DB round trip (perf), untranslated special-day greetings on Get started (pre-existing), DB pool size.
- PRs: open yourself after review + gates + Semgrep; never merge; user merges with a merge commit.

## Traps and hard-won facts
- **The Sequelize model `tableName: "project_risks"` is stale; the real table is `risks`.** Mocked SQL tests passed while the query threw on every request. Real-DB integration tests (`tests/integration/home-queue-sources.test.ts`, factory `tests/factories/home-queue.factory.ts`) are what caught it.
- **`/code-review` was confidently wrong about the earlier vendor design and right about the flaw:** my first vendor rule (reset status on a later date) broke the common flow. Always check `/code-review` premises (it was wrong before about a "25 cap").
- `node dist/index.js` does not start the BullMQ worker, so running a second backend against the dev DB is safe from reminder emails. `npm ci` in Servers while :3003 runs did not kill it.
- Playwright MCP can only save screenshots under `~/verifywise` (`.playwright-mcp/`, untracked).
- The first load of a lazy page on dev Vite shows blank for a few seconds (cold compile); that's not a bug.
- `shared/user-guide-content/**` is not prettier-gated (it uses single quotes); don't reformat.
- Website `content/index.ts` has website-only regulations-tracker lines: apply diffs, never copy the file.
- Semgrep: the venv at `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/adb296ff-f874-4b9b-8730-e9fd3479955b/scratchpad/semgrep-venv/bin` must be FIRST on PATH, or global 1.156 runs.
- Original agents from earlier sessions can't be resumed (no transcript); start fresh ones with the brief + report files.

## Open items
- Row-height commit + phase 3 PR — **blocking** (next).
- ATI sidebar entry PR — not blocking phase 3.
- Deferred minors in the ledger (`grep "minor (deferred)"`), triaged by the final review as fine to leave — not blocking.
- Phase 3 e2e specs (`e2e/start-here.spec.ts`, `onboarding.spec.ts`) were edited but not run locally; CI will run them — not blocking, but check CI first if E2E fails.
- "What's new" entry for the restyle at the next release (de/fr/es) — not blocking.
