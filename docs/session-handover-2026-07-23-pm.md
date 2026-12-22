# Session handover — 2026-07-23 (PM)

**Theme:** Demo-data seeding across modules + Agent Control gateway hook + one truthful-copy fix. Everything is for the local demo on **org 2** ("Meridian Financial Group (demo)", admin `demo-admin@verifywise.local` / `DemoAdmin#1`, real name Dr. Gorkem Cetin).

---

## READ FIRST — the load-bearing facts

1. **`tsc-watch` is the source of the backend instability we fought all session.** `Servers/npm run watch` = tsc-watch, which restarts the backend on ANY `.ts` change in the Servers tree. Writing temp `.ts` verification scripts into `Servers/scripts/` (or running the seed) kept restarting it mid-request → the BullMQ "Cannot obliterate non-paused queue" crashes and duplicate-process pileups. **RULE: never write temp `.ts` into the Servers tree.** For DB query-backs use a node+pg script in the scratchpad dir reading creds from `Servers/.env` (pattern used repeatedly this session). Also: check for duplicate `npm run watch` trees before starting a new one.

2. **Demo seed has a timestamp artifact:** the Agent Control audit seed backdated rows using LOCAL-time hours, so some seeded rows carry timestamps in the *future-of-today* (e.g. 14:47) and sort ABOVE genuinely-live rows in the fleet Activity view. Not a bug, but it buries live hook calls. Optional follow-up: cap seeded hours to the past.

3. **Two secrets are in the session transcript — user should rotate/revoke:**
   - OpenRouter API key `sk-or-v1-969e…` (real credential — ROTATE).
   - Local demo agent key `sk-mcp-dc2666e8eeae8bda35a490a23938027d` (low-stakes, revoke via AI Gateway → Agent keys when done).

---

## Branch / PR state

| Branch | State | Notes |
|---|---|---|
| **feat/agent-control-demo-seed-pr** | pushed, IN-SYNC (`bbccef0ab`), **NO PR** | Agent Control demo seed only (`Servers/scripts/seedDemoData.ts`). Rebased on develop. This is the clean base of the seed stack. |
| **feat/llm-evals-demo-seed** | **local ahead of remote by 3 commits (`10e78bd4e`), NOT fully pushed, NO PR** | THE stacked seed suite. Stacks on the agent-control-demo-seed-pr commit. Contains: agent-control seed (base) + llm-evals (spec/plan/projects/experiments/logs/metrics) + ai-apps (6) + incidents (5). To push: `git push --force-with-lease` (it was rebased). |
| **fix/ai-apps-empty-state-copy** | pushed, **PR #4323 OPEN** | Truthful-copy fix (see below). Off develop, independent. |
| **feat/mcp-runs-stats-pr** | MERGED as **PR #4322** | Runs stat cards (product code). Local ref reset to develop; ignore. |

The whole seed suite lives in ONE file, `Servers/scripts/seedDemoData.ts` (untracked→tracked on the agent-control branch). Run: `cd Servers && npx ts-node --files scripts/seedDemoData.ts [--reset]` (backend must be up; it drives the HTTP API for some phases). All phases are org-2-scoped, idempotent, `is_demo=true` where the table supports it.

---

## What shipped / was seeded this session (all verified LIVE in the UI, not just DB)

1. **Runs stat cards** (PR #4322, MERGED) — new `GET /ai-gateway/mcp/runs/stats` endpoint + 3 run-grain StatCards (total runs / avg tool calls per run / % runs with a block) + 7/14/30-day selector on the Agent Control Runs page.

2. **Agent Control demo seed** (`seedAgentControl`) — 8 runtime keys, 6 policies (org-wide + per-agent), ~1.8k audit rows over 21 days w/ decision provenance, 3 approvals. Visibility/controls/guardrails all populated.

3. **LLM Evals demo seed** (`seedLlmEvals` + `seedLlmEvalsExperiments` + `seedLlmEvalsLogsAndMetrics`) — 2 projects (Support chatbot, Knowledge base assistant), 9 experiments (regression-over-time story, 1 failed), 80 `llm_evals_logs` rows + 64 `llm_evals_metrics`. **Key lesson:** the experiment-detail page reads `llm_evals_logs` (samples table + PROMPTS = logs.length), NOT the `results` blob — seeding logs is render-critical. Metric-scores in `metadata.metric_scores` are camelCase; `results.detailed_results` display names are Title Case ("Relevance" not "Answer Relevancy"). Dataset `path` must point at a REAL file (`chatbot/chatbot_customer_support.json`, `rag/rag_knowledge_base_multiturn.json`) or the editor 404s.

4. **One REAL OpenRouter eval** (interactive, via New Experiment modal) — model+judge `openai/gpt-4o-mini`, "Customer Support (Single-Turn)" dataset (11 prompts), Standard judge (7 metrics). Completed for real: answerRelevancy 0.95, correctness 0.91, completeness 0.91, instructionFollowing 0.68, hallucination/toxicity/bias 0.0. It's the newest run in Support chatbot, above seeded history. NOT scripted (a paid model call shouldn't fire on every demo reset).

