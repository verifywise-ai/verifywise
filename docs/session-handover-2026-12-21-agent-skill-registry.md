# Handover 2026-12-21: agent and skill registry (RFI 6.1), ready to build Task 1

**Status:** safe to stop. The spec and plan are committed, no code is written. Next action: dispatch Task 1 of the plan.

## Verified state (2026-12-21, evening)
| Item | Value |
|---|---|
| Registry worktree | `~/verifywise-registry`, branch `feat/agent-skill-registry`, HEAD `b49af16401`, tree clean |
| Unpushed | 5 commits, all docs. The branch is not on origin yet |
| Base | `origin/develop` at `b358684836` (merge of #5818) |
| Dependencies | `npm ci` finished with exit 0 in `Servers` and `Clients` of the worktree |
| Gates | NOT run: no code has changed on this branch |
| Scratch database | `verifywise_it_registry` does not exist yet. The integration globalSetup creates it. Dev database not touched |
| `~/verifywise` | `develop` at `fd697bef8b`, behind origin. Modified: `.claude/settings.json` (see Open items); `.claude/scheduled_tasks.lock` deleted; many untracked docs, as before |
| Website | `~/website/verifywise`, `main` at `9596c437`, in sync with its remote and deployed. Two modified files and the untracked ones are not from this session |
| Ports | 3000, 5173, 8000, 8100 all down |
| Background work | none, no subagents |

## What is done
- C2 Vertex AI: PR #5818 merged as `b358684836` after 33 checks passed. Website guide `9596c437` deployed; the three live pages show the Vertex text. Worktree removed, ledger at `docs/vertex-provider-sdd-ledger-2026-12-21.md`, C2 ticked in the RFI gap file.
- RFI review started. Question 6.1 researched (other vendors' registries, the buyer's Q&A, our code) and scope agreed.
- Spec: `~/verifywise-registry/docs/superpowers/specs/2026-12-21-agent-skill-registry-design.md` (`5492cd8bc8`, corrected in `b7c2682c88`, `3c798a6f2b`, `aabb5494a7`). One fresh reviewer checked an early version against the code.
- Plan, part 1 (skills, 6 tasks): `~/verifywise-registry/docs/superpowers/plans/2026-12-21-agent-skill-registry-skills.md` (`b49af16401`).
- Ledger with the pre-flight scan and rulings 1 and 2: `~/verifywise-registry/.superpowers/sdd/2026-12-21-agent-skill-registry-skills/progress.md`. This is the source of truth for progress. `task-1-brief.md` is beside it.

## What is next
1. Use `superpowers:subagent-driven-development` on the plan, from `~/verifywise-registry`. Read the ledger first. No task has been dispatched.
2. Dispatch Task 1 (migration, permissions, switch, owner clean-up) with `model: opus`, BASE `b49af16401`. Pass on rulings 1 and 2 from the ledger. Review each task before starting the next.
3. After Task 6: `/code-review` on the full range, fix, push, open the PR. Merge only when the user asks for that PR.
4. Then write the plan for part 2: teams, Agent Control key links, the agent page cards.
5. Then go on with the RFI, one question at a time, from 6.2 (needs B2 agent-to-agent governance and G2 tool manifest checks).

## Decisions — do not relitigate
- User: build the five features in the spec. No package hosting, scanner, agent map, semantic search or marketplace.
- User: no sharing with groups, although groups exist in the code. It goes in the RFI answer as roadmap.
- User: approving your own skill is allowed. The off-by-default switch "Require a second person to approve skills" was my recommendation; I read the user's "i am ok" as agreeing to it and told them so.
- User: Auditors read drafts, notes and history, and change nothing.
- User (standing): run plans with subagents, don't ask about the mode or per step; VerifyWise PRs may be opened without asking.
- Mine, in the spec: own tables instead of `agent_primitives`; submit and approve instead of the approval workflows; two PRs, skills first.

## Traps
- `git push github main` in the website repo is denied by the `git push * main*` rule. The user runs it: `! git -C ~/website/verifywise push github main`. The deploy itself is allowed from a clean detached worktree.
- The scratchpad folder can be cleared; the RFI texts extracted there come from the two PDFs on the Desktop (`pdftotext -layout`).
- Integration tests: set `DB_NAME=verifywise_it_registry`. Local `psql` works as the OS user without a password; reading `.env` is denied. Take the other variables from `.github/workflows/backend-checks.yml`. Never plain `npx jest <pattern>` in `Servers`: it can wipe the dev database.
- CI runs only allowlisted integration files: add `agentSkills` in `backend-checks.yml` (Task 2).
- `/api/agent-primitives` is a frozen legacy mount; new routes go in `routes/v1/`.
- `authorize()` takes one permission key, so "write or admin" is checked in the service (ruling 2).
- `PATCH /feature-settings` checks the Admin role name, not a permission key.
- In zsh, `git show $R:Path` can be mangled (`:A` is a modifier). Write the ref out.
- No buyer or vendor names in the spec, plan, code or commits.

## Open items
- RFI response: due 2026-12-31 17:00 MST. No draft exists. **Blocking for the RFI**, and needed from the user: pricing, references, contact details, timeline (6.5), delivery locations (6.6), support and SLA (6.7), staffing (6.8). 6.3, 6.4, 6.9 and 6.10 can be drafted without them.
- The RFI answer must say that skill approval is a record and is not enforced on running agents.
- `~/Desktop/ATB-RFI-27.62-gaps.md` is out of date. The current copy is in `~/Documents/verifywise-rfi/` (C2 and E3 ticked). B1 is not in its priority list. Not blocking.
- Vertex AI has not been tested against a live Google Cloud project. Blocks calling it production-ready.
- `.claude/settings.json` in `~/verifywise` has an uncommitted change made by the user (the `gh pr merge*` deny line removed). Don't discard it. A small PR with the matching `CLAUDE.md` text was offered, not answered. Not blocking.
- Unverified, from an earlier handover: a `bedrock/...` model on another provider's key might use the host's AWS identity. Not checked. Not blocking.
- What's new entries for Vertex AI, and later for the skill registry, at the next release.
