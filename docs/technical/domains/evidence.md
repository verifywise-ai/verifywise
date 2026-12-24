# Evidence & File Management Domain

## Overview

The Evidence & File Management domain provides centralized storage, tracking, and linking of compliance evidence across VerifyWise. It supports file uploads with BLOB storage, evidence categorization, multi-entity linking, and comprehensive audit trails for regulatory compliance documentation.

## Key Features

- Centralized evidence registry with categorization
- Database BLOB storage for files
- Multi-entity linking (models, policies, controls, assessments)
- File access logging for audit trails
- Evidence expiration tracking
- Change history for evidence modifications
- Role-based access control

## Database Schema

### Evidence Hub Table

```
evidence_hub
├── id (PK, SERIAL)
├── evidence_name (VARCHAR(255) NOT NULL)
├── evidence_type (VARCHAR(100) NOT NULL)
├── description (TEXT, nullable)
├── evidence_files (JSONB, default=[])
├── expiry_date (TIMESTAMP, nullable)
├── mapped_model_ids (INTEGER[], nullable)
├── mapped_risk_ids (INTEGER[], nullable)
├── created_at (TIMESTAMP)
└── updated_at (TIMESTAMP)
```

### Files Table

```
files
├── id (PK, SERIAL)
├── filename (VARCHAR)
├── content (BLOB) -- Binary content
├── type (VARCHAR) -- MIME type
├── size (BIGINT, nullable)
├── file_path (VARCHAR(500), nullable)
├── project_id (FK → projects, nullable)
├── org_id (FK → organizations, nullable)
├── model_id (INTEGER, nullable)
├── uploaded_by (FK → users)
├── uploaded_time (DATE)
├── source (ENUM)
├── is_demo (BOOLEAN, default: false)
├── tags (TEXT[], nullable) -- Categorization tags
├── review_status (ENUM, nullable) -- Draft/Pending/Approved/Rejected/Expired
├── version (VARCHAR, nullable) -- Document version
├── expiry_date (TIMESTAMP, nullable) -- Document expiration
├── description (TEXT, nullable) -- File description
├── created_at (TIMESTAMP)
└── updated_at (TIMESTAMP)
```

### File Access Log Table

```
file_access_logs
├── id (PK, SERIAL)
├── file_id (FK → files)
├── accessed_by (FK → users)
├── access_date (TIMESTAMP, default: NOW())
├── action (ENUM: download/view)
└── org_id (FK → organizations)
```

### CE Marking Evidence Table

```
ce_marking_evidences (junction table)
├── ce_marking_id (FK → ce_markings)
├── file_id (FK → files)
├── linked_by (FK → users)
└── linked_at (TIMESTAMP)
```

## Enumerations

### Evidence Type

```typescript
enum EvidenceType {
  MODEL_CARD = "Model Card"
  RISK_ASSESSMENT_REPORT = "Risk Assessment Report"
  BIAS_AND_FAIRNESS_REPORT = "Bias and Fairness Report"
  SECURITY_ASSESSMENT_REPORT = "Security Assessment Report"
  DATA_PROTECTION_IMPACT_ASSESSMENT = "Data Protection Impact Assessment"
  ROBUSTNESS_AND_STRESS_TEST_REPORT = "Robustness and Stress Test Report"
  EVALUATION_METRICS_SUMMARY = "Evaluation Metrics Summary"
  HUMAN_OVERSIGHT_PLAN = "Human Oversight Plan"
  POST_MARKET_MONITORING_PLAN = "Post-Market Monitoring Plan"
  VERSION_CHANGE_LOG = "Version Change Log"
  THIRD_PARTY_AUDIT_REPORT = "Third-Party Audit Report"
  CONFORMITY_ASSESSMENT_REPORT = "Conformity Assessment Report"
  TECHNICAL_FILE = "Technical File / CE Documentation"
  VENDOR_MODEL_DOCUMENTATION = "Vendor Model Documentation"
  INTERNAL_APPROVAL_RECORD = "Internal Approval Record"
}
```

### File Review Status

```typescript
type ReviewStatus =
  | "draft" // Initial state, under development
  | "pending_review" // Submitted for review
  | "approved" // Reviewed and approved
  | "rejected" // Reviewed and rejected
  | "expired"; // Past expiry date
```

`PATCH /file-manager/:id/metadata` answers 409 when an approval request decides
the status:

- A file uploaded with an approval workflow (`files.approval_workflow_id`) is
  never set to `approved` by hand, also after its request was withdrawn. Its
  other statuses are locked too while the latest request is pending or rejected.
- A file without a workflow is not set to `approved` by hand while the latest
  request for it is pending or rejected. Its other statuses stay manual.

A withdrawn request is skipped when looking for the latest one, so a file that
was rejected before stays locked. A PATCH that leaves `review_status` out or
unchanged saves the other fields.

### File Source

