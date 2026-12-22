# Handover 2026-12-21: C2, Google Vertex AI provider for the AI Gateway

**Status:** safe to stop. Spec and plan are committed, no product code exists yet. Next action: start Task 1 (gateway backend) of the plan.

## Verified state (2026-12-21, about 16:10)
| Item | Value |
|---|---|
| Worktree | `~/verifywise-vertex`, branch `feat/gateway-vertex-provider`, HEAD `13a7844151`, tree clean |
| Commits | 1 on top of `origin/feat/siem-export` (`40ac8345f5`): docs only, 2 files, 304 lines |
| Push | NOT pushed, 1 local commit, no upstream set. The push hook blocked it: `node_modules is missing in ~/verifywise-vertex/Clients`. Run `npm ci` in `Clients/` and `Servers/` (Task 2 needs it anyway), then `git push -u origin feat/gateway-vertex-provider` in the background |
| Gates | none run: only Markdown changed. The worktree has no `node_modules` and no gateway venv |
| PR #5817 (SIEM, the base) | OPEN, MERGEABLE at `40ac8345f5`. CI: 25 pass, 5 pending, 2 skipping, 0 fail. Pending: isolation-matrix, regression-suites, unit shards 1, 2 and 4 |
| Ports | 3000, 5173, 8000, 8100 all down |
| Databases | nothing created or changed. No Vertex scratch DB exists |
| Agents / tasks | none running |

## What is done
- RFI review. Order recommended to the user: C2, G2, B4c, G1, B2. The user chose C2.
- `13a7844151` spec `docs/superpowers/specs/2026-12-21-gateway-vertex-provider-design.md` and plan `docs/superpowers/plans/2026-12-21-gateway-vertex-provider.md`. The spec was reviewed once against the code and corrected.
- Throwaway test of LiteLLM's Vertex path, network intercepted: `docs/handover-scripts-2026-12-21/vertex-litellm-spike.py` (untracked, in `~/verifywise`). Its results are in the spec under "Verified facts".

## What is next
The user's instruction: "go over the design again and fix any problems you see, then write the spec, and then go over the spec again and fix any problems you see, and then write the plan, then code, and then /code-review." Everything up to the plan is done.
0. `npm ci` in the worktree's `Clients/` and `Servers/`, then push the docs commit.
1. Task 1 of the plan, steps 1.1 to 1.11, test first. Tasks 2 (frontend) and 3 (Helm, EvalServer, docs) follow; 3 shares no files with 1 or 2.
2. Task 4: end-to-end check on a new scratch database, push, then `/code-review feat/gateway-vertex-provider` on the full range.
3. When #5817 merges, rebase onto `origin/develop`. Migration `a0026` follows `a0025` from #5817.

## Decisions already made (do not relitigate)
- User approved the design: Vertex only (no Bedrock or Azure OpenAI), service account key, optional server identity that is off by default and enabled per deployment, not for LLM Evals.
- The custom provider is not enough: hourly tokens, Claude not documented there, cost always $0. This was discussed with the user.
- Mine, from the reviews, in the spec: refuse a region LiteLLM would replace; only Gemini, Claude and Google embedding models; canonical key JSON with Google's token address fixed; explicit model name for cost; Helm `aiGateway.serviceAccountName`.
- Mine: guard in `llm_service` against any Vertex-bound model without validated Vertex settings. Without it, installing `google-auth` lets an endpoint on another provider's key use the gateway's own Google identity.
- User (mid-session system instruction): slow commands must finish sooner. Split test suites into independent parts run together in one call, keep measuring scripts to about a minute, skip no checks, do not overload the machine.

## Traps and hard-won facts
- `google-auth` is not in `AIGateway/requirements.txt` or the local venv. `~/verifywise/AIGateway/venv` has no `pip`. For the test I used `python3.12 -m pip install --target <dir> 'google-auth[requests]'` and `PYTHONPATH=<dir>` with that venv's Python; installed version 2.63.7.
- A bare `gemini-2.5-flash` or `text-embedding-005` resolves to Vertex in LiteLLM; `gemini/...` does not.
- `litellm.get_llm_provider("claude-haiku-4-5@20251001")` raises, so the guard must handle an exception.
- `completion_cost(completion_response=...)` raises for dated Claude names and the gateway then logs $0.
- Some Vertex ids in LiteLLM's catalog have no `vertex_ai/` prefix, and they sit under four provider names.
- The shell is zsh: an unquoted `--include=*.py` fails, and `$D:A...` is read as a modifier. Quote both.
- Load was 25 to 27 with five other sessions running. Expect slow tests and timeouts.

## Open items
- **No live Google Cloud test.** It needs a project with Gemini and Claude enabled; the user has been told and has not answered. Blocks calling C2 production-ready, not the coding.
- Unverified suspicion: `boto3` is installed, so an endpoint with a `bedrock/...` model on another provider's key might use the host's AWS identity today. Check it and tell the user. Not blocking.
- #5817: CI unfinished; the user merges. The user has still not been given the "Rulings I made" list (`~/verifywise-siem/.superpowers/sdd/2026-12-19-siem-export/progress.md`). Steps after the merge are in `docs/session-handover-2026-12-21-e3-siem-export-4.md`.
- RFI response: due 2026-12-31 17:00 MST. No draft was found in Desktop, Documents or Downloads. Pricing estimate and references are mandatory. I offered to draft 6.1 to 6.4, the architecture section, 6.9 and 6.10; needed from the user: pricing, references, delivery locations, SLA and support terms, timeline, staffing, contact details. B1 (question 6.1, agent and skill registry) is missing from the gap file's priority list.
- The gap file `~/Documents/verifywise-rfi/ATB-RFI-27.62-gaps.md` has not been edited; there is an identical copy on the Desktop.
