# Session handover: 2026-11-02 PM

**Status:** Safe to stop. No subagent or background task is running. Next action: package `7a1fc3198..980325ca0` and run ONE scoped re-review of the final fix wave, then `/code-review`, Semgrep gate, ask the user before opening the syslog PR.

Supersedes `docs/session-handover-2026-11-02.md` (all its "next" items are done or decided).

## Verified state (checked at handover time)

| Item | State |
|---|---|
| `~/verifywise-syslog` (`feat/shadow-ai-syslog-listener`) | HEAD 980325ca0, pushed, 0 unpushed, tree clean (`.superpowers/` is git-ignored) |
| Fix-wave gates (agent report, not re-run by me) | Servers unit 550 suites / 8513 passed / 5 skipped; build, format-check, check:api-drift 0; integration 80/80 RLS off and 80/80 RLS on (listener, syslog config, ingestion x2, AI usage); Clients typecheck, i18n:audit:strict (0 gaps), format-check 0; ShadowAI vitest 220/220. Full output: `.superpowers/sdd/2026-11-02-shadow-ai-syslog-listener/final-fix-report.md` |
| Gates at 7a1fc3198 (from task reports, not re-run by me) | listener integration 28/28 RLS off + on (Task 4), develop-merge run 77 integration tests + unit 549 suites / 8463 passed; Clients ShadowAI vitest 216 passed, typecheck / i18n:audit:strict / format-check 0 |
| PR #5228 `fix/shadow-ai-ai-users-count` | MERGED by user (merge 516e6c42f, 2026-11-02 13:22 UTC). Develop CI on it: Backend, Frontend, Semgrep, Gitleaks success (CodeQL was still running) |
| PR #5227 `fix/shadow-ai-tool-registry` (fed873afa) | OPEN. All PR checks pass; local merge-tree onto 516e6c42f clean. User was told it is OK to merge |
| `~/verifywise-docs-schema` (`docs/shared-schema-corrections`, ce36cd1d3) | pushed, clean, no PR (user: "Not now") |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ 78ed2e1ec; only `.claude/scheduled_tasks.lock`, `.claude/settings.json` modified (do not commit) |
| Ports 3000/5173/8000/8100/6514 | all free |
| Scratch DBs | `verifywise_it_syslog` exists (used by syslog integration tests; keep until the branch is merged). Dev DB `verifywise` untouched |
| Subagents | none running (final fix wave finished and reported) |

## What is done

- Syslog plan Tasks 1–6 complete, each task-reviewed + fix rounds (ledger lines `Task N: complete`). Range 8f184d0b2..7a1fc3198.
- Develop (incl. #5228) merged into syslog branch at 4c6559447; #5228's ingestion changes ported into `Servers/services/shadowAiIngestion.service.ts`; final reviewer verified it faithful.
- #5227 registry fix branch merged into syslog branch at 110273eaa.
- PR #5227 (registry + model patterns + `ARRAY[:domains]::text[]`) opened; PR #5228 (one AI-usage definition, `is_ai_tool` trigger, idempotent rollups) opened and merged.
- Final whole-branch review (opus) done: With fixes (C1, I1, I2, I3, M1, M2, M4). Fix wave DONE and pushed: ae81e684a C1 key only first/last token or top-level JSON (two different valid keys at the ends → refused), 85e003fbb I1 field bounds, 38bb5ed1c I2 one query, f3ff79411 per-row width check (syslog skips bad row as `unparseable`; REST still 500 but before any write), cf96eb7f2 I3 `running`/`startError` in status + Settings message, fb1a7df99 M1 generation + M4 `resolveByIp` removed, 980325ca0 M2.

## What is next

1. (Fix wave is done; its brief is `final-fix-brief.md`, its report `final-fix-report.md`.) Weigh its concerns: lines with two different valid keys at the ends are refused; status endpoint reports whichever replica answers; I2 query unproven under a future tenant policy.
2. `bash ~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.0/skills/subagent-driven-development/scripts/review-package docs/superpowers/plans/2026-11-02-shadow-ai-syslog-listener.md 7a1fc3198 HEAD` (from `~/verifywise-syslog`), then one scoped re-review (`re-review-prompt.md`) of findings C1, I1 (+ detected_model/uri_path/per-row), I2, I3, M1, M2, M4. Residuals: park with rulings, no second fix wave.
3. `git fetch origin develop:develop` is not possible (develop not a local branch here); `/code-review` diffs against LOCAL develop, so run it with the branch target from `~/verifywise-syslog` after checking which base it uses.
4. Semgrep gate: venv `/private/tmp/claude-501/semgrep-venv` (1.178.0); `PATH=/private/tmp/claude-501/semgrep-venv/bin:$PATH semgrep scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop` from the worktree; capture semgrep's own exit code (not a pipe's).
5. Push (`git push`, background). If #5227 has merged, merge develop into the branch first.
6. SDD finish: collect every `Ruling:` line from the ledger into the final message ("Rulings I made"), then delete the plan workspace `.superpowers/sdd/2026-11-02-shadow-ai-syslog-listener/` only after the review is clean.
7. Ask the user before `gh pr create` (PR body: summary only, no test plan, unassigned, no AI mention; check `check:api-drift`).

