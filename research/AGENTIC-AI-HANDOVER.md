# Agentic AI Feature — Handover Document

> **Created:** 2026-06-15
> **Status:** Phase 0 shipped (PR #4078 merged to develop). Phases 1–3 planned, not started.
> **Owner context:** VerifyWise MCP Gateway / AI Gateway — the "agent control panel" initiative.

This document is a complete record of the agentic-AI / agent-gateway work done in this session, the competitive research behind it, the strategic direction, and the concrete roadmap. Read this top-to-bottom to resume the work without re-deriving anything.

---

## 1. TL;DR — what this is

We are building VerifyWise's answer to the emerging **"AI agent control panel"** category: a self-hosted layer that intercepts every tool call an AI agent makes and approves / denies / logs it. VerifyWise already has the ingredients (an MCP gateway, a guardrails engine, agent keys, a budget engine, and a compliance platform). The MCP gateway was a **v1 proxy with broken/unwired features**; this session **repaired it (Phase 0)** and produced a verified plan for extending it.

**Strategic decision (locked in by the user):** Start small. Do **not** rebuild a huge platform like Preloop. Fix what we have, then add the one capability the market actually demands (native pre-tool hooks), keeping compliance as the moat.

---

## 2. What we shipped — Phase 0 (MERGED)

**PR #4078** — "Repair MCP gateway approval, guardrails, and audit gaps" — **merged to develop** (commits `5c4993874` + `99d6aed11`).

Phase 0 fixed real bugs that made existing MCP-gateway features non-functional. All four fixes were code-reviewed (multi-agent), and the whole thing was **tested end-to-end against the live gateway + DB** (real HTTP calls, real upstream MCP server, real notifications).

### Fix 1 — Wired the dead guardrails
- `CircuitBreaker` and `check_anomaly` existed in `AIGateway/src/services/mcp_guardrail_service.py` but were **never called**. Now wired into the tools/call path in `AIGateway/src/routers/mcp_proxy.py`.
- **Important correctness detail (caught in review):** the circuit breaker only counts genuine *transport* failures, NOT tool-level errors. `forward_tool_call` raises `ValueError` for a normal JSON-RPC `{"error": ...}` envelope (e.g. "file not found"), so the proxy does `except ValueError: raise` (no failure recorded) and `except Exception: record_failure(); raise`. Without this, a misbehaving agent could trip the breaker and DoS a healthy server org-wide.
- Anomaly detection moved to fire **only on forwarded calls** (after the approval/guardrail/breaker gates), so denied/blocked/poll-retry calls don't inflate the rate metric or poison the EMA baseline.

### Fix 2 — Fixed the approval notification gap
- Previously a pending approval produced **no notification at all** (poll-only on the agent side, manual-refetch on the human side).
- Added `notify_approval_pending` (`AIGateway/src/utils/notifications.py`) → Express `routes/internal.route.ts` (`approval_pending` case) → `Servers/services/aiGateway/aiGatewayNotifications.ts` `notifyApprovalPending` (in-app only, no email).
- New `NotificationType.AI_GATEWAY_APPROVAL_PENDING` enum value.

### Fix 3 — Argument-scoped approvals (the security fix)
- **Bug:** `get_approved_request` / `get_pending_request` matched on `(org, agent_key, tool_name)` only — arguments were stored but ignored. Approving `write_file` to `/tmp` once authorized `write_file` to `/etc/passwd` forever.
- **Fix:** new `AIGateway/src/utils/mcp_arguments.py::hash_arguments()` (canonical JSON → SHA-256). Approvals now carry an `arguments_hash`; lookups match on it. Migration `a0005_add_approval_arguments_hash.py` adds the column + index.
- **Verified e2e:** approving args A executes for args A, still blocks args B.

### Fix 4 — Live approval UI
- `Clients/src/presentation/pages/AIGateway/MCPApprovals/index.tsx` now polls the pending list every 10s (paused when `document.hidden`), so new requests appear without manual refresh.

### Fix 5 — Notification enum migration (found by e2e testing)
- E2e testing surfaced a **pre-existing latent bug**: the TS `NotificationType` + `NotificationEntityType` enums declared the `ai_gateway_*` values and `ai_gateway` entity type, but the **Postgres enums were never extended**. Every AI-gateway notification (budget, guardrail, config-change, approval) was failing silently at INSERT.
- Migration `Servers/database/migrations/20260615161419-add-ai-gateway-notification-types.js` adds all 6 `ai_gateway_*` type values + the `ai_gateway` entity_type.

### Files touched (Phase 0)
```
AIGateway/src/routers/mcp_proxy.py                       (circuit breaker, anomaly, arg-hash, notify)
AIGateway/src/crud/mcp_approvals.py                      (arg-hash in create + lookups)
AIGateway/src/utils/notifications.py                     (notify_approval_pending)
AIGateway/src/utils/mcp_arguments.py                     (NEW — hash_arguments)
AIGateway/src/database/migrations/versions/a0005_add_approval_arguments_hash.py  (NEW)
Servers/domain.layer/interfaces/i.notification.ts        (AI_GATEWAY_APPROVAL_PENDING)
Servers/routes/internal.route.ts                         (approval_pending case)
Servers/services/aiGateway/aiGatewayNotifications.ts     (notifyApprovalPending)
Servers/database/migrations/20260615161419-add-ai-gateway-notification-types.js  (NEW)
Clients/src/presentation/pages/AIGateway/MCPApprovals/index.tsx  (polling)
```

---

## 3. What VerifyWise's MCP gateway actually has TODAY (code-verified)

This is the corrected, audited reality (an earlier draft over-claimed; this is the truth after a line-by-line audit of `AIGateway/src`):

| Capability | Status | Notes |
|---|---|---|
| Approve/deny/log tool calls | **HAVE** | Per-tool `requires_approval` boolean. After Phase 0: argument-scoped, notified, live UI. |
| Guardrails (PII, content filter, prompt injection) | **HAVE** | Presidio-based, on MCP + LLM completion paths. block/mask. |
| Circuit breaker + anomaly | **HAVE** (after Phase 0) | Were dead code; now wired. |
| Agent identity | **HAVE** | Hashed `sk-mcp-*` keys, glob tool ACLs, rate limit (RPM), revoke, expiry. **No OIDC/JWT.** |
| Audit | **HAVE** (basic) | Plain rows in `ai_gateway_mcp_audit_logs`, actively pruned. **Not tamper-evident. No live SSE stream.** |
| Cost/budget | **HAVE for LLM only** | Per-key + org budgets, monthly reset. **MCP tool calls are NOT metered.** |
| Rule/policy engine | **DON'T HAVE** | Only glob allow/block on tool *names*. No args/server/agent matching, no priority/first-match. |
| Native pre-tool hooks (gate Bash/file/shell) | **DON'T HAVE** | Strictly an MCP proxy. Cannot gate a coding agent's built-in tools. |
| LLM-judge approval tier | **DON'T HAVE** | All decisioning is deterministic + human. |
| Multi-channel/async approval delivery | **PARTIAL** | After Phase 0: in-app notification + agent-poll. No Slack/webhook/mobile. |

**Frontend MCP pages exist:** `MCPApprovals`, `MCPGuardrails`, `MCPAuditLog`, `MCPAgentKeys`, `MCPServers`, `MCPToolCatalog` (under `Clients/src/presentation/pages/AIGateway/`).

---

## 4. Competitive research (verified, primary sources)

Full report: `~/Desktop/agent-gateway-competitive-analysis.html` (styled, VerifyWise-branded). Raw analysis informed by code-level audits of Atryum and Preloop.

### The category and the players
Self-hosted "approve/deny/log every agent tool call." Two archetypes:
- **Lightweight gate**: Atryum, mcp-firewall, claude-code-guardrails. One binary / pip / one hook.
- **Control plane**: Preloop, Obot, Lunar MCPX. Gate + model/cost gateway + observability + catalog. **The trend is toward this**, but it's a huge build.

| Product | Stars | Lang | License | One-liner |
|---|---|---|---|---|
| Atryum (ValidMind) | 4 | Go | Apache-2.0 | Single-binary agent gate; hooks + LLM-judge + Managed-Agents bridge |
| Preloop | 28 | Python | Apache-2.0 | Full "control plane" — CEL policies, 6 notification channels, model gateway |
| mcp-firewall | 9 | Python | AGPL-3.0 | pip-install wrap-any-MCP; 8-in/4-out security pipeline + signed audit |
| Obot | 830 | Go | MIT | MCP platform/registry/gateway |
| Lunar MCPX | 455 | TS | MIT | MCP gateway, immutable audit, RBAC |
| claude-code-guardrails | 70 | Python | MIT | Claude-Code PreToolUse hook only |

### Atryum — audited at code level (cloned to /tmp/atryum-analysis)
Atryum is the closest *size* reference and was run locally + audited. Key points:
- **Mechanism (the standout idea):** three convergent paths — (1) **pre-tool hooks** (`examples/shared-agent-hook/atryum-hook.mjs`, one Node adapter, host-switched env var) that gate a coding agent's *built-in* Bash/file tools, (2) MCP proxy, (3) Claude Managed Agents events bridge. The hook path is the differentiator VerifyWise lacks.
- **Rule engine:** priority-ordered, first-match, 4 actions (auto_approve / auto_deny / human_approval / **ai_evaluation** — an LLM judges against an agent "charter").
- **Notable bugs we found:** glob patterns are exact-match-only (silent rule bypass), fire-and-forget audit writes (swallowed errors), LLM-judge prompt injection (raw tool args into judge prompt), external-approval race.
- **No guardrails, no compliance** — pure gate.
- **No telemetry** — verified clean (every outbound call is user-configured/opt-in).

### Preloop — audited at code level (cloned to /tmp/preloop-analysis)
- **Real and well-built but HUGE** (681 Python files). Genuine CEL policy engine (`celpy`), argument-scoped approvals, blocking + async-poll, email/Slack/Mattermost/webhook/APNs/FCM notifications, quorum approvals, AI auto-approval, model gateway, helm charts.
- **Key finding:** even Preloop only gates **MCP** tool calls — its "onboarding" rewrites agent configs to route MCP through Preloop; it does **not** hook built-in coding tools (no PreToolUse anywhere). Its "govern every tool call" claim is overstated.
- **Lesson for us:** this is what NOT to build. Person-years of platform. The user explicitly wants to start small.

### What customers ask for (the demand signal across all products)
1. Automate the safe 95%, escalate the risky 5% (allow/deny/ask, + justification/judge).
2. **Cover coding agents, not just MCP** — gate built-in Bash/file tools. *The #1 dividing line.* Only Atryum + claude-code-guardrails do this.
3. Audit a security team trusts (tamper-evident/signed/SIEM-exportable).
4. Notify where I am, don't block the agent (multi-channel + async).

---

## 5. Strategic direction (decided)

> **VerifyWise's only defensible position is pairing a *real* agent gate with framework-level compliance evidence.** No competitor combines policy enforcement with EU AI Act / ISO compliance. Don't out-gate the gateways (they'll commoditize). But the "gate" half barely functioned — so **fix the gate first, then add the one capability the market demands (hooks).**

**User's explicit guidance:** start small, NOT Preloop-sized. We don't have to build a giant platform.

---

## 6. Roadmap — Phases (effort vs impact)

Phase 0 (DONE) was "make existing features work." The rest:

| Phase | Item | Effort | Why |
|---|---|---|---|
| **0 ✅** | Wire dead guardrails; fix approval notify + arg-scoping + live UI | done | Existing features were broken |
| **1** | **Native pre-tool hooks** (Claude Code / Cursor / Codex) | Medium | THE #1 market demand and total gap. Copy Atryum's one-Node-adapter pattern. Lets VerifyWise gate built-in shell/file tools, not just MCP. |
| **2** | **Priority rule engine** (match server/tool/agent/args, first-match, fail-closed, records matched rule) | Medium | Replaces the coarse per-tool `requires_approval` boolean + glob ACLs. Foundation everything else hangs off. |
| **2** | **Meter MCP calls into existing budgets** | Small | Budget engine exists; MCP calls just don't use it. Plumbing. |
| **3** | **Tamper-evident audit** (hash-chain, SIEM export) + stop pruning | Medium | Security-buyer table stakes. Atryum/Preloop also lack signing — differentiator. |
| **3** | **LLM-judge approval tier** against an agent charter | Medium | Maps to EU AI Act Art. 14 human oversight. Differentiated *with* compliance. (Harden against prompt injection — Atryum didn't.) |
| **3+** | Multi-channel approval delivery (Slack/webhook) | Small-Med | Only if asked. In-app + poll already shipped in Phase 0. |
| **Future** | Standalone "VerifyWise Agent Gate" distribution that upsells into the compliance platform | Large | Compete on adoption, keep compliance as moat. |

### Recommended next step: **Phase 1 — native pre-tool hooks**
This is the highest-value, most-differentiating, market-demanded capability VerifyWise can't currently do. The blueprint is proven: Atryum's `shared-agent-hook/atryum-hook.mjs` is one ~275-line Node script that:
1. Reads a `PreToolUse` event on stdin from Claude Code / Cursor.
2. POSTs the intended tool call to an `/external/invocations`-style endpoint, **blocks polling** until approved/denied.
3. Returns `{"hookSpecificOutput":{"permissionDecision":"allow"|"deny"}}` (the Claude Code contract — verified working this session).
4. On error, fails **closed** (deny).

**To build it in VerifyWise:**
- Add an external-invocation endpoint to the AIGateway (or Express) that runs the same rule/approval/guardrail/audit path as the MCP proxy but for a harness-supplied (host-executed) tool call.
- Ship a `shared-agent-hook` adapter (Node) + per-harness config examples (Claude Code `settings.json`, Cursor `hooks.json`).
- Reuse the existing approval + guardrail + audit machinery — this is the whole point (one policy spans MCP and built-in tools).
- **Note:** this also unblocks gating built-in tools that MCP can't see (the agent's Bash/Edit/Read) — VerifyWise's biggest blind spot.

---

## 7. Local environment state (for resuming)

Running locally during this session (may need restart):
- VerifyWise: backend :3000, frontend :5173, EvalServer :8000, AI Gateway :8100. Login: `gorkem.cetin@verifywise.ai` / `Verifywise#1`.
- Atryum demo (for reference): cloned at `/tmp/atryum-analysis`, ran on :8080 (`/tmp/atryum-bin run`), real UI built + embedded. MCP gating proven against the official `everything` server.
- Preloop (reference only): cloned at `/tmp/preloop-analysis`. Not run.

**Cleanup done:** all e2e test fixtures removed from the DB; mock MCP server stopped.

**Watch out:** `.claude/settings.local.json` had Atryum pre-tool hooks added during a demo (to route THIS session's tool calls through Atryum). If that's still present and Atryum isn't running, it could affect tool calls. The catch-all auto_approve rule made it safe, but consider reverting that file if not needed.

---

## 8. Key artifacts produced this session

| Artifact | Location |
|---|---|
| Competitive analysis (HTML) | `~/Desktop/agent-gateway-competitive-analysis.html` |
| This handover | `verifywise/research/AGENTIC-AI-HANDOVER.md` |
| Phase 0 PR (merged) | github.com/verifywise-ai/verifywise/pull/4078 |
| Atryum clone (reference) | `/tmp/atryum-analysis` (+ `COMPETITIVE-ANALYSIS.md` inside) |
| Preloop clone (reference) | `/tmp/preloop-analysis` |

---

## 9. Open questions / decisions for next session

1. **Phase 1 scope:** build the external-invocation endpoint in AIGateway (Python) or Express? The MCP approval/guardrail/audit code lives in AIGateway, so reusing it argues for AIGateway. But hooks are about coding agents on a developer's machine reaching a server — confirm the deployment topology.
2. **Rule engine before or after hooks?** Hooks can ship on the existing per-tool boolean, but they'd be more useful with the priority rule engine (Phase 2). Decide whether to do a minimal rule engine first.
3. **Standalone packaging** — is "VerifyWise Agent Gate" as a separable product a real goal, or stay bundled? Affects how Phase 1 is architected.
4. **Tamper-evident audit** — is there a security-buyer pulling for this now, or is it speculative? Prioritize accordingly.
