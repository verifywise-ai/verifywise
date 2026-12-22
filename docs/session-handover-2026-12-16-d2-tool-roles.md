# Handover 2026-12-16: RFI task D2 (Agent Control tool roles), design stage

## Status
Safe to stop. Single next action: get the user's answer on tool-name prefixing (option 1/2/3 below), update section 3 of the spec, then invoke `superpowers:writing-plans`.

## Verified state
| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-d2`, `feature/mcp-tool-roles` off `origin/develop` `de6d6f9a70` |
| HEAD | `0ee9cc18e7` docs(agent-control): design for tool roles... (spec only) |
| Pushed | yes, `origin/feature/mcp-tool-roles` = `0ee9cc18e7` (0 unpushed) |
| Tree | clean after the spec commit; this handover file is untracked |
| Gates | none run: doc-only change, no code yet |
| Processes / DB | none started; no DB touched |
| `~/verifywise` | untouched (on develop; user demos from it) |
| Website repo | `ef1213d3` (mcp-audit guide) pushed + deployed to verifywise.ai. Repo is now `ahead 1` with `7d02db53` (SSO guide) from ANOTHER session: not ours, leave it |

## What is done (this session)
- #5763 guide mirror: `content/user-guide/content/ai-gateway/mcp-audit.ts` → website `ef1213d3`, pushed to `github` remote, `vercel --prod` from a clean worktree, live.
- Trackers updated: `~/Desktop/ATB-RFI-27.62-gaps.md` (B4 part 2 merged, guide deployed), memory `rfi-gap-tasks-a1-a2-2026-12-15.md` (D2 section added).
- D2 design written + builder-checked: `docs/superpowers/specs/2026-12-16-mcp-tool-roles-design.md` (`0ee9cc18e7`).

## What is next
1. Ask/receive the user's answer: tool names always prefixed `<slug>-<tool>` (1, recommended), prefix only on clashes (2), or always prefix + per-server "keep original names" switch (3). Why it matters: prefixing renames tools connected clients see; client-side permission lists like `mcp__verifywise__search_issues` stop matching.
2. Edit the OPEN box in spec section 3 with the answer; set Status line to approved; commit.
3. Invoke `superpowers:writing-plans` on the spec (plans run subagent-driven; never ask the mode). Migration number `a0023` (latest is `a0022_log_seals.py`; check no other branch claims a0023).

## Decisions already made (do not relitigate)
- User rule: "go the LiteLLM way unless the RFI says otherwise".
- Tool roles are for AGENTS, not SSO groups. Per-user checks need D1 (on-behalf-of identity); RFI answer says so in one line.
- Role = servers + tools + max risk level; several roles per key (union); key's own lists still narrow; key with no role = today's behaviour.
- Above the ceiling = BLOCKED and hidden from `tools/list` (LiteLLM is static allow/deny; RFI's JIT line is D3, not this). No approval option.
- Argument check vs `input_schema` on every proxied call (RFI asks "schema/argument validation"; goes beyond LiteLLM, which checks only in its tool-search `call_tool`).
- Server approval: Editors submit → `pending_review` → Admin approves/rejects (LiteLLM "MCP server submissions"). Admin-added servers go live directly.
- Hook path (Claude Code/Cursor) untouched.
- Builder-check calls (marked "Builder call" in the spec) are mine and were listed to the user; not objected to yet.

## Traps and hard-won facts
- RFI source: `~/Desktop/AB-2026-08042-RFI 27.62 - Enterprise AI Control Platform.pdf`; text via `pdftotext -layout`. "Tool-level RBAC" appears only in the in-scope list (p.3), no numbered question asks it.
- Never put the prospect's name in git; no competitor names in repo docs (spec scrubbed of other gateway names; LiteLLM kept, it is our dependency).
- Website guide path is `~/website/verifywise/content/user-guide/content/...` (note the extra `content/`); remote is `github`, not `origin`.
- `vercel --prod` deploys even when the first run's output looks like only a "next steps" JSON tail; I deployed twice by accident (harmless). Check `readyState` in the output.
- `resolve_tool` today prefers active server, then key's allowed servers, then lowest id (not purely lowest id).

## Open items
- Tool-name prefixing option: BLOCKING the plan.
- RFI tracker remaining (not blocking D2): C2 > F1 > E1 > F3 > F2 > E3 > D3 > B5 by user ranking; L items B1, B2, C1, D1, E2, E4; F4, F6; B4 optional retention lock; company answers 6.5–6.10. Deadline 2026-12-31 17:00 MST.
- #5763 large-export limits (nginx 120s, axios blob 15 min) still the user's call. Not blocking.