## Decisions already made — do not relitigate

- Syslog identity = per-source key `vw_source=vwsl_{org}_{48hex}`; IP optional allow-list; IP-only self-hosted only, refused with multi-tenancy. Port 6514/TCP, TLS or opt-in plaintext, off by default.
- Key accepted only as first/last token of a line or top-level JSON member (final review C1 ruling).
- Drop reasons stay exactly five; shared sender IP in IP-only → `wrong_sender_ip`; queue overflow → `rate_limited`.
- `listActiveSyslogSourcesQuery` = one cross-org SELECT (table deferred from RLS) — revisit when a policy lands.
- Deferred to hosted rollout: per-org connection cap (M5), pg NOTIFY invalidation, failed-flush visibility (M3). Hosted needs ops TLS cert + TCP LB on 6514; docs say hosted syslog is not available yet.
- AI usage = events matched to a tool, stored as `is_ai_tool` set by a DB trigger; deleting a tool keeps history (user decision). Merged in #5228.
- Registry/model-pattern tables recreated in schema `verifywise`; shipped catalogue wins over legacy `public` rows; dead model patterns dropped (user approved separate branch).
- `docs/shared-schema-corrections`: no PR for now (user).
- Every SDD ruling with its cost is in the ledger `progress.md`.

## Traps and hard-won facts

- The app's `search_path` is `verifywise` only (`Servers/database/db.ts:135`): tables living in `public` are invisible to it. That is why the registry "existed" in dev but never worked.
- `ensureTenantTool` runs its INSERT even when the row exists; seeding tool rows doesn't avoid array-replacement bugs. Sequelize expands array replacements into value lists.
- Integration tests race fire-and-forget `evaluateRulesForBatch` against cleanup TRUNCATE: stub it (see `Servers/tests/integration/shadowAiToolRegistry.test.ts`); don't paper over with `jest.setTimeout`.
- RLS-on test runs don't prove policies (test DB user is superuser; no Shadow AI table has a tenant policy).
- A disabled button makes double-click tests pass vacuously; fire both clicks inside one `act()`.
- `domTranslator.ts` translates static text nodes at runtime, so i18n audit passes even when strings aren't wrapped in `t()`.
- `exit=$?` after `| tail` reports tail's exit code — capture the command's own code.
- `rm -rf` is blocked by a hook (test certs left in `/private/tmp/claude-501/syslogt/`; user can `! rm -r /private/tmp/claude-501/syslogt`).
- Subagents misreport occasionally: Task 6 fix report claimed a string was wrapped in `t()` when it wasn't; Task 2 implementer's first report was correct about a real 500 that looked implausible — verify claims in code either way.
- The Task 1 "fix" for decoy keys covered invalid decoys only; the final review found valid decoys still cross tenants. Security fixes need adversarial tests with VALID attacker inputs.

## Open items

| Item | Blocking? |
|---|---|
| Scoped re-review of the fix wave (7a1fc3198..980325ca0) | Blocks syslog PR |
| `/code-review` + Semgrep on syslog branch | Blocks syslog PR |
| #5227 not merged yet | No (syslog branch already contains it) |
| Deferred minors (full list in ledger `minor (deferred)` lines, triaged by final reviewer) | No |
| M3, M5, pg NOTIFY | Blocks hosted rollout only |
| Model detection only for Bedrock/Azure/Vertex/Gemini (body-carried models can't be detected) | No |
| AI-users leftovers: concurrent-batch duplicate new-user alert, alert department from first tool, Users/Departments tabs fixed at 30 days vs guide, advisor first-20 lookup, no `is_ai_tool` index | No |
| Registry leftovers: cold-cache SELECT stampede, per-event ensureTenantTool, migration scaffold duplication, demo-data catalogue (may still contain `x.com/i/grok`) | No |
| Hosted syslog ops (TLS cert, TCP LB 6514) | Blocks hosted rollout |
