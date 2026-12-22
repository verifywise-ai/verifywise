# Handover: LLM Evals UX audit, part 3 (2026-11-12 late, session verifywise-d6)

Supersedes `docs/session-handover-2026-11-12-llm-evals-ux-2.md`. The LLM Evals UX audit work is **finished**: all four batches and the follow-up gateway fix are merged.

## Status
Safe to stop. No agents or background tasks are running. **Next action:** optional cleanup (stop the leftover dev servers and remove the merged worktrees, see Open items), then the release "What's new" entry when a release is cut.

## Verified state (checked at handover)
| Item | Value |
|---|---|
| origin/develop | `92823d7f4` (merge of #5341, someone else's PR, after ours) |
| PRs from this work | #5335 results, #5337 lists, #5339 sidebar/settings, #5340 gateway key permission: **all MERGED** (by the user) |
| CI at last check | #5339: 21 pass / 2 skipping. #5340: 32 pass / 2 skipping |
| Worktrees | `~/verifywise-evals-results-polish`, `~/verifywise-evals-lists-polish`, `~/verifywise-evals-sidebar-settings`, `~/verifywise-gateway-key-perm`: each in sync with origin, 0 modified, 0 untracked |
| Gates on merged develop | **Not rerun locally after the merges.** Per-branch gates before push are in the commit/PR history; CI was green on each PR |
| Leftover processes from the earlier session (disposable, NOT the demo) | :3001 backend + :8001 EvalServer + :5174 frontend from `~/verifywise-evals-modal-polish`; :5175 frontend from `~/verifywise-evals-results-polish`. All still answering |
| User's stack (demo, do not touch) | :3000 404 (alive), :5173 200, :8000 200, :8100 404 (alive) |
| Agents | ListAgents: none of this session's subagents running |
| Dev DB | Not touched this session |

## What is done
- #5335 results polish (from part 2), merged.
- #5337 lists batch: `74b06cebe` polish, `f18cac572` review fixes (10/10), `1436be12b` CLAUDE.md control height 30px → 34px.
- #5339 sidebar/settings: `399340b59`, `b5890aca7` review fixes (8 of 9; the 9th became #5340), `d9a887ce5` merge of develop (evals.ts conflict: kept both sides' appended translations, no duplicate keys).
- #5340 gateway key permission: `8f4caf82d`, `14bedbba1` review fixes (7 of 10), `97f801dc9` defensive header read (fixed CI failure in `tests/test_api_key_saved_verify.py`).

## What is next
1. Cleanup, when the user is not demoing: stop the PIDs on :3001/:5174/:5175/:8001 (`lsof -ti tcp:<port> -sTCP:LISTEN`), then `git worktree remove` the merged worktrees above plus `~/verifywise-evals-modal-polish`, `~/verifywise-evals-wizard-polish`, `~/verifywise-arena-setting`. Drop scratch DB `verifywise_ux_audit`. Check for running processes before removing each worktree.
2. Next release: a What's new entry (title in de/fr/es) covering #5330, #5333, #5334, #5335, #5337, #5339, #5340. EvalServer migrations `i20261111233000` and `j20261112061013` run via `alembic upgrade head`; `j` deletes the auto "Judge:" scorer rows.
3. Optional follow-ups (Open items).

## Decisions already made — do not relitigate
- **Control height is 34px**, the default of the house components (`CustomizableButton` medium, `Field`, `Select`, `SearchBox`). CLAUDE.md updated in #5337. Never force 30px per page.
- **PRs:** open them without asking once `/code-review` findings are fixed, gates + Semgrep pass, and the branch is pushed. **Never merge on GitHub**; the user merges (they demo off develop).
- **Gateway key permission = `llmKeys.admin`**, passed by the Express proxy as `x-can-manage-llm-keys` (client value always stripped, lookup fails closed, skipped for role "Admin"). Built-in roles unchanged: Editor can still create/verify saved keys.
- **/evals/settings gates on `organization.admin`** (`useCan`), waits for `usePermissionsSettled`, renders nothing until allowed. The LLM Evals key controls use `useCan("llmKeys.admin")`.
- **Sidebar auto-collapse below 1024px** lives in `EvalsSidebar` (all Evals routes) via `useAutoCollapseSidebar` + `setSidebarCollapsed`; it only undoes its own collapse and lets go once the user expands by hand.
- **Arena contestants are named with the raw model ID.** Old battles keep their stored title-cased names; no data migration.
- **Dataset type chips are neutral;** difficulty uses status tokens via `getDifficultyVariant`, use-case colours via `getCategoryStyles` (TemplatesList.tsx). "Very hard" = error tone.
- Everything in part 2's "Decisions" still holds.

## Traps and hard-won facts
- **The context-mode plugin was active again** despite the part 2 note. Its hook rewrites Agent prompts, so auto mode rejects the first launch; resending the exact rewritten input works.
- **Run CI's full AIGateway test list, not just `tests/unit`.** I missed `tests/test_api_key_saved_verify.py` (fake request without `.headers`) and #5340 failed CI. The list is in `.github/workflows/aigateway-checks.yml` ("Run self-contained AIGateway tests"). Locally 16 other tests in that list fail (`test_23_mcp_token_service`, `test_guardrail_scan_offload`, `test_model_catalog_contract`) because of the local Python packages; they pass in CI. Compare against CI, not zero.
- **`i18n:audit:strict` misses strings in maps, ternaries and `title` props**; grep the dictionaries (part 2 trap, hit again with benchmark names and use-case labels).
- **`evals.ts` conflicts every time two branches append translations** at the end of the de/fr/es blocks. Keep both sides and check for duplicate keys.
- **Subagents differ on house defaults:** one forced 30px controls with per-page sx, the others kept 34px. Check consistency across agents before committing.
- **`StatusBadge`/`VWChip` drop a custom `backgroundColor` unless `textColor` is also given** (getChipColors needs both); chips silently render grey.
- **`TabBar` icons resolve through `presentation/utils/lucideIconMap.ts`**; an icon not registered there renders nothing, and typecheck passes.
- **Servers typed `Record<F, boolean>` on Request fails the build** (`npm run build`, not jest): cast to `Record<string, boolean>`.
- Semgrep venv: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/88a45808-3c66-44a9-a390-88d75a8cf9e5/scratchpad/semgrep-venv` (1.178.0, matches CI). May be gone after reboot.

## Open items
| Item | Blocking? |
|---|---|
| Leftover dev servers (:3001/:5174/:5175/:8001) and merged worktrees not cleaned up | No |
| Other AI Gateway routes (endpoints, virtual keys, guardrails, ~50 `require_admin` sites) still check the role name; a general fix would forward the caller's permission set to the gateway | No |
| Built-in Editor can create gateway keys, a custom role needs `llmKeys.admin` (Admin-only) for the same: parity gap, pre-existing | No |
| Arena battles saved before #5337 keep title-cased model names ("Gpt-4o") | No |
| Reports: "N completed experiments available" is a dynamic string the DOM translator can't match | No |
| `TemplatesTable/index.tsx` and the upload modal still show "Single-Turn"/"Multi-Turn" | No |
| `#525659` PDF viewer backdrop in ReportPage stays hex (no dark neutral token) | No |
| Part 2 leftovers: judge fields duplicated between `NewExperimentModal.tsx` and `NewExperiment/ProviderModelFields.tsx`; ExperimentDetailContent markdown hex colours; spec items #2/#3/#7 in `docs/plans/2026-11-11-llm-evals-demo-findings-spec.md` | No |
| No in-app user-guide updates were made for these UI changes | No (polish only; decide at release) |
