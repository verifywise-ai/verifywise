## PR A: AI detection correctness

You are implementing PR A of a set of AI Detection fixes in the VerifyWise repo. First read the shared brief end to end and follow it exactly: /private/tmp/claude-501/-Users-gorkemcetin-verifywise/a67feab9-d692-453a-88de-3497e6bf0248/scratchpad/ai-detection-audit/AGENT-BRIEF.md

Branch: `fix/ai-detection-correct-results`, worktree `/Users/gorkemcetin/verifywise-aidet-correct`. Backend-only PR (Servers). Do NOT edit `Clients/` at all (another PR owns the Add repository modal and its threshold labels).

Scope (audit findings 1, 6, 7 plus duplicate names):
1. CI gate (`Servers/services/aiDetection/githubStatusReporter.ts` `evaluateThresholds`, ~line 104-135): scores are 0–100 with 100 safest (see AGRS in `docs/technical/domains/ai-detection.md`). Fail when `risk_score < ci_min_score` (not `>`). The max-critical check must count only critical findings, not `findings_count`. Read the schema/enums to decide what "critical" means here (e.g. vulnerability findings with critical/high severity and/or risk_level 'high' — pick the definition that matches the field name and existing data, document it in code and in the domain doc). Fix the status description strings accordingly ("Governance score 62 is below the minimum of 70"). A scan with no score yet must not silently pass; decide a sensible behaviour (e.g. compute it or report pending) and note it. Add unit tests covering pass/fail in both directions.
2. Orphaned findings: `ai_detection_findings` has no FK to `ai_detection_scans` although `deleteScanQuery` (`Servers/utils/aiDetection.utils.ts` ~340) says "Findings are deleted via CASCADE". Add a migration that deletes existing orphans (findings, and any vulnerability-detail rows keyed to findings/scans — check all ai_detection_* tables that reference scan_id or finding_id) and then adds FKs with ON DELETE CASCADE. Make the delete path correct even before the migration is relied on if cheap. Follow `Servers/CLAUDE.md` migration rules; test the migration up/down on a scratch DB.
3. Timestamps: `ai_detection_scans` (and check the other ai_detection_* tables) use `timestamp without time zone`, and writers disagree: `created_at`/`risk_score_calculated_at` hold UTC wall time while `started_at`/`completed_at` hold server-local time (DB TimeZone is America/Toronto). The UI shows scans hours in the future. Migrate the columns to `timestamptz`, converting existing values correctly per column (figure out which columns were written as UTC vs local by reading the writers — e.g. `NOW()` vs JS Date passed through Sequelize — and verify on a scratch DB copy using sample rows). Make all writers consistent. Update the domain doc schema section.
4. Duplicate findings that differ only by case (e.g. "Qdrant" and "qdrant", "CrewAI" and "crewai" listed as separate library findings with different descriptions). Find where findings are grouped/deduplicated during a scan and normalise so the same library from the same provider becomes one finding (merge file lists and counts). Add a test.

Also update `docs/technical/domains/ai-detection.md` for anything you change. No guide change is needed unless user-visible text changes.

Do not open a PR. Report back per the brief.

## PR B: honest governance score

You are implementing PR B of a set of AI Detection fixes in the VerifyWise repo. First read the shared brief end to end and follow it exactly: /private/tmp/claude-501/-Users-gorkemcetin-verifywise/a67feab9-d692-453a-88de-3497e6bf0248/scratchpad/ai-detection-audit/AGENT-BRIEF.md

Branch: `fix/ai-detection-honest-score`, worktree `/Users/gorkemcetin/verifywise-aidet-score`.

