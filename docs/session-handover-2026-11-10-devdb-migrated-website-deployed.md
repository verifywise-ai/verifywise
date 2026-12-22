# Session handover: 2026-11-10, dev DB migrated, website training guide deployed

Supersedes `docs/session-handover-2026-11-10-training-merged-inna-prs.md`. That file's Decisions and Traps still hold. Its What is next items 1 (migrations half) and 2 are done.

**Status:** Safe to stop. Nothing running. Next action: get a sender address (`EMAIL_ID`) and recipient from the user, then send one real training assignment email and one reminder.

## Verified state

| Item | Value |
|---|---|
| `origin/develop` | `e654dc800` (unchanged this session) |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, 37 behind origin, 0 unpushed. Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified (not by this session) |
| Worktree `~/verifywise-devmigrate` | NEW this session. Detached at `e654dc800`, clean, `Servers/` has `npm ci` + a copy of `Servers/.env`. Kept for the email test. `Clients/` NOT installed |
| Other worktrees | `verifywise-ai-apps-bulk`, `verifywise-evidence-ai`, `verifywise-ll144-int`, `verifywise-ll144-review`: pre-existing, untouched |
| Dev DB `verifywise` | Migrated to develop: 215 rows in `SequelizeMeta`, latest `20261109183215-training-reminder-notification-types.js`, `db:migrate:status` 0 down. Also still has the LL144 bias-audit migrations (`20261014120*`) and an orphan `20260824215304-add-dora-fields-to-vendors.js` not on develop |
| DB backup before migrating | `docs/verifywise-dev-pre-migrate-2026-11-10.dump` (25 MB, `pg_dump -Fc`; restore with `pg_restore`) |
| Website repo `~/website/verifywise` | `main` @ `2384611e`, 0 unpushed, no tracked changes |
| Website production | Deployed by the user: `dpl_Cs952vPPe8eznmZYZf5iDxRgYWKG`, READY, aliased to https://verifywise.ai |
| Ports 3000, 5173, 8000, 8100 | 0 listeners |
| Subagents / background tasks | None |
| Disk | 84 GB free |

Gates: no VerifyWise code changed this session, so the repo's gates were not run. Website: `npx tsc --noEmit` gave 0 errors outside the untracked `remotion/` folder (errors inside it are pre-existing: missing remotion packages).

## What is done

- Dev DB: 21 pending develop migrations (2026-10-28 → 2026-11-09) applied from `~/verifywise-devmigrate/Servers` with `npx sequelize db:migrate`, after a `pg_dump` backup.
- Website `2384611e` "Update user guide for training assignments" (`training-tracking.ts` identical to develop's `shared/user-guide-content` copy, plus `userGuideConfig.ts` keywords), pushed to `github/main`, deployed to production.

## What is next

1. Real training email test (blocking before telling the customer). `Servers/.env` has `RESEND_API_KEY` but no `EMAIL_ID`; `Servers/services/emailService.ts:57` throws without it. `EMAIL_PROVIDER` is unset and defaults to resend (`services/email/providers/EmailProviderFactory.ts:163`). Ask the user for a sender on a Resend-verified domain and a recipient (likely `gorkem.cetin@verifywise.ai`). Then in `~/verifywise-devmigrate`: add `EMAIL_ID` to `Servers/.env`, `cd Clients && npm ci`, start backend + frontend, create an assignment (triggers the email) and trigger a reminder.
2. While the stack is up: the optional browser checks left from the previous handover (Logs table, Evals Datasets/Arena/Models/Templates tables, hover states, Add framework modal).
3. After that, remove `~/verifywise-devmigrate` (`git worktree remove`), checking for running processes first.
4. At release time: "What's new" entry covering training assignments; customer sheet row 10 → "Available" (groups #5253 stay open).
5. Optional, user's choice: add the auto-mode settings entries for website deploys (text in this session's chat; summary under Traps).

## Update (later session, same day)

- **Item 1 correction:** `RESEND_API_KEY` is the literal placeholder `dummy` in both `~/verifywise/Servers/.env` and `~/verifywise-devmigrate/Servers/.env`. So the real send needs a real Resend key as well as `EMAIL_ID`. Asked the user, who chose **skip for now**. Item 1 stays open, and so does item 3 (worktree kept for it).
- **Item 2 done** (browser checks on the worktree stack, develop `e654dc800`): Logs table (Admin, `/event-tracker/logs` renders; no redirect), Evals Datasets / Templates / Models / Arena tables, row hover, Add framework modal (Frameworks → Manage frameworks → Add/remove frameworks; Add `#13715B` → hover `#0F5D49`, Remove red outline + faint red hover, 4px, ~30px). 0 console errors. Nothing clicked that writes data.
- Pre-existing issues found, NOT from #5301/#5305, not fixed:
  - Logs table FUNCTION/FILE columns always show "-": server lines are Winston format, so `LogsTable/index.tsx:88` fallback runs and the structured fields stay packed in DESCRIPTION.
  - Arena table contestant chips are coloured by position (`ArenaTableBody.tsx:134`: info, error, success…), so the 2nd contestant is always red, even when it is the winner (B4). Same before `1bda066c9`.
- Worktree changes: `Clients/` now has `npm ci`; `EvalServer/.env` and `EvalServer/src/.env` copied from main checkout plus `AI_GATEWAY_INTERNAL_KEY` (from `AIGateway/.env`). Develop's EvalServer refuses to start without it (`EvalServer/src/app.py:142`). EvalServer alembic already at head `g20260506000000`.
- All servers stopped afterwards; ports 3000/5173/8000/8100 free.

## Decisions already made (do not relitigate)

- Migrating all 21 develop migrations onto the dev DB (not just the 2 training ones): handover said migrate; a backup was taken first.
- Website: commit and push directly to `main`, then `npx vercel --prod` (website `CLAUDE.md` overrides the global "never vercel --prod" rule for that repo only).
- Training email recipient/sender are the user's call; do not pick a sender address.

## Traps and hard-won facts

- The previous handover said the dev DB lacked only the 2 #5306 migrations. Wrong: it was 21 behind. Always diff `SequelizeMeta` against `git ls-tree origin/develop Servers/database/migrations/`.
- Website git remote is named `github`, not `origin`. `git push origin main` fails, and piping it through `tail` hides the error behind exit 0.
- The `vercel --prod` block came from the auto-mode classifier, not permission rules (`Bash(npx *)` is already allowed in `.claude/settings.local.json`). The classifier also blocks Claude editing any `settings*.json` (Self-Modification), so the user must add `autoMode.allow` entries themselves.
- Background deploy output: `npx vercel --prod` takes more than 120s; it finished fine in the background.

## Open items

| Item | Blocking? |
|---|---|
| Real training emails never sent; `EMAIL_ID` missing locally | Blocks telling the customer |
| `~/verifywise-devmigrate` worktree left in place | No; remove after the email test |
| Main checkout's LL144 branch is 37 behind origin and runs against the now-newer dev DB schema | No; additive migrations, untested |
| Browser checks from previous handover | No |
| #5140 LL144: 8 unverified review findings | Deferred by user |
| #5260: groups (#5253), AI app picker, advisor tools | Future work |