```typescript
enum FileSource {
  // Assessment groups
  "Assessment tracker group"
  "Compliance tracker group"
  "Management system clauses group"
  "Reference controls group"
  "Main clauses group"
  "Annex controls group"
  "AI trust center group"

  // Reports
  "Project risks report"
  "Compliance tracker report"
  "Assessment tracker report"
  "Vendors and risks report"
  "All reports"
  "Clauses and annexes report"
  "ISO 27001 report"
  "Models and risks report"
  "Training registry report"
  "Policy manager report"
  "Post-Market Monitoring report"

  // File Manager
  "File Manager"
  "policy_editor"
}
```

## API Endpoints

### Evidence Hub

| Method | Endpoint           | Description        |
| ------ | ------------------ | ------------------ |
| GET    | `/evidenceHub/`    | Get all evidence   |
| GET    | `/evidenceHub/:id` | Get evidence by ID |
| POST   | `/evidenceHub/`    | Create evidence    |
| PATCH  | `/evidenceHub/:id` | Update evidence    |
| DELETE | `/evidenceHub/:id` | Delete evidence    |

### File Manager

| Method | Endpoint                      | Description                                  | Access                  |
| ------ | ----------------------------- | -------------------------------------------- | ----------------------- |
| POST   | `/file-manager/`              | Upload file                                  | Admin, Editor, Reviewer |
| GET    | `/file-manager/`              | List the files the caller can open           | All authenticated       |
| GET    | `/file-manager/with-metadata` | List files with full metadata                | All authenticated       |
| GET    | `/file-manager/highlighted`   | Get highlighted files (due, pending, recent) | All authenticated       |
| GET    | `/file-manager/:id`           | Download file                                | All authenticated       |
| GET    | `/file-manager/:id/metadata`  | Get file metadata                            | All authenticated       |
| PATCH  | `/file-manager/:id/metadata`  | Update file metadata                         | Admin, Editor, Reviewer |
| GET    | `/file-manager/:id/preview`   | Preview file (max 5MB)                       | All authenticated       |
| DELETE | `/file-manager/:id`           | Delete file                                  | Admin, Editor, Reviewer |

**Query parameters:**

- POST: `model_id`, `source`
- GET list: `page`, `pageSize`
- GET highlighted: `daysUntilExpiry` (default 30), `recentDays` (default 7)

**Which files a list shows:** only files the caller can open (`canUserAccessFile`'s rule, see Evidence AI
below). `GET /file-manager/`, `/file-manager/with-metadata` and `/file-manager/:id/versions` pass the
caller as `onlyReadableBy`, which filters both the rows and the total; `versions` answers 403 for a file
the caller cannot open. The folder routes (`/virtual-folders`, `/tree`, `/:id`, `/:id/files` and
`/uncategorized`) do the same, so a folder's `file_count` matches its list. Deleting a folder that holds, in it or a
subfolder, a file the caller cannot open answers 403. `/file-manager/search` covers
organization-level files only.

The AI Advisor's file tools follow the same rule for the person chatting: `fetch_files`, `get_file_detail`,
`get_files_by_entity`, `get_file_change_history`, `get_file_analytics`, `get_file_executive_summary`,
`list_files_for_model` and the folder tools (`fetch_virtual_folders`, `get_folder_tree`, `get_folder_files`,
`get_uncategorized_files`). Totals, sizes and top uploaders cover only those files, a file the person cannot
open answers "File not found.", and without a known user the tools return nothing (`actingFileReader` in
`advisor/functions/useCaseScope.ts`).

**Folders and history of one file:** putting files in a folder (`POST /virtual-folders/:id/files`), taking
one out (`DELETE /virtual-folders/:id/files/:fileId`), `GET` and `PATCH /files/:id/folders` and
`GET /file-change-history/:id` answer 404 "File not found" for a file the caller cannot open, as for a
missing one. One such file refuses the whole `POST`. The history outlives the file, and an Admin can still
read a deleted file's. The advisor's `agent_assign_file_to_folder` and `agent_remove_file_from_folder`
follow the folder routes' rules: `file.edit`, and a file the acting user can open.
`agent_create_virtual_folder` needs `file.edit` or `policy.edit`, as `POST /virtual-folders` does, and
`agent_attach_file_to_entity` and `agent_detach_file_from_entity` need `file.edit`.

**Linking files to a requirement:** `POST /files/attach` answers 404 "File not found" for a file the caller
cannot open, as for a missing one; `POST /files/attach-bulk` reports it as failed and links the others. The
requirement drawers (`Drawer/shared/attachPendingEvidence.ts`) then say "Saved, but some files could not be attached".

### Files

| Method | Endpoint     | Description                |
| ------ | ------------ | -------------------------- |
| GET    | `/files/:id` | Get file content           |
| GET    | `/files`     | Get user files metadata    |
| POST   | `/files`     | Upload file for assessment |