Scope (audit findings 2, 3, 4, 8 and decisions 1–3):
1. Auto-calculate the score: today a finished scan has no score until someone clicks "Recalculate score" (and the empty state wrongly says "Click 'Calculate'"). Compute the rule-based AGRS score as the last step of every completed scan, for every trigger type (manual, scheduled, webhook). If LLM-enhanced analysis is enabled, run it after, without blocking scan completion (background/job), and have the page pick it up (polling or refetch). A failure in scoring must not fail the scan; log and leave a clear state. Keep "Recalculate score" working. NOTE: another PR (D, notifications) will add a single `notify...` call at scan completion/failure points in the same service; keep your changes to the completion path minimal and well-contained to ease merging.
2. Vulnerability detection default (decision 1): ON by default when the org has an LLM key configured for AI Detection; off otherwise. Find how the toggle is stored (Settings → Risk scoring "Vulnerability detection") and make the effective default "on if a key exists" when the org never set it (an explicit user choice still wins). When vulnerability checks did not run for a scan, record that on the scan (e.g. in risk_score_details) and show the score as partial: score card reads "Partial: vulnerability checks off" with a link to the setting; the grade stays visible but marked partial. Do the same in Scan results (a small "Partial" marker).
3. "Not checked" states (finding 3): the Vulnerabilities tab must not show the green shield "No LLM vulnerabilities detected" and zero tiles when the check didn't run. Show a neutral "Vulnerability checks didn't run for this scan" state with a button/link to the setting. Green "No LLM vulnerabilities detected" only when it ran. Security tab: when 0 model files were scanned, say "No model files found in this repository" instead of "No security issues detected". Tab badges should not imply 0-found when not checked (e.g. show "–").
4. Rename (decision 2): every UI label "Risk score" / "AI governance risk score" → "Governance score" (Scan results column, scan header cards, empty state, tooltips, dialogs) with i18n de/fr/es. Keep API/DB names. Do NOT touch `Clients/src/presentation/pages/AIDetection/AddRepositoryModal.tsx` (owned by PR E).
5. Completion card on the Scan page: show the governance score and grade (or "Calculating…") alongside findings.
6. Replace the blocking "Recalculating risk score / AI is thinking really hard" dialog copy with plain copy ("Calculating governance score", step names that describe real work). Check whether the step progress is real or timed; if timed/fake, say so in your report and make the copy not pretend otherwise.
7. Copy truthfulness (decision 3): Repositories empty state "Detect shadow AI ... haven't been registered in your AI inventory" — rewrite so it doesn't claim an inventory comparison (e.g. describe finding AI usage across repos). Scan page subtitle: say it scans GitHub repositories (public, or private with a token in Settings) for AI libraries, models, agents, secrets and LLM vulnerabilities. Example repo `verifywise-ai/llm-security-tester` description must be true under default settings (after your change vulnerability checks run when a key exists; if no key, the copy should not promise vulnerability findings — adjust wording accordingly). Grep the AI Detection user guide (`shared/user-guide-content/content/ai-detection/`) for the inventory claim and fix it too.
8. Update the guide (risk-scoring.ts, scanning.ts, settings.ts, history.ts as relevant): automatic score, partial score, governance score name, button name "Recalculate score", not-checked states. Mirror changed guide files to the website path per the brief.

