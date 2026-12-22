# Session handover — 2026-11-18 — OSFI E-23 framework (#5442), upload 500s fix (#5446)

## Status
Safe to stop. Next action: watch CI on PR #5442 (head fbf1620477); if "Unit & Component Tests" shards fail again with no named test, re-run the failed jobs.

## Verified state
| Item | Value |
|---|---|
| `~/verifywise-e23` (feature/osfi-e23-framework) | HEAD fbf1620477, pushed (0 unpushed), tree clean |
| PR #5442 | OPEN, CI re-running on fbf1620477: 20 pending, 2 skipping at handover (not yet verified green) |
| PR #5446 (upload 415/413) | MERGED 2026-11-18T19:08:45Z |
| `~/verifywise-upload-errors` | HEAD 3709484c45 (merged branch), tree clean — can be removed |
| #5442 tenant-isolation fix (fbf1620477) | osfi-e23 + deferred-tables + coverage + matrix suites: 95 tests pass, with and without RLS_ENFORCEMENT_ENABLED=true; audit "status": "ok"; full tenant-isolation folder 58/60 suites (mrm-validations, mrm-findings hit 60s hook timeouts under load ~11–14; both pass alone 6/6); build + format-check clean (subagent-reported, not re-run by controller) |
| #5442 earlier gates (at 4aaf82e9d7) | Servers unit 735 suites / 12191 tests pass (with `NODE_OPTIONS=--max-old-space-size=6144`); Clients typecheck / i18n:audit:strict / format-check / build exit 0; Semgrep 1.178.0 0 findings |
| #5442 previous CI failure, unit shard 4/4 | exit 1 after "blob report written", no failing test named; shard passes locally (261 files / 2741 tests); same pattern on `feature/i18n-unused-keys-4c` run 44373341253 → CI-wide |
| Running processes | none (no agents, :3010 and :5183 free); user's :3000/:5173 untouched |
| Scratch DBs | none left (`verifywise_*e23*` query empty) |
| Website mirror | `~/website/verifywise/content/user-guide/` has uncommitted E-23 guide edits — do not publish before release |

## What is done
- Design + plan: 6aecaf5540, ee03e9cae6 (`docs/superpowers/specs/2026-11-18-osfi-e23-framework-design.md`, `docs/superpowers/plans/2026-11-18-osfi-e23-framework.md`)
- E-23 structure 16 groups / 83 items: a5d634b9ee, bdfe1aa115, c096407212
- Registration + integration tests: 99e0b7528c, 3d9fed168a
- Migration `20261118112519-add-osfi-e23-framework.js` + guard in `20261117140851`: fe779451b7
- Badge a1f78d5398 · docs/guide cb7ae162fd, 0a2dccdee9 · content pass + registry test 3768ac6057, e2d3abd1a0
- Own numbering, short card text, 2.2.5/3.1.5: 66c1982082 · /code-review fixes (loud guard, no-op down): 4aaf82e9d7
- Tenant-isolation coverage for `osfi_e23_requirements` + `__risks` (registry entry + `osfi-e23-requirements.isolation.test.ts`, deferred entries removed): fbf1620477
- PR #5442 opened; PR #5446 opened and merged (9a44ec8112, 5acecf584a, 3709484c45)

## What is next
1. `gh pr checks 5442 --repo verifywise-ai/verifywise` — expect tenant isolation green now. If unit shards fail with no named test again: `gh run rerun <run-id> --failed --repo verifywise-ai/verifywise`.
2. Optional: `git worktree remove ~/verifywise-upload-errors` (merged; check no processes first).
3. At release: What's new entry (de/fr/es title); publish the website guide mirror.

## Decisions already made — do not relitigate
- E-23 = organization-level bundled registry framework id 26; not use-case-level, not an Excel import.
- Two-level, 83 items (not ~15 coarse, not ~120 three-level).
- Paraphrased wording only (OSFI terms bar verbatim commercial reuse); OSFI numbering kept; English only.
- Name "OSFI E-23 Model Risk Management", version "2027"; short card description; full source line + URL in the MRM guide page.
- E-23 hides generic UI position prefixes via client constant `FRAMEWORKS_WITH_OWN_NUMBERING` (legacy `/api/frameworks` contract frozen).
- Phase-2 item keys = (group order_no, item order_no); append, never renumber.
- Migration `down()` is a no-op.
- Startup sync of bundled framework text → separate PR, later (memory `framework-struct-text-sync-todo.md`).
- SSO password-reset bug: user said **do not fix it** (2026-11-18). Root cause noted below only for reference.
- Never put customer/prospect info in anything on GitHub; never write a user's password/token from a screenshot or paste into any file.

## Traps and hard-won facts
- New org-scoped tables must get a tenant-isolation registry entry + hand-written isolation test; the deferred list's CI ceiling only shrinks. Local gates missed this because the full tenant-isolation folder wasn't run before the PR.
- Full Servers unit suite OOMs with default heap on this Mac → `NODE_OPTIONS=--max-old-space-size=6144`.
- `npm run test -- x --maxWorkers=2` drops the flag; use `npm run test:unit -- <pattern> --maxWorkers=2`. Never bare `npx jest`.
- Vite proxy hardcodes :3000; a scratch stack needs a temp config inside `Clients/` (delete after; it fails format-check).
- Playwright MCP browser can be locked by another session; use `Clients/node_modules/playwright` in a script.
- Framework evidence rejects `.txt` — use a PDF in UI tests.
- Bundled framework item text is copied into DB struct tables at migration; wording changes after release need a data migration until the sync PR lands.
- Item text written by agents: nobody but review agents has read all 83 E-23 items — worth a human skim before merge.
- A subagent claimed a scratch DB was "used by other sessions" — it was its own leftover.
- I wrote the user's real password (from a screenshot) into a brief file; deleted. Rule now in memory.

## Open items
- PR #5442 CI green — **blocking merge**, pending at handover.
- E-23 risks endpoint returns 200 `[]` (not 404) for another org's row — no data exposed; test pins it. Not blocking.
- Not blocking, listed in PR bodies: three unnumbered E-23 groups continue nearest principle numbering; malformed multipart upload still 500; AI Trust Centre logo accepts documents/videos (product call); framework drawer shows duplicate error toast on 4xx.
- SSO password reset (not to be fixed per user): `Servers/controllers/user.ctrl.ts` `resetPassword` calls `UserModel.createNewUser(..., _user.password_hash)`, which validates the stored hash as a plain password; SSO-created users have `password_hash` NULL → misleading "Password must contain…" 400.
- Git-ignored leftovers in `~/verifywise-e23/.superpowers/` (old SDD ledger dir, `e23-isolation/brief.md`). Harmless.
