# Session handover: 2026-11-02

**Status:** safe to stop. No subagent or background command of this session is running. Next action: fix the two open security findings on syslog Task 1 (ledger), run the Task 1 task review, then continue with Task 2. Ask the user whether to open a PR for `docs/shared-schema-corrections`.

Supersedes `docs/session-handover-2026-10-31-close.md` (everything in it is done: #5197, #5204 merged; worktrees 5187-5193 + mcp-oauth removed; 12 scratch DBs dropped).

## Verified state

| Item | State |
|---|---|
| `~/verifywise-syslog` (`feat/shadow-ai-syslog-listener`) | HEAD ae30bc4e6, pushed (tracks `origin/feat/shadow-ai-syslog-listener`), 0 unpushed, tree clean. `Servers` + `Clients` `npm ci` done |
| Syslog gates on ae30bc4e6 | `npm run test -- services/shadowAiSyslog`: 4 suites / 55 tests passed; Servers `npm run build` exit 0; `npm run format-check` exit 0. Clients gates not run (no Clients changes yet). Integration tests not run (none written yet) |
| `~/verifywise-docs-schema` (`docs/shared-schema-corrections`) | HEAD ce36cd1d3, pushed, clean. **No PR** (user has not been asked yet) |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ 78ed2e1ec; only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified (do not commit) |
| Release v2.6.6 | Published 2026-11-01, tag at 2da3f22d9 (master), build run 41358779505 success (all 14 jobs) |
| Processes | Ports 3000/5173/8000/8100/6514 not listening |
| Scratch DBs | none for syslog yet (`verifywise_it_syslog` is the name the plan uses; create on first integration run). Dev DB `verifywise` untouched |
| Subagents | none of this session's running. A **separate interactive session `verifywise-syslog-53`** started at handover time and was busy, apparently in the syslog worktree. Check what it is doing before dispatching into `~/verifywise-syslog`, to avoid two writers |

## What is done

- v2.6.6 released: #5205 chart bump, #5207 What's new entry + Start here blog list, #5206 develop→master, release + image build green.
- `verifywise-release` skill updated: every release gets a What's new entry (patches too) + Start here check; `gh release create` is blocked by the auto-mode classifier, hand the user the `!` command.
- `~/Desktop/VerifyWise_Technical_Questions.docx` answered (9 questions); the user is now editing it by hand. Q2, Q6, Q8, Q9 were corrected after rechecks (see Traps).
- Docs fix commit ce36cd1d3 on `docs/shared-schema-corrections`: CONFIGURATION_REFERENCE (what `MULTI_TENANCY_ENABLED` really does), SECURITY_HARDENING_GUIDE (GRANTs on schema `verifywise`, not `public`), share-links (single-table token lookup).
- Syslog listener: design 7f9b240a3, plan 8f184d0b2, Task 1 (pure framing/header/key/IP/parser modules) ae30bc4e6.

## What is next

1. Look at session `verifywise-syslog-53` (ListAgents) before touching `~/verifywise-syslog`.
2. Resume subagent-driven development: ledger `~/verifywise-syslog/.superpowers/sdd/2026-11-02-shadow-ai-syslog-listener/progress.md` is the source of truth (pre-flight scan, 2 rulings, Task 1 line). Next: Task 1 fix round 1 for the two security findings in the ledger (resume or re-dispatch the implementer with the brief + report file), then the Task 1 task review with `bash <sdd-scripts>/review-package docs/superpowers/plans/2026-11-02-shadow-ai-syslog-listener.md 8f184d0b2 ae30bc4e6` and the `task-reviewer-prompt.md` template; brief `task-1-brief.md`, report `task-1-report.md` in the same folder. Then Tasks 2–6, final whole-branch review, `/code-review`, Semgrep gate, ask before PR.
   - sdd scripts: `~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.0/skills/subagent-driven-development/scripts/`
3. Ask the user: open a PR for `docs/shared-schema-corrections`?
4. Still unanswered offer: fix Shadow AI "AI users" counting unmatched events (add `detected_tool_id IS NOT NULL` in `Servers/utils/shadowAiInsights.utils.ts:37-40` and `getUserActivityQuery` ~`:263`, like `:305` already does). User has not said yes.

## Decisions already made — do not relitigate

- **Syslog identity = per-source secret key** (`vw_source=vwsl_{orgId}_{48hex}` in every line), not IP. User: hosted customers on app.verifywise.ai need syslog during testing; "there should be a better identification option like keys/tokens". IP is only an optional allow-restriction; IP-only mode is self-hosted only and refused when `MULTI_TENANCY_ENABLED=true`.
- **Port 6514/TCP**, TLS via cert/key env, plaintext opt-in (`SHADOW_AI_SYSLOG_ALLOW_PLAINTEXT`), off unless `SHADOW_AI_SYSLOG_ENABLED=true`. User: "probably not on that port" (5514). No UDP.
- **User skipped brainstorming questions**; remaining calls are marked *my call* in the spec.
- **Every release gets a What's new entry, patches included** (memory `feedback_whats_new_every_release.md`).
- **v2.6.6 notes keep the AWS IAM MCP claim** (user said keep it) although the colleague's AWS test is unproven.
- Docx answers: plain, 1–2 paragraphs, humanized; facts checked against code.

## Traps and hard-won facts

- **The user guide promises a syslog listener (port 5514, Zscaler/Netskope/Squid/generic parsers) that never existed**; only config CRUD + Settings UI did. Don't trust `docs/user-guide-audit/shadow-ai/_verification.md`, it "verified" against config code only.
- **`MULTI_TENANCY_ENABLED` defaults to false everywhere** and only gates sign-up org creation on `app.ai`/`test.ai` hosts. SuperAdmin can create orgs on any server regardless. Data model is always shared-schema + `organization_id`.
- **Shadow AI stores every event, matched or not**; unmatched ones count in Insights "AI users" and User activity. My first docx Q8 answer ("ignored") was wrong.
- **The explorer agent was confidently wrong twice**: it said controls/policies have no link (policies DO have `policy_linked_objects` with control/risk/evidence types; UI only exposes Risks and Evidence tabs, `LinkedPolicyModal.tsx:225-242`), and its field-name grep missed the incident form's "Affected model"/"Model / system version" fields (`NewIncident/index.tsx:690,762`). Grep UI labels, not DB names.
- **Incident severity "Very serious" auto-starts the incident_response workflow** (`ai-incident-management.enum.ts:24`, `workflows/triggers.ts`).
- **No REST ingestion tests existed**; plan Task 2 writes a characterisation test before extracting the service.
- **Listener cross-org lookups run outside request context** (like nightly jobs); flushes must `SET LOCAL app.current_org` so `RLS_ENFORCEMENT_ENABLED=true` works (`middleware/rls.middleware.ts:91-93`).
- `/code-review <branch>` diffs against LOCAL `develop`; fast-forward it first (`git fetch origin develop:develop`).
- `rm -rf` is blocked by a hook; LibreOffice is not installed (use `qlmanage -t` for a docx preview, first page only).

## Open items

| Item | Blocking? |
|---|---|
| Syslog Task 1 task review not run; Tasks 2–6 not started | Blocks the syslog PR |
| **Task 1 security findings (open, Important):** `vw_source=` inside a URL query wins the key match and drops the line (detection evasion, `sourceKey.ts` KV_FIELD_RE); KV parser splits on `|` everywhere and first duplicate key wins (field injection, `parsers.ts` KV_PAIR_RE). Details and fix direction in the ledger | Blocks Task 1 completion |
| Implementer's Task 1 judgment calls (squid no action, RFC 3164 year inference, extra parser leniency) for the reviewer to weigh | No |
| `docs/shared-schema-corrections` PR not opened (needs user yes) | No |
| Shadow AI user counts include non-AI traffic (fix offered, no answer) | No |
| Policy ↔ control link exists in API but has no UI tab | No, product gap |
| Colleague's AWS MCP Server test (`initialize: 200`) | Blocks relying on AWS IAM only |
| Hosted syslog needs ops: TLS cert + TCP load balancer for 6514 on app.verifywise.ai | Blocks hosted rollout, not the PR |
