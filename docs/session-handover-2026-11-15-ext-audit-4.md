# Session handover — 2026-11-15 (4), Extensions audit PR E merged

Previous: `docs/session-handover-2026-11-15-ext-audit-3.md` (PR D), `-ext-audit-2.md`, `-ext-audit.md` (audit order, tools). Their decisions and traps still apply.

## Status
Safe to stop. No subagent or background command of this session is running. **Next action:** start PR F (settings/flows) from the audit list below, in a new worktree off origin/develop.

## Verified state (checked at handover)
| Item | State |
|---|---|
| PR D #5387 | MERGED 2026-11-15T17:34:58Z (`05be0fb965`). Worktree `~/verifywise-ext-d` + branch removed. |
| PR E #5389 `fix/slack-setup` | MERGED 2026-11-15T19:52:02Z (`be4b9b2c07`), head `6acd150557` in origin/develop. CI 31 pass / 2 skipping. Worktree `~/verifywise-ext-e` + local branch removed (its `.superpowers/sdd/ext-e/plan.md` went with it; the plan copy is in this session's scratchpad, which may vanish, and the content is summarised below). |
| PR E local gates at `6acd150557` | Servers build OK, format-check clean, i18n:audit:strict exit 0 (untranslated 2 = pre-existing `{score} ({band})`, `pong`), i18n:check-en OK, swagger+endpoints no diff, jest 690 suites / 11228 passed / 5 skipped. Clients typecheck exit 0, i18n strict 6761/6761 de/fr/es, format-check clean, vitest 1024 files passed / 1 skipped, 11227 passed / 5 skipped. Integration `slack|deferred-tables|tenantIsolation|limiter|rate-limiting`: 8 suites, 308/308, RLS off and on. Semgrep 1.178.0 baseline origin/develop: exit 0. |
| Other worktrees | `~/verifywise-ext-a`, `-b`, `-c` still exist (PRs merged earlier; not removed by this session; check for processes before removing). |
| Main checkout `~/verifywise` | `develop` @ `2a3ed8c341`, behind origin (not pulled). Tracked changes are only the user's `.claude/scheduled_tasks.lock`, `.claude/settings.json` (leave). Untracked handovers and `docs/ext-audit-tools/` (never commit). |
| Local stack | :5173 200, :8000 200, :3000 404, :8100 404 (all alive). Not started by this session. |
| Scratch DBs | `verifywise_it_ext_d`, `verifywise_it_ext_e` (and `_b`, `_c`) are migrated test DBs, safe to drop. Dev DB not touched. |
| Website mirror `~/website/verifywise/content/user-guide/content/integrations/` | Uncommitted `slack-integration.ts`, `extensions.ts` (identical to the repo after PR E), plus edits from earlier PRs. Never commit there. |
| Peer sessions | verifywise-38 (risks/policies), website-50, mp-1b, mp-1f: none started by this session. |

