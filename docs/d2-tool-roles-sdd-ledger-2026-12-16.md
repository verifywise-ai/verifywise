# SDD ledger — plan: /Users/gorkemcetin/verifywise-d2/docs/superpowers/plans/2026-12-16-mcp-tool-roles.md

Spec: docs/superpowers/specs/2026-12-16-mcp-tool-roles-design.md (approved 2026-12-16)
Branch feature/mcp-tool-roles, plan commit b37526bb25 (pushed).
Scratch DB: vw_d2_scratch (createdb -T verifywise_it_b4_seals; at a0022 before Task 1). Never use the dev DB `verifywise`.

## Pre-flight scan

| Pair / task | Produces → consumes | Finding |
|---|---|---|
| T2 → T3, T6 | exposed_name, entry_matches, matches_any, name_map | consistent names |
| T3 → T6 | tool_access_denial, reachable, AccessDenial, SOURCE_TOOL_ROLE/SOURCE_SCHEMA | consistent |
| T3 & T6 share routers/mcp_tools.py | T3 VALID_RISK_LEVELS, T6 agent_name | different lines, sequential: ok |
| T4 → T6 | role_ids on authenticated key, get_roles_by_ids | consistent |
| T4 & T7 | validated_server_ids moved to utils/mcp_validation.py (T4); T7 does not use it | ok |
| T5 → T6 | argument_problem(tool_id, schema, arguments) | consistent |
| T6 & T7 | resolve_tool SQL approval filter (T6) vs get_all_tools filter (T7) | split is deliberate; T6 tools/list runs before T7 filter lands; ok since column defaults 'active' |
| T6 → T9 | agent_name on catalog rows | consistent |
| T7 → T10 | submissions/approve/reject/withdraw routes | consistent |
| T4 → T8, T9 | tool-roles routes, role_ids | consistent |
| T8/T9/T10 share i18n aiGateway.ts | sequential edits | ok |
| T1 self | test file vs migration | ok; scratch DB ruled below |
| T2 self | tests vs signatures | ok |
| T3 self | ok |
| T4 self | ok |
| T5 self | "required" message from validator_value: names required field list (schema side) | ok |
| T6 self | changes -32602 to -32003 for key-list refusals | flagged; ruling below |
| T7 self | ok |
| T8–T11 self | ok |

Ruling: Task 1 scratch DB is vw_d2_scratch, already created at a0022 — plan's "pg_dump" step is replaced — wrong only if that DB lacks backend tables (checked: has alembic a0022).
Ruling: key-list refusals move from -32602 "Invalid params" (audit error) to -32003 "Tool not allowed: …" (audit blocked) — spec asks one access check with a clear reason for both; cost if wrong: a client keying on -32602 for refusals sees a new code (refused either way); documented in Task 11.

