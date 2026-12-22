# Session handover — 2026-08-10

## Status
Safe to stop. Two parallel workstreams parked cleanly: **PR #4443** (all code-fixable CI issues fixed & pushed; remainder is human/environmental) and the **Skill Upgrade Gauntlet** (parked mid `count-loc`). No uncommitted tracked work. Single next action depends on which you resume — see *What is next*.

## Verified state
| Item | Value |
|---|---|
| Branch | `hp-aug-7-migrate-plugins-custom-frameworks` (PR #4443's head) |
| HEAD | `ba9b7371a` |
| Unpushed | **0** (HEAD == origin) |
| Tracked tree changes | **none** (only pre-existing untracked screenshots/`.md` from prior sessions) |
| Backend `tsc --noEmit` | **0 errors** (excluding pre-existing `re2js` local-install gap — 2 errors that are NOT real; CI has re2js installed) |
| Frontend `tsc --noEmit` | **0 errors** |
| #4443 CI | **19 SUCCESS / 3 FAILURE** (22 total): `Lint and Build`, `Tenant Isolation Integration Tests`, `Coverage Gate` |
| #4443 state | OPEN · REVIEW_REQUIRED |
| #4389 state | **MERGED** 2026-08-07 (my earlier session work landed) |
| Running processes | none started by me this session that need to persist |
| DB / external state | not mutated by this session |
| `git stash@{0}` | **mine** — `CLAUDE.md` + `.claude/settings.local.json` edits stashed off `docs/claude-md-project-rules`. Non-PR, deliberately kept out. `stash@{1}`+ are old pre-existing stashes, not this session. |

**Could not verify locally:** the `Tenant Isolation`/`Coverage`/`Lint and Build` CI failures cannot be faithfully reproduced on this machine — local `node_modules` has an unrelated `re2js` install gap that masks the real error. Diagnosis below is from CI logs + git diffs, not a local repro.

## What is done (this session, all pushed to #4443 branch)
- `7299cd9a9` — register 46 custom-framework impl/`__risks` tables in `auditTenantIsolationCoverage.ts` deferred list (was CI-blocking schema-drift audit).
- `3ad1f5034` — save-refresh guard (`savedRowId != null`); **later partially reverted** (readiness-map deletion undone — see Traps).
- `35b20a1e5` — prettier-format 48 PR files, regenerate swagger+endpoints (API-docs drift), fix `react-router-dom`→`react-router` in `Framework/Generic/index.tsx`.
- `393b64155` — count `"Audited"` status as completed everywhere (backend switch + `domain/types/Status.ts` `isCompletedStatus()` helper + 4 dashboard cards + Generic progress calc).
- `ba9b7371a` — resync tree on failed status update; leave NIST progress `undefined` (not `0/0`) on fetch error.
- Merge conflict resolution (commit `c02c2930c`, earlier) for the 3 conflicted files.
- PR comments posted: 5228305488, 5228352904, 5228365467, 5229218740 (conflict/design/findings explanations).

Prior session (already merged as #4389): observability tenant-isolation, scheduler CAS, gated-workflow resume, proactive-notification FK, async-PBKDF2 token hashing.

## What is next
**If resuming #4443:** nothing more I can fix in code. The 3 CI failures break down as:
- `Lint and Build` + `Coverage Gate` → the **4 ISO-42001 dispatch tests** in `Clients/src/presentation/pages/ProjectView/ProjectFrameworks/__tests__/ProjectFrameworks.test.tsx`. **Design decision for author (HarshP4585)** — see Decisions.
- `Tenant Isolation Integration Tests` → **environmental** `sanitize-html`→`postcss`→`nanoid` ESM transform error. NOT the PR's code (proven identical to passing develop). Needs a maintainer re-trigger / infra look, not a patch.
Next action = wait for Harsh's design call + a maintainer on the tenant-isolation infra issue. Do NOT hack `transformIgnorePatterns`.

**If resuming the Gauntlet:** state at `~/.claude/skill-gauntlet/state/gauntlet.json`. `count-loc` is `yellow` — baseline A/B/C trials judged blind (Sonnet 5): **Opus 5 no-skill won 2/3 tasks; Opus 5 + original skill won 0** → strong "Green — retire" lean. Next step per spec: held-out confirmation (sealed set at `~/.claude/skill-gauntlet/work/count-loc/benchmark-heldout-SEALED.json`) + test whether a minimal knowledge-only skill can beat Opus-5-unaided; if not → finalize **Green — retire**. Then `humanizer` (next, `red`). Runner scripts: `~/.claude/skill-gauntlet/run_trials2.sh`, dashboard `~/.claude/skill-gauntlet/render_dashboard.py` (open `dashboard/index.html`). Resume phrase below.

## Decisions already made — do not relitigate
- **PR pushes to Harsh's branch are authorized** (this PR only; branch pushes, never `gh pr create`). All my pushes were fast-forward; rebased onto Harsh's commits when he pushed mid-flight. **Never force-pushed** and won't without explicit ask.
- **Conflict resolutions (evidence-based):** `Plugins/index.tsx`→`react-router` (dom no longer a dep); `ProjectFrameworks/index.tsx`→develop's EU-AI-Act+readiness version (PR's simpler one regressed); `settings.local.json`→union.
- **"Audited" counts as done** (one step past Implemented) — fixed consistently, not as a new breakdown bucket.
- **Do NOT fix the 4 ISO-42001 tests or the `projects.updated_at` removal** — both are Harsh's design calls, flagged in PR comments, not mechanical fixes.
- **Gauntlet models verified real & distinct** via `claude -p --model <id>`: opus-4-8, opus-5, sonnet-5 (judge — Opus 5 can't judge its own conditions), haiku-4-5. Log: `~/.claude/skill-gauntlet/model-verification.txt`.
- **Gauntlet selection reweighted** by real usage (7008 transcripts): dropped stop-slop/commit-message/content-pipeline/hallmark (0 recent uses); kept humanizer(44)/count-loc(12)/civicone-data-import(14)/verifywise-pdf(4). civicone(252) excluded = rules-doc; nanobanana/logo-creator excluded = external image API.
- Originals immutably backed up at `~/.claude/skill-gauntlet/originals/` (read-only, checksum manifest `originals.sha256`).

## Traps and hard-won facts
- **The multi-agent review's "dead ISO-42001 readiness mapping" finding was WRONG.** I acted on it (deleted the mapping in `3ad1f5034`), then develop's own tests proved ISO 42001 is *meant* to have a readiness tab → I reverted. Lesson: a verified review finding can still be incomplete; the tests were ground truth.
- **`react-router-dom` import in a NEW file passed `tsc` but broke Vitest.** `Framework/Generic/index.tsx` imported `useParams` from `react-router-dom` (no longer a dep). TS resolved the transitive types; the Vite/Vitest bundler could not → broke test-file loading. Always check bundler resolution, not just tsc, for import changes.
- **Diagnose CI failures via the per-step GitHub API, NOT `--log-failed` text.** A colleague correctly pushed back when I claimed failures from log-scraping. Authoritative: `gh api repos/.../actions/jobs/<id>` → `steps[].conclusion`. Job *names* ("Coverage", "Lint, Types & i18n") mislead — the actual failing step is often a nested "Dependency vulnerability audit" or "Run tests".
- **Tenant-isolation CI failure is NOT the PR's code — proven.** `sanitize-html→postcss→nanoid` ESM `SyntaxError`. Verified byte-identical to passing develop (`f23557ef`, the commit the PR merged): import chain, jest.config.js, babel, mocks, package.json, `package-lock.json` (1581 pkgs, 0 diff in ESM subtree), harness, setup. CI uses `npm ci` (no cache). PR's only app.ts change = 2-line `frameworkImpl` route import (nothing ESM). Re-ran → failed identically (not flaky). Conclusion: CI-runner infra, not code. Did NOT hack jest config.
- **`git checkout`/branch-switch reverts uncommitted work silently.** Mid-session the tree was on `docs/claude-md-project-rules` (not the PR branch) — `Status.ts` looked reverted. It wasn't lost; my fix was committed & pushed on the PR branch. Always `git branch --show-current` + check `git branch -r --contains <sha>` before panicking.
- **`tsc --noEmit` reports 2 `re2js` module-not-found errors locally** — pre-existing local-install gap (`re2js` is in package.json `^2.8.6`, just not installed in this tree; CI has it). Filter these out; they are NOT introduced by any change.
- **Never write temp `.ts` into `Servers/` tree** — `npm run watch` is tsc-watch and restarts the backend on any `Servers/*.ts` change (from project memory; still true).

## Open items
- **[BLOCKING #4443 merge] 4 ISO-42001 dispatch tests** — PR routes ISO 42001/27001/NIST to `<GenericFramework/>`, develop's tests require ISO 42001 to keep bespoke Requirements+readiness tabs. Author decision. Comment: 5228305488 / 5228365467.
- **[BLOCKING #4443 CI] Tenant Isolation `sanitize-html` ESM error** — environmental (see Traps). Maintainer re-trigger / infra. Comment: 5229218740.
- **[non-blocking, flagged for Harsh] `projects.updated_at` bump removed** in `frameworkImpl.ctrl.ts updateImpl` — contradicts its own `getImplContextQuery` docstring. Intentional-or-not = Harsh's call.
- **[non-blocking] #4443 needs human approval** (REVIEW_REQUIRED) regardless of CI.
- **[not started] Gauntlet skills** humanizer / civicone-data-import / verifywise-pdf still `red`. count-loc mid-flight (retire-leaning).
- **`git stash@{0}`** is mine (CLAUDE.md + settings.local.json) — drop or apply as you see fit; not part of any PR.

---
It is safe to `/clear`.

Resume phrases:
- **PR #4443:** *"Resume PR #4443 — check if Harsh responded to the ISO-42001 / tenant-isolation comments; see docs/session-handover-2026-08-10.md"*
- **Gauntlet:** *"Resume the Skill Gauntlet from count-loc held-out confirmation; state in ~/.claude/skill-gauntlet/state/gauntlet.json, see docs/session-handover-2026-08-10.md"*
