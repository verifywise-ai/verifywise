# SDD ledger — plan: docs/superpowers/plans/2026-10-12-extension-sync-engine.md
Spec: docs/superpowers/specs/2026-10-12-extension-sync-engine-design.md
Plan commit: 7e750fda2 (12 tasks: 1,2,3,4,5,6a,6b,7,8,9,10,11 in plan numbering; see brief per task)
Ruling: Task 11 also moves VWToggle/VWSelect into Clients/src/presentation/components/ — a shared component must not import from a page folder (user rule: prefer shared components) — costs a slightly larger Task 11 diff if wrong.
Ruling: keep CustomizableButton for Sync now (house component over pixel-identical look) — costs a minor visual difference from today's button.
Status 2026-10-12 (handover): NO task started. Pre-flight conflict scan NOT run (agent launch blocked by auto-mode classifier). Next: run the pre-flight scan, then Task 1.

Session 2026-10-12 (resume): npm install done in Servers + Clients. Pre-flight scan dispatched.
Pre-flight scan: run 2026-10-12, table in preflight-scan.md (1 blocking, 7 should-fix, 9 cosmetic).
Ruling: F1 (6a build fails, TS6133 on unused module-private throwIfNotReady) — Task 6a exports throwIfNotReady so it compiles under noUnusedLocals; 6b/7 use it — costs one extra export if wrong.
Ruling: F2 (Task 11 Step 2 range deletes the "What a sync does" list that Step 3 edits) — Task 11 implementer rewrites the section so the list survives, updated for the engine; Step 3 anchors are matched by meaning, not verbatim — costs a doc reword if wrong.
Ruling: F3 (spec: "deprecated in swagger") — follow the user decision in the 2026-10-12 handover: deprecated in comments and docs only, swagger is generated and never hand-edited; no generator change in this branch — costs a missing swagger deprecated flag, easy follow-up.
Ruling: F4 (Task 6b grep for RunRef matches OwnedRunRef) — the check passes if the only matches are OwnedRunRef — costs nothing.
Ruling: F5 (Task 7 grep for jira_assets_sync_history matches the audit script) — the check passes if the only match is scripts/auditTenantIsolationCoverage.ts (kept on purpose by Task 1) and the migration/check scripts — costs nothing.
Ruling: F6 (Task 10 leaves mountedRef dead) — Task 10 deletes mountedRef and its effect if nothing else reads them — costs nothing (noUnused would flag it anyway).
Ruling: F7 (build does not type-check extensions/sync-engine before Task 4) — Tasks 2-3 also run tsc --noEmit on a scratch tsconfig extending Servers/tsconfig.json that includes extensions/sync-engine/**/*.ts — costs a few seconds per task.
Ruling: F8 (Task 1 isolation test exercises no app code) — keep it as the plan's table-level case; Task 8 adds the route cases that exercise app code — costs one weak test until Task 8.
Ruling: cosmetic (migration keeps newest started row WITH a token as live) — accept: the old code only wrote token-less rows as failed skips, so a started row without a token is not a real run — costs nothing.
Ruling: cosmetic (plan adds last_finished_run, canSchedule, displayName, runDeadlineMs, withClaim triggeredBy, providers.ts beyond the spec) — accept as plan elaborations that implement spec behaviour (displayName is required by the user's event-log decision) — costs small API surface if wrong.
Ruling: cosmetic (Task 3 Step 10 re-runs wrong check script) — Task 3 runs checkExtensionSyncEngineSql.js — costs nothing.
Ruling: cosmetic (anchors not verbatim: jiraAssets.service.ts wrapped sentence, comment banner) — implementers match those two anchors by meaning — costs nothing.
Ruling: cosmetic (repeated ownership WHERE in claim.ts, untranslatable "Every N hours", panel imports from Jira folder) — leave to task review; panel import is already covered by the VWToggle/VWSelect move ruling for Task 11 — costs reviewer findings later.
Task 1: dispatched (BASE 7e750fda2, implementer sonnet)
Task 1: minor (deferred): checkExtensionSyncMigration timestamp assertion is circular (same AT TIME ZONE expr); assert ~120 min before now() or set non-UTC session tz
Task 1: minor (deferred): empty-source setval branch (is_called=false) not exercised by the check script
Task 1: minor (deferred): throwawayPostgres.js leaks temp dir if initdb/pg_ctl start throws (try starts too late); close() throw can mask original error
Task 1: minor (deferred): extensionRuns.isolation.test.ts is a tautology until Task 8 adds route cases — verify Task 8 lands them
Task 1: minor (deferred): up() runs insert lacks ON CONFLICT while settings insert has it (harmless under SequelizeMeta)
Task 1: ⚠️ isolation test + auditTenantIsolationCoverage not run locally (no migrated test DB) — rely on CI backend-checks
Task 1: complete (commits 7e750fd..a0dc691, review clean)
Task 2: dispatched (BASE a0dc6913f, implementer sonnet; F7 scratch-tsconfig ruling carried)
Task 2: implementer DONE (d8c7fe061, 51 tests); review dispatched (opus) on a0dc6913f..d8c7fe061
Task 2: review — Needs fixes: 2 Important (plan-mandated), 5 Minor. ⚠️ abandoned-close hook: resolved — Task 3 Step 6.2 wires closeStaleRuns into recordFailureForSchedule. ⚠️ real-SQL concurrency: Task 3's checkExtensionSyncEngineSql.js covers the ownership fragment; advisory lock/partial index stay mock-tested (index proven by Task 1 check).
Ruling: Task 2 Important 1 (heartbeat/finalize without t inside a txn holding FOR SHARE on the run row hangs forever) — fix despite plan text: heartbeat(t?: Transaction) optional, JSDoc on RunContext that heartbeat/finalize/release must get t inside such a txn, SET LOCAL lock_timeout guard on the out-of-txn heartbeat — spec allows (RunContext signatures are additive), later tasks calling heartbeat() still compile — costs a slightly wider RunContext if wrong.
Ruling: Task 2 Important 2 (failRun throws before its try on exotic thrown values) — fix: compute message/code inside try, harden errorMessage String(err) with fallback "Unknown error", add Object.create(null) test case — spec review focus requires close-as-failed — costs nothing.
Ruling: fix must keep Task 3's anchors verbatim in claim.ts: "    await closeStaleRuns(provider, orgId, transaction);", finalize tail "if (!rows || rows.length === 0) throw new RunSupersededError(this.runId);\n    this.markSettled(transaction);\n  }", failRun "      )) as unknown as [Array<{ started_at: Date }>, unknown];\n      return rows?.[0] ?? null;\n    });".
Task 2: minor (deferred): finalize code not length-checked vs VARCHAR(64) → completed run recorded failed
Task 2: minor (deferred): errorCode ignores Sequelize parent.code/original.code (isUniqueViolation does check them)
Task 2: minor (deferred): runDeadlineMs not validated in registerSyncProvider; deadline >15 min without heartbeat gets abandoned
Task 2: minor (deferred): abandoned closes not logged in claimRun
Task 2: minor (deferred): deadline test context not disposed
Task 2: fix round 1/5 dispatched (resumed implementer; FIX_BASE d8c7fe061)
Task 2: fix round 1/5 (2 addressed, 0 open; commits d8c7fe0..480c4f9)
Task 2: minor (deferred): finalize/release without t inside a FOR SHARE txn still have no lock timeout (documented in JSDoc only); 10s timeout hardcoded/untested
Task 2: complete (commits a0dc691..480c4f9, review clean after 1 fix round)
Task 3: dispatched (BASE 480c4f930, implementer sonnet)
Task 3: implementer DONE (ed716e7c4, 93/93 engine tests, SQL check passed); review dispatched
Task 3: minor (deferred, plan-mandated): runClaimed calls finalize(result) without t → completion UPDATE and resetScheduleFailures are two autocommits; reset failure leaves streak set until next success. Fix: finalize wraps both in a txn when no t is given
Task 3: minor (deferred): parseIntervalHours accepts "0x10", "1e2", "+12" via Number(); tighten with /^\d+$/
Task 3: minor (deferred): failRun/finalize bookkeeping tests don't assert the transaction is passed to recordFailureForSchedule/resetScheduleFailures
Task 3: complete (commits 480c4f9..ed716e7, review clean)
Task 4: dispatched (BASE ed716e7c4, implementer sonnet)
Task 4: implementer DONE (1c95776af, 146/146); review dispatched
Task 4: review dispatch DENIED by auto-mode classifier ([Auto-Mode Bypass]) — waiting on user; review package ready at review-ed716e7c4..1c95776af.diff
Task 4: ⚠️ removeJobScheduler("jira_assets_scheduled_sync_check") and worker routing of old names to the engine are Task 6a's (plan line ~5226) — verify in 6a review
Task 4: minor (deferred): registerAllSyncProviders sets registered=true before the loop; a throw leaves the rest unregistered and crashes worker import
Task 4: minor (deferred): tick due row with non-positive organization_id counted in candidates only, silently skipped
Task 4: minor (deferred): worker discards TickSummary; tick leaves no log trace
Task 4: complete (commits ed716e7..1c95776, review clean)
Task 5: implementer dispatch DENIED by auto-mode classifier ([Auto-Mode Bypass]); brief ready at task-5-brief.md; BASE 1c95776af — waiting on user
Ruling (user-approved 2026-10-12): from Task 5 on, implementation runs inline in the controller session (auto mode blocks implementer agents); task reviews still dispatched as agents when allowed, else reviewed inline — costs the fresh-context-per-task isolation.
Task 5: implemented inline (commit c958d320c, 48/48 task tests, 300/300 broader); review dispatched
Task 5: minor (deferred): patchScheduleCtrl getSyncProvider/logProcessing outside try → a throw hangs the request in Express 4
Task 5: minor (deferred): no test pins unauthenticated request to a provider key → 401 (real middleware order)
Task 5: minor (deferred): RunView timestamps from row_to_json are strings with session-tz offset; RunListRow Dates serialise as Z — differ in format (watch in Task 10)
Task 5: minor (deferred): missing :key param → "" → catalog 404, untested
Task 5: complete (commits 1c95776..c958d32, review clean)
Ruling: Task 6a test "updates each linked object..." asserts transactions == heartbeat count instead of none — Task 2's heartbeat lock_timeout fix opens a short txn per out-of-txn heartbeat; intent (object updates not in a txn) kept — costs nothing.
Task 6a: implemented inline (commit 9783787b9, 454/454); review dispatched
Task 6a: background security check flagged lost mutual exclusion (sync vs import/remove) — the plan's documented 6a→6b interim; closed by Task 6b. Do not deploy mid-plan.
Task 6a: ⚠️ runs no longer write jira_assets_config.last_sync_* — Task 7 derives them from the engine; must not ship before Task 7 (plan interim note)
Task 6a: minor (deferred): producer test "retires ... before scheduling the tick" doesn't assert order (use invocationCallOrder)
Task 6a: minor (deferred): changed assertion proves no-txn indirectly; stronger: every "WITH link AS" call has options.transaction undefined
Task 6a: minor (deferred): stale "scheduler" comments at jiraAssets.service.ts ~96/785/906 and scheduledSync.utils.ts header — fix in 6b/7
Task 6a: complete (commits c958d32..9783787, review clean)
Task 6b: implemented inline (commit 01e321a71, 444/444); review dispatched
Task 6b: minor (fold into Task 7): import test "takes the same claim as sync" lost its no-run-row assertion; add expect(sqlCalls("INSERT INTO extension_sync_runs")).toHaveLength(0)
Task 6b: ⚠️ interim until Task 7: startManualSync pre-check + status/history read the old table; imports/removals not in history panel
Task 6b: complete (commits 9783787..01e321a, review clean; deletion set verified unchanged)
Task 7: implemented inline (commit 19cdfa98c, 444/444, SQL check passed); review dispatched
Task 8: implemented inline (commit cea0fce5d); integration 4/4 + coverage 37/37 + audit ok on throwaway PG 55434 (Task 1 ⚠️ isolation/audit now verified locally); review pending
Task 7: minor (deferred): saveConfig writes config then saveSchedule without a shared transaction (partial write on saveSchedule failure)
Task 7: minor (deferred): legacy GET /sync/status does ~4 queries per poll (getPublicConfig + getRunStatus duplicate last-finished/settings work) — deprecated route
Task 7: minor (resolved): composed getPublicConfig SQL ran on real PG via Task 8 integration (PATCH /schedule → jiraCanSchedule → 200)
Task 7: minor (deferred): ?limit=7.5 now 20 (was 7)
Task 7: complete (commits 01e321a..19cdfa9, review clean)
Task 8: review agent DENIED by auto-mode classifier — reviewed inline by the controller (user-approved fallback)
Task 8: inline review — Spec ✅; isolation cases non-vacuous (both orgs enabled → 200-with-empty proves scoping; owner positive control; owner row unchanged after attacker PATCH; Editor 403 from authorize since enablement exists). No issues.
Task 8: complete (commits 19cdfa9..cea0fce, review clean, reviewed inline)
Task 9: implemented inline (commit 58514b317, 15/15); review dispatched
Task 9: minor (deferred): initial server schedule can overwrite a local edit made before the first status arrives (persistSchedule true); fix: skip initial-load effect after a local edit, or setScheduleState(saved) on newest successful save
Task 9: minor (deferred): syncNow setIsSyncing(false) on refused path has no mounted check
Task 9: minor (deferred): two pollers during Sync now (query refetchInterval + loop) — ~2 status requests / 3 s
Task 9: minor (deferred): clearScheduleError not memoised (new identity each render)
Task 9: minor (deferred): poll loop status read not aborted on unmount (harmless)
Task 9: minor (deferred): tests miss overlapping-save newest-decides, persistSchedule:false before load, unmount mid-request
Task 9: complete (commits cea0fce..58514b3, review clean)
Task 10: implemented inline (commit 10a5053d6, 77/77); review dispatched
Task 10: minor (deferred): "Every N hours" for a non-preset interval is not translatable (template literal)
Task 10: minor (deferred): Failing since alert uses role=alert (consistent with Last sync)
Task 10: minor (deferred): orphaned "Sync Interval" title-case translation keys in de/fr/es
Task 10: minor (deferred): tests miss post-save Save Configuration omitting sync fields, Failing since date/hidden-at-0, header Last sync
Ruling: Task 10 minor "lost CircularProgress spinner on Sync now while syncing" — fix in Task 11 (startIcon spinner while running) — the user's decision allows only three visible changes on the Jira page — costs one line if wrong.
Task 10: complete (commits 58514b3..10a5053, review clean)
Task 11: implemented inline (commits c4be4d0, 3442bae); all gates green; review dispatched
Task 11: minor (deferred): extensions.md per-extension Jira route row lacks "(deprecated)" on POST /sync, GET /sync/status, GET /sync/history, PATCH /config/sync
Task 11: minor (deferred): extensions.md says deprecation is in "controller comments" — it's in the controller doc comments AND service comments; wording
Task 11: complete (commits 10a5053..3442bae, review clean)
ALL TASKS COMPLETE. Final whole-branch review dispatched (c5d8f439b..3442baef7).
Final review: READY TO MERGE (0 critical, 0 important, 5 minor); all 38 deferred minors OK TO DEFER; no rulings disputed.
Ruling: final-review fix wave (inline) covers minors 1-4: deploy-window docs (legacy job before migrate; in-flight run copied live → up to 15 min 409, spec-intended), panel controls disabled until status/config loaded, finalize wraps completion + streak reset in one txn when no t — costs a small diff.
Ruling: final-review minor 5 ("Every N hours" untranslated) parked — API-only path, i18n audit cannot see template literals — costs an English label for non-preset intervals.
Final fix wave: commit c7c144d8a (finalize atomic + test; panel/page loading lock + test; deploy-window docs); engine/jira/automations 445/445, client 77+1 tests, build/format/typecheck clean; scoped re-review dispatched
Final fix wave re-review: agent DENIED by auto-mode classifier — reviewed inline. Findings 1-4 ADDRESSED (finalize no-t callers are runClaimed/withClaim outside any txn; rollback leaves settled false → failRun/superseded paths unchanged; panel scheduleLocked + page canManage&&configLoaded with test; docs verified vs start.sh lines 14/18). No new breakage.
Final review: clean after one fix wave. Next: /code-review on the branch (standing order).
/code-review on branch (c7c144d8a): 9 findings. Fixed #3 (panel unlocks with defaults after a failed first status → lock until status loaded, test) and #9 (stale mountedRef comment) in commit after c7c144d8a.
Ruling: /code-review #1 (in-flight run copied live, 15 min 409, counts as failure) — keep: spec "Errors and edge cases" mandates it; documented in extensions.md deploy note — costs one possible false "Failing since" per deploy if wrong.
Ruling: /code-review #2 (old/new processes don't exclude each other) — owner decision "deploy API and worker together", documented — costs nothing if followed.
Ruling: /code-review #4 (legacy waiting job invisible to queued check right after deploy) — deploy-window edge, one-release legacy path — park — costs a possible misleading "skipped" after a deploy.
Ruling: /code-review #5-#8 (extra queries in readiness / legacy status, duplicated schedule-patch validation, duplicated queued lookup) — park as follow-up cleanups; legacy ones go away when the old routes are removed — costs some duplicate queries per request.

## 2026-10-13 evening — fixes on PR #4967
- 19db889dd: due query filters status<>'skipped' (token-less migrated history counts); POST /config saves only given sync fields; tick sweeps stale runs before due query.
- 2556e6546: extension_sync_settings.updated_by (+saveSchedule userId); POST /config connection+schedule in one transaction; "Failing since" only while schedule on; migration renamed 20261012200000 → 20261013105301 (date-generated).
- fe3f610a2: Jira page keeps schedule locked + error when GET /config fails. ffe77e153: docs — check scripts run by hand.
- Review pass 4: no code-change findings under the cutoff. Deferred: finalize-after-commit marks run failed (rare), no-tx finalize lock_timeout (latent), polling/query/validation dupes, raw MUI Alert, never-ready orgs rechecked per tick, throwawayPostgres cleanup.
- Merge readiness: CI green on fe3f610a2 (rerun on ffe77e153 docs-only); needs approving review; not browser-tested.