### Evidence AI

| Method | Endpoint                                 | Description                            |
| ------ | ---------------------------------------- | -------------------------------------- |
| POST   | `/evidence-ai/analyze/:fileId`           | Analyze a file and grade its quality   |
| GET    | `/evidence-ai/analysis/:fileId`          | Stored analysis for a file             |
| GET    | `/evidence-ai/quality-scores`            | Quality scores across the organization |
| GET    | `/evidence-ai/gaps`                      | Evidence coverage per requirement      |
| GET    | `/evidence-ai/suggestions/:fileId`       | Suggested control links for a file     |
| POST   | `/evidence-ai/suggestions/:fileId/apply` | Create links from accepted suggestions |

Access: every `:fileId` route runs `requireFileAccess` (`Servers/middleware/fileAccess.middleware.ts`),
which applies `canUserAccessFile`, the File Manager download's rule: Admins; any member for an
organization-level file; the uploader and the project's owner, members and group members for a project file. A
file the caller cannot open and a missing file both answer the same 403. `analyze` and `apply` also
need `fileManager.contribute`, and the file table hides the analyze actions without it. `apply` also
needs `framework.edit`, because its links count as evidence; `analyze` links its suggestions only for
a caller with `framework.edit`, and otherwise just stores the analysis. Someone with both permissions can link
them later with "Apply all" in the file table's analysis window (`FileBasicTable.tsx`). `apply` takes `control_id` (a
template control, see the table below) and `framework_type` `eu_ai_act` or `iso_42001` (400
otherwise), and skips a control the framework does not have. All links are added in one statement, so
a failed call adds none. Admins
pass the per-file rule but still only for their own organization's files. The middleware accepts
plain decimal ids only and hands the parsed id to the handler as `req.fileId`.

`analyze` accepts `visibility` `public` or `private` (400 otherwise). There is one analysis row per
file, so another member's analysis is not replaced when either side is private
(`isAnalysisReplaceBlocked`): 409, checked before the LLM call and again in the UPDATE. Callers
with `file.admin` may replace it, and so may anyone when the author is unknown or has left the
organization. A private analysis's suggestions are not auto-applied as links, and
`GET /suggestions` reads the caller's own private analysis. `GET /quality-scores` returns only
analyses of files the caller can open (`buildFileAccessFilter`). The advisor's `analyze_document` tool applies
the same permission and file check.

`GET /gaps` takes `framework_type` (`eu_ai_act` or `iso_42001`; both when omitted, and an
unrecognized value returns nothing rather than quietly answering for another framework) and
`low_grades` (default `D,F`). `getEvidenceGapsQuery` also accepts a `projectId`, which restricts
counted evidence to files uploaded under that project (used by the advisor tool, not the HTTP
route). It classifies every requirement as `no_evidence`, `low_quality` — evidence exists but none
of it is graded above the low bar, which includes files with no AI analysis at all — or `adequate`,
and returns the non-adequate ones plus the summary counts. **Evidence coverage** on
**Model inventory → Evidence hub** renders it
(`Clients/src/presentation/pages/ModelInventory/EvidenceCoveragePanel.tsx`).

#### Counting evidence against a requirement

Evidence is attached from several drawers, and each writes a different kind of id into
`file_entity_links.entity_id`. The gap query maps each id space onto the requirement's template id
before counting (`Servers/utils/evidenceAi.utils.ts`, `EVIDENCE_REQUIREMENT_SOURCES`):

| Framework   | `entity_type`    | `entity_id` is                                           | Counted against               |
| ----------- | ---------------- | -------------------------------------------------------- | ----------------------------- |
| `eu_ai_act` | `control`        | `controls_struct_eu.id` (AI suggestion accepted)         | itself                        |
| `eu_ai_act` | `subcontrol`     | `subcontrols_eu.id` (subcontrol drawer)                  | `controls_eu.control_meta_id` |
| `iso_42001` | `control`        | `annexcategories_struct_iso.id` (AI suggestion accepted) | itself                        |
| `iso_42001` | `annex_category` | `annexcategories_iso.id` (annex drawer)                  | `annexcategory_meta_id`       |

Two entity types are deliberately **not** counted, because they belong to a different axis and have
no path to a control or annex category:

- `eu_ai_act` / `assessment` stores an `answers_eu` id. Answers hang off
  `questions_struct_eu → subtopics → topics`, which never reaches `controls_struct_eu` — the
  assessment tracker is separate from the compliance tracker.
- `iso_42001` / `subclause` stores a `subclauses_iso` id, which belongs to the clause axis.

Counting those ids as control ids is what made the report wrong before: a subcontrol or answer id
was joined straight onto the struct table, so a control could show evidence it did not have, or a
gap it did not have. `getEvidenceGapsQuery` logs the organization's links by entity type before
counting, marking the ones it cannot attribute `NOT COUNTED` — that line explains a report that
reads 0% while files exist.

