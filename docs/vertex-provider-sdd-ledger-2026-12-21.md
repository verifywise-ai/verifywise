# SDD ledger — plan: docs/superpowers/plans/2026-12-21-gateway-vertex-provider.md

Spec: docs/superpowers/specs/2026-12-21-gateway-vertex-provider-design.md. Start HEAD 13a7844151.

## Pre-flight scan
| Pair / task | Produces vs consumes | Finding |
|---|---|---|
| 1 / 2 | API fields vertex_project, vertex_location, masked_key; verify returns {valid, message} | Frontend selects notices by exact message (CUSTOM_KEY_NOTICES pattern), so the verify texts in the spec are a contract. Model rule exists in both languages: needed, keep identical |
| 1 / 3 | env VERTEX_SERVER_IDENTITY_ENABLED; no shared files | consistent |
| 2 / 3 | no shared files; guide text describes Task 2 labels | consistent |
| 1,2,3 / 4 | 4 only runs and reviews | consistent |
| Task 1 | callers: proxy.py 3, prompts.py 1, tenant_proxy.py 3 = 7; tests listed match files created | consistent; two gaps ruled below |
| Task 2 | files vs tests | consistent |
| Task 3 | files vs tests | consistent |

Ruling: project and region are not trimmed by the backend; a trailing newline is refused — spec lists it as hostile input — costs a clearer-error tweak if wrong.
Ruling: resolves_to_vertex, when litellm.get_llm_provider raises, answers by the vertex_ai prefix of the name — handover fact that dated Claude names raise — costs a missed guard only if LiteLLM routes a name it cannot resolve; implementer must test that it does not.
Ruling: local gateway venv is built with the CI recipe (presidio-anonymizer --no-deps) — plain pip install conflicts on cryptography.
Setup done: npm ci in both packages, Servers build:tokens (needed by the push hook), gateway venv (google-auth 2.63.7).
Task 1: dispatched, BASE 13a7844151, implementer agent a8ef9a18edf361755 (opus). Next: review package 13a7844151..HEAD, then task review.
Docs commit pushed (13a7844151). Code commits are local only.
Task 1: implementer DONE_WITH_CONCERNS at 6645257eaf (8 commits, workflow list 2131 passed). In review.
Ruling: accept "Invalid API key — authentication failed" for a key Google refuses — spec has no text, matches other providers — one string if wrong.
Ruling: accept the completions.py extra_params refusal, outside the brief's file list — the new parameter would otherwise be settable by a caller, against the spec's Calls section — small revert if wrong.
For Task 2: unsaved verify needs valid vertex_project and vertex_location; verify of server identity with the switch off is a 400 with the create message.
For Task 4 / PR: pip-audit and Semgrep not run yet on the google-auth change.
Task 1: review 1 at 6645257eaf: needs fixes, 1 Important (extra_params.fallbacks bypasses the Vertex guard, reaches Vertex with the host identity, switch off). Fix round 1/5 dispatched to a8ef9a18edf361755, FIX_BASE 6645257eaf.
Task 1: minor (deferred): test_llm_service_vertex.py:616 skips chat_completion + fallback_models timeout; plain Vertex chat timeout untested
Task 1: minor (deferred): llm_service.py:400-418 missing-price warning false or absent in some streams
Task 1: minor (deferred): completions.py /v1/embeddings gives a generic 500 for VertexConfigError, chat gives the reason
Task 1: minor (deferred): vertex_auth.py:66 says "no identity" when an identity exists but its token exchange is refused
Task 1: minor (deferred): LiteLLM's own logger could carry a bare private key fragment (theoretical)
For Task 2 (from review): the edit form must OMIT api_key when the user leaves it blank; "" or null on a Vertex row means server identity and replaces the stored key when the switch is on.
Task 1: fix round 1 committed af046bbf30 (allowlist MODEL_PARAMS in llm_service, 263 related tests passed). Scoped re-review running, range 6645257eaf..af046bbf30.
Ruling: accept an allowlist over a refusal list for extra_params — LiteLLM has hundreds of internal arguments and three separate ones reached Vertex — an unknown outside caller of the internal route would get a 400 naming the parameter.
Task 1: fix round 1/5 (1 addressed, 0 open; commits 6645257..af046bb)
Task 1: complete (commits 13a7844..af046bb, review clean)
Task 1: minor (deferred): internal route now 400s extra_params names outside MODEL_PARAMS for every provider — ruled acceptable above, no sender in the repo; mention in the PR
Task 2: BASE af046bbf30, dispatched next (opus).
Full gateway workflow list at af046bbf30: 2180 passed (controller run).
Task 2: implementer a0ee5731cbc0e79d9 running.
Task 2: implementer DONE_WITH_CONCERNS (a739da5f92, bef110beed; 260 tests in 12 files). In review, range af046bbf30..bef110beed.
Ruling: no provider key edit form in the console — none exists for any provider and the spec does not ask for one — changing project or region there means a new key; the API PATCH still works. Guide text (Task 3) must not promise an edit form.
Task 2: complete (commits af046bb..bef110b, review clean)
Task 2: minor (deferred, fix first): private key textarea has spellcheck on (Settings/index.tsx:1589) — browser spellcheck services can receive it
Task 2: minor (deferred): reachable Vertex key errors untranslated (missing client_email/private_key, unreadable key, too long, refused key, stored key unreadable)
Task 2: minor (deferred): Endpoints/index.tsx:217 non-Vertex unusable-model text says "chat models" only, and is not wrapped in t()
Task 2: minor (deferred): onboarding endpoint modal offers a Vertex key while no provider is chosen, then clears it (OnboardingOverlay.tsx:430)
Task 2: minor (deferred): embedding models reach PromptEditor.tsx:240 model list (page behind SHOW_AI_GATEWAY_PROMPTS=false)
Task 4 must view the Settings form, key list and Endpoints picker in a browser.
Task 3: BASE bef110beed, dispatched next (opus).
Task 3: implementer DONE_WITH_CONCERNS (129688805c, 7f86bd1c4c, 532cba70a1). In review, range bef110beed..532cba70a1.
Ruling: docs name the role by ID roles/aiplatform.user plus both display names — Google now shows "Agent Platform User" — wording only if wrong.
Scans at 532cba70a1: pip-audit clean apart from the local venv's pip 24.2; Semgrep 1.178.0 vs 40ac8345f5: 11 new blocking findings, all false positives on test keys and the type literal.
Semgrep rerun: clone in /private/tmp/claude-501/s/751096757339/scratchpad/semgrep (venv/bin first on PATH), git pull the clone first.
Ruling: fix the Semgrep findings and 8 deferred minors in one polish task before the final review, brief polish-brief.md — cheap, and the final review then sees final code. Left deferred: LiteLLM logger fragment, PromptEditor list.
System instruction: slow commands must finish sooner; split independent parts into one parallel call, skip no checks, do not overload the machine.
Task 3: complete (commits bef110b..532cba7, review clean). Its 6 minors added to polish-brief.md section D.
Polish task: implementer afb559f43b505d2e8 (opus), BASE 532cba70a1.
Open check: does Google's Workload Identity how-to require iamcredentials.googleapis.com? (guide step 2 enables only aiplatform)
Task 4.1: first end-to-end run ALL PASSED (before the polish commits; REPEAT after them). Files: /private/tmp/claude-501/s/751096757339/scratchpad/e2e (env.sh, gateway_fake_google.py, check.py). Truncate google-calls.jsonl before each run.
Running for it: backend :3101 (task bt0fyuzhf), gateway :8110 (task b5f9e2cy6), scratch DB vw_scratch_vertex_e2e, Redis index 15. CLEAN UP: stop both, dropdb vw_scratch_vertex_e2e, redis-cli -n 15 flushdb (was empty). Never set DB_APP_PASSWORD (cluster-wide role).
Next: polish done -> its review -> restart gateway, rerun check.py, browser look (Vite on 5184, VITE_APP_API_BASE_URL=http://localhost:3101) -> full gateway list -> push -> /code-review.
Polish: complete (532cba7..b373834, 8 commits; Semgrep 0; gateway list 2193 passed; end-to-end repeated, ALL PASSED). Pushed b37383465d.
Ruling: /code-review on the full range is the final whole-branch review; no separate reviewer for the polish diff — the user's rule is one review per pushed change on its full range.
Next: /code-review feat/gateway-vertex-provider (range 40ac8345f5..b37383465d), fix, re-review max 2 rounds.
Browser look done at b37383465d: key list, add form, both form errors, endpoint list, model picker (88 models, no duplicates) all good; Vite stopped.
For the review fix wave: pass suppressGlobalErrorToast on the key verify and create calls in Settings/index.tsx (the form shows the error itself; today a vague "An error occurred" toast appears too, for every provider).
/code-review high running in the background on 40ac8345f5..b37383465d (agent name: code-review).
/code-review high on 40ac8345f5..b37383465d: 5 important (gs:// file read through a virtual key; gemini-embedding-2 merges a batch into one vector; gemini-embedding-001 batches refused by Google; project ID kept when a pasted key is replaced; onboarding dead end with only a Vertex key).
Ruling: refuse gs:// outright, no per-key opt-in — safest default, spec is silent — an opt-in can be added later.
Ruling: gemini-embedding* gets one call per input, 5 at a time, at most 100 inputs — correct vectors without dropping the models — limits are adjustable constants.
Fix round 1/2 of the code review: brief review-fixes-brief.md, agent afb559f43b505d2e8, FIX_BASE b37383465d.
Code review fixes committed: b37383465d..a1771690dd (5 commits; gateway list 2335 passed; vitest 715; Semgrep 0). Re-review round 1/2 running (opus). Accepted: https storage links allowed (public only), $0 spend on a partly failed split embedding (existing behaviour for failures), base64 file ids refused.
Code review fix round 1/2: all 5 addressed, no new Critical/Important (re-review clean). Pushed a1771690dd. Task 4: complete.
Deferred minor: a replayed assistant message that quotes gs:// in annotation titles, citations or tool inputs gets a 400 on Vertex.
Bedrock check: bedrock/... on another provider's key sends that key to AWS, not the host identity; endpoints always need a key row. No action.
Scratch services stopped, vw_scratch_vertex_e2e dropped, Redis index 15 flushed.
PR #5818 opened (user approved). #5817 merged as a merge commit: no rebase needed. CI red only on the parse5 advisory (develop too). Handover: ~/verifywise/docs/session-handover-2026-12-21-c2-vertex-provider-2.md

2026-12-21: parse5 fix #5819 merged (fd2f1787fd); develop merged into this branch as ffcc701b23 and pushed. Next: CI on #5818. Handover: ~/verifywise/docs/session-handover-2026-12-21-c2-vertex-provider-3.md
