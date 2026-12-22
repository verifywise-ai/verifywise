# Handover 2026-12-21 (2): C2 Vertex AI provider, PR #5818 open

**Status:** safe to stop. PR #5818 is open; two CI jobs are red because of a `parse5` advisory that hits every PR, `develop` included. Next action: fix `parse5` on its own branch.

## Verified state (2026-12-21, about 18:35)
| Item | Value |
|---|---|
| Worktree | `~/verifywise-vertex`, `feat/gateway-vertex-provider`, HEAD `a1771690dd`, tree clean, 0 unpushed |
| PR | https://github.com/verifywise-ai/verifywise/pull/5818 into develop, 28 commits, 52 files, MERGEABLE |
| CI on #5818 | 22 pass, 8 pending, 2 skipping, 2 fail: "Lint and Build" and "Lint, Types & i18n". Both stop at the npm audit gate: HIGH `parse5` GHSA-wp8c-jm64-5g84 |
| Base #5817 (SIEM) | MERGED as `f044f1130e`, a merge commit, so no rebase or force push was needed |
| Gateway workflow list | 2334 passed, 1 failed at load ~35: `test_unique_items_is_linear_enough` (needs < 1 s, took 1.35 s; file not touched by the branch). Alone: 42 passed. Earlier full run on this HEAD (by the fix agent): 2335 passed |
| Frontend | vitest `pages/AIGateway` + `apiKeyValidation`: 707 passed. Build ok. Bundle budget ok, `aiGateway` 180.7 of 189.7 kB. `check:org-scope` passed |
| `check.mjs` rerun | stopped after 9 min, no result: this branch's version also runs all related tests, not only static checks. The push hook let this HEAD through; CI runs the tests |
| Semgrep 1.178.0 | 0 findings against `40ac8345f5` (fix agent, on this HEAD) |
| End to end, fake Google | all passed on this code (scratch stack since removed) |
| Ports, databases | 3000, 5173, 8000, 8100 down. No Vertex scratch DB. Redis index 15 empty. Dev DB never touched |
| `~/verifywise` | `develop`, 30 commits behind origin |

## What is done
- C2: spec and plan `13a7844151`; gateway `5b88b2beaf`..`af046bbf30`; frontend `a739da5f92`, `bef110beed`; Helm, evals, docs `129688805c`..`532cba70a1`; polish `5df11b5972`..`b37383465d`; code review fixes `8841ce9281`..`a1771690dd`.
- `/code-review high` on the full range: 5 important findings, all fixed, one re-review, clean. Do not run it again unless code changes.
- Ledger with every ruling: `~/verifywise-vertex/.superpowers/sdd/2026-12-21-gateway-vertex-provider/progress.md`.

## What is next
1. **parse5, new worktree off `origin/develop`, branch `fix/parse5-advisory`.** Vulnerable: >= 7.0.0, < 8.1.1; fixed in 8.1.1. The 7.x copies come from `mjml` > `cheerio`/`juice` (Servers) and `rehype-katex` > `hast-util-from-html` (Clients). Try an npm `overrides` entry in both packages, run `node scripts/security/npm-audit-gate.js Servers` and `... Clients`, then test what uses them: email templates (mjml) and Markdown with formulas. It is a major version jump for those parents. The allowlist is only for advisories without a fix, so do not list it. A fresh worktree needs `npm ci` in both packages and `npm run build:tokens` in Servers.
2. After that merges: update #5818 from develop (a normal merge, no force push), read CI with `gh pr checks 5818`. The user merges.
3. After #5818 merges: mirror the guide files `ai-gateway/endpoints.ts`, `settings.ts`, `models.ts` to `~/website/verifywise/content/user-guide/` (compare first), commit, push, deploy from a clean worktree (`~/.claude/CLAUDE.md`). Remove `~/verifywise-vertex`. Tick C2 in the gap file. What's new entry at the next release.
4. **SIEM, now due because #5817 merged:** steps 2 to 4 under "What is next" in `docs/session-handover-2026-12-21-e3-siem-export-4.md`: give the user the "Rulings I made" list, mirror and deploy its guide, drop `verifywise_it_siem`, remove `~/verifywise-siem`, tick E3.

## Decisions — do not relitigate
- User: Vertex only (no Bedrock or Azure OpenAI), service account key, server identity off by default, not for LLM Evals.
- User approved the PR on 2026-12-21. The user merges.
- `gs://` links and encoded file IDs are refused on Vertex, no opt-in: Google opens them with the project's own access.
- `gemini-embedding*`: one call per input, 5 at a time, at most 100, because batches merge or fail otherwise.
- `extra_params` on the internal route is an allowlist (`MODEL_PARAMS`): `fallbacks`, `model_list` and `context_window_fallback_dict` reached Vertex with the host's identity.
- No edit form for provider keys: none exists for any provider.
- Endpoints cannot use the host's AWS identity through `bedrock/...`: a key row is always required, and that key is what gets sent. Checked with the network blocked; no action.

## Traps
- Never set `DB_APP_PASSWORD` when migrating a scratch DB: it changes the password of `verifywise_app` for the whole local PostgreSQL server.
- Redis indexes 0, 9, 10, 11, 13 and 14 hold data of others. Check `dbsize` before using one.
- Gateway venv: plain `pip install -r requirements.txt` fails (presidio-anonymizer against cryptography). Use the recipe in `aigateway-checks.yml`.
- That workflow mentions `tests/conftest.py` in a comment; passing it to pytest stops the run before any test.
- `cmd | tail; echo $?` prints tail's exit code.
- `check.mjs` does not run the npm audit, bundle budget or org-scope gates that CI runs.
- Force pushes are denied (`git push --force*`).
- Claude in Chrome: clicking a submit button by `ref` did nothing in the key form; clicking by coordinate worked.

## Open items
- `parse5` advisory: **blocking** CI on every PR.
- Live Google Cloud test, needs a project with Gemini and Claude enabled (user). Blocks calling C2 production-ready, not the merge.
- A split embedding request that fails partway logs $0. Not blocking.
- A replayed answer that quotes `gs://` in a citation or tool input gets a 400 on Vertex. Not blocking.
- The onboarding key step still shows the duplicate error toast. Not blocking.
- de/fr/es texts not read by a native speaker; the gcloud and kubectl steps in the guide were not run. Not blocking.
- RFI response due 2026-12-31 17:00 MST: pricing, references, delivery locations, SLA, timeline, staffing and contacts needed from the user. Details in `docs/session-handover-2026-12-21-c2-vertex-provider.md`, Open items.