5. **AI apps inventory seed** (`seedAiApps`) — 6 apps into `ai_apps` (distinct table from agent_primitives): ChatGPT Enterprise (approved), GitHub Copilot (approved), Notion AI (under_review), Jasper (restricted), Midjourney (banned), Internal HR Assistant (draft). Status/source spread, owners resolved from seeded users, is_demo=true.

6. **Incidents seed** (`seedIncidents`) — 5 AI-governance incidents into `ai_incident_managements` (delete-then-insert idempotency, since incident_id auto-generates). Status spread Open×2/Investigating×1/Mitigated×2, severity Minor×2/Serious×2/Very serious×1. Cleared the dashboard nil (dashboard counts ALL incidents, no date/status filter — `useDashboardMetrics.ts:656-713`).

7. **Truthful-copy fix** (PR #4323, OPEN) — AI apps empty-state claimed apps link to "the data types it is allowed to touch," but there is NO UI for data-exposure (only models + policies are wired; the data-exposure hook `useSetDataExposureForAiApp` has zero call sites). Softened the copy + de/fr/es. Title "Map models, policies and data access" → "Map models and policies".

8. **Observe-only Agent Control gateway hook** — wired Claude Code's PreToolUse/PostToolUse (matcher `Bash|Edit|Write|MultiEdit|NotebookEdit`) to POST to `http://localhost:8100/v1/mcp/hook` so this session's tool calls show in Agent Control Runs/Activity, but NEVER block (every path exits 0; fail-open). Files: `scripts/vw-tool-hook-observe.sh` (new, tracked), `.claude/settings.local.json` (gitignored, holds the agent key). Agent key id 153 "Claude Code — live session (observe-only)". Confirmed working: live Bash calls create audit rows under that key. Fleet Activity view buries them under future-timestamped seed rows (see fact #2); per-agent "View agent activity" shows them cleanly.

---

## Architecture facts established (for future questions)

**Does an agent tool call go through the gateway?** COOPERATIVE, not mandatory — the agent must have a hook installed. Two paths:
- **Native hook** (`mcp_hook.py`) = DECISION POINT only. Returns allow/deny/approval_required; the AGENT executes the tool locally. Gateway never forwards. Mask rules escalate to DENY here ("masking not supported for native tool calls").
- **MCP proxy** (`mcp_proxy.py`) = true DATA-PATH PROXY — forwards+executes to upstream (`forward_tool_call` → httpx to `ai_gateway_mcp_servers` url), returns result.
- Nuance: input-side MASK never rewrites forwarded args on EITHER MCP path (only `.blocked` is checked). Real content-rewriting mask lives in the LLM-completions proxy, not the MCP tool path.

---

## Services / running the app

4 services: backend :3000 (`cd Servers && npm run watch`), frontend :5173 (`cd Clients && npm run dev`), EvalServer :8000 (`cd EvalServer/src && source ../venv/bin/activate && python app.py`), AI Gateway :8100 (`cd AIGateway/src && source ../venv/bin/activate && uvicorn app:app --host 0.0.0.0 --port 8100 --reload`).

**Health check convention:** backend 400 = alive (unauth), evalserver 500 = alive (org-middleware), gateway/frontend 200. Use real HTTP curl, not just `lsof` (a bound port can be a zombie).

**IMPORTANT:** near session end, the harness reaped my backgrounded server processes twice ("killed" notifications). Services started via the assistant's background Bash are tied to the session lifecycle. If they die, the durable fix is for the USER to start them in their own terminal (or `!`-prefix) so they outlive the session. DB is never affected — seeds persist.

---

## Suggested next steps (none started)

- Push `feat/llm-evals-demo-seed` (`--force-with-lease`) if the seed suite should go up; decide PR strategy (it stacks on the agent-control seed branch → that should merge first, or squash the stack).
- Optional: fix the seed timestamp artifact (fact #2) so live hook calls sort on top in fleet Activity.
- Rotate the OpenRouter key; revoke demo agent key 153.
- The two held seed branches (agent-control, llm-evals) have NO PRs — user's call.
