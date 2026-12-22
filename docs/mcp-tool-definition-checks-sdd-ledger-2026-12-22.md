# SDD ledger — plan: docs/superpowers/plans/2026-12-22-mcp-tool-definition-checks.md
Spec: docs/superpowers/specs/2026-12-22-mcp-tool-definition-checks-design.md (approved by the user 2026-12-22)
Worktree /Users/gorkemcetin/verifywise-manifest, branch feat/mcp-tool-manifest-checks, plan commit 0255c0c495.
Rules for every subagent: no Co-Authored-By / AI attribution; no subagents; model always given; one build/test agent at a time.

## Pre-flight table
| Tasks | Produces / consumes | Found |
|---|---|---|
| 1 -> 3,4,5,6 | canonical_definition, definition_hash, changed_fields, matches_legacy, review_state, block_reason, short_hash, is_example_host | names agree |
| 2 -> 3,5,6 | columns incl. last_tool_notice_at (not in spec's data list) | Ruling 1 |
| 3 -> 6 | review["to_announce"]; Task 3 does not mark announced_at, Task 6 marks | agree |
| 3 -> 5 | crud/mcp_tool_definitions.py created in 3, extended in 5 | agree |
| 3 -> 8 | discovery.review.needs_review in router replies | agree; Task 3 must pass review through the three save replies and /discover (Ruling 2) |
| 4 -> 5 | definition_block used for `available` | agree |
| 5 -> 3 | NON_CALL_STATUSES added after Task 3 writes the statuses | harmless inside the branch |
| 4,8 | both edit Clients shared.ts (different exports) | sequential, no conflict |
| 3,5,6 | all edit routers/mcp_servers.py | sequential |
| 1 | tests vs code | fixed-hash test needs a first run to fill in: stated in the step |
| 2 | test records op calls | weak but real (names + order of downgrade) |
| 3 | "stores nothing without baseline and actor" vs "last_tool_check_at on success" | Ruling 3 |
| 4 | self-consistent |
| 5 | approval ending depends on statuses in crud/mcp_approvals.py (only pending/approved seen) | Ruling 4 |
| 6 | self-consistent |
| 7,8 | self-consistent |
| 9 | self-consistent |

Ruling 1: add servers.last_tool_notice_at — the spec's once-a-day notice rule needs a per-server time and leaves the how to the builder — a column nobody else reads if wrong.
Ruling 2: /discover and the save replies carry `review` — the spec's "message after Discover tools says how many need review" needs it — extra field in three replies.
Ruling 3: without baseline and actor the store writes nothing at all, also not last_tool_check_at — the check skips such servers anyway — none.
Ruling 4: ending open single-call approvals = set expires_at = NOW() on pending and unused approved requests of the tool unless an explicit terminal status exists — no new status value in a CHECK constraint — an approver sees a request expire early.

Task 1: dispatched (sonnet), BASE 0255c0c495
Task 1: implemented 27a77ba215 (24 tests), review dispatched (sonnet).
Carry to Task 3: JSONB refuses \u0000, lone surrogates and NaN/Infinity, which Task 1 hashes without error.
Ruling 5: the store keeps the hash of what the server sent and stores a JSONB-safe copy (\u0000 and lone surrogates replaced by U+FFFD, NaN/Infinity by null); a tool whose definition still cannot be stored is treated as a discovery failure for the server, never skipped silently — hash stays the detection key — the stored text can differ from the sent one in those characters.
Task 1: complete (commits 0255c0c..27a77ba, review clean). Minors parked for the final fix wave: (a) pin a second hash with non-ASCII text; (b) tests for ""/{} vs missing and for `name` in the each-field loop; (c) drop the wrong comment at mcp_tool_definitions.py:54 and compare values directly.
Carry to Task 3: a very deeply nested definition can raise RecursionError in the hash; catch per tool (Ruling 5 applies: discovery failure for the server, not a silent skip).
Task 2: dispatched (opus), BASE 27a77ba215
Task 2: implemented 1bd4a6e209 (7 tests, scratch DB run on stub tables), review dispatched (opus). Extra FKs organization_id->organizations, decided_by->users: decided_by must be a real user id or NULL.
Task 2: complete (commits 27a77ba..1bd4a6e, review clean). Minors parked for the final fix wave: (a) guard the data-step INSERT and pointer UPDATE with approved_definition_id IS NULL; (b) index approved_definition_id and offered_definition_id; (c) migration test asserts the whole downgrade WHERE clause.
Gate before push: run a0027 up/down/up on a scratch copy of a really migrated schema (reviewer: only stub tables were used).
Carry to Task 3: upgraded rows may hold inputSchema null or {}; after a downgrade+upgrade inactive tools come back as legacy-approved, so discovery must compare before reactivating (the legacy rule does that).
Carry to Task 9: rollback note: a downgrade keeps held tools closed only until the old code's next discovery.
Task 3: dispatched (opus), BASE 1bd4a6e209
Task 3: implemented 54256c400f (DONE_WITH_CONCERNS; 767 pass; DB file opt-in passed 4/4 on real migrations), review dispatched (opus). Open concern to rule on: rows inserted straight into tools on a baselined server (state approved, no definition row) become new.
Security review of 54256c400f (automated): (1) pruning can delete rejected definitions -> ACCEPTED, fix in Task 3 fix round.
Ruling 6: rejected definition rows are never pruned (spec said 20 newest others, and relied on hold_on_change; that flag is cleared by a later approval, so a pruned rejection would return as plain "changed") — rejections are Admin actions, bounded — a few extra rows per tool.
(2) baseline auto-approval -> no change: approved design (user 2026-12-22), Admin-started only, sealed tool_approved row per tool.
Task 3 review (opus): approved, no Critical/Important. Fix round 1 sent to implementer a6e64e5153d6c9ba7 (BASE for re-review 54256c400f): never prune rejected (Ruling 6); tool row without definition row but approved+text = legacy (Ruling 7); sanitized-name collision raises; tool_columns: non-string description -> "", non-dict schema -> {}; prune statement test.
Ruling 7: a tool row with state approved, stored text and no definition row is treated as an upgraded legacy row, not as new — rows written straight to the table (seed data) would otherwise lose their text — a hand-inserted row counts as approved, but whoever can insert rows already controls the database.
Parked (Task 3 minors): legacy match not limited to the first check (low impact, accepted); org-filter test only greps strings.
Carry to Task 5 (binding): decide_definitions takes the SERVER row lock first (lock_server), then the tool rows — discovery serializes on the server row; approve must also set the tool's older approved decisions to NULL and clear announced_at on undecided rows (approve_definition() from Task 3 alone does not).
Carry to Task 9: agent-control.md 539-548 still describes the old discovery.
Carry to CI check: tests/test_mcp_tool_roles_router.py not collected locally (google.auth missing in the venv).
Task 3: fix round 1 c07952dc57, re-review (sonnet) approved. Task 3: complete (commits 1bd4a6e..c07952d, review clean).
Carry to Task 5: reuse services.mcp_tool_review.tool_columns(definition) -> (description, input_schema).
Task 4: dispatched (opus), BASE c07952dc57
Task 4: implemented e2646264f8 (DONE_WITH_CONCERNS; 993 gateway tests, 74 client), review dispatched (opus).
Ruling 8: an exact exposed-name (<slug>-<tool>) match wins over another server's bare-name match even when it is held, and is then refused; the "usable first" preference applies among bare-name carriers and among colliding exposed names only — an agent that named the server must not be sent to a different server's tool — a held tool's refusal instead of a silent redirect. To fix in Task 4 fix round 1 (implementer concern 3).
Accepted (concern 1): approved rows with approved_definition_id NULL (seed data) stay usable; the NULL id only counts for a blocked tool. Accepted (concern 4): monitor key ambiguity between an approved and a changed tool of the same bare name stays ambiguous.
Carry to Task 8: de/fr/es for "Tool definition waiting for review"; separate label for rejected.
Task 4 review (opus): Needs fixes. Important 1 = prefixed-name redirect (plan-mandated; Ruling 8 refined: the exposed-name winner over all rows is returned and refused when it is blocked AND was approved before; a never-approved one yields; tools/list agrees; spec sentence "Name lookup" amended in the fix commit — changes the approved spec's wording, TELL THE USER in the final rulings list). Minors sent too: definition_block fails closed on missing keys; org filter on the servers joins in crud/mcp_tools.py; label "Would have been blocked: tool definition not approved"; tests (shortened name, monitor+denial+never-approved); docstring wrap.
Fix round 1 sent to implementer a24f57e0744bdd70c (BASE for re-review e2646264f8).
Reviewer ⚠️: changed SQL of Task 4 not run on real PostgreSQL -> add to the gate before push (scratch DB run of tools/list, tools/call, GET /mcp/tools/server/{id}). Ending open single-call approvals is Task 5's (planned there).
Task 4: fix round 1 b9c67461ed (1004 pass), re-review dispatched (opus).
Task 4: re-review (opus) approved. Task 4: complete (commits c07952d..b9c6746, review clean). Parked minor: resolve_tool docstring wording at mcp_proxy_service.py:182-184.
Carry to final gates: google.auth missing in local venv (test_invalid_unicode_body, test_mcp_tool_roles_router) -> confirm in CI or install in a scratch venv.
Task 5: dispatched (opus), BASE b9c67461ed
Task 5: implemented a9c5444b47 (DONE_WITH_CONCERNS; 1464 pass; DB file 12 pass on real migrations incl. discovery/approve race), review dispatched (opus).
Accepted choices: 409 for a tool its server no longer offers; approve-all sends one notice, log row per tool.
Carry to Task 6: Servers wording for config actions definition_approved / definition_rejected (title would read "MCP tool definition_approved").
Note for final rulings: an ended approval still reads "approved" with a past expires_at when polled.
Task 5 review (opus): approved, no Critical/Important. Task 5: complete (commits b9c6746..a9c5444, review clean).
Parked for the final fix wave (Task 5 minors): (1) approval-request insert in the proxy conditional on the tool's approved_definition_id still being the resolved one (narrow race with approve); (2) bound tool_id on the per-tool routes (MAX_ID) so an oversized id is 404 not 500; (3) tools_to_review subquery pasted three times in crud/mcp_servers.py; (4) routers/mcp_servers.py imports helpers from routers/mcp_tools.py -> small shared module.
Ruling 9: switching a server to "alert" also emails Admins (it weakens a control, per the comment at _EMAIL_EVENTS) — done in Task 6 with its own action and wording — one more email type.
Accepted: last_tool_check_at is returned to every role that can read the server (spec says "shown to Admins"; nothing sensitive).
Task 6: dispatched (opus), BASE a9c5444b47
Task 6: implemented 78f7b70d20 (DONE_WITH_CONCERNS; gateway 1045, Servers 78, DB file 14 on real migrations), review dispatched (opus).
To fix in Task 6 fix round: approve-all notice reads 'MCP tool "3 tools of GitHub"' -> own action definitions_approved worded "<who> approved <n> tool definitions on MCP server <name>".
Accepted: in-app notice reuses type ai_gateway_config_change (a new enum value needs a Servers migration; not worth it); a notice is lost if the backend is down at send time (tools still show as waiting); run_discovery returns notice_sent.
Carry to Task 9: deployment note — the check's session advisory lock needs a direct or session-pooled connection (PgBouncer note).
Carry to Task 8: bell shows the notice on one line.
Task 6 review (opus): Needs fixes. Important 1: quiet period tied to "currently offered" lets a constantly changing server send a notice every run (plan-mandated wording; reviewer measured 6 of 6).
Ruling 10: quiet period = last_tool_notice_at < 24 h, nothing else; last_tool_notice_at is cleared when the server has no active tool in state new/changed left (after a decision, or after a discovery with needs_review 0) — matches the spec sentence — a change within 24 h of an unreviewed earlier notice is not announced until the day is over (it is still held and shown on the page).
Fix round 1 sent to implementer aa7c037dac47f3f00 (BASE for re-review 78f7b70d20): Ruling 10; unlock safe on cancellation; in-app text joined with "; "; quiet job log on empty runs; approve-all wording (definitions_approved).
Task 6: fix round 1 6ca3627960 done; fix round 2 sent (Ruling 10 amended: only an Admin decision clears last_tool_notice_at; a restore by the server does not — closes the alternating-server flood — a change after a genuine restore can wait up to a day for its notice, still held and shown).
Task 6: fix round 2 948b7629f1, re-review of 78f7b70..948b762 dispatched (opus). Task 7: dispatched (opus), BASE 948b7629f1 (client files only; runs beside the read-only re-review).
Task 6: re-review (opus) of both fix rounds approved. Task 6: complete (commits a9c5444..948b762, review clean).
Parked for the final fix wave (Task 6 observations): (1) sole-Admin manual discovery: a notice with no recipient must not set last_tool_notice_at; (2) _run_lock: the commit after pg_try_advisory_lock sits before the try (cancellation window); (3) docs line: a definition is announced once until that tool's next approval.
Task 7: implemented 8b44353e13 (DONE_WITH_CONCERNS; 93 tests), review dispatched (sonnet).
Facts: this branch's renderWithProviders has no `session` preload (that is on develop after #5814); tests mock useIsAdmin. Page had no role check; useIsAdmin used.
Ruling 11: on the tools page non-Admins no longer see the edit pencil and the approval toggle (the gateway refuses them anyway) — consistent with "non-Admins see states and no buttons" — to do in Task 7 fix round.
Gate before push: merge develop (cookie sessions, #5814) into this branch and re-run client tests; look at the two pages in a browser.
Task 7 review (sonnet): approved, no Critical/Important. Fix round 1 sent to implementer acd59fee662e9f900 (BASE for re-review 8b44353e13): invisible-change warning; no close while submitting + tool named in messages; parameter list for new tools; raw collapsed; 200-parameter cap; line count on overflowing boxes; table name/description through showHidden; non-Admins lose pencil and toggle (Ruling 11); shadowed t; 409 names not through t()/link detection.
Not done (accepted): outside text in aria-label (escaped, through showHidden); only the chip opens the drawer.
Task 7: fix round 1 34898476f4 (106 pass), re-review dispatched (sonnet).
Parked for the final fix wave (Task 7): (1) the raw text cannot show 1 vs 1.0 because it is built from parsed JSON -> gateway returns approved_definition_text / offered_definition_text (jsonb::text) for Admins and the drawer's raw sections use them; (2) for a new tool, say that the raw schema holds more than the parameter list when it does.
Task 8: dispatched (opus), BASE 34898476f4 (runs beside the read-only re-review).
Task 7 re-review (sonnet): needs another round. Important (introduced by my fix point 4): for a new tool, schema content outside `properties` (root description, anyOf, $defs, no properties object) is hidden behind the collapsed raw schema with no note. Minor: invisible-change warning suppressed by an "unrecorded" field.
Task 7 fix round 2 (to send AFTER Task 8's implementer commits: both write Clients/src/i18n/modules/mcpServers.ts): for a new tool whose schema is not an object or has keys beyond type/properties/required -> raw schema starts open plus a note; `every` also accepts "unrecorded". Implementer acd59fee662e9f900, BASE 34898476f4 + Task 8 commit.
Task 8: implemented 91a5cbdf62 (DONE_WITH_CONCERNS; 270 pass), review dispatched (sonnet). Task 7 fix round 2 sent, BASE 91a5cbdf62.
Task 8 review (sonnet): Needs fixes. Important 1 (my instruction): "System" shown for old agent calls whose key was deleted (null agent_key_id) -> only for the five tool_* statuses, else keep the dash; both places.
Task 8 fix round 1 (to send to a7ef9b80b61af1bc3 AFTER Task 7 fix round 2 commits; one writer at a time): Important 1; on edit send on_tool_change only when it differs from the value the modal opened with; drawer shows result_summary and hides the result block for tool_* rows; Discover hint only for Admins (others: "Waiting for an Admin to run Discover tools"); approve-server message also carries the review count.
Task 7: fix round 2 ca38ccdc20 (121 pass), re-review dispatched (sonnet). Task 8 fix round 1 sent, BASE ca38ccdc20.
Automated security review of ca38ccdc20 (valid, MEDIUM): hasContentBeyondParams treats any `type` / `required` value as parameter content, so text placed there is hidden for a new tool. To fix in Task 7 fix round 3 (after Task 8 fix round 1 commits and the round 2 re-review is back): `type` counts only when exactly "object"; `required` only when an array of strings all naming keys of `properties`; anything else -> true (raw open + note).
Task 7 re-review of round 2 (sonnet): needs another round — same hole as the security review (type / required values unchecked). Round 3 content (send after Task 8 fix commits): the type/required rule above + tests for both; and for a changed tool, "The schema changed outside the list of parameters" also opens the raw schema of both sides and uses the warning style, not grey.
Task 8: fix round 1 e024237b6d (277 pass), re-review dispatched (sonnet). Task 7 fix round 3 sent, BASE e024237b6d.
Task 8: re-review (sonnet) approved. Task 8: complete (commits 3489847..e024237 excluding Task 7's ca38ccd, review clean).
Parked for the final fix wave (Task 8): drawer on tool definition rows still shows "Tool use ID —" and an empty "Events" heading; a failed discovery on approval still says only "Server approved".
Task 7: fix round 3 35e7d362f2 (133 pass), re-review dispatched (sonnet). Task 9: dispatched (sonnet), BASE 35e7d362f2.
Task 7: re-review of round 3 (sonnet) approved; reviewer could not construct an unannounced input. Task 7: complete (commits 948b762..35e7d36 excluding Task 8's two commits, review clean after 3 fix rounds).
Parked for the final fix wave (Task 7): weak content assertion at ToolReviewDrawer.test.tsx:101-103; the ">200 parameters" note uses the muted style.
Task 9: implemented 2827651afd (DONE_WITH_CONCERNS), review dispatched (sonnet). My dispatch was wrong about upgrade (spec line 73 is right: existing tools are approved at migration; the implementer documented the code).
Spec gap found (final fix wave): spec line 73 says upgraded tools are "shown as 'Accepted at upgrade'"; the client has no such label -> add it on the tools page for an approved tool whose approved definition is the upgrade one (no hash / approved_definition_id null), with de/fr/es.
Accepted: a tool-change mode switch emails Admins in either direction (hold->alert and alert->hold); documented as such.
Task 9 review (sonnet): Needs fixes (3 Important text errors: raw view cannot show 1 vs 1.0; log summaries overstated; stale "Would block" paragraph; 7 minors + zero-width example). Fix round 1 sent to a8fb2e3e54c2165b8, BASE for re-review 2827651afd.
Ruling 12: no gateway change to return definitions as text; the screen's warning is reworded in the final fix wave to say the two versions can look identical (raw text included) and to reject if unsure — honest and cheap — an Admin cannot see what a number-format-only change is.
(Replaces the parked Task 7 item "gateway returns *_definition_text".)
Task 9: fix round 1 8d2b8498d7, re-review dispatched (sonnet).
Final whole-branch review dispatched (opus), range 41e0c39482e8308a232ed23920b53d14cc51a177..8d2b8498d7.
Task 9: re-review (sonnet) approved. Task 9: complete (commits 35e7d36..8d2b849, review clean). ALL NINE TASKS COMPLETE.
Parked for the final fix wave (Task 9): agent-control.md "Review API": write "Of the routes below, writes are Admin only, except ...".
Final whole-branch review (opus): ready to merge with fixes. No Critical. Important: (1) no limits on tool count / reply size / store time in the unattended check; (2) sole-Admin manual discovery silences next day's notices; (3) empty or malformed tools/list deactivates all tools unattended; (4) invisible-change warning advises a check that cannot work. Minors + triage of parked items in the reviewer's report (in the session transcript).
Ruling 13: limits = 5 MB tool list, 1000 tools per server, 256 KB per definition, 255-character names; a breach is a failed discovery that stores and deactivates nothing — numbers are my choice, generous for real servers — a legitimate server above a limit cannot be used until the constant is raised.
Ruling 14: an empty tool list from the regular check (server has active tools) is a failed discovery; only an Admin-started discovery may deactivate everything. A missing/non-list `tools` always fails. No log status for removed tools (spec: "deactivated, as today") — removals stay outside the log.
Ruling 15: a discovery an Admin starts marks definitions announced but does not start the 24 h quiet period; only a notice to all Admins does — a manual discovery can never silence the unattended check — after a manual discovery other Admins may get a second notice within the day.
Ruling 16: "Accepted at upgrade" = new column from_upgrade on the definition row, set by a0027 (edited in place, unreleased), API field accepted_at_upgrade, chip label on the tools page.
Final fix wave dispatched (opus), brief final-fix-brief.md, FIX_BASE 8d2b8498d7.
Final fix wave: b3e6a396ad, 05da87f4d4, f11df0490b, 51614e0bcc, c56c1b4ca7 (DONE_WITH_CONCERNS; gateway 1348 + 82 with google.auth stubbed; DB file 16 on real migrations; a0027 up/down/up OK; Clients 828; Servers 41; all static checks pass). Security review of b3e6a39 (decompression amplification past the 5 MB cap): fixed in 05da87f4d4.
Ruling 17: an Admin's approval of a definition clears its from_upgrade mark — the label says "nobody reviewed" — addendum sent to the fixer.
Open, to tell the user (not fixed, outside this feature's scope): the tools/call forwarding path reads and unpacks a whole upstream reply with no size limit (pre-existing). The regular check's worst case is about 290 s against the backend's 300 s wait.
Fix wave addendum b0c3a3b4dd (unit 813, DB file 17). Scoped re-review of 8d2b849..b0c3a3b dispatched (opus).
Fix wave re-review (opus): all items fixed; residual: Important 1 (session close has no total timeout, introduced by the wave); out-of-scope Important (server-chosen charset decodes quadratically on the event loop); minors.
Ruling 18: one small residual commit instead of parking (session-close timeout, UTF-8 only, stop unpacking at eof, >20 pages fails, advisory lock call inside try, clearer store-timeout text) — both Importants defeat the limits the wave added and are a few lines each — the skill says no second wave; the push-time security check and /code-review still cover the commit.
Parked, to tell the user (not fixed): FOR SHARE wait of an approval-needing call during a discovery store; token endpoint reply has no size limit (mcp_token_service.py:232); tools/call reply has no size limit; a very slow database could make a 1000-tool server time out every regular check.
Residual fixes e685447064 (gateway 1174, DB file 17). Next: merge origin/develop, gates.
Merged origin/develop (bf7419baa8, no conflicts). GATES PASS on it: gateway full CI list 2743 (google.auth present, scratch venv); static checks + check.mjs; vitest 861; jest 103; Semgrep 1.178.0 0 findings on 84 changed files; scratch PG: a0027 up/down/up with an existing tool, list/resolve/update SQL, cross-org empty, 17 DB tests; DB dropped. No co-author lines.
Left: browser look (mocked API), /code-review on the full range, push, ask about the PR.
Browser look done (mocked API, 1440 and 820 px); fixed: servers table actions clipped by the wider Tools column. Next: /code-review on origin/develop...HEAD, push, ask about PR.
/code-review (high) on origin/develop...639cfc4b54: 6 important + 1 nit, all accepted; fix round sent to a6b8bd00e29b70bf4, BASE 639cfc4b54. Next: re-review of those commits only (max 2 rounds), Semgrep on changed files, push, ask about PR.
Ruling 19 (replaces the log part of Ruling 14): removed tools get a log row, new status tool_removed, no notice — tools now disappear unattended — a sixth status to maintain.
Ruling 20: regular check gives a server 25 s (spec said 10) and starts none after 220 s (was 240) — slow but working servers would otherwise be marked Unhealthy every 10 minutes — fewer slow servers fit in one run.
Ruling 21: at most one change row per tool per 24 h while it waits for review — a constantly changing server would flood the sealed log and the SIEM export — intermediate versions in that day are not each logged.
Ruling 22: a discovery that finds no tools does not count as the first approval.
Code review round: 0f89745f0e, fe3280e685, 87e7cbc05b (gateway 2764, DB 19, Clients 831, Servers 25). Re-review dispatched (opus).
PAUSED by the user until 12:00 on 2026-12-22. Semgrep 0 findings on 87e7cbc05b. On resume: finish the re-review of 639cfc4b54..87e7cbc05b (agent a1771040a908737fc, stopped; resume with SendMessage), then push, then ask about the PR and list the rulings.
Re-review (opus) approved. Doing: skipped log row is written once 24 h have passed; CLAUDE.md status list; bounded start_tool_check.
Own fix after re-review: log catch-up (note_skipped_log_row), CHECK_START_SECONDS 5, CLAUDE.md. Gateway 2778 passed, DB 20 passed, semgrep 0. Round 2 review (sonnet) dispatched on 87e7cbc05b..HEAD; then push, ask PR. Ruling 23: a log row skipped by the daily limit is made up for with one row about the current state — the log must not end on a wrong state — one extra row per tool per day at most.
Round 2 review: approved; doc sentence fixed. Pushing; next: ask the user about the PR and list the rulings.
PUSHED. Waiting for the user's yes on the PR.
PR #5825 opened into develop on the user's yes. Merge only when asked.
