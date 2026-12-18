# Vendor assessments and the vendor portal

A governance team sends a questionnaire to a contact at a vendor. The contact answers it and
uploads evidence in the vendor portal, a part of the app that needs no VerifyWise account.
Staff then read the submitted answers on the assessment.

It is a built-in extension, `vendor-assessments`, off until an Admin enables it for the
organization. This page covers templates, assessments, the portal, the review decision,
clarification rounds, reassessment, reminders, retention and the risks suggested from the
answers.

## Design decisions

| Decision | Why |
|----------|-----|
| A vendor contact is not a user. Sign-in is the invitation link plus a 6-digit code emailed to the invited address. | Vendors must not hold VerifyWise accounts or staff session tokens. A forwarded link is useless without the invited mailbox. |
| The link is `<FRONTEND_URL>/vendor-portal#<token>`. | Browsers never send what follows `#` to a server or in a `Referer` header, so the token reaches no access log. Only its SHA-256 is stored. |
| The portal has its own authentication (`authenticateVendorPortal`) and token type (`vendor_portal`). | A portal session reaches no staff route and a staff session no portal route. |
| No portal route has an assessment or organization id in its path, query or body. | The ids come from the session, so there is no id for a vendor to change. |
| Every link that does not work answers the same 404. | Unknown, expired, revoked, cancelled, never sent, extension off: a link tells nobody whether it ever existed. |
| Questions are copied onto the assessment when it is sent (`questions_snapshot`). | Editing or archiving a template never changes a questionnaire a vendor is answering. Templates need no versions. |
| One response row per round. Autosave writes the round's draft; submit freezes it. | History is a plain read, and a submitted row is never updated. |
| Every status change is a conditional update (`UPDATE ... WHERE status IN (...)`). | A late save after a cancel, or two submits at once, changes nothing and answers 409. |
| The portal's answers are built field by field (`response.service.ts`), never from the stored record. | Nothing meant for staff (framework clauses, the prepared risk of an option, notes) can reach a vendor because a column was added. |
| Evidence is stored in `files` under its own source and excluded from every staff file path. | Decided 2026-12-18 over a table of its own, to reuse file storage. The cost is the exclusion below, which every query on `files` has to keep. |
| Audit ledger entries and log lines never hold the contact's name or email, the token, the code or a file name. | Those live on the assessment, where retention or a data protection request can remove them. A ledger entry cannot be changed. |
| Deleting a vendor that has assessments is refused (409). | Assessment data is never removed by default; an Admin can set a period for closed assessments (see [Jobs](#jobs)). |
| Enabling the extension needs `FRONTEND_URL` and a working email provider. | Links are built from the app address, and sign-in depends on two emails. |

## Data model

Four tables, each with `organization_id` and the `tenant_isolation` policy, registered in
`orgScopedTables.json` and `tenantIsolation.registry.ts`
(migration `20261218173733-vendor-assessments-extension.js`).

| Table | Holds |
|-------|-------|
| `vendor_questionnaire_templates` | `name` (unique per organization), `description`, `schema` JSONB, `is_system` (at most one per organization), `archived_at` |
| `vendor_assessments` | The vendor, an optional AI app of that vendor, the template and its name, `questions_snapshot`, the contact (`contact_name`, `contact_email`, `contact_ref` UUID), `status`, `current_round`, `due_date`, the decision (`decided_by`, `decided_at`, `decision_note` for staff, `shared_note` for the vendor), `previous_assessment_id` (the assessment this one reassesses), `reminders_sent` (the reminder kinds already emailed), `analysis` (later release), and the invitation columns |
| `vendor_assessment_responses` | One row per round: `answers` JSONB (`{ questionId: { value?, note? } }`), `clarifications` (what the reviewer asked when the round was opened: `{ message, questions, requested_by, requested_at }`), `status` (`draft`, `submitted`), `submitted_by_contact_ref`, `submitted_at`, `answers_hash` |
| `vendor_assessment_files` | Which evidence file belongs to which question and round: `assessment_id`, `response_id`, `question_id`, `file_id` (unique, to `files`), `uploaded_by_contact_ref` |

The two child tables reference `(assessment_id, organization_id)`, so a row can only belong to
an assessment of its own organization.

`vendor_assessments.vendor_id` has no `ON DELETE` action on purpose. `RESTRICT` is checked at
once and would also block deleting an organization, whose cascade removes vendors and
assessments in one statement. `NO ACTION` is checked at the end of the statement: the
organization cascade passes and a vendor delete alone fails. `deleteVendorByIdQuery` counts the
assessments first so the refusal has a clear message.

Invitation columns on `vendor_assessments`: `token_hash` (unique), `token_expires_at`,
`token_revoked_at`, `last_opened_at`, `code_hash`, `code_expires_at`, `code_attempts`,
`codes_sent_count`, `codes_sent_window_start`. Staff queries never select the two hashes.

`contact_ref` names the contact without personal data. The portal session carries it and every
response and upload records it.

### Statuses

`draft`, `sent`, `in_progress`, `submitted`, `clarification_requested`, `approved`, `rejected`,
`cancelled`. The vendor can write in `sent`, `in_progress` and `clarification_requested`
(`VENDOR_WRITABLE_STATUSES`).

| Step | Status after | Who |
|------|--------------|-----|
| Create | `draft` | Editor |
| Send | `sent` | Editor |
| First save or upload | `in_progress` | Vendor contact |
| Submit | `submitted` | Vendor contact |
| Ask to clarify (from `submitted`) | `clarification_requested`, round + 1 | Reviewer |
| Submit the new round | `submitted` | Vendor contact |
| Approve or reject (from `submitted`) | `approved`, `rejected` | Reviewer |
| Cancel (from `draft` or an open status) | `cancelled` | Editor |

Every step is one conditional `UPDATE` on the status it starts from, so of two people deciding
at once the second gets a 409. `approved`, `rejected` and `cancelled` are final; a new look at
the vendor is a reassessment, a new assessment (see [Review](#review)).

## Questionnaire schema

The intake form builder's field schema with what a vendor questionnaire adds
(`domain.layer/interfaces/i.vendorAssessment.ts`, checked by `templateSchema.ts`):

- `sections` and a `sectionId` per question
- field types: text, textarea, select, multiselect, checkbox, date, number
- `evidence`: `none`, `allowed` or `required`; `evidenceRequiredFor` lists the option values
  that make a file mandatory; `evidenceHint` says what to upload
- `clauses`: framework references for staff, never sent to the portal
- per option, an optional `risk` block (description, impact, action plan, likelihood, severity),
  never sent to the portal

Intake-only keys (visibility rules, formulas, entity mappings) are dropped when a template is
saved. Limits: 200 questions, 50 sections, 50 options per question, 20 clauses.

The seeded template "AI vendor due diligence" (`seededTemplate.ts`: 23 questions, 6 sections)
is copied to an organization the first time it lists templates. It cannot be deleted, only
archived.

## Staff API

All under `/api/v1`, with `authenticateJWT` and `requireExtensionEnabled("vendor-assessments")`
(403 when off). Reads are open to every role; writes need `vendor.edit` (Admin, Editor); the
decision needs `vendorAssessment.review` (Admin, Reviewer).

| Method and path | Purpose |
|-----------------|---------|
| `GET /vendor-questionnaire-templates`, `GET /:id` | List and read |
| `POST /vendor-questionnaire-templates`, `PATCH /:id` | Create, edit. A schema that does not pass answers 400 with `errors` |
| `DELETE /vendor-questionnaire-templates/:id` | 409 for the system template, or with `assessments` while an assessment references it |
| `POST /vendor-questionnaire-templates/:id/archive` | Archive; `{ "archived": false }` restores |
| `POST /vendor-questionnaire-templates/:id/duplicate` | Copy as "Copy of ..." |
| `GET /vendor-assessments` | Filters `vendorId`, `status`, `due=overdue`. No `questions_snapshot` |
| `GET /vendor-assessments/:id` | With the submitted rounds and their files. A draft round's answers are not staff's yet |
| `POST /vendor-assessments`, `PATCH /:id` | Create and edit a draft: vendor, optional AI app of that vendor, template, contact name and email, due date. The contact and the due date may be left open (null) in a draft; sending needs them. In `PATCH`, null empties a field and a field left out keeps its value. 409 once sent |
| `POST /vendor-assessments/:id/send` | Copies the questions, creates the invitation and round 1, emails the link. A failed email takes the send back (502) |
| `POST /vendor-assessments/:id/invitation/resend` | New token and email; the old link, its code and its sessions stop working |
| `POST /vendor-assessments/:id/invitation/revoke` | The link and its sessions stop working |
| `POST /vendor-assessments/:id/cancel` | Cancels a draft or an open assessment and revokes the invitation |
| `POST /vendor-assessments/:id/decision` | `vendorAssessment.review`. Approve, reject or ask to clarify a submitted assessment; see [Review](#review). Answers the assessment with `contact_notified` |
| `GET /vendor-assessments/:id/history` | The submitted rounds, each with `changed_question_ids` (answers that differ from the round before), and `earlier_assessments`, the chain this one reassesses |
| `POST /vendor-assessments/:id/reassess` | `vendor.edit`. A new draft from an approved or rejected assessment, linked by `previous_assessment_id`. 409 from any other status |
| `POST /vendor-assessments/:id/analysis/retry` | `vendor.edit`. Queues the AI analysis of the submitted round again and answers 202 with `analysis`. 409 when the switch is off, the assessment is not submitted, the round's analysis is complete, or one is still running; see [Suggested risks](#suggested-risks) |
| `GET /vendor-assessments/:id/files/:fileId` | Downloads an evidence file of a submitted round. `:fileId` is the id the assessment lists, not a File Manager id. Writes a `Read` entry to the audit ledger |

An assessment shows its invitation as `{ state, expires_at, last_opened_at }` with `state` one of
`none`, `active`, `expired`, `revoked`. `GET /:id` also carries `analysis` (where the AI
analysis of the current round stands) and `analysis_enabled` (the organization's switch).

Enabling the extension (`POST /api/extensions/vendor-assessments/enable`) answers 409 with
`{ code: "enable_blocked", missing: [...] }` while `app_address` (`FRONTEND_URL`) or `email`
(`EMAIL_ID` and a provider that can be created) is missing (`readiness.ts`).

## Portal API

`/api/v1/vendor-portal` (`routes/v1/vendorPortal.route.ts`). Public: no staff middleware.

| Method and path | Auth | Purpose |
|-----------------|------|---------|
| `POST /invitation` | token in body | `{ masked_email, code_minutes }`. Nothing else is shown before a code is verified |
| `POST /invitation/code` | token in body | Emails a code. 429 `too_many_codes` after 5 in an hour |
| `POST /invitation/verify` | token and code in body | `{ session_token, expires_in_seconds }`, or 400 `code_wrong` (with `remaining`), `code_locked`, `code_expired` |
| `GET /assessment` | session | Names, status, due date, questions, the round's answers and files, the shared note once decided, and `ai_processing` (whether the organization has the AI analysis on) |
| `PUT /assessment/answers` | session | Autosave: the whole answers object. 400 `answers_invalid` with `problems`; 409 `not_open` |
| `POST /assessment/files` | session | Multipart `file` and `question_id`. 201 with the file; 413, 415, 400, 409 |
| `GET /assessment/files/:id`, `DELETE /assessment/files/:id` | session | Download; delete (the round being drafted only) |
| `POST /assessment/submit` | session | 400 `incomplete` with `problems` (`answer_required`, `evidence_required`); 409 `not_open` |

Errors carry a `code` beside the message, so the portal shows its own text in the visitor's
language.

### Sign-in

1. `POST /invitation` finds the assessment by the SHA-256 of the token
   (`findInvitationByTokenHashQuery`, the one statement that names no organization).
   Everything after it runs inside `inOrganizationScope`.
2. A code is 6 digits, valid 10 minutes, stored as an HMAC under `JWT_SECRET` bound to the
   assessment and the link, compared with `timingSafeEqual`, and used once.
3. `checkCodeQuery` checks it under a row lock: the fifth wrong attempt voids the code. At most
   5 codes are sent per invitation an hour (`storeCodeQuery`). Both counters live on the
   invitation, because route limiters count per IP.
4. A right code returns a JWT with `type: "vendor_portal"`, the assessment, the organization,
   `contact_ref` and a mark of the link it came from, valid 2 hours. The portal keeps it in
   `sessionStorage` and sends it as `Authorization: Bearer`. There is no cookie and no refresh.
5. `resolveSession` reads the invitation on every request, so a revoke, a resend, an expiry, a
   cancel or switching the extension off ends the session at once. Every failure is a 401.

`authenticateJWT` refuses the token: it has no user id or role, and its `type` is not a staff
one.

Functions that count something (a wrong code, a sent code) return a result and do not throw
for a refusal: under RLS enforcement they run inside the organization scope's transaction, and
a throw would roll the count back.

### Rate limits

`vendorPortalInvitation` (60 per 15 minutes), `vendorPortalCode` (10 an hour) and
`vendorPortalVerify` (20 per 15 minutes) per IP; `vendorPortalSave` (60 a minute) and
`vendorPortalFiles` (60 per 15 minutes) per assessment. All refuse requests (503) when Redis
cannot answer.

### Answers and submit

`checkAnswers` keeps one entry per known question with a value that fits its type and a note
of at most 2,000 characters; anything else is refused or dropped. `findSubmitProblems` lists
required answers and required evidence that are missing. `submitRoundQuery` freezes the round
under a lock on the assessment and stores `answers_hash`: the SHA-256 of the answers as JSON
with object keys sorted at every level (`hashAnswers`). The hash is also in the ledger entry
of the submit, so the answers shown later can be proved to be the ones submitted.

After a submit, the assessment's creator and the vendor's assignee get an in-app notice
(`vendor_assessment_submitted`) and an email (`vendor-assessment-submitted.mjml`).

## Review

`services/vendorAssessments/review.service.ts`, SQL in `utils/vendorAssessments/review.utils.ts`.
`POST /:id/decision` takes one of three bodies:

| `outcome` | Body | Effect |
|-----------|------|--------|
| `approve` | `note?`, `sharedNote?`, `reviewDate?` (after today; default 12 months ahead) | Status `approved`. The vendor gets `review_status = 'Reviewed'`, the caller as `reviewer` and the review date, recorded in the vendor's change history |
| `reject` | `note` (required), `sharedNote?` | Status `rejected`. The vendor gets `review_status = 'Requires follow-up'` |
| `clarify` | `clarifications: { message, questions?: [{ questionId, message }] }` | Status `clarification_requested`, `current_round` + 1, a new response row for that round holding the request, and a new invitation token |

- `note` (`decision_note`, at most 5,000 characters) is for staff. No portal response and no
  email carries it. `sharedNote` (5,000) and the clarification texts (2,000 each) are what the
  vendor contact reads. A marked question must be one of the snapshot's questions and may be
  named once.
- The assessment and the vendor change in one transaction. The email goes out after it. A
  failed email does not take the decision back: it is logged and the response has
  `contact_notified: false`, which the page shows as a warning.
- A clarification invalidates the old link, its code and its sessions, like a resend. The
  email (`vendor-assessment-clarification.mjml`) has the new link, the overall message and how
  many questions are marked; what is asked per question shows in the portal only. The decision
  email (`vendor-assessment-decision.mjml`) says approved or rejected with the shared note and
  has no link, since the token is not stored.
- In the portal, `GET /assessment` returns `clarifications` for the round being answered
  (`toVendorClarifications`, without `requested_by`). The round starts from the answers last
  submitted (`carryOverAnswers`): an answer is kept when its question still exists and the
  value still fits. Evidence files stay with their question across rounds: a file of an
  earlier round satisfies "evidence required", is listed to the contact, and can be removed
  only in the round it was uploaded in.
- Round history compares each submitted round with the one before by the canonical JSON of
  each answer (`canonicalJson`), so a changed note counts as a change.

**Reassessment.** `POST /:id/reassess` creates a draft for the same vendor, AI app, template
and contact, with no due date. The contact keeps the same `contact_ref`. When it is sent, round
1 is filled with the earlier assessment's last submitted answers, for the questions that still
exist in the template as it is then. Evidence files are not carried over. `history` lists the
chain backwards through `previous_assessment_id` (at most 50).

## Suggested risks

A submitted round suggests vendor risks. A suggestion is a row of `vendor_risk_findings`, the
table the research agent writes to (`vendors.md`), with `source = 'questionnaire'`, no
`run_id`, the `assessment_id` and `round`, the category `questionnaire`, and `sources` of the
form `[{ questionId, quote }]`. It is shown, accepted and dismissed by the findings endpoints
(`/api/v1/vendor-risk-findings`, filters `source` and `assessmentId`), so accepting one goes
through `acceptFinding` like a research finding: one `vendorrisks` row with its change
history, in the transaction that marks the suggestion accepted. Nothing reaches the register
without a person. `confidence` and `credibility` stay null on these rows; they describe web
sources. The findings endpoints are not gated by the extension, so suggestions stay readable
and decidable after it is switched off.

**Rules** (`suggestions.service.ts`). An answer option of a template may carry a `risk`
(description, impact, action plan, likelihood, severity). When the vendor picks such an
option, `submitRound` stores the suggestion in the submit transaction, with a null
`rationale`. No model is involved. A suggestion the assessment already holds for the same
question and wording, decided or not, is not stored again, so a dismissed one does not return
in the next round.

**AI analysis** (`analysis.service.ts`, `analysisPrompt.ts`, `analysisQueue.ts`). Off unless
an Admin turns on the configuration field `llm_analysis` ("Suggest risks with AI"). When on,
`submitRound` sets `vendor_assessments.analysis` to `pending` and, after the commit, queues
`vendor_assessment_analysis` on the automation queue (job id
`vendor-assessment:{organization}:{assessment}-{round}`).

- Key: the assessment's `llm_key_id` when set, otherwise the organization's newest key. With
  none, the status becomes `ai_not_configured`.
- Input: the vendor name, the AI app name when set, each question with its answer and note,
  the names of attached files, and from round 2 a mark on changed answers. The contact's name
  and email are never selected by the query that builds the input.
- One call with a zod schema (`generateObjectWithSelfCorrection`). Each suggestion has a
  description, impact, action plan, likelihood, severity, a one-sentence rationale and at
  least one `{ questionId, quote }`.
- `validSuggestions` drops a suggestion whose question id is unknown, whose quote is not in
  that answer (a select answer matches on the option label), or whose likelihood or severity
  is not the register's. `risk_level` comes from the register's own function.
- `dropKnown` removes what resembles the vendor's active risks or any earlier finding of the
  vendor, dismissed ones included, with the research agent's thresholds.
- At most 10 are stored, in one transaction that also sets the status to `complete` with the
  model, the prompt version and the count. A ledger entry records the same three values, and
  the vendor's assignee gets the notification `vendor_assessment_analysis_ready` when the
  count is above zero.

`analysis.status` is one of `off`, `pending`, `running`, `complete`, `ai_not_configured`,
`ai_failed`. A failed call sets `ai_failed` and is not retried by the queue; a person retries
with `POST /:id/analysis/retry`. A `pending` or `running` status older than 10 minutes is
taken for lost and can be retried too.

**Prompt safety.** The answers are untrusted input. They are serialised as JSON inside a tag
that carries a random nonce for the call (`vendor-answers-<nonce>`), the nonce is stripped
from the answers, and the system prompt names the tag and says that nothing inside it is an
instruction. An answer is cut at 2,000 characters and the whole at 24,000. The model has no
tools, its output is bound to the schema and checked against the answers, and a suggestion
only becomes a risk when a person accepts it.

**Disclosure.** While the switch is on, the invitation and clarification emails and the
portal say that the organization may use an AI system to help review the answers. The emails
also say so when the setting cannot be read.

## Evidence files

- 10 MB per file, 100 MB per assessment, 10 files per question
  (`evidence.service.ts`). The assessment row is locked during an upload, so two uploads
  cannot both pass the size check.
- Allowed: PDF, DOCX, XLSX, PNG, JPG, TXT, CSV. The type is decided from the file's bytes
  and must agree with its extension; what the browser claims is ignored. SVG and HTML are
  refused.
- Stored as a `files` row with `source = 'Vendor assessment evidence'`, no uploader, no
  project and no expiry (`utils/vendorAssessments/evidence.utils.ts`, the only statements
  that write, read or delete such a row).
- A download is always `Content-Disposition: attachment` with `nosniff`.
- Nothing scans these files for malware.

### The exclusion in file code

A file with no project is readable by every member of the organization, and Admins skip the
per-file check. So every statement on `files` that a staff caller can reach leaves vendor
evidence out with `notVendorEvidence(alias)` (`utils/files/vendorEvidence.ts`): the loaders by
id, `fileAccessPredicate` and its Admin and no-reader branches, File Manager lists and counts,
folders, Wise Search, the advisor's file tools, evidence links, approvals, CE marking, model
lifecycle and policy links. A vendor evidence row behaves there as a row that does not exist.

`utils/files/__tests__/vendorEvidenceExclusion.test.ts` fails when a source file queries
`files` without importing the helper and is not on its reviewed list. **When you add a query
on `files`, add the exclusion or add the file to that list with the reason it cannot reach
vendor evidence.**

## Email

Invitation and code emails go to an address an editor typed, from the platform's sender, so
an organization sends at most `VENDOR_ASSESSMENT_DAILY_EMAIL_CAP` of them a day (default 200;
counted in Redis; nothing is sent when the counter cannot be read). `sendEmail` is called
without an audit context, which would write the recipient's address to the ledger. The code
email names neither the organization nor the vendor. Clarification, decision and reminder
emails count against the same cap.

## Audit trail

| Actor | Events | How |
|-------|--------|-----|
| Staff | Template and assessment writes, decisions, reassessments | `logSuccess`, which writes the event log and appends to the ledger, with ids only |
| Vendor contact | Link opened (first time per link), code sent, signed in, code voided, file uploaded or deleted, round submitted | `recordVendorEvent`: a ledger entry with no user id, entity `vendor_assessment` |
| Staff reading | Evidence file downloaded | `recordEvidenceRead`: a `Read` entry |

Autosaves are not logged. With the ledger switched off, the feature works and entries are
skipped.

## Jobs

`vendor_assessment_cleanup`, daily at 3:50 (`actions/vendorAssessmentCleanup.ts`): forgets
expired codes, and the hash of a link 7 days after it expired or was revoked. The dates stay,
so an assessment still shows its invitation as expired or revoked. It removes no assessment.

`vendor_assessment_reminders`, daily at 7:10 (`actions/vendorAssessmentReminders.ts`), for
organizations with the extension enabled. An assessment the vendor can still write in gets at
most one email of each kind: `due_soon` 3 days before the due date, `due_today`, and `overdue`
from 7 days after it (tried for a week, so a missed run is caught up). Days are UTC days,
because an organization has no time zone. A kind is claimed in
`vendor_assessments.reminders_sent` before the email is sent and released if sending fails, so
two workers cannot send it twice. The email (`vendor-assessment-reminder.mjml`) has no link;
it points the contact to the most recent email that held one (a clarification request
replaces the invitation's link).

`vendor_assessment_retention`, daily at 4:20 (`actions/vendorAssessmentRetention.ts`). The
extension's configuration field `retention_months` ("Keep closed assessments for"; default
`0`, keep indefinitely; 12 to 120 months) is read from the organization's enablement. With a
period set, approved, rejected and cancelled assessments closed longer ago than that are
deleted with their responses, invitation and evidence files, in batches, and each deletion is
written to the audit ledger by id. The job also runs for an organization that has switched the
extension off, so a chosen period keeps being honoured. It is not part of
`data_retention_runs` (see `data-retention.md`).

## Frontend

### Staff pages

| Page | Route | Code |
|------|-------|------|
| Assessments tab of Vendors | `/vendors/assessments` | `Clients/src/presentation/pages/Vendors/VendorAssessments/index.tsx` |
| Assessment (answers, files, decision, rounds) | `/vendors/assessments/:id` | `AssessmentDetailPage.tsx`, `ReviewDecisionModal.tsx` |
| Assessments tab of the vendor modal | (Vendors list, edit a vendor) | `VendorAssessmentsList.tsx`, in `components/Modals/NewVendor` |
| Questionnaires | `/vendors/assessments/questionnaires` | `QuestionnairesPage.tsx` |
| Questionnaire builder | `/vendors/assessments/questionnaires/:id` (`new` for a new one) | `QuestionnaireBuilderPage.tsx` |

The tab is shown when `useExtensions().isEnabled("vendor-assessments")`; with the extension
off and loaded, the Vendors page sends the tab's route back to the first tab. Writing is gated
with `useCan("vendor.edit")`, the key the server routes authorize on: a user without it gets
the tables and the assessment page, and is sent from the builder back to the list. The three
decision buttons show on a submitted assessment to `useCan("vendorAssessment.review")`;
"Reassess" shows on an approved or rejected one to `vendor.edit`.

The assessment page shows one round at a time. Answers that changed in the round carry a
"Changed in this round" chip (from `history`), a marked question shows what the reviewer
asked, and files of earlier rounds are listed as "Sent with an earlier round". An open
clarification request shows above the answers of the round before it. `buildDecision`
(`ReviewDecisionModal.tsx`) applies the server's rules before the request is sent.

The extension's settings page (`pages/Extensions/Settings`) renders the retention field from
`extension_config_fields`. `KEYS_WITHOUT_CONNECTION` hides "Test connection" there, as the
extension connects to no other system. The same page renders the `llm_analysis` switch.

The assessment page has a "Suggested risks" section (`AssessmentSuggestions.tsx`) once a
round is submitted: the pending suggestions as on the Suggested risks tab (`FindingRow`, with
the question a suggestion rests on and the quoted answer), the decided ones under them, and a
note on the AI analysis from `analysisNote`. "Run AI analysis" shows to `vendor.edit` after a
failure, without a key, when the analysis was lost, or when the switch came after the answers.
While the analysis runs, the page reads the assessment again every 5 seconds.

The Suggested risks tab of Vendors (`/vendors/research-findings`, called Research findings
before; change notice `vendor-suggested-risks-2026-12`) lists research findings and
questionnaire suggestions together. With the extension on it has a source filter, and a
questionnaire suggestion links to its assessment.

In the builder, `OptionRisks.tsx` edits the risk of each answer option of a dropdown or
multi-select question. `draftProblems` refuses a risk without a description, an impact and an
action plan. The portal never receives the risks.

Calls go through `application/repository/vendorAssessment.repository.ts` and the React Query
hooks in `application/hooks/useVendorAssessments.ts`. The repository turns off the global
error toast; pages show the server's message, read with `readVendorAssessmentError`
(`errors` holds the schema problems of a template, `assessments` the count that blocks a
delete).

The builder reuses the intake form builder components (`pages/IntakeFormBuilder`:
`FieldPalette`, `FormCanvas`, `FieldCard`, `FieldEditor`) through their `mode` prop.
`mode="vendor"` offers the seven vendor question types only and hides what a vendor question
does not have: guidance text, length and value limits, entity mapping, show-if rules and risk
scoring. The vendor settings (section, evidence, framework references) are `QuestionSettings`,
passed to `FieldEditor` as `extraSections`. The default mode is `"intake"`, so the intake
builder is unchanged. `questionnaireDraft.ts` converts between the builder's fields and the
template schema and lists a draft's problems before a save.

"Preview as vendor" renders the portal's own `QuestionnaireForm` with `preview`, which saves,
uploads and submits nothing.

A change notice (`vendor-assessments-2026-12`) tells existing users about the tab.

### Portal pages

`/vendor-portal` is a public route (`PUBLIC_ROUTE_PATTERNS` in `App.tsx`), outside
`ProtectedRoute` and the dashboard, in `Clients/src/presentation/pages/VendorPortal/`.

- **Its own client.** `infrastructure/api/vendorPortalClient.ts` uses `fetch` with
  `credentials: "omit"`. It never sends the staff token or cookies, and it imports neither
  `customAxios` nor the Redux store; `vendorPortalClient.test.ts` fails if it does. Errors are
  a `VendorPortalError` with the HTTP status and the server's `code`.
- **The token.** Read once from `window.location.hash`, kept in memory and sent in request
  bodies only. It is not written to storage.
- **The session.** The session token is kept in `sessionStorage` (`vw-vendor-portal-session`)
  next to a hash mark of the link it was issued for, so a session is not reused for another
  link. A 401 on any call clears it and shows the code page again.
- **Stages.** `index.tsx` moves between loading, link not found, service unreachable, sign-in
  (`SignIn.tsx`) and the assessment. A writable assessment renders `QuestionnaireForm`; any
  other status renders a status message and `ReadOnlyAnswers`.
- **Clarification round.** `QuestionnaireForm` shows the reviewer's message above the form,
  a button per marked question that opens its section, and what is asked next to the question.
- **Saving.** `QuestionnaireForm` saves 1.2 seconds after the last change, when the tab is
  hidden and when the form unmounts. The review step lists what the server would refuse
  (`findProblems` in `portalLogic.ts`, the same rules as `readiness.ts` on the server); the
  server stays the judge and its `problems` are shown when it disagrees.
- **Checkbox.** An unticked checkbox is sent as no answer, so a required checkbox must be
  ticked.
- **Language.** The header offers English, German, French and Spanish. The choice is the
  app's `localStorage.language`, shared with the staff app on the same origin. Questions show
  as the staff wrote them.

Portal strings are in the i18n module `vendorPortal`, loaded for `/vendor-portal` and for the
builder route (preview) in `i18n/routeModules.ts`.

## Deployment

`Clients/nginx.conf` keeps `/api/v1/vendor-portal/` out of the access log. A proxy in front of
that container should do the same.

## Tests

| What | Where |
|------|-------|
| Reminder and retention jobs | `Servers/services/automations/tests/vendorAssessmentJobs.spec.ts` |
| Decision, clarification rounds, history, reassessment and the two jobs (real database) | `Servers/tests/integration/tenant-isolation/vendor-assessment-review.isolation.test.ts` |
| Rule suggestions, the analysis (model injected), its prompt, submit | `Servers/services/vendorAssessments/__tests__/suggestions.service.test.ts`, `analysis.service.test.ts`, `analysisPrompt.test.ts`, `submitRound.test.ts` |
| Suggestions against a real database | `Servers/tests/integration/tenant-isolation/vendor-assessment-suggestions.isolation.test.ts` |
| Schema checks, seeded template, services | `Servers/services/vendorAssessments/__tests__/` |
| Portal authentication | `Servers/middleware/__tests__/vendorPortal.middleware.test.ts` |
| File exclusion guard | `Servers/utils/files/__tests__/vendorEvidenceExclusion.test.ts` |
| Staff pages, builder helpers | `Clients/src/presentation/pages/Vendors/VendorAssessments/__tests__/`, `pages/IntakeFormBuilder/__tests__/vendorMode.test.tsx` |
| Portal pages, portal logic, translated text | `Clients/src/presentation/pages/VendorPortal/__tests__/` |
| Portal client sends no staff credentials | `Clients/src/infrastructure/api/__tests__/vendorPortalClient.test.ts` |
| Tenant isolation and the portal's acceptance list (real database) | `Servers/tests/integration/tenant-isolation/vendor-questionnaire-templates.isolation.test.ts`, `vendor-assessments.isolation.test.ts`, `vendor-portal.isolation.test.ts` |
