# Vendor assessments and the vendor portal

A governance team sends a questionnaire to a contact at a vendor. The contact answers it and
uploads evidence in the vendor portal, a part of the app that needs no VerifyWise account.
Staff then read the submitted answers on the assessment.

It is a built-in extension, `vendor-assessments`, off until an Admin enables it for the
organization. This page covers what the first release holds: templates, assessments, the
portal through submission. Review decisions, clarification rounds, reassessment and suggested
risks come in later releases; where a column or a status already exists for them, it is said
so below.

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
| Deleting a vendor that has assessments is refused (409). | Assessment data is never removed by default. |
| Enabling the extension needs `FRONTEND_URL` and a working email provider. | Links are built from the app address, and sign-in depends on two emails. |

## Data model

Four tables, each with `organization_id` and the `tenant_isolation` policy, registered in
`orgScopedTables.json` and `tenantIsolation.registry.ts`
(migration `20261218173733-vendor-assessments-extension.js`).

| Table | Holds |
|-------|-------|
| `vendor_questionnaire_templates` | `name` (unique per organization), `description`, `schema` JSONB, `is_system` (at most one per organization), `archived_at` |
| `vendor_assessments` | The vendor, an optional AI app of that vendor, the template and its name, `questions_snapshot`, the contact (`contact_name`, `contact_email`, `contact_ref` UUID), `status`, `current_round`, `due_date`, decision columns (later release), `analysis` (later release), and the invitation columns |
| `vendor_assessment_responses` | One row per round: `answers` JSONB (`{ questionId: { value?, note? } }`), `clarifications` (later release), `status` (`draft`, `submitted`), `submitted_by_contact_ref`, `submitted_at`, `answers_hash` |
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
| Cancel (from `draft` or an open status) | `cancelled` | Editor |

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
(403 when off). Reads are open to every role; writes need `vendor.edit` (Admin, Editor).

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
| `GET /vendor-assessments/:id/files/:fileId` | Downloads an evidence file of a submitted round. `:fileId` is the id the assessment lists, not a File Manager id. Writes a `Read` entry to the audit ledger |

An assessment shows its invitation as `{ state, expires_at, last_opened_at }` with `state` one of
`none`, `active`, `expired`, `revoked`.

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
| `GET /assessment` | session | Names, status, due date, questions, the round's answers and files, the shared note once decided |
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
email names neither the organization nor the vendor.

## Audit trail

| Actor | Events | How |
|-------|--------|-----|
| Staff | Template and assessment writes | `logSuccess`, which writes the event log and appends to the ledger, with ids only |
| Vendor contact | Link opened (first time per link), code sent, signed in, code voided, file uploaded or deleted, round submitted | `recordVendorEvent`: a ledger entry with no user id, entity `vendor_assessment` |
| Staff reading | Evidence file downloaded | `recordEvidenceRead`: a `Read` entry |

Autosaves are not logged. With the ledger switched off, the feature works and entries are
skipped.

## Jobs

`vendor_assessment_cleanup`, daily at 3:50 (`actions/vendorAssessmentCleanup.ts`): forgets
expired codes, and the hash of a link 7 days after it expired or was revoked. The dates stay,
so an assessment still shows its invitation as expired or revoked. Assessments, answers and
evidence are never removed.

## Frontend

### Staff pages

| Page | Route | Code |
|------|-------|------|
| Assessments tab of Vendors | `/vendors/assessments` | `Clients/src/presentation/pages/Vendors/VendorAssessments/index.tsx` |
| Assessment (answers and files, read only) | `/vendors/assessments/:id` | `AssessmentDetailPage.tsx` |
| Questionnaires | `/vendors/assessments/questionnaires` | `QuestionnairesPage.tsx` |
| Questionnaire builder | `/vendors/assessments/questionnaires/:id` (`new` for a new one) | `QuestionnaireBuilderPage.tsx` |

The tab is shown when `useExtensions().isEnabled("vendor-assessments")`; with the extension
off and loaded, the Vendors page sends the tab's route back to the first tab. Writing is gated
with `useCan("vendor.edit")`, the key the server routes authorize on: a user without it gets
the tables and the assessment page, and is sent from the builder back to the list.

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
| Schema checks, seeded template, services | `Servers/services/vendorAssessments/__tests__/` |
| Portal authentication | `Servers/middleware/__tests__/vendorPortal.middleware.test.ts` |
| File exclusion guard | `Servers/utils/files/__tests__/vendorEvidenceExclusion.test.ts` |
| Staff pages, builder helpers | `Clients/src/presentation/pages/Vendors/VendorAssessments/__tests__/`, `pages/IntakeFormBuilder/__tests__/vendorMode.test.tsx` |
| Portal pages, portal logic, translated text | `Clients/src/presentation/pages/VendorPortal/__tests__/` |
| Portal client sends no staff credentials | `Clients/src/infrastructure/api/__tests__/vendorPortalClient.test.ts` |
| Tenant isolation and the portal's acceptance list (real database) | `Servers/tests/integration/tenant-isolation/vendor-questionnaire-templates.isolation.test.ts`, `vendor-assessments.isolation.test.ts`, `vendor-portal.isolation.test.ts` |
