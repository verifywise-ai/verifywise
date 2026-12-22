# Session handover — 2026-11-23 — vendors audit PRs (A–G)

## Status
Safe to stop. No agents or background jobs running. Next action: vendors PR G pass 2 (backend), then `/code-review` → push → open PR G.

## Verified state (2026-11-23)
| Item | Value |
|---|---|
| PR G worktree | `~/verifywise-vendors-conventions`, branch `fix/vendors-conventions`, HEAD `669b74a57d`, tree clean |
| Unpushed | 1 commit (`669b74a57d`); branch not on origin yet |
| Base | `origin/fix/vendors-page` (`6e900e1209`) = PR #5500, now MERGED into develop |
| Typecheck (Clients, PR G) | exit 0 (re-run by me) |
| Other gates for `669b74a57d` | reported by the pass-1 agent, NOT re-run by me: i18n:audit:strict 0 gaps (6781/6781 de/fr/es), format-check clean, vitest 14 files / 118 tests passed, noHexInScreens 2/2 |
| Dev servers | none on :3000 / :5173 |
| node_modules | Clients and Servers in PR G worktree are SYMLINKS to `~/verifywise-vendor-history/*/node_modules` (never run Vite there) |
| Website (`~/website/verifywise`, remote `github` main) | pushed, NOT deployed: 61df6591, 986b93d8, 826e5e35, 041f9f16 |

## What is done
- Vendors A–C: #5470, #5471, #5472 merged.
- PR D #5477 merged (advisor vendor writes via services). Auditor rule split out → #5492 merged.
- PR E #5494 merged (review reminder sweep: every automation/action, UTC days, per-org/automation/vendor catch, tz UTC scheduler, review date stored at noon UTC).
- #5495 merged (risk-management toolbar layout).
- PR F #5500 merged (Vendors page: distinct risk counts, filters, exports, forms, optional review date, pending/rejected links kept, riskLinks.edit/review UI gating).
- Guide mirrored to website for #5477, #5494, #5500.
- PR G pass 1: `669b74a57d` — vendor screen conventions (55 new i18n keys, 9 runtime strings → t()/fill(), sentence case, tokens, 34 spacing values, LazyFallback) + guide (new article `risk-management/vendor-risk-list`, wired in content/index.ts, userGuideConfig.ts, guideRouteMap `/vendors/risks`).

## What is next
1. In `~/verifywise-vendors-conventions`: `git fetch origin && git merge origin/develop` (base PR merged).
2. PR G pass 2 (backend), scope:
   - `notifyVendorReviewDue` (`Servers/services/inAppNotification.service.ts` ~1065) uses literal title/message/email subject → `titleKey`/`messageKey`/`subjectKey` + vars, en/de/fr entries (Servers/CLAUDE.md rule).
   - Swagger drift V-L9: riskSuggestions path param, VendorRiskInput all-required, missing frameworks/is_deleted, no 403/404. Swagger is GENERATED: fix the source annotations, then `npm run generate:swagger` and `npm run generate:endpoints` (never hand-edit swagger.yaml).
   - `docs/technical/domains/vendors.md` drift (component names, demo vendors editable per decision 4, riskSuggestions).
   - Optional: `docs/technical/guides/design-tokens.md` says MUI spacing base 8px; theme is 2px.
3. `/code-review high` on the branch (commit first; don't run while tests run there), fix findings, Servers+Clients gates, Semgrep (`.../6333778b-.../scratchpad/semgrep-venv/bin/semgrep --metrics off --error --baseline-commit origin/develop`), push, open PR (no test plan, unassigned).
4. After merge: mirror `risk-management/vendor-management.ts`, `vendor-risks.ts`, NEW `vendor-risk-list.ts` to website — check website `content/index.ts`/config for registration (website index.ts has website-only lines; never copy blindly).
5. Then incidents PRs (rest of A: approve-only incident.approve for Admin+Reviewer, Reviewers lose incident.edit, server sets approver/date, Home hides Auditor-assigned; then B–F). Audit: memory `incidents-audit-2026-11-22.md`.

## Decisions already made — do not relitigate
- User chose "go with all" on both vendors and incidents audit recommendations.
- Review reminders: Reviewed vendors follow the Home queue rule (dropped only after the date passes), NOT "skip all Reviewed" — would kill next-cycle reminders. User accepted in PR #5494.
- Reminders stay automation-only; no automation → no reminder.
- Review date: stored at noon UTC on the picked day; optional, clearable; server no longer defaults to now.
- Demo vendors stay editable (decision 4).
- "Remove link" is gated on riskLinks.review (server treats it as a status PATCH); Reviewers can remove but not create links.
- Auditor advisor allowlist = notification mark-read only (#5492).

## Traps and hard-won facts
- `GET /api/vendorRisks/all` returns one row per (risk, use case); always dedupe via `distinctVendorRisks` (Clients/src/application/utils/vendorRiskRows.ts).
- Theme spacing unit is 2px (`gap: 2` = 4px), not 8px.
- `i18n:audit:strict` only sees `label="…"` props and single-line JSX text; it misses ternaries and template literals.
- `npm run test:unit -- vendor` matches the whole suite when the worktree path contains "vendor".
- `projectDeleteV1.route.test.ts` times out under full-suite load; passes alone (14/14).
- `/code-review` can hard-reset a worktree: commit before running it, never during tests.
- `gh pr edit` fails on this repo; use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.
- Playwright MCP browser may be locked by another session; use a headless node script with `~/verifywise-vendor-history/Servers/node_modules/playwright`.
- Compound shell commands with `rm -rf` get denied; use plain single commands.

## Open items
- PR G pass 2 not started (blocking PR G).
- None of PR F/#5495 was checked in a real browser (non-blocking; ask user to eyeball /vendors and /risk-management).
- Untracked fallback brief may remain at `~/verifywise-vendors-conventions/.superpowers/vendors-g/pass1-brief.md` (obsolete; delete with user OK).
- Follow-ups from #5492: advisor tools with no requester check for any role (task status, note update/delete, graph view, PMM responses/flag); approval-needing identity tools run as the approver; custom read-only roles not covered. For module audits.
- Worktrees kept (ask before removing): verifywise-vendor-history, -devcheck, -vendor-reminders, -risk-toolbar, -vendors-page, -vendors-conventions.
- Website commits pushed but not deployed (user deploys).
