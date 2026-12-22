# Session handover: MCP governance tools for Grok (design done) + lifecycle review fixes WIP (2026-10-25)

Follows `docs/session-handover-2026-10-24-final.md`.

## Status

Safe to stop. Next action: get the user's answer on the org-level connector switch (Open items #1), then run `superpowers:writing-plans` on `~/verifywise-mcp-gov/docs/superpowers/specs/2026-10-25-mcp-governance-tools-design.md` and build subagent-driven.

## Verified state (live commands at handover)

| Item | State |
|---|---|
| origin/develop | `e31e0b5ab` |
| `~/verifywise-mcp-gov` | NEW worktree, `feat/mcp-governance-tools` @ `2af2095b6` (spec commit only), pushed, origin = `2af2095b6`. Tree clean. `npm ci` done in Servers and Clients. No gates run (docs-only change) |
| `~/verifywise-lifecycle` | NEW worktree, `fix/lifecycle-detach-and-report-delete` @ `e127617d8` = local WIP commit on top of `063af324e` (merge of develop `e31e0b5ab`). **Not pushed** (origin still `b8646b591`). Tree clean. Own `npm ci` |
| `~/verifywise` (main) | `feat/ll144-self-service-module` @ `78ed2e1ec`, 0 unpushed; only `.claude/*` tracked changes (not ours) |
| `~/verifywise-evidence-ai` | unchanged: `cc29fdd70` + uncommitted review-fix WIP, keep untouched |
| Gates on lifecycle BEFORE the WIP commit (`063af324e`) | Servers: build OK, format-check clean, `npm run test` 511 suites, 7647 passed, 5 skipped. Clients: typecheck 0 errors, i18n strict 0 gaps, format-check clean, build OK. Semgrep 1.178.0 `--baseline-commit origin/develop` exit 0 |
| Gates on lifecycle WIP `e127617d8` | Clients vitest only: model-lifecycle + ReportTable 22/22, ReportTable + IconButton 68/68. **Servers tests for the WIP NOT completed** (the targeted `npx jest … extensions/model-lifecycle domain.layer/tests/id.valid` run exceeded 300s and was lost). Typecheck/format/i18n/Semgrep not re-run |
| Processes | none on 3000/5173/8000/8100 |
| Dev DB | not touched |
| Prod probe (read-only) | `POST https://app.verifywise.ai/api/mcp` no token → 400 `{"message":"Bad Request","data":{"message":"Token not found"}}`, no `WWW-Authenticate`. `/.well-known/oauth-protected-resource`, `/oauth-authorization-server`, `/openid-configuration` → 200 text/html (SPA) |

## What is done

