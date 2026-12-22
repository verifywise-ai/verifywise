# Session Handover — 2026-07-23

**Read this first on resume.** Big session: shipped an AI Agents module overhaul, an Agent Control (runtime governance) feature, and fixed CI on two security PRs. Two PRs merged, one still open.

---

## TL;DR — what shipped

| PR | What | Status |
|----|------|--------|
| **#4319** | AI Agents module overhaul (detail page, lifecycle, multi-owner, rename, etc.) | ✅ **MERGED** to develop |
| **#4320** | Agent Control: per-agent policy scope + decision provenance + per-agent activity view | ✅ **MERGED** to develop |
| **#4304** | Security branch (`mo-374-jul-20-advanced-security-scanning`) — I fixed its Trivy + ZAP CI | 🟡 OPEN, my fixes pushed, Trivy/ZAP re-running (pending at handover) |

Both my feature PRs are merged. #4304 is the security-branch author's PR; I only fixed its 2 remaining CI reds.

---

## The customer context (why we built all this)

Customer asked (in stages) about governing AI agents. Two planes:
1. **Inventory / accountability plane** → the AI Agents module (#4319)
2. **Runtime governance plane** → Agent Control in the AI Gateway (#4320)

Their explicit asks and where they stand **after both PRs merged**:
- **AI Agents intake (process, features, lifecycle)** → ✅ #4319 (detail page w/ lifecycle stepper, ownership, activity)
- **Agent ownership** → ✅ #4319 (multi-owner, junction table)
- **Agent visibility (logs, metrics)** → ✅ existed + #4320 added the per-agent activity view
- **Agent controls (restrict a specific agent's tools/actions)** → ✅ #4320 added per-agent policy scope (was org-wide only)
- **Guardrails** → ✅ PII/content-filter/prompt-injection/require-approval, block/mask; #4320 made them per-agent scopable

**Honest caveats to NOT over-promise in the demo:**
- Guardrail types are a fixed set (no custom/plugin guardrails, no 40-template catalog).
- PII is English-only (Presidio default; de/fr/es PII is a known TODO).
- No path/destination-aware gating (block by content, not by target file like `.env`).
- These are nice-to-haves, not gaps in the 3 asks.

---

## #4319 — AI Agents module (MERGED)

Branch `feat/agent-discovery-empty-state-manual-add`. 7 commits. Detail in [[ai-agents-pr4319]] memory.

What it delivered: empty-state "Add agent" button, rename "Agent discovery" → **"AI Agents"**, manual-vs-synced distinction, model names in link dropdown, full **detail page** at `/agent-discovery/:id` (LifecycleStepper Added→Under review→Confirmed→Active +Rejected branch with per-stage owner; Ownership & capabilities; Activity timeline from `agent_audit_log`), table Status aligned to lifecycle vocab, stale tooltip, and **multi-owner** (migration `20260723091704-create-agent-primitive-owners.js` junction table, `owner_id` stays primary).

**KEY LESSON (cost an hour):** #4319 was originally mis-based on the ENTIRE security branch #4304 (106 commits) instead of develop → all CI red. Fix was `git rebase --onto origin/develop <first-feature-commit>^ <branch>` then force-push. **Always check `git rev-list --count origin/develop..HEAD` before diagnosing a feature branch's CI — a bloated count = mis-basing.**

---

## #4320 — Agent Control runtime governance (MERGED)

Branch `feat/agent-control-per-agent-policy` (off develop). 2 commits. Closes the 3 runtime gaps.

**AIGateway (Python) — migration a0009** (`AIGateway/src/database/migrations/versions/a0009_agent_policy_scope_and_provenance.py`, already applied to local DB):
- `applies_to_agent_keys INTEGER[]` on `ai_gateway_mcp_guardrail_rules` (empty = org-wide).
- `matched_rule_id` + `matched_rule_name` on `ai_gateway_mcp_audit_logs`.

**Backend logic:** `scan_tool_input` + `check_require_approval` now filter rules by agent key; hook records the matched rule on block/approval; CRUD + router read/write/validate the new fields. New endpoint `GET /mcp/audit/agent/{agent_key_id}` (in `mcp_audit.py` router/crud) returns one agent's summary + per-tool + recent activity.

**Frontend:** "Applies to agents" multi-select in MCPGuardrails rule form; "Blocked by rule X" callout in MCPInvocationDrawer; new `AgentActivityDrawer.tsx` opened from an "Activity" action on each Agent-keys row.

All new params default to empty → backward compatible. AIGateway pytest are integration tests (need live stack + creds; can't run locally — `VW_PASSWORD not set`).

---

## #4304 — security branch CI fixes (OPEN, my fixes pushed)

Branch `mo-374-jul-20-advanced-security-scanning`. NOT my PR — I only fixed its 2 remaining CI reds. Latest commit `31283e9fd`.

**ZAP → FIXED (was green).** `.zap/rules.tsv` used invalid levels LOW/MEDIUM/HIGH (zap-baseline only accepts PASS/IGNORE/INFO/WARN/FAIL) → aborted exit 3. Remapped: accepted→IGNORE, report-not-fail→WARN.

**Trivy IaC → 3-layer fix (pending at handover):**
1. Only HIGH was `AVD-DS-0029` in `Servers/node_modules/bcrypt/Dockerfile` (vendored) → added `skip-dirs: node_modules,**/node_modules,.claude`.
2. `.trivyignore` wasn't loaded by the action → added `trivyignores: '.trivyignore'` input.
3. SARIF-format step computed exit code on UNfiltered result (trivy-action quirk with `limit-severities-for-sarif` + `exit-code`) so ignored findings still failed → **made the table step the gate (exit-code 1, honors ignorefile) and the SARIF step upload-only (exit-code 0, if: always())**.

Verified with the EXACT CI Trivy version (v0.70.0, installed at `/tmp/trivybin/trivy`): table gate exits 0 with the ignorefile. **On resume: check if #4304 Trivy went green.** If still red, pull the fresh finding — but the local repro is clean, so it should pass.

**Note on #4304 CI in general:** the security scanners (Semgrep/Trivy/ZAP/CodeQL/npm-audit/tenant-isolation) exist ONLY on this branch, not develop (develop has 8 workflows, none of these). That's why they only appear on #4304 and appeared (wrongly) on the mis-based #4319.

---

## Local app state

All 3 services UP on the agent-control code (I restarted the gateway this session):
- Backend :3000 ✅ · Frontend :5173 ✅ · **AI Gateway :8100 ✅** (was the only one down; started with `cd AIGateway && source venv/bin/activate && cd src && uvicorn app:app --port 8100`).
- Backend needs `DB_APP_PASSWORD` in `Servers/.env` (present) or the RLS migration crashes it.
- a0009 migration applied to local DB.

**Demo org = org 2** (`demo-admin@verifywise.local` / `DemoAdmin#1`). Renamed admin → **Dr. Gorkem Cetin**; added real-named team (Sarah Chen, Miguel Torres = admins; Aisha Khan, David Okafor = editors). 8 agents (6 Azure-synced + 2 manual) w/ multi-owners + audit trail; 9 named models. All folded into untracked `Servers/scripts/seedDemoData.ts` (run with `npx ts-node --files scripts/seedDemoData.ts [--reset]`, needs backend up).

---

## Loose ends / next steps

- **Watch #4304 Trivy** — should go green with the table-gate fix; verify on resume.
- **CivicOne / other repos** — untouched.
- Local backup branch `backup/agent-discovery-preRebase` can be deleted once #4319 is confirmed stable (it's merged, so safe to drop).
- If demoing Agent Control: story = discovery → scope a policy to ONE agent → agent tries blocked action → provenance names the rule → per-agent activity view. All work on develop now.
- The `feat/agent-control-per-agent-policy` and `feat/agent-discovery-empty-state-manual-add` local branches can be deleted (both merged).