## Progress
Task 1: dispatched (BASE b37526bb25, implementer ad54a80e1a2a31aa1, sonnet)
Task 1: implementer DONE e5c4852322; reviewer a375a2c4ab955048e (sonnet) dispatched
Ruling: test_tool_roles_db.py not in CI list — needs a real DB; plan says skipped without env like test_log_seals_db.py — cost if wrong: DB constraints untested in CI.
Ruling: tenantIsolation.registry.ts has no ai_gateway tables (checked during planning) — no entry — cost if wrong: one missing registry line.
Carry to Task 4: agent_key_roles.organization_id is not tied to key/role org; set_key_roles must check role ids AND key belong to org_id; every link query filters organization_id.
Task 1: complete (commits b37526b..e5c4852, review clean)
Task 2: dispatched (BASE e5c4852322)
Task 2: implementer DONE 9d281af592; reviewer a4ca00d4c1a417858 dispatched
Carry to Task 6: resolve prefixed names through name_map (longest slug wins), never by splitting on "-".
Task 2: complete (commits e5c4852..9d281af, review clean)
Task 3: dispatched (BASE 9d281af592)
Ruling: access-denial reasons use the exposed (prefixed) name everywhere — agents see prefixed names, so the reason should name what they called — cost if wrong: reason text differs from pre-change key-list text.
Task 3: implementer DONE 1a6e282dec,57d8f6a157 (implementer a8057a99e6667acd1); reviewer a824d191f0a498612 dispatched
Task 3: minor (deferred): ceiling reason prints raw tool risk_level ("None"/junk) instead of effective level (mcp_tool_access.py:195)
Task 3: minor (deferred): tool["server_slug"]/["tool_name"] indexed vs .get elsewhere (mcp_tool_access.py:162,168)
Task 3: minor (deferred): CI list adds tests/unit/test_unit_mcp_tool_access.py though tests/unit dir is already listed (redundant line, aigateway-checks.yml:131)
Task 3: fix round 1 implemented f3c3c480b6 (ceiling_rank: unknown/missing role ceiling grants nothing; 47 passed). Scoped RE-REVIEW NOT YET RUN — next step: review-package 57d8f6a157..f3c3c480b6 + re-review-prompt.md with the one finding.
Task 3: minor (deferred): when every matching role has an unknown ceiling the reason reads "allow up to no risk level"
Session paused 2026-12-16 for /handover; all commits pushed (HEAD f3c3c480b6). Task 4 brief ready at task-4-brief.md, not dispatched.
Task 3: fix round 1 re-review dispatched (reviewer aef4e97085b4171eb, sonnet, diff 57d8f6a..f3c3c48)
Task 3: fix round 1/5 (1 addressed, 0 open — role ceiling fail-open; commits 57d8f6a..f3c3c48)
Task 3: complete (commits 9d281af..f3c3c48, review clean)
Task 4: dispatched (BASE f3c3c480b6, opus — multi-file + org scoping)
Task 4: implementer DONE_WITH_CONCERNS 6a2265770d (implementer a9e1e96a5059bfdb7); 26 router + 12 DB + 1707 CI-list passed
Ruling: GET /mcp/tool-roles/{id} open to every role, like the list — the list already returns the same rows to every role, so Admin-only single reads protect nothing; brief's "(Admin, require_admin)" read as applying to the writes — cost if wrong: readers can fetch one role by id (they already see it in the list).
Ruling: key create/update and its role assignment must commit in one transaction — a 400 after the key change is saved is a partial write — cost if wrong: small refactor of crud call signatures.
Task 4: pre-review fix round dispatched to implementer (two rulings above)
Task 4: pre-review fixes a0e45e6c29 (GET /{id} any role; key+roles one transaction); 1709 CI-list + 13 DB passed; reviewer dispatched (sonnet)
Task 4: review (a483122f5cc3964d4): spec ✅; 1 Important — f-string SQL with nosemgrep in crud/mcp_tool_roles.py; ⚠️ POST role_ids checked by controller: present (mcp_agent_keys.py:239)
Task 4: minor (deferred): old role names for the change detail read outside the update transaction (routers/mcp_agent_keys.py:~809), cosmetic
Task 4: minor (deferred): unreachable LookupError branch in update_agent_key (implementer told: optional)
Task 4: minor (deferred): race test mocked; real behaviour only in skipped-in-CI DB test
Task 4: fix round 1 dispatched to implementer (f-string SQL)
Task 4: fix round 1 implemented 917c452dbb (literal SQL; LookupError branch removed); 28 router + 13 DB passed; re-review dispatched
Task 4: fix round 1/5 (1 addressed, 0 open — f-string SQL; commits a0e45e6..917c452)
Task 4: minor (deferred): pre-existing nosemgrep dynamic SQL in crud/mcp_agent_keys.py key update (not introduced here)
Task 4: complete (commits f3c3c48..917c452, review clean)
Task 5: dispatched (BASE 917c452dbb, sonnet)
Task 5: implementer DONE 263fb47360 (implementer afe856bbd38e79eb1); 10 new + 380 unit passed; reviewer dispatched (sonnet)
Task 5: security review (automated, post-commit): MEDIUM ReDoS / event-loop blocking — upstream-supplied schema `pattern`/`patternProperties` run with stdlib re (holds the GIL, no timeout) on agent-supplied arguments on every call.
Ruling: fix in Task 5 — override the `pattern` and `patternProperties` keywords via jsonschema.validators.extend so they match with the `regex` module and a per-match timeout (50 ms); a timeout means "not checked" + warn once per tool_id (same fail-open as an invalid schema); pin `regex==2026.9.29` in AIGateway/requirements.txt (already installed via tiktoken, now imported directly); skip the check, warn once, when the JSON-serialised arguments exceed 64 KiB — keeps the event loop bounded without a new engine — cost if wrong: a slow-but-legit pattern goes unchecked (call still forwarded, as for any unchecked schema).
Task 5: review (a1a99ac799eb810df): spec ✅, Approved, no Critical/Important. Minors: path can carry argument property names (keys) — bounded by 200-char cut (deferred, final review); no validator cache per tool_id (deferred); warn set unbounded (negligible, deferred).
Task 5: fix round 1 dispatched — ReDoS ruling above + uncompilable `pattern` must give "not checked" not an exception + tests for Unresolvable/RecursionError/timeout branches
Task 5: fix round 1 commit e57c3ec7e4 (regex+timeout for pattern/patternProperties, 64 KiB cap, regex pin; 18 + 388 unit passed). Implementer concern: additionalProperties/unevaluatedProperties with patternProperties still use stdlib re (jsonschema _utils.find_additional_properties).
Ruling: close it in round 1 — override additionalProperties and unevaluatedProperties the same way (mirror built-ins, only the pattern match changes); re-review covers 263fb47..HEAD — leaving it is a known bypass of the same finding — cost if wrong: two more mirrored keyword functions to keep in step with jsonschema upgrades (pinned 4.26.0).
Task 5: security review #2 (automated): fail-open on agent-controlled causes (oversized args, pattern timeout) lets an agent bypass the check by padding.
Ruling (supersedes the 64 KiB/timeout parts of the earlier ruling): agent-controlled causes FAIL CLOSED — arguments over 1 MiB serialised, or unmeasurable → problem '$: arguments larger than 1048576 bytes'; a pattern match timeout (50 ms per match) or a cumulative pattern-time budget of 250 ms per call exceeded → problem '<path>: pattern check timed out'. Schema-side defects (invalid schema, uncompilable pattern, unresolvable $ref, RecursionError) stay 'not checked' + warn once — the agent cannot cause those — cost if wrong: a legit call with a pathological-but-valid schema pattern is refused in enforce mode (monitor only records it); admins fix the tool schema.
Task 5: fix round 1 commits e57c3ec, 73f40e1, fc5fcbe (regex timeout incl. additional/unevaluatedProperties; fail closed on oversize/timeout; timeouts inside anyOf/not refuse); 26 + 396 unit passed; re-review dispatched (opus, security)
Task 5: security review #3 (automated): 1 MiB cap defeats the resource bound — uniqueItems is O(n^2) on unhashable items, list(iter_errors) collects every error.
Ruling (round 2, after the round-1 re-review returns): (a) whole-validation wall-clock budget 500 ms per call: wrap every keyword function of the chosen validator class (extend over cls.VALIDATORS) to check a per-call deadline (same ContextVar object as the pattern budget) and raise the internal timeout → '$: argument check timed out' (fail closed); (b) override uniqueItems with a linear canonical-JSON hash, keeping jsonschema equality semantics (1 == 1.0, True != 1, dict key order ignored); (c) take at most 50 errors (itertools.islice) before best_match; keep the 1 MiB cap. Task 6 carry: call argument_problem via asyncio.to_thread so the up-to-500 ms check never blocks the event loop (ContextVar copies into the thread) — cost if wrong: a legit very large call with a heavy schema is refused in enforce mode.
Task 5: fix round 1/5 (2 addressed, 2 open — nested $schema drops the timed class via evolve(); agent-caused RecursionError gives None; new Important: budget counts elapsed not pattern time, refusing a valid 789 KB call; commits 263fb47..fc5fcbe)
Ruling (round 2, supersedes the 500 ms whole-budget part of the review-#3 ruling): (1) the extended class overrides evolve() so validator_for's result is mapped through the timed-class factory (cached per base class) — keeps checking nested-$schema subschemas instead of skipping them; (2) refuse arguments nested deeper than 64 levels, measured iteratively before validating → '$: arguments nested deeper than 64 levels' (fail closed); RecursionError after that stays a schema-side 'not checked'; (3) the 250 ms pattern budget counts only time inside regex.search; (4) a separate whole-validation backstop of 2 s (deadline checked in wrapped keyword functions) → '$: argument check timed out', with uniqueItems linear (canonical-JSON hash, jsonschema equality semantics) and at most 50 errors (islice) so validation stays about linear in size — a valid 1 MiB call takes ~0.6 s; 2 s leaves headroom — cost if wrong: a valid near-1 MiB call with a heavy schema on a loaded host is refused in enforce mode.
Task 5: minor (deferred, final review): agent-chosen property names (outside `properties`) can appear in the problem path sent to agent/audit, capped at 200 chars — decide whether to mask.
Task 5: minor (deferred): check_schema not cached per tool.
Task 6 carry: call argument_problem via asyncio.to_thread (up to ~2 s CPU must not block the event loop).
Task 5: fix round 2 dispatched to implementer
Task 5: fix round 2 commit c35a498e2e (evolve keeps timed class; depth cap 64; pattern-time-only budget; linear uniqueItems; 50-error cap; 2 s backstop); 36 file + 406 unit passed (unit re-run by controller); re-review dispatched to same reviewer (opus)
Task 5: fix round 2/5 (2 addressed, 2 open — RecursionError reachable at depth<=64 via multi-hop $ref (None = bypass); resource cap: uniqueItems hash-collision quadratic (new), deadline only checked at keyword entry, quadratic unevaluatedItems/unevaluatedProperties membership; commits fc5fcbe..c35a498)
Ruling (round 3, structural): in-process pure-Python validation of hostile input cannot be bounded reliably (each round finds another superlinear path). Run the check in a worker PROCESS with a hard wall-clock limit:
  - new `async def check_arguments(tool_id, schema, arguments) -> str | None` (Task 6 calls this, not argument_problem); size cap and depth cap checked in the parent before sending
  - small pool of spawn-context worker processes (env MCP_ARGUMENT_CHECK_WORKERS, default 2), started lazily; queue wait does not count; 2 s execution limit → terminate (kill after 0.5 s), respawn, '$: argument check timed out'; worker death → same refusal + respawn
  - worker returns (problem, warning) and the parent does warn-once logging
  - `shutdown_argument_workers()` registered in the app lifespan shutdown
  - RecursionError now REFUSES ('$: argument check too deep') — supersedes "stays not checked"; a schema with infinite self-recursion makes that tool refuse calls until fixed (fail closed, visible in audit)
  - keep the cheap in-process fixes so legit calls stay fast: pattern timeout + budget, numeric hash via canonical string (no crafted collisions), evaluated keys/indexes as sets (override unevaluatedItems too), 50-error cap; drop the per-keyword 2 s deadline wrapper (the hard limit replaces it)
  — cost if wrong: ~1-5 ms IPC per proxied call with a schema, 2 extra processes per gateway process.
Task 5: fix round 3 dispatched to a FRESH opus implementer (process management + concurrency exceed the sonnet implementer's tier)
Task 5: fix round 3 commit b48c5f6a37 (worker processes, hard 2 s; sets; canonical number hash; RecursionError refuses); 57 file + 427 unit + 43 router passed; probes 0.01-0.28 s, pathological refused at 2.03 s. Implementer a7f4ad86d5fe2fc87 (opus).
Ruling: integral numbers hash via hex(int(x)) not str(int(x)) — str() raises on >4300-digit ints — cost if wrong: none (same equality).
Ruling: bound the wait for an idle worker at 10 s → '$: argument check unavailable' (fail closed) + error log — an unbounded wait hangs proxied calls if workers cannot start — cost if wrong: calls refused under extreme queueing (more than 10 s of backlog).
Ruling: test_large_valid_arguments_with_trivial_pattern_pass must be deterministic (no wall-clock sensitivity; CI is 2 vCPU) — flaky test otherwise.
Task 5: fix round 3b commit 29edc59c4a (10 s idle-wait bound; deterministic budget test); 60 files + 430 unit passed, stable under load; re-review dispatched (same opus reviewer)
Task 5: fix round 3/5 (2 addressed, 0 open — resource cap; agent RecursionError; commits c35a498..29edc59)
Task 5: minor (deferred): shutdown-only races in mcp_argument_worker.py (waiter resuming after close; stop_all reading in_flight early; pool recreated after shutdown) — refused + no children in probes
Task 5: minor (deferred, FINAL REVIEW / user): shared worker pool per gateway process — one agent sending slow-validating calls can hold both workers and push others to "argument check unavailable" (fails closed; noisy-neighbour across tenants)
Task 5: minor (deferred): cheap_problem walks + json.dumps arguments in the event loop before the 1 MiB cap (linear in proxy body size, ~0.1 s at 1 MiB)
Task 5: complete (commits 917c452..29edc59, review clean after 3 fix rounds)
Task 6 carry: call `await check_arguments(tool["id"], tool.get("input_schema"), arguments)` from services/mcp_argument_worker.py — NOT argument_problem; it is async and already off the event loop. Refusal strings: '$: argument check timed out' / 'unavailable' / 'too deep' / size / depth are problems like any other (enforce -32602 "Invalid arguments: …", monitor would_block source schema).
Task 6: dispatched (BASE 29edc59c4a, opus)
Task 6: implementer DONE 75b31948e7 (implementer a814b9076c7ec4129, opus); 33 new + 1802 CI-list passed
Ruling: monitor keys record one access would-block per call (first reason) instead of two — spec asks for one access check — cost if wrong: monitor shows one reason when two apply.
Ruling: bare name matching several servers, none reachable by the key → "Tool not found: {requested}" instead of an ambiguity message listing every server — listing would disclose server slugs outside the key's scope; amends the brief's "else all" fallback — cost if wrong: an enforce key gets "not found" instead of a list it could not call anyway. Monitor keys reach all, so they still see the ambiguity list.
Task 6: transitional (ok): until Task 7 adds the approval filter to get_all_tools, a pending/rejected server's tools are listed but answer "Tool not found".
Task 6: carry to Task 11: -32003 change in PR body + agent-control doc.
Task 6: pre-review fix dispatched (ambiguity disclosure)
Task 6: automated security review flagged the same ambiguity disclosure (resolve_tool 'or bare' fallback) — already covered by the pre-review fix in progress
Task 6: pre-review fix baeecceead (no out-of-scope names); 78 + 1804 CI-list passed; reviewer dispatched (opus)
Task 6: review (a50a8cbc009fdf6f1, opus): spec ✅, Approved, no Critical/Important; ⚠️ -32003 docs → Task 11
Task 6: minor (deferred): test_list_and_call_agree asserts code != -32003 instead of code is None (weaker than its name)
Task 6: minor (deferred): name_map collision warning now logs on every tools/list and resolve — drop to debug or warn once at discovery
Task 6: minor (deferred): TestResolveToolOrdering "s.id ASC" assertion weak; ORDER BY is determinism only
Task 6: complete (commits 29edc59..baeecce, review clean)
Task 7: dispatched (BASE baeecceead, opus — permissions across files)
Task 7: implementer DONE 2fef21bc1e (implementer aaf2c4ffef12f65d8, opus); 207 + 1839 CI-list + 24 jest + 13 DB passed; real-SQL literal-prefix check on scratch DB
Ruling: GET /mcp/servers (list and by id): non-Admin roles see active servers plus their OWN pending/rejected submissions; others' non-active servers hidden (404 by id) — spec §4 "can see and withdraw their own submissions"; unreviewed submissions are not shared — cost if wrong: Editors can't see colleagues' pending servers (Admins still see all).
Task 7: minor (deferred): prefixed_references counts revoked agent keys, so a revoked key can block a slug edit (fails safe; 409 names it)
Task 7: pre-review fix dispatched (submission visibility)
Task 7: pre-review fix a5f8ee4af3 (submission visibility in SQL); 98 + 14 DB + 1845 CI-list passed; reviewer dispatched (opus)
Task 7: review (ac4a2ef9038f3fd33, opus): spec ✅, Approved, no Critical/Important
Task 7: minor (deferred): no committed real-DB tests for set_server_approval / withdraw_submission / prefixed_references (reviewer ran them on scratch)
Task 7: minor (deferred): a rejected (once-approved) server's old tools stay visible in the tool catalog (not usable by agents)
Task 7: minor (deferred): submitting Editor not notified of approve/reject (spec silent; follow-up)
Task 7: minor (deferred): "the mcp server" lowercase in notification sentences (pre-existing entityLower)
Task 7: complete (commits baeecce..a5f8ee4, review clean)
Task 8: dispatched (BASE a5f8ee4af3, sonnet; Clients/node_modules missing → implementer runs npm ci)
Task 8: implementer DONE_WITH_CONCERNS 5a79607556 (implementer abf1aa0366bed48b2, sonnet); page 9/9, related 108 + UnifiedSidebar 292; typecheck/i18n strict/format clean
Ruling: two UserGuide contentIntegrity tests fail until the ai-gateway/mcp-tool-roles article exists — transitional within the branch (no PR yet); Task 11 MUST make them pass and the final gate re-runs them — cost if wrong: red frontend tests if the branch were opened as a PR before Task 11.
Task 8: reviewer dispatched (sonnet)
Task 8: review (aa0dc99c3cf2de217): spec ✅, Approved, no Critical/Important; ⚠️ PATCH description null — controller checked: backend accepts None (mcp_tool_roles.py:43), page sends string
Task 8: minor (deferred): MUI multipliers px:3/pb:3/p:0.5 (index.tsx:931,969,980; same as MCPAgentKeys)
Task 8: minor (deferred): servers fetch failure fails the whole page (Promise.all :802)
Task 8: minor (deferred): untranslated fallback "Server #id" (:793,:1034)
Task 8: minor (deferred): no tests for failed delete / failed load+retry / server MultiSelect
Task 8: complete (commits a5f8ee4..5a79607, review clean)
Task 9: dispatched (BASE 5a79607556, sonnet)
Task 9: implementer DONE aca398bffd (implementer a90dddd35fcc70bc9; report saved by controller); 120 tests, gates clean; reviewer dispatched (sonnet)
Task 9: review (aa7b250a052f52f3d): spec ❌ 1 Important — Critical badge copies High colours though a risk.critical token exists (chartTheme uses it)
Task 9: minor (deferred): failed roles fetch is silent on the keys page (chips show "Role #id")
Task 9: minor (deferred): no explicit test that create without roles omits role_ids
Task 9: fix round 1 dispatched (Critical colours + catalog helper negative margin)
Task 9: fix round 1 commit 845eb758ee (risk.* tokens for all four badges; Box instead of negative margin); 121 tests, gates clean; re-review dispatched (same reviewer)
Task 9: fix round 1/5 (1 addressed, 0 open — Critical badge colours; commits aca398b..845eb75)
Task 9: note (user-visible): catalog High badge moves red→orange and Medium text orange→amber, now matching chartTheme risk colours app-wide
Task 9: complete (commits 5a79607..845eb75, review clean)
Task 10: dispatched (BASE 845eb758ee, sonnet)
Task 10: implementer DONE_WITH_CONCERNS 32ba62972a (implementer a786f3ee448840cf2, sonnet); MCPServers 58/58; typecheck/i18n/format clean
Ruling: server slug becomes editable in the edit dialog (was read-only "cannot be changed") — the plan's slug-change warning and Task 7's PATCH 409 on prefixed references both presuppose an editable slug — cost if wrong: Admins can rename slugs, which renames tools for agents (warned inline; refused while tool lists name the old slug).
Task 10: minor (deferred): 5 pre-existing act() warnings in MCPServers tests (same on HEAD)
Task 10: reviewer dispatched (sonnet)
Task 10: review (aeb4c9dedf39f960f): spec ✅, Approved, no Critical/Important; ⚠️ "Slug" fr differs evals vs aiGateway — controller checked: modules never co-load (evals only on /evals), not a conflict
Task 10: minor (deferred): review_notes only in a hover tooltip on the Rejected chip (not keyboard-focusable)
Task 10: minor (deferred): reject modal closes on failure (notes lost); no test that unchanged slug is omitted from PATCH; filter test has no rejected row
Task 10: minor (deferred): icon-only Withdraw/Approve aria-labels untranslated (matches existing buttons)
Task 10: complete (commits 845eb75..32ba629, review clean)
Task 11: dispatched (BASE 32ba62972a, sonnet; controller runs Semgrep)
Task 11: implementer DONE 579f8aede1 (implementer a3bb9f61b680ded0e); gates: Servers build+format, Clients typecheck+build+format+i18n, vitest 642, pytest CI 1845, DB 14 — all pass; reviewer dispatched (sonnet)
Task 11: review (adde6c303609e2561): spec ❌ — guide Limits bullet omits "recursion too deep"; Important: "each check runs in a worker with 2 s" (size/depth run in the parent first)
Task 11: minor (deferred): Critical badge described as "Own badge"
Task 11: fix round 1 dispatched (Limits bullet + not-found edge case + "Other Admins" + notes on hover)
Task 11: fix round 1 commit 8e69a7d753 (Limits bullet, not-found cases, Other Admins, tooltip); UserGuide vitest 35 passed; re-review dispatched (same reviewer)
Task 11: fix round 1/5 (5 addressed, 0 open — Limits bullet x2, not-found cases, Other Admins, tooltip; commits 579f8ae..8e69a7d)
Task 11: complete (commits 32ba629..8e69a7d, review clean)
ALL TASKS COMPLETE. Final whole-branch review dispatched (opus), range de6d6f9a70..8e69a7d753
FINAL REVIEW (ad1f705c3e37d738c, opus): With fixes. 0 Critical, 5 Important (cross-tenant pool DoS; downgrade re-opens rejected servers; Editor withdraw deletes once-approved server; slug clash 500; unmasked schema audit summary). Deferred-minor triage: only T5 path-masking and T5 shared pool must be fixed (= I5, I1); rest can wait.
Ruling: final fix wave per final-fixes.md — I1 per-org cap max(1,size-1) + 30 s per-tool cool-down + org_id on check_arguments; I2 downgrade deactivates unapproved servers; I3 withdraw only pending_review; I4 409 on slug clash; I5 mask stored schema summaries — cost if wrong: an org with heavy legit traffic queues on its own cap; a tool whose check timed out is refused for 30 s.
Ruling: include minors M1 (null arguments = {}), M2 (-32603 for "unavailable"), M3 (bare-name denial message names only the requested name; full reason in audit), M4 (guide/doc truth fixes) — M1 protects connected agents (anti-goal), M3 extends the no-disclosure ruling, M2/M4 truthful behaviour — cost if wrong: small behaviour/text differences.
Ruling: parked — monitor keys refused on ambiguous bare names (spec allows); cancelled request kills a healthy worker (bounded); shortened-name list entries documented not rejected.
Final fix wave dispatched (opus, BASE 8e69a7d753)
Final fix wave: ca94c83, 68b8301, 67c5844, e25e0ca (I1-I5, M1-M4); 1858 CI-list + 17 DB + downgrade/upgrade + Clients gates pass; scoped re-review dispatched to final reviewer (opus)
Final fix wave re-review (ad1f705c3e37d738c): all 9 ADDRESSED; Ready to merge: Yes. One new minor.
Ruling: parked — calls already queued when a tool's cool-down starts still take a worker (contained by the per-org cap; docs say "without taking a worker", slightly overclaimed) — no second fix wave allowed; recommended 2-line follow-up (re-check _cooling_down after taking a worker) + doc tweak — cost if wrong: an attacking org keeps its own share busy ~12 s instead of 2 s; doc sentence inaccurate for queued calls.
Ruling: parked for user — default MCP_ARGUMENT_CHECK_WORKERS stays 2 (single-org installs get 1 parallel check under the per-org cap; reviewer suggests 3); several orgs together can still fill the pool — cost if wrong: lower parallelism / residual multi-org contention.
PR #5778 opened 2026-12-16 (user said yes). Worktree ~/verifywise-d2 removed after PR (processes checked); this ledger copied here.
CI on e25e0caae5: FAIL Bundle Size Budget — aiGateway chunk 169.8 kB vs budget 158.0 kB (REGRESSION; develop Frontend Checks pass → caused by this branch). FAIL Tenant Isolation smoke-and-audit — `npx ts-node scripts/auditTenantIsolationCoverage.ts` exits 1 though its JSON says "status": "ok" (cause not yet found). 5 jobs still pending at handover (isolation-matrix x2, regression-suites, risk-links, Coverage/Coverage Gate). All other checks pass, incl. AIGateway pytest, Lint Types & i18n, unit shards 1-4, E2E 1-5, Semgrep, CodeQL.
Root causes (2026-12-16): smoke-and-audit fails at `check:org-scope --verify-tables`: ai_gateway_mcp_agent_key_roles + ai_gateway_mcp_tool_roles missing from Servers/scripts/orgScope/orgScopedTables.json (separate from tenantIsolation.registry.ts ruling). Bundle: aiGateway 169.8 kB > 158.0 kB. Handover: docs/session-handover-2026-12-16-d2-pr5778-ci.md