### Framework evidence suggestions

VerifyWise suggests evidence for a use case framework's requirements from the use case's files that
already have an AI analysis. A person accepts or dismisses each suggestion. Accepting links the file
as evidence and nothing else: the requirement's status is never changed. A file is only analyzed
when someone clicks **Analyze and match**.

Matching uses the organization's LLM key, at most 300 model calls per run (`MAX_MODEL_CALLS_PER_RUN`
in `services/frameworkEvidenceSuggestions/limits.ts`: 50 files x 6 calls). It runs when someone
clicks **Analyze and match**, and on adding a framework only when the organization turned on
**Suggest evidence when a framework is added** (`use_case_org_settings.suggest_evidence_on_add`,
migration `20261208090000-add-suggest-evidence-on-add`). The setting is off by default, existing
organizations included; an Admin (`organization.admin`) turns it on in Settings, Organization,
under the use case defaults (`/api/v1/use-case-org-settings`, which also returns the bound as
`evidence_match_max_model_calls`). The "Add framework" dialog says so under the framework list
when the setting is on and the organization has an LLM key.

Undoing results: a suggestion links nothing until Accept. **Dismiss** removes a suggestion for good
(it is not suggested again for that file and requirement). An accepted file is removed like any
other evidence: in the requirement's drawer, Evidence tab, the trash icon next to the file
(tooltip "Delete" on EU AI Act subcontrols, "Delete file" in the other frameworks), then **Save**.
That removes the link only; the file stays in the file manager.

Code: `Servers/services/frameworkEvidenceSuggestions/` (job and decisions),
`Servers/utils/frameworkEvidenceSuggestions.utils.ts` (queries),
`Servers/routes/v1/frameworkEvidenceSuggestions.route.ts`,
`Clients/src/presentation/components/FrameworkEvidenceSuggestions/`.

**Tables** (migration `20261207083301-create-framework-evidence-suggestions.js`, both with the
`tenant_isolation` RLS policy and in `tenantIsolation.registry.ts`):

- `framework_evidence_suggestions`: one row per file and requirement, unique on
  `(organization_id, file_id, framework_type, entity_type, impl_id)`, the tuple an accept writes to
  `file_entity_links`. Also `struct_id` (template id), `match_score` (0 to 100), `rationale`,
  `matched_areas`, `status` (`suggested`, `accepted`, `dismissed`), `decided_by_user_id`,
  `decided_at`, and `private_to_user_id` for a match that came from a private analysis.
- `framework_evidence_suggestion_runs`: the last run per use case and framework, with `status`
  (`running`, `done`, `failed`, `no_llm_key`), `mode` (`match`, `analyze_and_match`) and counts. A
  run whose heartbeat (`updated_at`, refreshed per file) is older than 30 minutes reads as `failed`
  (`STALE_RUN_MINUTES`). `run_token` names the job that owns a running row.
- `framework_evidence_analysis_attempts`: one row per file the batch analysis could not analyze,
  `outcome` `no_text` or `failed`, with `analyzer_version` and `attempted_at`. A `no_text` file is
  skipped for good while `analyzer_version` equals `BATCH_ANALYZER_VERSION` (bump it when the
  parsers learn new formats) and is left out of `unanalyzed_files`. A `failed` file (the model call
  failed or the analysis threw) is retried after 24 hours (`FAILED_ANALYSIS_RETRY_HOURS`) and is
  not counted as unanalyzed meanwhile: `unanalyzed_files` counts exactly what the batch would try.
  A successful analysis deletes the row.
