# SDD ledger — plan: /Users/gorkemcetin/verifywise-copilot-byo/docs/superpowers/plans/2026-12-16-copilot-own-app-registration.md

Spec: user decisions 2026-12-16 recorded in the plan's Spec line + Global Constraints (no separate spec file). Rulings provisional against those.
Task 0: complete (81653d1c6c, committed in earlier session)

## Pre-flight
| Pair / task | Produces → consumes | Finding |
|---|---|---|
| T1 → T2 | table columns → service SQL | consistent (client_id, *_encrypted, thumbprint, expires_at, hash_key_encrypted) |
| T2 → T3 | getDeploymentCredentials/resolveCredentials/hashKeyFor → MSAL/graph/hash callers | T2 moves env parsing; T3 deletes getCopilotUsageEnv. See R2 |
| T2 ↔ connection.service | T2 needs connection status + redirect URI; T3 makes connection.service import credentials | import cycle risk. See R1 |
| T2 → T4 | CopilotCredentialsError codes → errors map | consistent |
| T3 → T4 | MicrosoftAuthError not_configured → 409 app_registration_missing | consistent |
| T4 → T5 | AppRegistrationView JSON → repository/hook | consistent (redirectUri, canEdit, source) |
| T5 ↔ T6 | UI copy ↔ guide | guide must match T5 exact copy |
| T1 self | ok (timestamp 20261216230000 after latest 20261215160000) |
| T2 self | tests vs interface ok; queries must use RLS scope. See R3 |
| T3 self | ok; integration saveStep test needs hash key (env or row) |
| T4 self | ok |
| T5 self | ok |
| T6 self | ok |

Ruling R1: credentials.service reads copilot_usage_connections.status with its own SQL and builds the redirect URI from utils/frontendUrl.utils (export one `copilotRedirectUri()` from credentials.service; connection.service reuses it in T3); it never imports connection.service — avoids a cycle once T3 imports credentials into connection.service — cost if wrong: small refactor.
Ruling R2: in T2, expandNewlines moves to credentials.service (exported) and availability.ts imports it; getCopilotUsageEnv stays until T3 removes it — keeps the build green between tasks — cost if wrong: none.
Ruling R3: credentials.service queries run inside inOrganizationQueryScope(orgId, ...) like connection.service, because the new table has RLS — cost if wrong: queries return no rows under RLS.

