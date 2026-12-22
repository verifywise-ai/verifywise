# Session handover 2026-12-14: Copilot notifications, Admin-only access, guide

Follows `session-handover-2026-12-14-copilot-merged-and-dependabot.md`, whose "Next" list is done.

## Status

Safe to stop. Single next action: the user merges **#5742**, then the website docs are synced and deployed once more (commands below).

## Verified state (2026-12-14, about 14:35 EST)

| What | State |
|---|---|
| App repo `~/verifywise` | `develop` at `95d0d36168`, 7 commits behind `origin/develop` (`dfe305999a`), 0 unpushed |
| App repo, uncommitted | `.claude/scheduled_tasks.lock` (deleted), `.claude/settings.json` (modified) and 263 untracked files, all from before this work. Leave them |
| #5742 | OPEN, `98e33c8be3`, merge state CLEAN, CI 6 passed, 1 skipped |
| #5741 | MERGED (`dfe305999a`). CI on its last commit `dba50c7192`: 30 passed, 2 skipped |
| #5740 | MERGED (`caf5c36c55`) |
| Website `~/website/verifywise` | `main` at `2fd79ea1`, pushed, 0 unpushed. The user's own edits are still there: `app/user-guide/[collectionId]/page.tsx`, `scripts/validate-blog.js`, untracked files |
| Website production | Deployed (`dpl_CuBjBcPJ9ZmiNYZiZ9CoSFMpeHVv`). `/user-guide/shadow-ai/copilot-usage` and `/copilot-setup` answer 200 with the new text |
| Local services | Nothing listening on 3000, 5173, 8000, 8100, 5190, 3055 |
| Dev database `verifywise` | Newest migration `20261214150000`. The two from #5741 are not applied |
| My worktrees and scratch database | Removed |
| Agents, background tasks | None |

Gates for #5741, run locally:

- Servers: build without errors, format check clean, 1078 Copilot unit and route tests passed.
- Database suites: 53 isolation (RLS off), 297 Copilot (RLS on), 329 Copilot and user deletion (RLS off) before the review fixes. After them: 71 (notifications, purposes, connection) with RLS off and on, then 14 (notifications) with RLS off and on for the last commit.
- Clients: typecheck 0 errors, i18n strict 0 gaps in de/fr/es, format check clean, 672 tests passed on the affected pages.
- Migration down and up checked on a scratch database. Semgrep 1.178.0: 0 findings (some rules timed out on 3 large files).

For #5742: 35 guide tests passed, typecheck 0 errors, `split-api-endpoints.js --strict` exit 0 (1091 endpoints). Website: `npx tsc --noEmit` passed.

**Not verified:** the Notifications section in a browser, a real finding email, the feature against the real Microsoft tenant.

## What is done

- `37ff9c502f`, `60bd7c4e0f` (#5740): guide articles for setting up and using Microsoft 365 Copilot.
- `d2ba5d0518` (#5741): finding notifications, settings section, Admin-only access, reviewer list removed.
- `928b55239f` (#5741): the 4 code review findings.
- `dba50c7192` (#5741): small-team count uses current teams only (automated security review finding).
- `2fd79ea1` (website): guide synced from `dfe305999a`, pushed and deployed.
- `98e33c8be3` (#5742, open): Notification settings article mentions Copilot findings; API split script maps the Copilot endpoints.

## What is next

1. After #5742 is merged, sync and deploy the website. `vercel --prod` uploads uncommitted files, so use a clean worktree:
   ```
   cd ~/website/verifywise && git fetch github
   git worktree add --detach <scratch>/webclean github/main && cd <scratch>/webclean
   npm run sync:docs                # must now also say: content/api-docs/endpoints
   ln -s ~/website/verifywise/node_modules node_modules && npx tsc --noEmit
   git add content public && git commit && git push github HEAD:main
   mkdir -p .vercel && cp ~/website/verifywise/.vercel/project.json .vercel/
   npx vercel --prod --yes
   ```
   Then fast-forward `~/website/verifywise`, check `/user-guide/settings/notifications` and `/api-docs`, and remove the worktree.
2. When the user wants the local app current: pull `develop` in `~/verifywise`. `npm start` applies the migrations. Run `npm install` in Clients too; it was not rerun after #5739.

## Decisions already made: do not relitigate

- **Admins only for Copilot** (user): the Reviewer role must not reach it. Access, ownership of a sensitive use and notifications all need `organization.admin`. The reviewer list, its API and its table are gone.
- **Who is notified is configurable** (user): default is all Admins plus the owner of the sensitive use; people are added and removed in the extension's settings.
- **One message per person per check**, not per finding (my choice, the user was told and did not object): a first check could otherwise send dozens.
- **A finding is claimed before sending** (`notified_at`): a crash can lose a message but never repeat one. Findings from before the migration are not announced.
- **Pilot only**: the extension shows only for organizations in `COPILOT_USAGE_ORG_IDS` (`*` for all).
- The website's `CLAUDE.md` requires `npx vercel --prod` after a push (it is not connected to GitHub) and no PRs or branches there. That outranks the global "never `vercel --prod`".

## Traps and hard-won facts

- **Website check right after a deploy:** the new pages gave 404 for a short time while the domain switched. Recheck before debugging.
- **`sync:docs` prints a warning and keeps the old API reference** when the app has a new endpoint group that `scripts/split-api-endpoints.js` does not list. Every new swagger tag needs a line there.
- **Integration suites truncate all tables per test** and can be silent for many minutes. A 60 s hook timeout in the connection suite was machine load (average above 30), not a lock: it passed in 43 s on a rerun.
- **Another session ran `pkill -f vitest`** and stopped two runs (exit code 144). It said it will not do so again.
- **`swagger.yaml` inline schemas:** one brace too many makes `generate:swagger` print a parse dump, and a piped `tail` hides the failure. Read its output.
- Prettier warns about `scripts/split-api-endpoints.js`: existing style, outside the CI format checks.

## Open items

- Not blocking: look at the Notifications section in a browser and send one real email.
- Not blocking: findings have no list of their own yet, only a count on the Overview tab.
- Not blocking, user: replace the Anthropic test key.
- Not blocking, user, has a date: test Copilot file uploads and cancel the Microsoft trial **before 2027-01-12**.
- Kept on purpose: `~/verifywise-copilot-usage` and database `verifywise_it_copilot_usage` (live Microsoft test connection). `~/verifywise-5260` and `~/verifywise-file-report` belong to other work.