Files you own: AIDetection ScanPage, ScanDetailsPage, ScanDetails/* (except SuggestedRisksSection.tsx and finding-row governance status UI, owned by PR C), HistoryPage, RepositoriesPage empty state, SettingsPage risk scoring section, backend scoring/scan-completion and settings default. Do not edit AddRepositoryModal.tsx or SuggestedRisksSection.tsx.

Do not open a PR. Report back per the brief.

## PR C: persist review decisions

You are implementing PR C of a set of AI Detection fixes in the VerifyWise repo. First read the shared brief end to end and follow it exactly: /private/tmp/claude-501/-Users-gorkemcetin-verifywise/a67feab9-d692-453a-88de-3497e6bf0248/scratchpad/ai-detection-audit/AGENT-BRIEF.md

Branch: `fix/ai-detection-persist-decisions`, worktree `/Users/gorkemcetin/verifywise-aidet-decisions`.

Scope (audit findings 5 and 12):
1. Review statuses survive rescans. Today `governance_status` (reviewed/approved/flagged/suppressed/accepted_risk) lives on each finding row of one scan; a new scan writes fresh findings with NULL status and incremental carry-forward (`Servers/services/aiDetection.service.ts` ~1500) doesn't copy it. Design: store the decision per organization + repository + finding identity (finding_type, normalised name, provider — check what identity is stable; note another PR is normalising name casing, so compare case-insensitively) with who and when, and apply it to matching findings in later scans of the same repository (full and incremental). Changing status on a finding updates the stored decision. Show on the finding row who set it and when (e.g. "Approved by <name> · 3 Nov 2026") — check how/where the status is currently displayed (row "…" menu) and add a visible status indicator on the row in sentence case using existing chip components. Decide whether a decision should reset when the finding materially changes (e.g. risk level rises); pick a sensible rule, implement it, explain it in the report. New table(s) must be org-scoped and registered in `tenantIsolation.registry.ts`, with a migration tested on a scratch DB.
2. Suggested risks persistence. `Clients/src/presentation/pages/AIDetection/ScanDetails/SuggestedRisksSection.tsx`: "Add to risk register" and "Ignore" only hide the suggestion in local state; after reload suggestions return (duplicates possible) and the ignore reason is discarded (`_reason` unused, ~line 99). Persist per scan + suggestion: added → the created risk's id; ignored → the reason. On load, show added suggestions as "Added to risk register" with a link to the risk (or collapse them into a short "N added, M ignored" line with an option to show them), and hide ignored ones behind a "Show ignored" toggle that allows undo. Prevent adding the same suggestion twice. Also record in the created risk (review notes or existing source field — check `mapSuggestionToRiskForm`) a reference back to the scan.

Files you own: SuggestedRisksSection.tsx, finding row governance-status UI and its menu component(s), backend governance status endpoints/service/utils, new decision storage. Do not edit ScanPage, HistoryPage, score cards, Vulnerabilities/Security tabs (PR B) or AddRepositoryModal (PR E). Keep edits to `aiDetection.service.ts` scoped to the carry-forward/apply-decisions logic.

Update the guide (`shared/user-guide-content/content/ai-detection/scanning.ts` governance status section; risk-scoring.ts suggested risks) to describe the new behaviour accurately; the current guide says "Click the status icon on a row" — make it match the real UI. Mirror changed guide files per the brief.

Do not open a PR. Report back per the brief.

## PR D: AI detection notifications

You are implementing PR D of a set of AI Detection fixes in the VerifyWise repo. First read the shared brief end to end and follow it exactly: /private/tmp/claude-501/-Users-gorkemcetin-verifywise/a67feab9-d692-453a-88de-3497e6bf0248/scratchpad/ai-detection-audit/AGENT-BRIEF.md

Branch: `feat/ai-detection-notifications`, worktree `/Users/gorkemcetin/verifywise-aidet-notify`.

Context: AI Detection currently sends no in-app notifications, no emails, and has no Automations triggers (the `automation_triggers` table has vendor/model/project/task/risk/training/policy/incident added/updated/deleted, vendor_review_date_approaching, scheduled_report). Scheduled scans (BullMQ `ai_detection_scheduled_scan_check`, `Servers/services/aiDetection/scheduledScanProcessor.ts`) and webhook scans run silently.

Scope (audit finding 9):
1. First study how the platform does this today: read `docs/technical/domains/notifications.md`, `Servers/CLAUDE.md` refs on email/BullMQ, existing in-app notification creation, email templates and sending, user notification preferences (if any), and how Automations triggers are defined, seeded (migration), evaluated and shown in the Automations UI. Reuse those mechanisms; do not invent a parallel system.
2. In-app notification when a scan completes or fails: to the user who triggered it (`triggered_by`; for scheduled scans that is the repo's created_by). Link to the scan details page. Copy in sentence case, plain: e.g. "Scan of owner/repo finished: 7 findings, grade B" / "Scan of owner/repo failed: <short reason>".
3. Email for events that need attention, respecting existing notification preferences/opt-outs if the platform has them: new exposed secret found, new high-risk finding compared with the previous scan of the same repository, governance grade dropped compared with the previous scan, scan failed (scheduled/webhook only, since a manual user sees it on screen). Recipients: the triggering user plus org Admins? Pick what matches existing patterns, and state the choice in the report. Use the existing email template system and style.
4. Automations triggers: add `ai_detection_scan_completed` and `ai_detection_high_risk_finding` (and `ai_detection_scan_failed` if cheap) with the payload fields the Automations UI needs for conditions/templates (repository, grade, score, finding counts, new high-risk findings, scan link). Seed via migration, wire evaluation, make them appear in the Automations UI with labels and i18n de/fr/es.
5. Integration points: add ONE well-named call (e.g. `await notifyAiDetectionScanFinished(scan)` / `...Failed`) at the scan completion and failure points in `Servers/services/aiDetection.service.ts`. Another PR (B) is changing that completion path to auto-calculate the score; keep your diff there to the single call lines so merges are trivial, and make your function tolerate a scan whose score is not yet calculated (it may arrive later; if score is missing, omit grade text or compute from what's available). Notification failures must never fail a scan.
6. Tests for the notifier (who gets what, deduping, failure isolation) and the new triggers.
7. Docs: update `docs/technical/domains/notifications.md` and `docs/technical/domains/ai-detection.md`; add a short "Notifications" section to the AI Detection user guide (`shared/user-guide-content/content/ai-detection/`), mirrored per the brief. Also mention the triggers in the Automations guide if one exists.

Do not edit Clients AI Detection pages (other PRs own them) except what the Automations UI and notification UI need.

Do not open a PR. Report back per the brief.

## PR E: CI/CD setup flow

You are implementing PR E of a set of AI Detection fixes in the VerifyWise repo. First read the shared brief end to end and follow it exactly: /private/tmp/claude-501/-Users-gorkemcetin-verifywise/a67feab9-d692-453a-88de-3497e6bf0248/scratchpad/ai-detection-audit/AGENT-BRIEF.md

Branch: `fix/ai-detection-cicd-setup`, worktree `/Users/gorkemcetin/verifywise-aidet-cicd`.

Scope (audit finding 10, plus the CI threshold labels from finding 1):
1. `Clients/src/presentation/pages/AIDetection/AddRepositoryModal.tsx` (you own this file): when CI/CD integration is on, the modal shows a webhook URL but no secret; the secret can only be generated by editing after saving (`generateWebhookSecret`, POST `/ai-detection/repositories/:id/webhook-secret`), and the webhook rejects every request until a secret exists (`Servers/controllers/webhook.ctrl.ts:80`). Change the flow so that saving a repository with CI/CD on generates the secret server-side as part of create (or immediately after), and the modal then shows a success state with: webhook URL (copy), secret (copy, shown once with a clear note if it can't be shown again — check current behaviour; edit mode currently re-displays it, keep or improve consistently), and three short numbered GitHub steps (Settings → Webhooks → Add webhook; payload URL; content type application/json; secret; events: pull requests and pushes — verify which events `webhook.ctrl.ts`/webhook service actually handle and list exactly those). Edit mode keeps "Regenerate secret".
2. Webhook URL: locally it shows `http://localhost:3000/api/webhooks/github`. Find how the URL is built; it must use the deployment's public base URL (check existing env/config used for other public links, e.g. share links or email links). If no public URL is configured, show a short warning that GitHub must be able to reach this address.
3. Show delivery status in edit mode if cheap: last webhook received time / last status (check whether anything is stored; if not, add a `last_webhook_at` column via migration, org-scoped, tested on a scratch DB). If this grows large, skip it and say so.
4. Threshold fields in the modal: rename "Risk score threshold" → "Minimum governance score" with helper "PR checks fail when the score is below this" (another PR fixes the backend comparison to `score < min`). "Max critical findings" helper: "PR checks fail when a scan has more critical findings than this" (backend PR A will count only critical findings). Fix "CI/CD Integration" → "CI/CD integration" and align helper text with labels. Validation: score 0–100, max ≥ 0, integers.
5. Schedule: show the local time next to "Hour (UTC)" (e.g. "02:00 UTC = 21:00 your time") using the browser timezone.
6. Guide: add a "CI/CD integration" section to `shared/user-guide-content/content/ai-detection/repositories.ts` (setup steps, what the PR check and comment contain — read `githubStatusReporter.ts` for the real content, thresholds), mirrored per the brief. i18n for all new strings.

Do not edit other AI Detection pages (other PRs own them). Backend edits limited to repository create/secret generation, webhook URL building, optional last-delivery tracking.

Do not open a PR. Report back per the brief.