- `2af2095b6` design: org-scoped governance MCP tools + OAuth 2.1 sign-in (`docs/superpowers/specs/2026-10-25-mcp-governance-tools-design.md`), incl. builder-check answers
- `063af324e` lifecycle branch merged with develop (clean), gates green as above
- `/code-review` (medium) on lifecycle branch: 8 findings; fixes in WIP `e127617d8` (see What is next #2)
- Research: why grok.com "connection failed" (see Traps)

## What is next

1. **MCP governance tools (user's current priority).** Resolve Open items #1 with the user, record the answer in the spec's "Builder-check answers", then `superpowers:writing-plans` → plan at `~/verifywise-mcp-gov/docs/superpowers/plans/2026-10-25-mcp-governance-tools.md` → subagent-driven build in `~/verifywise-mcp-gov` → gates → `/code-review` → push → ask before PR.
2. **Lifecycle PR (paused).** In `~/verifywise-lifecycle`:
   - Revert the dead-UI edits from `e127617d8`: `Clients/src/presentation/pages/Reporting/Reports/index.tsx`, `components/Table/ReportTable/index.tsx`, `ReportTable/TableBody/index.tsx` + its test, `types/interfaces/i.table.ts`, `components/IconButton/index.tsx` (`git checkout 063af324e -- <those paths>`). Review findings #3/#4 targeted that page; it is not imported anywhere (live Reporting page reads `report_runs`).
   - Keep: lifecycle service (no file hard-delete), route `router.param` id bound + `idParamCheck` in `Servers/domain.layer/validations/id.valid.ts`, File Manager upload rejects report sources (`Servers/controllers/fileManager.ctrl.ts`, locales en/de/fr "Invalid file source"), lifecycle detach inline error (+ de/fr/es in `Clients/src/i18n/translations.ts`) and tests.
   - Finding #5 (legacy "Reference controls group" reports hidden): no change; documented trade-off in `docs/technical/domains/reporting.md:1228`, and that list is dead for the UI.
   - Then: `cd Servers && npm run build && npm run format-check && npm run test`; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npm run build`; Semgrep 1.178.0 (venv at `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/4dce1010-58f0-48f3-9f65-23e39e6ac7f6/scratchpad/semgrep-venv`, bin FIRST on PATH); squash/reword the WIP commit; push; PR (authorized by the 10-24 priority list), summary only.
3. Rest of the 10-24 priority list unchanged: approval email links → approvals override UI/UX → RBAC unguarded writes + logger logs → dashboard cache scoping.

## Decisions already made — do not relitigate

- User wants Grok to work with **governance data**, reads AND writes, in the **grok.com chat** (OAuth); Grok Bot with a pasted key is also fine. User asked to skip further brainstorming questions — proceed autonomously, only genuine product decisions go back to them.
- Extend the existing `/api/mcp` (no second endpoint); super-admin tools stay, but only for super admins on API tokens, never over OAuth.
- Tools wrap existing advisor functions/utils (`Servers/advisor/functions/*`, `writeToolExecutors`); MCP writes bypass the in-app approval cards (the MCP client confirms with its user) but check the same permission as REST and write an audit ledger entry.
- Visibility = same as the app's REST GET for that user (wins over `getUserProjects` where they disagree); org frameworks (ISO 42001/27001/NIST) are org-wide; `update_task` copies REST (visibility, no `task.edit`); no delete tools in v1; API tokens stay Admin-only to mint.
- OAuth endpoints under `/api/oauth/*`; `.well-known` documents need a proxy rule to the backend (repo configs changed by us; prod host nginx is hand-maintained → write `docs/prod-host-nginx-mcp-oauth.md` for ops).
- Lifecycle: phase/item delete keeps files (consistent with detach); legacy reports list is dead code.

## Traps and hard-won facts

- **Why grok.com fails**: it only connects servers implementing MCP OAuth (discovery + DCR + PKCE). `/api/mcp` answers 400 not 401, sends no `WWW-Authenticate`, and every `/.well-known/*` path is served by the SPA (only `/api` and `/v1` reach the backend in `Clients/nginx.conf`, `ansible/templates/verifywise-nginx.conf.j2`, Helm/k8s ingress). Grok Bot reportedly takes a static `Authorization: Bearer` header (third-party guide, not xAI docs) and its own OAuth uses a `cursor://` redirect URI that many servers reject.
- `@modelcontextprotocol/sdk` 1.32.1 has `mcpAuthRouter`, `requireBearerAuth`, `OAuthServerProvider` (`node_modules/@modelcontextprotocol/sdk/dist/esm/server/auth`). Main checkout's Servers has no `@modelcontextprotocol` installed (old branch) — read from a worktree's node_modules.
- Advisor reads are org-wide with `userId: 0, role: "Admin"` shortcuts; `global_search` passes `userId: 0`. Do not reuse those shortcuts in MCP tools.
- Advisor write executors take `(params, orgId)`; attribution comes from `params._userId` (falls back to 0/null).
- Only `api_token` Admins/super admins can mint tokens (`Servers/middleware/tokens.middleware.ts`).
- The Reports page `Clients/src/presentation/pages/Reporting/Reports/index.tsx` (+ `ReportTable`) is NOT mounted — /code-review flagged UI bugs there as if live. I patched it before noticing; revert.
- `npx jest` with a couple of path patterns in `~/verifywise-lifecycle/Servers` ran >300s and got backgrounded/lost — run `npm run test` (full unit suite, ~minutes) or a single file with `--testPathIgnorePatterns=/tests/integration/`.
- Hooks redirect `curl`/`WebFetch` to context-mode tools (`ctx_execute`, `ctx_fetch_and_index`).
- Semgrep `--version` from the venv binary lies (1.156) unless the venv `bin` is first on PATH.

## Open items

1. **BLOCKING (MCP plan): org-level connector switch** — should Admins be able to turn third-party AI connectors off for their org, or limit which roles may connect? Needs the user's answer before planning (adds a setting, a consent-time check and a per-request check).
2. Lifecycle WIP `e127617d8` unverified on Servers; dead-UI edits to revert (not blocking MCP work).
3. Prod nginx for app.verifywise.ai must route `/.well-known/oauth-*` to the backend before grok.com can connect (ops, after the feature ships).
4. `feat/mcp-governance-tools` pushed: origin = `2af2095b6` (verified).
5. Backlog items from `docs/session-handover-2026-10-24-final.md` "Open items" still apply.
