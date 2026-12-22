# Handover 2026-11-25 — v2.7.0 release, November blog post, bell a11y fix

## Status
Safe to stop. Nothing running. Next action: finish the bell fix (run full Clients Vitest, Semgrep, /code-review on `fix/notification-bell-a11y`, push, open PR), then rerun #5547's failed E2E shard.

## Verified state (checked at handover time)
| Item | State |
|---|---|
| v2.7.0 | PUBLISHED from master 097ef351b6 (tag matches). Release build run 45675414807: success on preflight, 8 builds, 4 publishes, helm. Server rollout: user's job, not done by me. |
| #5548 (chart bump + What's new) | MERGED into develop, e435b870e5 (21 pass, 2 skipping). |
| #5543 (develop → master) | MERGED (40 pass, 6 skipping on head e435b870e5). |
| Main checkout `~/verifywise` | develop at 86cb375b94, 13 behind origin/develop (not pulled). Tracked changes only `.claude/scheduled_tasks.lock`, `.claude/settings.json` (not mine). |
| Bell worktree `~/verifywise-bell-a11y` | branch `fix/notification-bell-a11y`, 1 local commit 9809cb01fe on 83d319dd9a, NOT pushed, tree clean. Own `npm ci` in Clients. |
| Bell gates run | Clients typecheck clean; i18n:audit:strict 0 gaps; format-check clean; NotificationBell Vitest 32/32; E2E bell tests 4 pass (setup + 0/14/120) + Policies a11y pass, on scratch DB. On the OLD component the new tests fail (Vitest 2 fail at 0 and 120; E2E fail at 0 with `label-content-name-mismatch`, at 120 on label). NOT run: full Clients Vitest (user interrupted), Semgrep, /code-review. |
| #5547 | OPEN; only failing check "Playwright E2E Tests (shard 5/5)" (the bell bug). |
| Website `~/website/verifywise` | main == github/main (19f8fcae). Post live: https://verifywise.ai/blog/verifywise-november-2026-updates returns 200, 4 images 200. Deployed by `vercel --prod` from a clean worktree (removed). |
| Local services | :5173 200, :3000 up (404 on /api). Old develop 86cb375b94. Scratch servers :3001/:5174 stopped; scratch DB `verifywise_e2e_bell` dropped. |
| Dev DB | Unchanged by this session: use case 47 `approval_workflow_id` still NULL (dialogs were cancelled), no report generated. |
| Agents / background tasks | None running. |

## What is done
- v2.7.0: chart bump + What's new entry (#5548, commits d629c5a76e, 165a0b75ff), #5543 merged, release published, images built.
- Release notes: head section + generated list, published on the release (local copy in session scratchpad, may be cleared).
- Blog post `content/blog/verifywise-november-2026-updates.mdx` + 4 screenshots `public/images/blog/verifywise-nov-2026-*.png` (website 07b57a75, empty trigger commit 19f8fcae), deployed.
- Bell a11y fix 9809cb01fe (local only).

## What is next
1. In `~/verifywise-bell-a11y/Clients`: `npx vitest run --maxWorkers=2` (full suite), then Semgrep per `feedback_semgrep_before_push.md`, then /code-review, push `fix/notification-bell-a11y`, open PR against develop (memory says PRs don't need asking once gates are green; global CLAUDE.md says ask; the user approved "the bell fix (steps 1–3)" earlier this session).
2. After it merges: `gh run rerun 45646677657 --failed` or update #5547's branch so its E2E shard 5 goes green.
3. Remove `~/verifywise-bell-a11y` once its PR is open (`--force`, untracked node_modules).

## Decisions already made — do not relitigate
- Version v2.7.0 (user chose over v2.6.10).
- OSFI E-23 left out of the in-app What's new (user); it IS in the blog post (user did not object).
- Release from develop as it was; #5547 and the bell fix go in the next release (user).
- User asked me to merge #5548 and #5543 ("can you do the release? i dont know the PR order"). Default rule remains: the user merges.
- Blog published dated 2026-11-25 (user said publish).
- No vendor research screenshot: demo org has no findings and its only runs were on a real company (Scale AI).
- Bell fix: no Badge at 0, one badgeText used for badge and aria-label; separate frontend PR, not in #5547.

## Traps and hard-won facts
- **The website (`~/website/verifywise`, Vercel project `verifywise`) is NOT git-connected.** Pushes never build; every deploy is `vercel --prod` by the user's account. The global CLAUDE.md rule "never run vercel --prod, Vercel auto-deploys from GitHub" is wrong for this project. Deploy from a clean worktree (`git worktree add --detach ../verifywise-deploy github/main`, copy `.vercel/project.json`) because the CLI uploads untracked files. `vercel --prod` prints a JSON blob last; read the head of the output, not the tail.
- GitHub outage 15:48–~17:00 UTC 2026-11-25: CodeQL JS failed at "Uploading results" with no error text, `gh pr create` gave GraphQL errors, generate-notes 502. Check githubstatus.com before root-causing.
- Fact-check caught three overclaims I wrote: VRDB is "31 public lists, most of them official" (several academic/community); Brave is the main search engine only when the research key is NOT an Anthropic key, fallback otherwise; the report section is optional ("can include"). Also November had FIVE releases (2.6.6 on Nov 2).
- `npm run validate:blog` in the website repo is broken (`lib/blog-schema.js` missing).
- Screenshots: Playwright MCP may only write under `~/verifywise/.playwright-mcp`. DOM text replacement was needed for the user's name ("Alex Morgan"), the "2.3" version tag, "Delete demo data" and a bottom-right floating widget; a react-joyride portal intercepts clicks (remove `#react-joyride-portal`).
- Playwright `global.setup` creates orgs/users: never run it against the dev DB; scratch DB recipe in `local-e2e-run-scratch-db.md` works (backend :3001, Vite :5174 from a worktree with its own npm ci).
- `aria-hidden` on the MUI badge does NOT clear `label-content-name-mismatch`.

## Open items
- Bell fix unpushed, gates partially run (see table). Blocking #5547's green CI only.
- `FRONTEND_URL` fallback mismatch (from the earlier notice-links handover). Not blocking.
- #5547 not browser-tested. Not blocking.
- Main checkout 13 commits behind origin/develop; local dev servers on old code. Not blocking.
- Website `validate:blog` script broken. Not blocking.