- `framework_evidence_matched_files`: per use case, framework and file, the analysis matched
  (`analysis_id`, `analysis_at`, the analysis's `analyzed_at`) and `requirements_hash` (a hash of
  the use case's requirement rows). A run skips a file whose row still matches both, so it is
  matched again only after a re-analysis or a change in the requirements. A file whose match
  failed gets a row with `failed_at`: it is neither offered nor matched for 24 hours
  (`FAILED_MATCH_RETRY_HOURS`), unless its analysis or the requirements change. The status's
  `unmatched_files` counts the viewer's analyzed files without such a row for their current
  analysis and requirements (cap leftovers, new analyses, failed matches past the window).

**Requirements.** Suggestions target the id space each drawer writes:

| Framework                  | `entity_type`                       | `impl_id` is                |
| -------------------------- | ----------------------------------- | --------------------------- |
| EU AI Act (1)              | `subcontrol`                        | `subcontrols_eu.id`         |
| Bundled use case framework | the structure's `l2_impl`/`l3_impl` | the framework's impl row id |

EU AI Act uses subcontrols, not controls, because the control drawer attaches evidence per
subcontrol. Organizational frameworks, ISO 42001, ISO 27001, NIST AI RMF and imported frameworks
get no suggestions (`supported: false`).

**The job** (`framework_evidence_suggestions` on the automation queue, jobId
`framework-evidence-<org>-<project>-<framework>-<run_token>`, one per started run: BullMQ ignores
`add()` for an id it still holds, so a fixed id would leave a new run with no job. BullMQ refuses a
custom id with ":" unless it has exactly three parts, hence "-". The job is removed when it settles
and is not retried):

- A run starts with `startRunQuery`, one statement that gives the row a new `run_token` unless a run
  is active (running with a fresh heartbeat). A request during an active run changes nothing (not
  the token, not the requester) and queues nothing, except an `analyze_and_match` during a `match`
  run: it is recorded on the row (`pending_mode`, `pending_user_id`, `pending_role`), and the job
  takes it when it finishes and starts that run for its requester. Only the job holding the current token can
  refresh the heartbeat or finish the row; a job whose run went stale and was replaced stops at its
  next file.
- The worker uses the shared connection: the non-owner `verifywise_app` role when
  `RLS_ENFORCEMENT_ENABLED=true` and `DB_APP_USER` is set, the owner role otherwise. It has no
  request scope, so every tenant read and write of the job (requirements, links, LLM keys, files,
  analyses, suggestions, runs) runs in an organization-scoped transaction (`inOrganizationScope` in
  `runner.ts`: `withOrganizationScope` plus the asyncLocalStorage transaction, which
  `enableRlsQueryScoping` uses for `analyzeFileForUser`'s queries). Each file's analysis holds its
  transaction across its model call. Decisions run in one such transaction too.
- Adding a framework (`POST /frameworks/toProject`) marks the run as running before it responds,
  so the status reads `running` at once; queueing the job is not awaited. Neither fails the add.

- It acts as the user who added the framework. It reads the use case's files that have an analysis
  that user can see (public, or their own private one) and that they may open, and matches each
  against the requirements with `matchControlsSemantic`, at most 50 files per run
  (`MAX_FILES_MATCHED_PER_RUN`), newest analyses first, leaving out files already matched with the
  same analysis and requirements (`framework_evidence_matched_files`); the rest are matched by the
  next run. A run makes at most 50 x 6 = 300 match calls, plus up to 25 analyses for
  `analyze_and_match`. Each file is matched passing the requirements as `candidates`
  in chunks of 40 (`REQUIREMENTS_PER_MATCH_CALL`, seen whole by the pre-filter) and at most 6 calls
  per file (`MAX_MATCH_CALLS_PER_FILE`; above 240 requirements chunks grow and the pre-filter picks
  40 per key). At most 10 suggestions are kept per file. With candidates, a failed model call
  throws; a file whose match failed is counted, and the run ends `failed` when every file's did.
  `suggestions_created` counts inserted rows only, not refreshed ones.
- A pair already in `file_entity_links` is skipped. A dismissed pair is never suggested again, and
  a re-run only refreshes rows still `suggested`.
- With no LLM key nothing is stored and the run ends as `no_llm_key`.
- `analyze_and_match` first analyzes, as the requesting user and with public visibility, the use
  case's files with no analysis at all, leaving out recorded `no_text` files and files that failed
  in the last 24 hours (at most 25 per run, `MAX_FILES_ANALYZED_PER_RUN`), through
  `analyzeFileForUser` in `Servers/services/evidenceAnalysis.service.ts`, the service behind
  `POST /evidence-ai/analyze/:fileId`, with `applyControlLinks: false`: unlike the analyze button,
  the batch never turns the analysis's suggested controls into links, and `storeFallback: false`:
  when the model call fails nothing is stored (no `heuristic-v1` analysis), the attempt is recorded
  as `failed` and is not counted in `files_analyzed`. It never replaces another member's analysis.

**Accept** runs in a transaction: it locks the row, refuses a decided row (409), a file the caller
cannot open (403), a use case with a pending approval request (403) and a requirement no longer on
the use case (409), then writes the link with `createFileEntityLink` (`link_type` `evidence`,
`project_id`, `created_by`), the writer the drawers' attach uses. The response carries the file so
the drawer can show it at once.

**Endpoints** (`/api/v1/framework-evidence-suggestions`):

| Method | Endpoint                                                         | Access                                                   |
| ------ | ---------------------------------------------------------------- | -------------------------------------------------------- |
| GET    | `/projects/:projectId/frameworks/:frameworkId/status`            | read access to the use case                              |
| GET    | `/projects/:projectId/frameworks/:frameworkId/suggestions`       | read access to the use case                              |
| POST   | `/projects/:projectId/frameworks/:frameworkId/analyze-and-match` | write access, `framework.edit`, `fileManager.contribute` |
| POST   | `/:id/accept`                                                    | write access, `framework.edit`                           |
| POST   | `/:id/dismiss`                                                   | write access, `framework.edit`                           |

`suggestions` takes `status` (default `suggested`) and, together, `entity_type` and `impl_id` for
one requirement. It only lists files the caller may open, never another user's private match, and
leaves out a pending suggestion whose file has since been linked by hand. A use case or suggestion
of another organization answers 404.

**UI.** Above a use case's EU AI Act or bundled framework, one line says a run is checking files,
that the last run failed, that an LLM key is missing (the sentence links to Settings, API keys), or
how many files were not checked because they have no analysis (files the batch would skip are not
counted), or, to users who may start a run, how many analyzed files are not yet matched against
this framework (`unmatched_files`).
With no LLM key now, the line is only the link, with no button. **Analyze and match** shows,
outside a running run and with a key, when the last run failed or there are files to check
(`unanalyzed_files` or `unmatched_files` above zero); with nothing to analyze it only matches
again. Every state with the button also has a sentence. Before any run, or after a run that had no
key, both counts at zero mean the viewer has no file a run could check (before the first run every
analyzed file the viewer may read is unmatched, as long as the framework has requirements; with
none, `unmatched_files` is 0 and there is nothing to match against), so no line shows. The evidence tab of the subcontrol drawer and of the bundled framework
drawer lists each suggestion as "Suggested evidence: <file> (AI match, <score>%)", with **Accept**
and **Dismiss** for users with `framework.edit`, hidden while the use case has a pending approval
request (the status's `pending_approval`; the suggestion stays listed).

## Evidence File Structure

```typescript
interface FileResponse {
  id: number;
  filename: string;
  size: number;
  mimetype: string;
  upload_date: string;
  uploaded_by: number;
}

interface IEvidenceHub {
  id?: number;
  evidence_name: string;
  evidence_type: string;
  description?: string | null;
  evidence_files: FileResponse[];
  expiry_date?: Date | string;
  mapped_model_ids?: number[] | null;
  mapped_risk_ids?: number[] | null;
  created_at?: Date;
  updated_at?: Date;
}
```

## Highlighted Files Response

The `/file-manager/highlighted` endpoint returns files that need attention:

```typescript
{
  dueForUpdate: number[],      // Files expiring within daysUntilExpiry
  pendingApproval: number[],   // Files with review_status = 'pending_review'
  recentlyModified: number[]   // Files updated within recentDays
}
```

## File Metadata Update Request

```typescript
PATCH /file-manager/:id/metadata
{
  tags?: string[],           // Array of categorization tags
  review_status?: string,    // draft | pending_review | approved | rejected | expired
  version?: string,          // Version identifier
  expiry_date?: string,      // ISO date string
  description?: string       // File description
}
```

## Create Evidence Request

```typescript
POST /
  evidenceHub /
  {
    evidence_name: "GPT-4 Model Card",
    evidence_type: "Model Card",
    description: "Official model documentation",
    evidence_files: [
      {
        id: 1,
        filename: "gpt4-model-card.pdf",
        size: 245000,
        mimetype: "application/pdf",
        upload_date: "2025-01-15",
        uploaded_by: 5,
      },
    ],
    expiry_date: "2026-01-15",
    mapped_model_ids: [1, 3, 5],
    mapped_risk_ids: [12],
  };
```

## File Upload

### Allowed MIME Types

**Documents:**

- PDF (`.pdf`)
- Word (`.doc`, `.docx`)
- Excel (`.xls`, `.xlsx`)
- CSV (`.csv`)
- Markdown (`.md`)

**Images:**

- JPEG (`.jpg`, `.jpeg`)
- PNG (`.png`)
- GIF (`.gif`)
- WebP (`.webp`)
- SVG (`.svg`)
- BMP (`.bmp`)
- TIFF (`.tiff`)

**Videos:**

- MP4 (`.mp4`)
- MPEG (`.mpeg`)
- MOV (`.mov`)
- AVI (`.avi`)
- WMV (`.wmv`)
- WebM (`.webm`)
- MKV (`.mkv`)

### Upload Limits

- Max file size: 30MB
- Rate limiting applied via `fileOperationsLimiter`

### Upload Flow

```
[File Upload] → [Multer Memory Storage]
     ↓
[Validate MIME Type]
     ↓
[Sanitize Filename]
     ↓
[Insert BLOB to Database]
     ↓
[Return FileModel with ID]
```

### Filename Sanitization

```typescript
sanitizedFilename = filename.replace(/[^a-zA-Z0-9-_\.]/g, "_");
```

## Entity Relationships

### Model Inventory

```
Evidence ──── mapped_model_ids ──── Model Inventory
```

Evidence linked via `mapped_model_ids` array. Changes tracked in model change history.

### Risks

```
Evidence ──── mapped_risk_ids ──── Risks
```

Evidence linked via `mapped_risk_ids` array (set from the "Mapped risks"
multi-select in the evidence modal). The nightly evidence-freshness sweep
(`evidence_freshness_sweep`, 05:00) flags risks whose mapped evidence is past
its `expiry_date` or untouched for 90 days by setting
`risks.evidence_stale_at`, and notifies the risk owner in-app
(`evidence_stale`). A freshly flagged risk still sitting at
`mitigation_status = 'Completed'` is knocked down to `'Requires review'` —
stale evidence contradicts a completed mitigation, and `'Completed'` is the
only status that claim is made from. The flag, the downgrade and the risk
change-history entry for it (`recordEntityFieldChangeBulk`: actor `NULL` and
`changed_by_system = true`, so the history panel shows "System" rather than
"Deleted User") commit in one transaction, so a crash can't
leave a risk flagged but still `'Completed'`; the matching audit-ledger
entries are appended only after the commit. Clearing the flag deliberately
does not restore the status: re-attesting a mitigation as complete is a human
act. The sweep
owns both the set and the clear, and its summary
(`{ organization_id, stale, downgraded, cleared, notified }`) is the response
body of `POST /api/evidenceHub/freshness-sweep`.

### Policies

```
Evidence ──── ce_marking_evidences ──── CE Marking/Policy
```

Evidence linked through junction table with `linked_by` and `linked_at` timestamps.

### Compliance Controls

Evidence linked via `evidence_links` JSONB field on:

- Subclauses (ISO 27001, ISO 42001, NIST AI RMF)
- Annex Controls

### Assessments

Evidence files attached to assessment answers via:

- `evidence_files` array on question records
- `parent_id` (topic), `sub_id` (subtopic), `meta_id` (question)

## Change Tracking

### Evidence Operations

| Operation              | Change Record                                 |
| ---------------------- | --------------------------------------------- |
| Create                 | "Evidence added: {name} ({type})" per model   |
| Update (field)         | "{Field}: {old} → {new}"                      |
| Update (model added)   | "Evidence added: {name} ({type})"             |
| Update (model removed) | "Evidence removed: {name} ({type})"           |
| Delete                 | "Evidence removed: {name} ({type})" per model |

### File Access Logging

```typescript
{
  file_id: number,
  accessed_by: number,
  access_date: Date,
  action: "download" | "view",
  org_id: number
}
```

## Frontend Structure

### Evidence Hub Table

**Location:** `pages/ModelInventory/evidenceHubTable.tsx`

**Features:**

- Sortable columns (localStorage persistence)
- Pagination (default 10 rows)
- User/model name mapping
- Edit/delete actions
- File icons
- Tooltip support

**Columns:**

- evidence_name
- evidence_type
- mapped_models
- uploaded_by
- uploaded_on
- expiry_date
- actions

### Evidence Hub Modal

**Location:** `components/Modals/EvidenceHub/index.tsx`

**Fields:**

- evidence_name (text, required)
- evidence_type (select dropdown)
- description (textarea)
- evidence_files (file upload)
- mapped_model_ids (multi-select)
- mapped_risk_ids (multi-select)
- expiry_date (date picker)

### Link Evidence Selector Modal

**Location:** `components/Policies/LinkEvidenceSelectorModal.tsx`

**Features:**

- Evidence selection via checkboxes
- Sortable table
- Pagination
- Shows already linked evidence
- Empty state handling

## Authorization

### Evidence Hub Endpoints

All endpoints require JWT authentication. There is no evidence edit
permission of its own (`evidence.admin` only runs the freshness sweep), so
`evidenceHub.ctrl.ts` checks writes (create, update, delete), deny by default:

- the caller needs at least one of `model.edit`, `training.edit`,
  `risks.edit` (an Auditor or Reviewer cannot write evidence);
- for each link field set on the stored row or in the request, its own key:
  `mapped_model_ids` → `model.edit`, `mapped_training_ids` → `training.edit`,
  `mapped_risk_ids` → `risks.edit`. A row holds one link type
  (`evidence_hub_single_mapping_check`).

Only `evidence_name`, `evidence_type`, `description`, the three link fields,
`evidence_files` and `deleteFiles` are read from the body; anything else is
ignored. Each link field and `deleteFiles` must be absent, `null`, or an array
of positive integer ids (`deleteFiles` also takes digit strings); anything else
is a 400 (`{field} must be a list of ids`), answered before the permission
check. A body without a link field leaves those links unchanged, and the model
change history records no added or removed model for it.

Every model, risk and training id the write adds must be the organization's
(`assertEvidenceLinksInOrganization` in `evidenceHub.utils.ts`, run in the
write transaction); otherwise 400. Ids the stored row already links to are not
re-checked, so evidence that points at a since-deleted record stays editable.
Every file in `evidence_files` must be one of the organization's files too, or
the answer is 400. A file the record does not link yet must also be one the caller can open, with the same
400 as a missing file; files it already links are not checked again.

The advisor's evidence tools (`agent_create_evidence`, `agent_update_evidence`,
`agent_delete_evidence`) follow the same rules for the acting user: the write
permission (`mayWriteEvidence` in `utils/evidencePermissions.utils.ts`, against the
links on the stored row too), their own organization's models
(`assertModelInOrganization`) and a sanitized description. An update keeps every
field it was not asked to change. Both write through `services/evidenceHub.service.ts`, which
also records the evidence and model change history. Expiry dates are not offered: they live
on the files. The checks run when the action is requested and
again when an approved one runs.

`POST /files/attach`, `POST /files/attach-bulk` and `DELETE /files/detach` work on
framework requirements only (`FILE_LINK_TARGETS` in `utils/fileLinkTarget.utils.ts`;
a new framework with its own tables must be added there). They take `framework.edit`,
or `framework.audit` for a `feedback` link on an EU AI Act subcontrol, and write access to the requirement's use
case (403). A requirement the organization does not have is a 404. The use case stored
on the link is the requirement's, not one from the body. FRIA, evidence hub and model
links go through their own routes. An Admin can also detach a link whose
requirement no longer exists.

`GET /files/entity/:framework_type/:entity_type/:entity_id` takes read access to the
requirement's use case (403). For a link that names no use case requirement (FRIA, models,
AI-suggested template controls) it lists only the files the caller can open.
`GET /files/by-projid/:id` takes read access to the use case.

`POST /files/attach` answers 404 for a file the organization does not have;
`POST /files/attach-bulk` reports it per file as `success: false`. Putting files
in folders answers 404 in the same way, for the folder as well.

Files the caller cannot open (`fileAccessPredicate`) count as missing, with the same answer as an
unknown id, in the ids of `body.delete` on `POST /files` (403; these must also be files of the
target use case), in `PATCH /files/bulk-tags` (403),
and in evidence files linked to a policy (403). `fileReaderIdsSql` (`utils/fileUpload.utils.ts`)
adds that rule to `assertOrgOwnsIds`; it adds nothing for an Admin.

### File Manager

| Operation | Required Role           |
| --------- | ----------------------- |
| Upload    | Admin, Editor, Reviewer |
| List      | All authenticated       |
| Download  | All authenticated       |
| Delete    | Admin, Editor, Reviewer |

### File Access Checks

**Organization files:**

- User must be in same organization

**Project files:**

- User is project member, or belongs to a group attached to the project, OR
- User is project owner, OR
- User is file uploader

## Validation

### Evidence ID Validation

```typescript
if (!Number.isSafeInteger(Number(id))) {
  return res.status(400).json({ message: "Invalid ID" });
}
```

### File Upload Validation

```typescript
validateFileUpload(file) {
  // Check file exists
  // Check size <= 30MB
  // Check MIME type in whitelist
  // Validate extension matches MIME type
}
```

### Tenant Identifier Validation

```typescript
// Pattern: /^[a-zA-Z0-9_]{1,30}$/
// Prevents SQL injection
```

## Key Files

### Backend

| File                                                     | Purpose                                                       |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| `domain.layer/models/evidenceHub/evidenceHub.model.ts`   | Evidence model                                                |
| `domain.layer/models/file/file.model.ts`                 | File model                                                    |
| `domain.layer/models/fileManager/fileAccessLog.model.ts` | Access log model                                              |
| `domain.layer/interfaces/i.evidenceHub.ts`               | Interfaces                                                    |
| `utils/evidenceHub.utils.ts`                             | Evidence queries                                              |
| `utils/fileUpload.utils.ts`                              | Upload utilities                                              |
| `utils/validations/fileManagerValidation.utils.ts`       | Validation                                                    |
| `controllers/evidenceHub.ctrl.ts`                        | Evidence controller                                           |
| `controllers/fileManager.ctrl.ts`                        | File manager controller (upload, download, metadata, preview) |
| `controllers/file.ctrl.ts`                               | File controller                                               |
| `utils/files/file.utils.ts`                        | File database queries                                         |
| `routes/evidenceHub.route.ts`                            | Evidence routes                                               |
| `routes/fileManager.route.ts`                            | File manager routes                                           |

### Frontend

| File                                                    | Purpose        |
| ------------------------------------------------------- | -------------- |
| `domain/models/Common/evidenceHub/evidenceHub.model.ts` | Client model   |
| `domain/enums/evidenceHub.enum.ts`                      | Evidence types |
| `application/repository/evidenceHub.repository.ts`      | Evidence API   |
| `application/repository/file.repository.ts`             | File API       |
| `pages/ModelInventory/evidenceHubTable.tsx`             | Evidence table |
| `components/Modals/EvidenceHub/index.tsx`               | Evidence modal |
| `components/Policies/LinkEvidenceSelectorModal.tsx`     | Link selector  |

## Related Documentation

- [Model Inventory](./models.md)
- [Policies](./policies.md)
- [Compliance Frameworks](./compliance-frameworks.md)
- [File Storage](../infrastructure/file-storage.md)