## Tasks
Task 1: dispatched, BASE 81653d1c6c, implementer a09d6f21c9ba56d73 (sonnet)
Task 1: complete (commits 81653d1..a6cefc2, review clean; ⚠ test evidence = report's scratch-DB runs, accepted)
Task 2: dispatched, BASE a6cefc253d, implementer aa927224a2c274aa8 (opus)
Task 2 report: DONE_WITH_CONCERNS (830b555816). Rulings:
Ruling: accept .semgrepignore + .gitignore negation for test-*.pem fixtures — no cert lib in deps — cost: reviewer may want generated fixtures instead.
Ruling: COALESCE upsert for hash key — keeps an existing key, fills a hash-key-less row — cost: none.
Ruling: park check-then-upsert race (disconnect_first vs concurrent connect) — Admin-only, low impact — cost: a registration change could land just as a connect starts; final review may revisit.
Ruling: availability.ts → credentials.service import accepted; Task 3 removes getCopilotUsageEnv.
Task 2: complete (commits a6cefc2..830b555, review clean; minors: race parked, decrypt errors → Task 3 callers; ⚠ redirect URI + thumbprint format → Task 3 dispatch)
Task 3: dispatched, BASE 830b555816 (opus)
Task 3 implementer a511d58e979e59bd1
Task 3 report: DONE (f058294b59). Concern 1 (not_configured → 502 over HTTP) → Task 4 maps it to 409 app_registration_missing. Concerns 2-4 handed to reviewer as named risks.
Task 3 review: Needs fixes (1 Important: MSAL cache key lacks thumbprint → worker reuses client after cert replace).
Task 3: minor (deferred): resolveCredentials DB errors mislabeled not_configured; log drops error class (credentialsOf)
Task 3: minor (deferred): one SELECT + 2 decrypts per token request; memo per createGraphClient
Task 3: minor (deferred): microsoftAuth precedence test mocks resolveCredentials (proves less than its name)
Task 3: minor (deferred): isolation test route-closure checks reduced to three 200s
Task 3: minor (deferred): stale retention test name "the deployment no longer has the feature"
Task 3: minor (deferred): listFindings GET may write (hash key generation on first use)
Task 3: minor (deferred): isExtensionAvailable gained test-only env param
Task 3: fix round 1/5 (1 addressed, 0 open — MSAL cache key thumbprint; commits f058294..e9977ca)
Task 3: complete (commits 830b555..e9977ca, review clean after 1 round; 7 minors deferred)
Task 4: dispatched, BASE e9977ca793, implementer a210b85248206ac14 (opus)
Task 4 report: DONE (9256b28700). Ruling: keep AppRegistrationView camelCase as the plan's interface specifies — Task 5 consumes it as is — cost: style inconsistency with snake_case elsewhere. Notes for Task 5: show server message for disconnect_first; app_registration_missing arrives in the 4xx `data` envelope.
Task 5: dispatched in parallel with Task 4 review (disjoint files), BASE 9256b28700, implementer a94f298a88dceb9dc (sonnet)
Task 4: complete (commits e9977ca..9256b28, review clean; ⚠ server es: Servers/locales has only en/de/fr → n/a)
Task 4: minor (deferred): missing-field body gives generic invalid_app_registration
Task 4: minor (deferred): no route-to-DB test for disconnect_first (service-level tests only)
Task 4: minor (deferred): camelCase view vs snake_case elsewhere (ruled keep)
Task 5 report: DONE (ac000823a1 + 5fe4596c6c test noise fix); no RED run captured
Task 6: dispatched (BASE 5fe4596c6c), implementer abe4b4e64fbe64353 (sonnet); Task 5 review running
Task 5: complete (commits 9256b28..5fe4596, review clean; ⚠ i18n module checked: routeModules /extensions → settings, keys in settings.ts; ⚠ errors surfaced via copilotUsageErrorMessage server message)
Task 5: minor (deferred): failed GET /app-registration hides form, Connect enabled w/o reason (server 409 fails safe); no test
Task 5: minor (deferred): misleading doc comment in useCopilotUsage.ts about invalidation (exact:true)
Task 5: minor (deferred): remove-confirm test picks button by DOM order
Task 5: minor (deferred): extra modal title "Remove app registration" not in brief copy (translated)
Task 6 report: DONE (3cead9bcd5)
Task 6 review: Needs fixes (1 Important: guide must say app is multi-tenant — microsoftAuth authority `organizations`). ⚠ wids claim per CONFIGURATION_REFERENCE (Microsoft docs, untested on real tenant) — accepted, consistent with existing doc.
Task 6: minor (deferred): CONFIGURATION_REFERENCE env example still lists COPILOT_USAGE_HASH_KEY= without "optional"
Ruling: keep the narrow .semgrepignore path entry for test-*.key.pem fixtures (precedent: kubernetes secrets-example.yaml) — no cert library dependency — cost if wrong: user prefers generated fixtures; revert entry + generate at test time.
Task 6: fix round 1/5 (1 addressed, 0 open — multi-tenant guide step; commits 3cead9b..2277373; controller re-review of 2-line docs diff)
Task 6: complete (commits 5fe4596..2277373)
Gates (at 3cead9b): Servers build+format OK; Clients typecheck, i18n strict 0 gaps, format, build OK; Semgrep 1.178.0 baseline origin/develop 0 findings
Final review (/code-review high, base origin/develop, at 2277373): 3 Important.
Ruling: F2 hash key — env COPILOT_USAGE_HASH_KEY only SEEDS the stored per-org key (first use stores it); every process then reads the stored key; warn (no secret) when env differs from stored — consistent across API/worker, existing deployments keep identical hashes — cost if wrong: an operator who deliberately changes the env key no longer re-keys (desired).
Ruling: F3 certificate rotation — allow replacing certificate+key while connected when client ID is unchanged; client ID change or Remove while connected stays 409 disconnect_first (amends my own Global Constraint, not a user decision) — avoids disconnect wiping teams/people/processed history on renewal — cost if wrong: small UI/copy change to revert.
Final fix wave: dispatched BASE 22773737b2, agent ac79fc318f4df9b15 (opus)
Final fix wave: commits 2277373..c82860e (F1 201a321, F2 0a15dc5, F3 c82860e); Semgrep at c82860e: 0 findings; re-review abfc6afecf9dcd0fc
Final fix wave re-review: 3/3 ADDRESSED, no new Critical/Important (minor: extensions.md PUT table row loose wording)
