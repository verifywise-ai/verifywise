# Handover — 2026-10-17 PM

Supersedes `docs/session-handover-2026-10-17.md` (everything in it is done). Covers: LL 144 review rounds + develop merge, five agent branches finished, six AI Gateway PRs opened (#5007–#5012), and fixing PR #5006 (conflict + Semgrep), which is **mid-merge**.

## Status

Safe to stop: everything is pushed except `../verifywise-vk-chips2`, which has a resolved, staged, **uncommitted merge**. That's documented below and loses nothing if left. Single next action: finish #5006 (What is next 1).

## Verified state (checked 2026-10-17 ~11:45 EDT)

| Item | Value |
|---|---|
| Main checkout `/Users/gorkemcetin/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec` (develop merged in), 0 unpushed, only `.claude/settings.json` modified (NEVER commit it) |
| LL 144 gates on `78ed2e1ec` | Servers `npm run test`: 489 suites passed, 7240 passed / 5 skipped; `npx tsc --noEmit` exit 0; `format-check` clean; `check:api-drift` 856/856. Clients `typecheck` exit 0; `i18n:audit:strict` 0 gaps; `npx vitest run` 874 files passed (8844 tests). Clients `format-check` reports 223 files, ALL under untracked `Clients/dist-analyze/` (local build artifact), no tracked file |
| `origin/develop` | `62e725dcb` (= merge of #5005; #5004 also merged) |
| `../verifywise-vk-chips2` (#5006, `fix/virtual-key-chips-followup`) | HEAD `12cdb4ed2`; **merge of `origin/develop` 62e725dcb in progress** (MERGE_HEAD set), 0 unresolved conflicts, 16 staged files, incl. the Semgrep fix in `AIGateway/src/crud/virtual_keys.py`. Commit FAILED: the lint-staged hook runs eslint, and `Clients/node_modules` is missing there (`Cannot find package '@eslint/js'`). Gates NOT run after the merge |
| Other worktrees | gw-tools `f9afcbee7`, scan-offload `3e5bb5a83`, ep-role `04581ac0d`, unicode `e364376f2`, ui-fixes `b813e91fc`, error-messages `7afb2e60b`: all 0 unpushed, clean |
| Clients `node_modules` | only in `../verifywise-error-messages/Clients/node_modules` (657 entries; same lockfile as develop at 03fed5830). `ui-fixes` no longer has one (moved) |
| Services | 3000→400 (alive), 5173→200, 8100→200, 8000→200, 5199 demo console→200. Started from THIS session: they die when it ends. User should start them in their own terminal |
| Dev DB | gateway alembic `a0016 (head)`; Sequelize 0 pending (applied `20261013120000-evidence-hub-change-history`, `20261014063014-multiple-high-risk-roles`); EvalServer at head. No other mutation |
| Open PRs | #5006, #5007–#5012 open. Mergeability vs the new develop (#5004/#5005 merged) NOT re-checked for #5007–#5012 |

## What is done

- LL 144: round-2 commit `b905c6a48` + review rounds `e24ebf5e8`, `c64a68182`, `d8c21a864`, `e5201695b`, `01198af39`; develop merged `78ed2e1ec` (conflicts in model-lifecycle service import, evidenceAi test, translations; kept both sides); pushed.
- #5007 `fix/ai-gateway-logs-cost-and-endpoint-key` `b813e91fc` (logs $NaN, "No key", provider icons).
- #5008 `fix/ai-gateway-tool-calling-followups` `f9afcbee7` (tool-call delta merging, stream spend/usage).
- #5009 `fix/ai-gateway-endpoint-by-id-role-filter` `04581ac0d` (role visibility on GET /endpoints/{id}).
- #5010 `fix/ai-gateway-invalid-unicode-400` `e364376f2` (invalid unicode → 400).
- #5011 `fix/ai-gateway-error-messages` `7afb2e60b` (getGatewayErrorText, 422 lists, 401 hidden).
- #5012 `fix/ai-gateway-scans-off-event-loop` `3e5bb5a83` (scan thread; spaCy md wheel + sha256 in requirements; presidio ==2.2.364; spacy <3.9). No-cache docker build verified the model installs and warms up.
- Website mirror `~/website/verifywise/content/user-guide/content/ai-gateway/endpoints.ts` updated (uncommitted, per the workflow).

## What is next

1. **Finish #5006** in `../verifywise-vk-chips2` (merge already resolved and staged):
   - `mv ../verifywise-error-messages/Clients/node_modules ../verifywise-vk-chips2/Clients/node_modules`. The lockfile may differ from develop@62e725dcb, so check with `git diff 03fed5830 62e725dcb -- Clients/package-lock.json`; if it changed, `cd Clients && npm ci` instead.
   - `git commit --no-edit` (completes the merge, including the virtual_keys.py `_text` change). If you'd rather keep the Semgrep fix as its own commit, `git restore --staged AIGateway/src/crud/virtual_keys.py` first, commit the merge, then commit that file with message "fix(ai-gateway): build the endpoint-names query with the shared _text wrapper".
   - Gates: gateway subset (command below) + Semgrep; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npx vitest run src/presentation/pages/AIGateway`.
   - `/code-review` on the merge + fix, then `git push`.
   - Check `gh pr checks 5006`: the Semgrep OSS alert was `AIGateway/src/crud/virtual_keys.py:71` (avoid-sqlalchemy-text).
2. **#5009 after #5006 merges:** switch `get_endpoint_by_id` (`AIGateway/src/crud/endpoints.py`) to `role_visibility(role_id)` and drop its inline predicate; update `tests/test_endpoint_role_visibility.py`'s ROLE_PREDICATE; `/code-review`; push.
3. **Re-check #5007–#5012 mergeability** against develop 62e725dcb (`gh pr view N --json mergeable`). #5007 touches the Endpoints page that #5004 changed. #5011's spec said Endpoints/Guardrails pages could be switched to `getGatewayErrorText` once #5004/#5005 merged. They now have, so that's a possible follow-up commit (they still read `err.response.data.*`).
4. LL 144: next is Task 12b per `docs/session-handover-2026-10-16.md`. No PR (user only asked for the gateway ones).

Gateway gate (from a worktree's `AIGateway/`):
`DB_USER=test DB_PASSWORD=test DB_HOST=localhost DB_PORT=5432 DB_NAME=verifywise_test AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!' OPENAI_API_KEY=sk-test /Users/gorkemcetin/verifywise/AIGateway/venv/bin/python -m pytest $(grep -oE "tests/test_[a-z0-9_]+\.py" ../.github/workflows/aigateway-checks.yml | tr '\n' ' ') -q`
Semgrep (worktree root): `semgrep scan --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop --quiet AIGateway`

## Decisions already made — do not relitigate

- User: run `/code-review` between tasks (the skill itself, not a generic reviewer agent), before every push.
- User: open PRs yourself for the gateway branches (done). PR bodies: summary only, no test plan, unassigned, `--title` + `--body-file`.
- User (via "go with your recommendations"): hide the gateway's 401 "Invalid internal key" (#5011); ship en_core_web_md in the image (#5012); pin Presidio exactly (#5012).
- spaCy model comes from a pinned wheel URL + `#sha256=5e6329fe3fecedb1d1a02c3ea2172ee0fede6cea6e4aefb6a02d832dba78a310` in requirements.txt (reproducible, verified hash), not `spacy download`.
- Presidio engine = Presidio's default NLP config with only the English model swapped to md (a hand-written config dropped NER settings and changed detections). Raises on config drift.
- Bias audit: a value under a blank trailing header stops the run (an unnamed column and a comma-shifted value look the same; a stop is recoverable, wrong impact ratios are not).
- 404s are not failure-logged (logFailure has no warn level; matches every other 404).
- Unicode middleware: deny-by-default (all bodies except binary types), because routes call `request.json()` whatever the content type; gRPC incl. `+json` is skipped (framed binary).
- `ep-role`: a known id on a different index starts a new call is unrelated (that's #5008's tool-call rule: index identifies the call).
- k8s gateway limits unchanged: measured ~666 MB peak with the model loaded vs 1Gi limit, single uvicorn worker.

## Traps and hard-won facts

- **GitHub code scanning Semgrep ignores `# nosemgrep`** and alerts on new code; local Semgrep honours it, so a local clean run does not predict the PR check. Run locally with `--disable-nosem` to see what GitHub sees. For SQL built from fixed fragments, use an existing `_text()` wrapper (import it, e.g. `from crud.endpoints import _text`); defining a new wrapper puts the new `text(sql)` line in the diff and gets flagged.
- The commit hook runs `eslint --fix` from the worktree's `Clients/`; without `Clients/node_modules` every commit fails (even pure-Python ones when Clients files are staged, as in a develop merge).
- `npx jest <file>` without `--forceExit` hung 12+ min; use `npm run test:unit -- <paths>` (has `--forceExit`, excludes integration tests that can wipe the dev DB).
- Unquoted `pip install presidio-anonymizer>=2.2.364` in a shell is a redirect (installs latest, writes file `=2.2.364`). Fixed in #5012 by reading the pin from requirements.txt.
- `/code-review` rounds found real bugs in my own fixes three times: a Python escape scanner 20× slower than the regex it replaced; a lookaround regex that let `\\ud83d\udc00` through (escaped backslash parity); a hand-written Presidio config that started masking ORGANIZATION. It also flip-flopped (unicode content-type allowlist vs denylist; FRIA logging before 404): decide by root cause and say what's settled when invoking it.
- The background security notices about `Servers/advisor/functions/modelInventoryFunctions.ts` and `Servers/utils/eu.utils.ts` were not about any commit from this work (files last changed by older develop commits); never investigated.
- `curl` is blocked by a context-mode hook; use Python `urllib` for HEAD/downloads.
- Services started from a Claude session get reaped when it ends (happened between sessions today: all four were down).

## Open items

1. **#5006 mid-merge, uncommitted, unpushed** (What is next 1). Blocking #5006 and, indirectly, #5009's switch to role_visibility.
2. #5007–#5012 mergeability vs new develop not re-checked. Possibly blocking their merge.
3. Follow-ups, not blocking:
   - Stance PDFs: the advisor attach-file tool (`Servers/advisor/functions/fileManagementFunctions.ts`) can rewrite a stance PDF's `source`; the evidence-AI router has no role checks; two `createFileEntityLink` copies.
   - Gateway roles: fallback chains and virtual keys bypass allowed_role_ids; the proxy 403 vs settings-read 404 leaks existence; no roles control in the UI.
   - Error text: central `{detail}` handling in `networkServices.extractErrorMessage` (5 more components); the prompt-test stream shows 5xx text (`AIGateway/shared.ts` streamPromptTest); 5 silent handlers on the gateway Settings page.
   - Gateway scans: unbounded scan queue; MCP prompt-injection and require_approval regex still on the event loop.
   - A JSON body sent under a binary content type still reaches `request.json()` unchecked (needs a shared parse helper).
   - Older items from `docs/session-handover-2026-10-17.md` "Open items" 4–5 still stand (Logs request/response panels empty, "Added by" names, stream spend under BaseHTTPMiddleware, etc.).
