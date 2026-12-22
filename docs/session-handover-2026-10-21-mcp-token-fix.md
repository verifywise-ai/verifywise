# Session handover: 2026-10-21, #5060 MCP token fix + doc zips

Supersedes `docs/session-handover-2026-10-21-pr5060-stack.md` (still valid for stack/venv details and older decisions). `docs/session-handover-2026-10-20-badge-migration.md` remains the reference for #5045 and release items.

## Status

Safe to stop. **Next action:** user decides whether to merge #5060 (APPROVED, CLEAN, 30/30 pass at `84b283430`). Nothing is mid-edit.

## Verified state (2026-10-21, checked at handover time)

| Item | Value |
|---|---|
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, 0 unpushed; only `.claude/scheduled_tasks.lock` + `.claude/settings.json` modified (user's, keep); untracked handovers/plans (keep) |
| `~/verifywise-pr5060` | `hp-oct-20-fix-mcp` @ `84b283430`, clean, 0 unpushed. **PR #5060 OPEN, APPROVED, CLEAN; CI 30 pass** |
| `~/verifywise-mcp-back` | `fix/linked-risks-clarity` @ `11ac1346f`, clean, no PR |
| Worktrees | 9 (same as before). Throwaway `~/verifywise-fixcheck` + branch `scratch/browser-check-fixes` were removed |
| `~/verifywise-evals-guide` | leftover dir still exists (user to `rm -rf`) |
| Gates on `pr5060` Clients @ 84b283430 | `npm run typecheck` exit 0; `npm run i18n:audit:strict` exit 0 (DE/FR/ES 6473/6473, 0 gaps); `npm run format-check` "All matched files use Prettier code style!". Servers build not re-run (no Servers changes in these commits) |
| Services | :5173 (Vite, `mcp-back`), :8000 (EvalServer), :8100 (gateway) LISTENING. **:3000 backend DOWN** (no `npm run watch` process; reaped since last session). :5174 down (intended) |
| DB | No migrations applied. Jira Assets + Jira Incidents extensions were enabled for a browser check and disabled again via UI (confirmed "Enable" button shown afterwards); Jira Assets auto-sync toggled on then off |
| Desktop zips | **NOT PRESENT.** `~/Desktop/verifywise-user-guide.zip` (356K, 134 files) and `~/Desktop/verifywise-technical-docs.zip` (357K, 66 files) were created and verified this session, but are gone at handover (not in Trash, not found by mdfind). Cause unknown — likely moved/removed by user after use. Not recreated |

## What is done

- Browser check of `fix/mcp-tools-back-button` (5c4200d94) + `fix/extension-sync-toggle` (7e2ea3cab): both pass; screenshots `.playwright-mcp/mcp-tools-back-from-servers.png`, `.playwright-mcp/extension-sync-toggle.png`; 0 console errors
- Security review of #5060 (findings below; user chose to fix only #1)
- `8f487632a` #5060: MCP connect page downloads `verifywise-mcp.json` (single server entry) instead of `.mcp.json`; step 2 = `claude mcp add-json verifywise --scope user "$(cat verifywise-mcp.json)"`
- `84b283430` #5060: /code-review follow-up — command now `claude mcp remove verifywise -s user 2>/dev/null; claude mcp add-json …` (re-runnable after rotation); copy says delete file; rotation alert reworded (de/fr/es); multi-deployment note says rename in command
- Zips of `shared/user-guide-content` and `docs/technical` created on Desktop (since disappeared, see above)

## What is next

1. **#5060 merge**: user's call. After merge, remove `~/verifywise-pr5060` (check `lsof` for processes first). Post-merge manual test: on a deployment, Super admin → Settings → MCP tab → download, run step 2 command, `/mcp` shows `verifywise` with 9 tools; download again + re-run → works with new token
2. **Backend :3000** if the user wants the stack: user should run in own terminal `cd ~/verifywise/Servers && npm run watch` (main checkout; see stack decision below)
3. **Zips** if wanted again:
   `cd ~/verifywise/shared && zip -qr ~/Desktop/verifywise-user-guide.zip user-guide-content -x '*.DS_Store'`
   `cd ~/verifywise/docs && zip -qr ~/Desktop/verifywise-technical-docs.zip technical -x '*.DS_Store'`
4. PRs for `fix/linked-risks-clarity`, `fix/mcp-tools-back-button`, `fix/extension-sync-toggle`: only on explicit user ask; /code-review each first; no test plan section; unassigned
5. User: `! rm -rf ~/verifywise-evals-guide`

## Decisions already made — do not relitigate

- **#5060 security: fix only the `.mcp.json` leak.** User: rest "not that important". Deliberately NOT fixed: unscoped API tokens (super-admin token = full cross-tenant power, ≤180 days; elected super admins' tokens sit in their org's list; McpConnect cleanup revokes any org token prefixed "Claude Code MCP"), passwords returned to the model by `create_user`/`create_organization_with_admin`, no MCP tool `destructiveHint`/`readOnlyHint` annotations, no super-admin audit logging (pre-existing), alt `claude mcp add --header` command puts token in shell history, Windows shells can't run `$(cat …)`, misleading comments in `Servers/routes/mcp.route.ts` / `Servers/mcp/server.ts`
- Review finding "migration guidance for old `.mcp.json` users" dismissed: the `.mcp.json` flow never shipped (#5060 unmerged)
- Verified OK in #5060: auth = authenticateJWT + superAdminOnly; revoked/expired API tokens rejected per request; super-admin re-checked per request; global `generalApiLimiter` covers `/api/mcp`; stateless transport, caller bound server-side; `update_user` role validated against the user's own org; pure super admins can't be updated/deleted; crypto password gen; list queries exclude password hashes
- User guide zip: **as-is TS files, no markdown conversion** (user said "no need to convert")
- Technical docs are internal (security/tenant-isolation detail) — fine to give the other LLM for accuracy, not to copy verbatim into customer PDFs (advised, user's call)
- Earlier decisions in `docs/session-handover-2026-10-21-pr5060-stack.md` stand (stack layout, #5060 lockfile deletion, MCPServer/ removal intentional by Harsh)

## Traps and hard-won facts

- **`claude mcp add-json` fails on an existing name** ("already exists", exit 1) — verified. `claude mcp remove <name> -s user 2>/dev/null` on a missing name is silent (exit 1), so `remove; add-json` is safe
- **Backend on main (ll144 branch) has no `Servers/extensions/jira-incidents`** → Jira Incidents settings page 404s (`/api/extensions/jira-incidents/config`) against :3000. Use Jira Assets to test ExtensionSyncPanel
- Sync panel renders only when the extension is **enabled** (both Jira extensions disabled by default in dev DB)
- MCP servers list "View tools" is the tool-count `VWLink` with aria-label "View N tools" (visible text is just the number)
- Running a second Vite: APFS clone `cp -cR` of another worktree's `node_modules` works (avoid symlink — shared `node_modules/.vite` cache with the running :5173); start with `--force`
- Hooks block `rm -rf *` and raw `curl` in Bash (context-mode redirect); use browser `evaluate` or ctx tools for HTTP
- Assistant-started servers get reaped between sessions (:3000 died this time)
- The /code-review subagent's findings were unverified ("dedupe only"); 1 confirmed by test (add-json collision), 1 invalid (migration of never-shipped flow)

## Open items

| Item | Blocking? |
|---|---|
| #5060 merge decision | Blocks #5060 (user call) |
| Desktop zips missing (cause unknown) | No — recreate on ask |
| Backend :3000 down | No — only if stack needed |
| #5060 McpConnect change not browser-tested (backend running lacks `/api/mcp`); only CLI-tested with dummy token | No |
| Deferred #5060 security items (list above) | No (user decision) |
| Linked-risks / back-button / sync-toggle PRs not opened | No |
| `~/verifywise-evals-guide` leftover | No |
| `AIGateway/Dockerfile.dev` presidio/cryptography conflict (unverified) | No |
| #5045 local commits, approval email links, dashboard cache | Per `session-handover-2026-10-20-badge-migration.md` |
