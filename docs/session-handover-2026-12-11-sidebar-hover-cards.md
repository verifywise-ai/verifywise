# Handover: sidebar hover cards, PR #5700 (2026-12-11)

## Status
Safe to stop. Next action: watch PR #5700 CI on head `937ab282bc` and fix any failure. Never merge it yourself.

## Verified state (checked 2026-12-11)
| Item | Value |
|---|---|
| PR | https://github.com/verifywise-ai/verifywise/pull/5700, OPEN, base develop, MERGEABLE, unassigned |
| Branch / head | `feature/sidebar-hover-cards` / `937ab282bc`, pushed, 0 unpushed |
| Worktree | removed (`~/verifywise-hovercards`); recreate with `git worktree add ~/verifywise-hovercards feature/sidebar-hover-cards` and its own `npm ci` in Clients |
| CI on `937ab282bc` | just started: 2 pending, 1 skipping when checked. NOT seen green |
| Clients vitest (UnifiedSidebar, Sidebar, UserGuide) | 11 files, 343 tests passed at `609571ede8`; UserGuide 4 files / 35 tests passed at `937ab282bc` |
| Clients typecheck / eslint --quiet / format-check | pass at `609571ede8` |
| `npm run i18n:audit:strict` | de/fr/es 7661/7661, 0 gaps |
| Semgrep 1.178.0 (baseline origin/develop) | exit 0 at `71710fd3a7`; not rerun after (row fixes + guide text only) |
| /code-review medium | run on `71710fd3a7`: 2 important + 3 nits, all fixed in `609571ede8` (details below). Not rerun on the fix commits |
| Browser check | NOT done. No local backend/frontend running (ports 3000/5173/8000/8100 closed); starting them touches the dev DB with the demo org |
| Website mirror | `~/website/verifywise/content/user-guide/content/getting-started/dashboard.ts`: +4 lines, uncommitted (house workflow: never commit the website from here) |
| Design canvas | https://claude.ai/artifact/SkipfA4MkGu2C7k1aFcBFK (options A/B/C; user chose B) |

## What is done
- Feature: `navCards.ts` (18 top-level items: text + guide article), `NavHoverCard.tsx`, `hoverCard` prop on `SidebarItemRow`, `userGuideWebUrl()` helper, de/fr/es in `common`, guide paragraph, tests: `71710fd3a7`
- Review fixes (describeChild, close on click, 100 ms delay when collapsed, disabled-row span, keyboard claim dropped from guide): `609571ede8`
- Guide file restored to develop's formatting + the one paragraph: `937ab282bc`
- Brief sent to the session "MCP enablement check" (the user named it as the Checkmate terminal) to build similar cards in Checkmate. No reply seen.

## What is next
1. `gh pr checks 5700 --repo verifywise-ai/verifywise`; on failure `gh run view <run> --log-failed`. An unrelated failure gets root-caused against develop first.
2. Optional before merge: a real-browser look (hover "AI risks", wait 0.5 s; collapse the sidebar and hover an icon).
3. After merge: nothing to clean up (worktree already removed); the website mirror goes live with the user's website push.

## Decisions already made: do not relitigate
- Option B (dark card, PostHog-like) chosen by the user from the canvas.
- Main link opens the IN-APP guide (`useUserGuideSidebarContext().open("collection/article")`); the website link is secondary. Reason: works self-hosted/offline, matches the running version.
- Cards on the 18 top-level rows only; sub-items get none (tested).
- Strings live in `common` (always loaded; the sidebar is on every route). "Read the guide" reuses `changeNotice`'s identical translation (also always loaded).
- Keyboard users can open the card (focus) but not reach its links (portal tooltip); the guide no longer claims otherwise. A focusable popover was judged out of scope.
- The user approved opening PR #5700 explicitly.

## Traps and hard-won facts
- **Running the Clients Prettier on `shared/user-guide-content` rewrites the guide's single-quote style** (425 lines in one file). Never `prettier --write` files under `shared/`; edit them by hand. Caught only by the website-mirror diff size.
- The i18n audit's `description:` property regex has no apostrophe in its character class: a `description: "…didn't…"` string is cut at the `'` and reported as a gap. Reworded to "did not".
- MUI Tooltip with a node `title` and no `describeChild` sets `aria-labelledby`, replacing the row's accessible name (and the count chip in it).
- An interactive Tooltip stays open over the new page after a click unless `open` is controlled.
- Card copy must be checked against the guide/code: a draft example claimed a per-team AI Gateway budget; it is one monthly limit across all endpoints.

## Open items
- PR #5700 CI on `937ab282bc` not yet seen green. **Blocking for merge.**
- No browser check of the card. Not blocking (tests cover behaviour), but worth one look.
- /code-review not rerun on `609571ede8`/`937ab282bc`. Not blocking.
- Checkmate cards: brief delivered to "MCP enablement check"; that session's result unknown.
- Possible follow-ups: cards for sub-items; a focusable card so keyboard users reach the links; a user setting to turn cards off.
