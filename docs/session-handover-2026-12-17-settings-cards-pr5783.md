# Handover 2026-12-17: settings card grouping (PR #5783)

## Status
Safe to stop. Next action: once CI on #5783 has finished, check it. After the user merges, mirror the one guide file to the website and deploy.

## Verified state
| Item | Value |
|---|---|
| Branch | `feat/settings-card-grouping`, HEAD `691961fd34`, 0 unpushed (origin matches local) |
| Worktree | `~/verifywise-settings` REMOVED after the PR opened; the branch exists only in git |
| PR | https://github.com/verifywise-ai/verifywise/pull/5783, OPEN, MERGEABLE, CI at handover: 14 pending, 2 skipped, 1 success (not finished) |
| Clients gates (on 691961fd34) | typecheck clean; format-check clean; `i18n:audit:strict` 0 gaps de/fr/es (8070/8070); vitest SettingsPage + SuperAdmin + i18n: 40 files / 533 tests passed; `npm run build` passed (on b5c97b4d77; the fix commit only touches i18n + one sx prop) |
| Servers gates | not run: no Servers changes |
| Semgrep 1.178.0 | no new findings vs origin/develop (run on b5c97b4d77, not re-run on the i18n/sx-only fix commit) |
| Code review | `/code-review` high on b5c97b4d77: 2 findings, both fixed in 691961fd34. The fix commit was not re-reviewed |
| Processes | none of mine: local backend :3000 and Vite :5173 stopped (user asked to free memory) |
| DB | untouched (only logged in locally to take screenshots) |

## What is done
- `b5c97b4d77`: `SettingsCard` / `SettingsCardStack` (`Clients/src/presentation/components/SettingsCard/index.tsx`); Organization split into 4 cards; Profile, Password, Preferences in cards; MfaSettingsCard uses SettingsCard; MCP Connect / Call log sub-tabs; static data-retention rows; first card aligned with the sidebar (user's request); guide `organization-settings.ts` updated; tests updated.
- `691961fd34`: Super Admin Profile/Password TabPanels get `pt: "24px"`; "Personal details", "Change password" and the delete-account note moved from the `settings` i18n module to `common`.

## What is next
1. When CI finishes: `gh pr checks 5783`. If anything unrelated fails, find the root cause against develop; don't just rerun.
2. After the user merges (never merge it yourself): copy `shared/user-guide-content/content/settings/organization-settings.ts` to `~/website/verifywise/content/user-guide/settings/`. Don't copy blindly: diff first and keep website-only lines. Then commit, push (remote `github`) and run `vercel --prod` from a clean detached worktree (see the global CLAUDE.md Deployment section).

## Decisions already made: do not relitigate
- One card width (790px) on every settings tab, with inputs capped at 400px, so switching tabs never shifts the layout.
- Each Organization card keeps its own save button; Preferences keeps ONE Save below both cards, because it saves fields from both.
- Features tab untouched: it already uses cards.
- MCP sub-tabs live inside McpConnect (state kept there, so a created token command survives a tab switch). Super Admin MCP gets them too.
- Data-retention rows: cursor default plus no hover tint, the same pattern as the Copilot tables.
- File-retention copy says "does not" instead of "doesn't": `scripts/i18n-audit.mjs` attribute regex stops at an apostrophe.
- No change-notice entry: no page moved or was renamed.

## Traps and hard-won facts
- The i18n audit only picks up strings in props such as `description=`; moving JSX text into a prop exposed 2 strings that had never been translated.
- `/super-admin` loads only the `superAdmin` + `mcpConnect` i18n modules (`Clients/src/i18n/routeModules.ts`). Any string in Profile/Password must be in `common`, or it stays English there.
- Profile/Password render under Super Admin with no outer spacing, so top margins belong in the host, not the components.
- The Claude-in-Chrome extension disconnected mid-session; Playwright plugin screenshots worked instead (login at localhost:5173 with the local dev account).
- Prod app.verifywise.ai settings tabs often hang on full reload; navigate inside the app instead.

## Open items
- CI on #5783 not finished at handover (non-blocking until it reports).
- Fix commit 691961fd34 not re-reviewed (small: i18n move + one sx prop; non-blocking).
- Visual check of the sidebar alignment fix and the Super Admin gap was not done (servers stopped first); both are one-line style changes (non-blocking).
- Guide mirror to the website: pending merge (blocking for "done").