## What is done
- PR D: develop merged into `fix/slack-delivery` (`c611eebc4f`). The `extensions.md` conflict was resolved by keeping D's Slack rows and develop's `model.edit` notes. Gates rerun, pushed, merged.
- PR E commits (all in develop):
  - `c593962695` migration `20261115100000-slack-webhooks-unlinked-cleanup.js`: deletes rows with NULL org and NULL owner; SECURITY DEFINER `slack_unlinked_connections` / `delete_unlinked_slack_connection`.
  - `3df1c42a09` OAuth code validation; `GET/DELETE /api/extensions/slack/oauth/unlinked`.
  - `d507d56fb3` tests. `d35ce7dcda` swagger.
  - `f1173fb62f` `slackOAuthState.ts` and `slack.repository.ts`.
  - `f4f456ba6e` panel rewrite: same-tab OAuth, per-connection routing modal, confirm on remove, unlinked section.
  - `f15c366004`, `39ab3aaf36` docs and user guide (humanized, mirrored).
  - `a56c47f653` merge develop (locale conflict with #5388, both kept).
  - Review fixes: `9afc8da484` scopes; `0733c609b5` clear 400s, normalised FRONTEND_URL, best-effort audit after the unlinked delete; `2a8ec456c5` React Query hook `useSlackConnections`; `6acd150557` docs.

## What is next
1. PR F, settings/flows: E-H6, E-M7–M10, E-L1, E-L5, E-L8, and decision 4 (confirm before disable, naming what stops). Full finding text is in `docs/ext-audit-tools/index.html` (the published audit artifact is gone). Extract one finding with:
   `python3 -c "t=open('docs/ext-audit-tools/index.html').read(); i=t.find('d:\"E-H6\"'); print(t[i:i+1500])"`.
   E-H6 is the model notification link that opens a blank page when Model Lifecycle is off: `ModelLifecycleDetail/index.tsx:11` returns null. The fix is to redirect to `/model-inventory?modelId=:id`.
2. Workflow per PR:
   - `git worktree add -b fix/<name> ~/verifywise-ext-f origin/develop`, then `npm ci` in Servers and Clients.
   - Plan in `.superpowers/sdd/ext-f/plan.md`.
   - One implementer subagent at a time.
   - `/code-review high <worktree>`, then fixes.
   - Gates: `zsh docs/ext-audit-tools/gates.sh <wt>`.
   - Integration: `zsh docs/ext-audit-tools/run-it.sh <wt> verifywise_it_ext_f '<a|b|c>'`, with and without `rls`.
   - Semgrep (command in `-ext-audit-2.md` line 33). The venv is at `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/eebaffb7-7224-41ac-8785-5521db209ba7/scratchpad/semgrep-venv`; if it's gone, `pip install semgrep==1.178.0`.
   - Push, then `gh pr create --base develop`: summary only, no test plan, unassigned.
3. Then G (E-L2–L4 hygiene/isolation) and H (E-M12, E-M13, E-L6, E-L7, E-L10 copy/i18n/design/docs).

## Decisions already made — do not relitigate
- **Unlinked (NULL-org) Slack connections (user, 2026-11-15):** the owner sees their own and gets Remove only, with no "link to org". The migration deletes ownerless ones. Under RLS these go through SECURITY DEFINER functions granted only to `verifywise_app`.
- **Slack OAuth scopes:** bot `incoming-webhook,chat:write,chat:write.public,channels:read,groups:read`; user `channels:read,groups:read,groups:write.invites`. This is a least-privilege subset of the original working set (ef9b239da2). The user token is needed for `inviteBotToChannel`.
- **OAuth state** is client-side: 32 random bytes in sessionStorage, single-use. The redirect URI is `${origin}/extensions/slack/settings` on the client and normalised `FRONTEND_URL` + the same path on the server.
- **Skipped review finding:** the client redirect path and the server path are not tied to a shared config. Both sides are documented.
- **Pre-existing, left alone:** create, update and delete Slack handlers still await `logEvent` after the write. Only the new unlinked delete was made best-effort.
- All decisions in earlier handovers stand: org-scope one post per event, `/api/slackWebhooks` is a frozen deprecated alias, and all Slack routes are `extension.admin`.
- **PRs:** open them yourself once review and gates pass (memory `feedback_pr_permission.md`). Never merge them.

## Traps and hard-won facts
- **run-it.sh filter pattern:** use a plain `|`. A pattern written with `\|` inside single quotes matched 0 tests ("No tests found", exit 1). The gates log looked fine until read closely.
- **RLS-on integration runs connect as the table owner.** They do not prove that the policy hides rows from `verifywise_app`. The SECURITY DEFINER need was reasoned from the policy, not demonstrated by a failing test.
- **Slack connect had been broken on develop since Dec 2025 (`1b3cfe1909`), in two ways:** the UI never posted the code, and the user_scope was dropped. Neither the subagent nor the plan caught the scope problem; `/code-review high` did. A real Slack connect has NOT been exercised: it needs the app's credentials on a deployment.
- **TanStack v5:** `invalidateQueries` does not cancel an in-flight first fetch, so `useSlackConnections` cancels before it invalidates. Its race test fails without that.
- **The published audit artifact** (claude.ai/artifact/LjCtdyYYnuco929LyumaEr) returns not found. Use `docs/ext-audit-tools/index.html`.
- **The useStandardModal / onSubmitRef pattern** named in CLAUDE.md is a ProjectForm prop pattern, not a hook. Dialogs use `StandardModal` directly with `onSubmit` / `isSubmitting` (as SuppressionRulesTab does).

## Open items
1. **Not blocking:** no browser check of the new Slack panel. A real Slack connect is untested (needs credentials).
2. **Not blocking:** the user guide image `/images/user-guide/slack-notifications.png` probably shows the old "Apply to all workspaces" dialog. It needs a new screenshot.
3. **Not blocking, needed for release notes:**
   - The new Slack scopes must be enabled on the Slack app.
   - `/api/slackWebhooks` is deprecated.
   - The "What's new" entry needs de/fr/es.
4. **Not blocking:** "Control or policy changes" routing has no sender. The guide says so; the copy goes to PR H.
5. **Not blocking:** an owner sees unlinked rows only in an org where they are Admin with Slack enabled. This is not spelled out in the guide.
6. **Not blocking:**
   - `Servers/CLAUDE.md` references a nonexistent `scripts/apiDeprecations.ts`.
   - `docs/user-guide-audit/settings/notifications.md` mentions the deleted `useSlackIntegrations`.
7. **Not blocking:** the main checkout's develop is not pulled.
8. **Not blocking:** older items are unchanged (see previous handovers): dev DB org 5 leftover, #5140 LL144, What's new entries, intake fallback, unused i18n keys.
