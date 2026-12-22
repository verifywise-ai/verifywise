# Session handover: 2026-10-08

## Status
Safe to stop. Nothing is uncommitted or unpushed. **Next action:** fix the three real findings from the third review of PR #4903 (see "What is next" 1) in the worktree `fix/project-partial-update-keeps-members`.

## Verified state (2026-10-08, checked just before writing)

| Item | State |
|---|---|
| develop | `d75bbeda6` (merge of #4901) |
| Main checkout `~/verifywise` | branch `fix/invitation-expiry-one-month` @ `3573e85c9`, 0 modified tracked files (many untracked screenshots/handovers, all pre-existing). **Do not work in it**; use worktrees. |
| Worktree `…/145c9082-…/scratchpad/membersfix` | `fix/project-partial-update-keeps-members` @ `81c29055f`, clean, 0 unpushed → PR **#4903** |
| Worktree `…/145c9082-…/scratchpad/gwfix` | `fix/ai-gateway-models-and-provider-keys` @ `22e39bab9`, clean, 0 unpushed → PR **#4902** |
| Scratchpad path | `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/145c9082-68a7-42b2-9f87-de1f68b3b999/scratchpad/`. It may be gone after a reboot; the branches are on origin, so `git worktree add` again if so. |
| PR #4903 | OPEN, MERGEABLE, checks 23 pass + 1 pending (Playwright E2E shard 2/3) at time of writing |
| PR #4902 | OPEN, MERGEABLE, 19/19 pass |
| PR #4888 (Muhammad's) | OPEN, 16/16 pass after my pushed `8e808f323` (regenerated swagger/endpoints) |
| PRs #4897, #4901 | MERGED |
| Gates, #4903, last run this session | Servers: `tsc --noEmit` 0, clean `npm run build` 0, `format-check` 0, jest project ctrl + util + middleware **206/206**. Clients: `typecheck` 0, `format-check` 0, `i18n:audit:strict` 0 gaps de/fr/es, `vitest run src/presentation/pages/ProjectView` **246/246 (33 files)** |
| Gates, #4902, last run | Clients typecheck/format/i18n clean, AIGateway vitest **359/359**; AIGateway CI pytest set **27/27** (fresh pinned venv) |
| Dev servers | none running (3000/5173/8000/8100 all `000`) |
| Local DB baseline | project 18 (org 2 demo) = `High risk`, 0 members, as originally; no `(temp)` gateway keys/vkeys/endpoints left |
| `~/website/verifywise` | user-guide mirror files modified, **not committed (by design)**. Mine: ai-gateway/{endpoints,getting-started,guardrails,settings,virtual-keys}.ts, settings/{role-configuration,user-management}.ts, userGuideConfig.ts. intake-forms/automations/extensions were already modified before this session. |

## What is done
- v2.6 GitHub release notes: curated section added on top of the auto list (release edited, no commit)
- #4897 MERGED: v2.6 in-app notes + role guide without custom roles; invite/role permissions match v2.6 (`eb2aa25ae`, `7d2682b9a`)
- #4898 + #4901 MERGED: root Markdown cleanup (`6b669f088`), follow-ups (`dd96a30f7`)
- #4888 (Muhammad): regenerated swagger/endpoints pushed (`8e808f323`), CI green
- #4902 OPEN: `/v1/models` crash + provider-key list (`3a236bda3`), docs/catalog overclaims (`c6aa05e5e`), review fixes (`22e39bab9`)
- #4903 OPEN: members wipe on partial update (`440983806`), stale "required" error after risk wizard (`32dd5b905`), review 1 fixes (`ee71810d1`), review 2 fixes (`81c29055f`)
- PDF `~/Desktop/VerifyWise-AI-Gateway-explained.pdf` (7 pages). Source `pdf-templates/ai-gateway-explainer.tsx` is **gitignored** (`.gitignore:143`); render with `cd pdf-templates && npx tsx ai-gateway-explainer.tsx`
- Memory: `feedback_ask_code_review_after_task.md` updated (standing yes, /code-review before every merge and between tasks)

## What is next
1. **PR #4903, third review findings** (worktree `membersfix`; symlink `Servers/node_modules` and `Clients/node_modules` from `~/verifywise`, copy `Servers/.env`; remove the symlinks before committing):
   - **Cross-tenant member ids (security, older bug):** `Servers/utils/project.utils.ts` inserts any user id into `projects_members` without checking `users.organization_id = organizationId`. Then `project.ctrl.ts` emails added members through unscoped `getUserByIdQuery`, so a user in another org gets the use case name. Fix: reject (400) ids not in the org before the diff, and scope the lookup.
   - **Member changes never written to use case history (older bug):** the controller deletes `updatedProject.members` before `trackUseCaseChanges(existingProject, updatedProject)` (`project.ctrl.ts` ~512/543), and `members` is in `fieldsToTrack`. Pass the normalised members into change tracking.
   - **Regression from this PR:** `updateProjectStatus` (`project.ctrl.ts` ~1372) returns 500 "Failed to update project status" when the util now returns null for a vanished row. Make it 404 + rollback, like `updateProjectById`.
   - **Optional cleanups:** skip the automation JOIN when `setClause` is empty; drop the util's duplicate positive-integer check (the validator now has `.toInt()`); pass `existingProject` and current members from the controller instead of re-reading; batch DELETE/INSERT.
   - Then run the gates listed above, push, and offer /code-review (the user's standing preference).
2. **Fix internal notes in `~/Desktop/VerifyWise-customer-questions-answers.docx`** (13 answers, each with a shaded "Internal note (not for the customer)"). The user said "some notes have bugs" without listing them, so check every note's claims against `origin/develop`. Use the `anthropic-skills:docx` skill to edit, and keep the original. Extracted text for reading: `pandoc -t plain --wrap=none <file>`. Known leads:
   - **Roles answer (extracted-text lines ~470–531):** it says Admins can create custom roles from Settings. False since #4887 removed the Roles UI (backend endpoints remain).
   - **Same note:** it claims Auditors/Reviewers can create/edit/delete some records via the API because only the UI hides buttons, and mentions "~45 permission-key routes". Re-verify against current `Servers/routes` + `accessControl.middleware`.
   - **Intake forms answer (~line 61–69):** mentions the risk classification questionnaire. Its scoring is known to be wrong (see Decisions); make sure the note doesn't present it as correct.
   - **AI Gateway claims anywhere:** must match #4902. Guardrails scan user messages only, not responses. Keys can be stored for 6 providers on develop (8 once #4902 merges). Hard budget = 402 on /v1, 429 in the Playground. AES-256-GCM, not CBC.
3. **EU AI Act intake-form spec** (brainstorming skill, architectural path). Section 1 approved. Present Section 2 (intake flow) and Section 3 (storage/review/carry-over), get approval per section, then write `docs/superpowers/specs/2026-10-xx-intake-eu-ai-act-risk-step-design.md`, self-review, ask the user to review, then `superpowers:writing-plans`. All agreed content is under Decisions below.

## Decisions already made: do not relitigate
**Intake risk step (user answers, 2026-10-08):**
- Wizard runs **once, as a required first step** before the form's questions (not "before each question"). The server rejects a submission without it.
- **Per-form toggle** in the form builder settings, next to the "suggested questions" toggle. Not org-wide.
- **Use-case forms only**; hidden on model forms.
- Result: store level + answers on the submission, show them to reviewers, set the new use case's `ai_risk_classification` on approval. The reviewer can still change it.
- **Scoring is server-only:** one copy on the backend, used by both wizards. The server recomputes from stored answers on submit and approval. Why: `Servers` can't import `shared/` (rootDir + Dockerfile copy only Servers), and public submitters must not be able to send a level.
- **Questionnaire v2 (Section 1, approved with corrections):** scope (research-only → **new "Out of scope" value**, a DB enum change) → Article 5 checklist → 5(1)(h) real-time RBI with authorised-objectives follow-up → Article 6(1) safety component using the **post-Omnibus safety-function test** (6(1a)/(1c); machinery moved to Annex I Section B) → Annex III area with carve-outs (1:1 verification, fraud detection, travel documents, campaign tools) → Article 6(3) derogation (profiling = always high; derogated systems must **document and still register**, with reduced info) → Article 50 transparency.
- Plus a **provider-or-deployer question**: it changes the listed obligations, not the level.
- Results cite articles and dates. Existing saved levels are not reclassified; runs store `questionnaire_version`.
- **New Article 5 bans** (Omnibus, Regulation (EU) 2026/1744, in force 2026-07-27): non-consensual intimate imagery of real people and CSAM, from **2026-12-02**, with a safeguards safe harbour. Show "prohibited from 2 Dec 2026" before that date.
- Dates: Annex III 2027-12-02; Annex I 2028-08-02; Art. 50 live since 2026-08-02 (50(2) marking for pre-existing systems by 2026-12-02).
- GPAI is out of scope for the wizard.

**Current scoring bugs the v2 must fix** (`Clients/src/presentation/utils/riskClassification.ts`):
- Real-time RBI is backwards: prohibited outside law enforcement, high inside it.
- Any Q1a answer, including "other decisions", gives HIGH.
- A critical-infrastructure *deployer* gives HIGH.
- `Q4 === "yes"` can never match.
- `Q5` "affects rights" gives PROHIBITED.
- No Article 5 practices beyond biometrics are asked; no Article 6(3) question exists.

**Other settled points:**
- v2.6 already released (Harsh, `754147b99`). The in-app notes fix (#4897) ships with the **next release**, not a v2.6.1.
- Removed "Output quality" guardrail templates: existing org rules made from them are left alone. **The user has not answered** whether to add a migration that disables them; ask.
- The prod `JWT_SECRET` question: user said "ignore".
- PR rules: ask before every PR, and "yes" must be clearly about the PR; no test-plan section, no assignees; offer /code-review before every merge.

## Traps and hard-won facts
- **zsh aborts the whole command when a glob matches nothing:** `rm -rf dist ./*.tsbuildinfo` did nothing. The build cache is the hidden `Servers/.tsbuildinfo`. After deleting `dist`, a cached `tsc` emits nothing, and `postbuild` then fails with ENOENT on `dist/database/SQL_Commands.sql`. Delete `dist` **and** `.tsbuildinfo`.
- **/code-review with a non-target argument** ("first") reviewed the main checkout's old merged commit. Always pass the PR number or branch. Its finding about the vwmailer cross-org invite was **stale**: develop already scopes `organizationId` and checks roles (#4872).
- **Local DB users:** `gorkem.cetin@verifywise.ai` has `organization_id` NULL locally, so `/api/projects` 500s. Use `demo-admin@verifywise.local` / `DemoAdmin#1` (org 2) for API/browser tests. Org 1's only user is `admin@local.dev` (password unknown).
- **AIGateway local venv** (`~/verifywise/AIGateway/venv`) is stale (FastAPI 0.135, no alembic). Install the CI way: `grep -v '^presidio-anonymizer' requirements.txt > req.txt; pip install -r req.txt; pip install --no-deps 'presidio-anonymizer>=2.2.364'`. Plain `pip install -r` hits a cryptography conflict.
- **AIGateway response shapes:** the endpoints list is `{endpoints:[…]}`, not `data`; creating a provider key returns **200**, not 201; virtual keys must be **revoked** before DELETE (else 404); `PATCH /internal/keys` cannot set `is_active`.
- **The EU AI Act skill's reference file is wrong about Article 6(3)** (it lists "not sole/primary decision basis"). Use artificialintelligenceact.eu, which carries the Omnibus dates, plus Regulation (EU) 2026/1744 write-ups.
- **WebFetch is redirected by a hook:** use `ctx_fetch_and_index` + `ctx_search`.
- **Playwright screenshots** can only be written under `~/verifywise` (e.g. `.playwright-mcp/`).
- **Members bug repro:** a members-only PATCH on develop returns 500 (empty SET). Add `project_title` to set members, then send the wizard body `{id, ai_risk_classification}`.

## Open items
- #4903 third-review findings: cross-tenant member ids (**blocking for #4903**, security), member history, status-route 500→404 (**blocking**, regression from this PR). Cleanups: not blocking.
- #4903 one E2E shard still pending at handover. Not verified green.
- Customer Q&A docx note fixes: not started (scan only).
- Intake spec: Sections 2–3 not yet presented, nothing written to a spec file.
- Question to the user: disable existing "Output quality" guardrail rules via migration? Unanswered.
- Older open items from the 2026-10-07 handover are unchanged: Advisor-invite audit; super-admin last-Admin rule; 60 s permission cache.
