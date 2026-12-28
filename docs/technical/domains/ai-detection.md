# AI Detection System

## Overview

The AI Detection domain provides repository scanning capabilities to identify AI/ML libraries, dependencies, API calls, secrets, model references, RAG components, AI agents, and LLM vulnerabilities within codebases. It combines pattern matching against 100+ known AI technologies with a 2-phase LLM vulnerability detection pipeline covering the full OWASP Top 10 for LLM Applications. The system includes governance workflows, risk scoring across 5 dimensions, scheduled/recurring scans, and repository management.

## Key Features

- GitHub repository scanning (public and private)
- 100+ AI/ML library pattern detection
- LLM vulnerability detection (OWASP LLM Top 10, LLM01–LLM10)
- 2-phase vulnerability pipeline: regex pre-filter + LLM deep analysis
- AI Governance Risk Score (AGRS) across 5 dimensions with grade A–F
- Model security scanning for serialized model files
- Real-time scan progress tracking
- Governance status workflows (review, approve, flag)
- Cross-referencing between vulnerability and non-vulnerability findings
- Scheduled/recurring scans with repository management
- Per-organization vulnerability type toggles
- AI Bill of Materials (AI-BOM) export
- EU AI Act compliance mapping
- Dependency graph visualization

## Database Schema

All tables use the shared `verifywise` schema with `organization_id` for tenant isolation. Queries use unqualified table names resolved via `search_path`.

### Scans Table

```
ai_detection_scans
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL)
├── repository_url (VARCHAR(500) NOT NULL)
├── repository_owner (VARCHAR(255) NOT NULL)
├── repository_name (VARCHAR(255) NOT NULL)
├── default_branch (VARCHAR(100), default: 'main')
├── status (VARCHAR(50), default: 'pending')
├── findings_count (INTEGER, default: 0)
├── files_scanned (INTEGER, default: 0)
├── total_files (INTEGER)
├── risk_score (NUMERIC)
├── risk_score_grade (VARCHAR(2))
├── risk_score_details (JSONB)
├── risk_score_calculated_at (TIMESTAMPTZ)
├── vulnerability_check_status (VARCHAR(32), nullable: ran | off | failed | incremental; NULL on older scans)
├── started_at (TIMESTAMPTZ)
├── completed_at (TIMESTAMPTZ)
├── duration_ms (INTEGER)
├── error_message (TEXT)
├── triggered_by (INTEGER NOT NULL, FK → users)
├── cache_path (VARCHAR(255))
├── created_at (TIMESTAMPTZ)
└── updated_at (TIMESTAMPTZ)
```

All AI Detection timestamps are `TIMESTAMPTZ`. Until migration
`20261112143747-ai-detection-scan-fk-and-timestamptz` the scans, findings and risk
scoring config tables used `TIMESTAMP` with mixed contents: columns set with `NOW()`
held UTC wall time (Sequelize runs sessions at `+00:00`), while `started_at` and
`completed_at`, bound from a JS `Date` in a raw query, held the Node server's local
wall time. The UI therefore showed scans hours off. The migration recovers each
row's offset from `started_at - created_at` (rounded to 15 minutes), shifts those two
columns to UTC and converts every column with `AT TIME ZONE 'UTC'`. Rows without
`started_at` are not shifted: `updated_at` is rewritten after completion (risk
scoring, cache cleanup), so it cannot anchor `completed_at`. `updateScanProgressQuery` now binds `started_at` /
`completed_at` as ISO strings, so the stored instant does not depend on the process
or session time zone.

### Findings Table

```
ai_detection_findings
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL)
├── scan_id (FK → ai_detection_scans, ON DELETE CASCADE, `fk_ai_detection_findings_scan`)
├── finding_type (VARCHAR(100) NOT NULL)
├── category (VARCHAR(100) NOT NULL)
├── name (VARCHAR(255) NOT NULL)
├── provider (VARCHAR(100))
├── confidence (VARCHAR(20) NOT NULL)
├── risk_level (VARCHAR(20), default: 'medium')
├── description (TEXT)
├── documentation_url (VARCHAR(500))
├── file_count (INTEGER, default: 1)
├── file_paths (JSONB)
├── license_id, license_name, license_risk, license_source
├── governance_status (VARCHAR(20))
├── governance_updated_at, governance_updated_by
├── severity (critical/high/medium/low; model security and LLM vulnerability findings), cwe_id, cwe_name
├── owasp_ml_id, owasp_ml_name (ML security)
├── threat_type, operator_name, module_name
└── created_at (TIMESTAMPTZ)

Constraints:
├── UNIQUE(scan_id, name, provider)
└── FOREIGN KEY(scan_id) → ai_detection_scans(id) ON DELETE CASCADE
```

The scan FK was added in `20261112143747`, which first deleted findings whose scan no
longer existed (left behind by earlier scan deletes). `deleteScanQuery` also deletes
the scan's findings explicitly before the scan. Vulnerability details cascade from
findings (`finding_id` FK).

Findings are merged before insert by `mergeDuplicateFindings`
(`utils/aiDetectionFindingMerge.utils.ts`), keyed on scan, name and provider
compared case-insensitively. Some libraries appear twice in the pattern catalogue
(for example `qdrant` as a vector database library and `Qdrant` as a RAG component,
`crewai` and `CrewAI`), and both entries match the same import. The merged finding
keeps the capitalised display name with its finding type, category and description,
unions the file lists (by path and line) and recomputes `file_count`, and keeps the
higher confidence and risk level. It keeps the highest severity, and the description,
mitigation, vulnerability details and CWE/OWASP fields of the variant that supplied
it. Model security findings go through the same merge in
`createModelSecurityFindingsBatchQuery`. A scan's `findings_count` is the number of
rows stored after this merge.

Suppression rules are matched against each variant before the merge. The merge fails
closed: the merged finding is suppressed only when its most severe variant was (at
equal severity, only when every variant was), so a rule written for a low-severity
variant never hides a critical one from the score or the CI gate. Exact rules on
`name` and `provider` compare case-insensitively, like the merge key, so a rule on
`qdrant` matches every case variant and keeps the stored `Qdrant` finding suppressed.
Incremental scans carry a baseline finding's severity and vulnerability details
forward, but not its suppression: every finding is matched against the current rules,
so an edited or deleted rule stops applying on the next scan.

### Governance Decisions Table

The latest governance status set for a finding on the repository's latest completed scan, stored per repository so it survives rescans.

```
ai_detection_governance_decisions
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL, RLS tenant_isolation)
├── repository_key (VARCHAR(512))      -- LOWER(owner || '/' || name)
├── finding_type (VARCHAR(100))
├── finding_name_key (VARCHAR(255))    -- LOWER(name)
├── provider_key (VARCHAR(100))        -- LOWER(COALESCE(provider, ''))
├── governance_status (VARCHAR(20))    -- reviewed | approved | flagged | suppressed | accepted_risk
├── risk_rank (SMALLINT)               -- GREATEST(risk_level rank 1-3, severity rank 1-4) when decided
├── file_paths (TEXT[])                -- distinct file paths of the decided finding (no line numbers)
├── source_scan_id (FK → ai_detection_scans, SET NULL)
├── decided_by (FK → users, SET NULL)
└── decided_at (TIMESTAMPTZ)

Constraints:
└── UNIQUE(organization_id, repository_key, finding_type, finding_name_key, provider_key)
```

- `PATCH .../governance` (legacy and v1) always updates the finding. The stored decision is written (or, for `null`, deleted) only when the scan is the repository's **latest completed scan** (`completed_at DESC NULLS LAST, id DESC`, not counting scans of other pull requests or, for a scan of the default branch, API scans of a given commit); on an older scan only that scan's finding changes. The check runs in the same transaction as the write, under a per-repository advisory lock (`pg_advisory_xact_lock`) that decision application takes too. v1 answers `decision_scope: "repository" | "scan"`; the v1 findings list answers `is_latest_scan`, and the Scan details page shows a note on older scans.
- Both writes run in a transaction opened by `beginOrganizationTransaction`, which binds `app.current_org` (`set_config(..., true)`) as its first statement: a transaction a service opens itself does not inherit the request's RLS transaction.
- Scan completion (full and incremental) runs `applyGovernanceDecisionsToScanQuery` (`utils/aiDetectionDecisions.utils.ts`) **after** the scan's transaction commits, in its own transaction (organization bound first, then the repository lock), and before the risk score is calculated (`applyDecisionsThenScore` in `aiDetection.service.ts` runs both, in that order: the score leaves out suppressed and accepted findings, so carried decisions must be on the findings first). A failure is logged and the scan stays completed with its findings unreviewed. Findings of the new scan with no status get the matching decision, keeping the original `governance_updated_by`/`_at`.
- **Reset rules** (the finding arrives unreviewed instead): the finding's risk rank is now higher than `risk_rank`; or, for path-scoped types (`secret`, `model_security` and the vulnerability types), its file paths are not a subset of the decision's `file_paths`. Library-like findings (libraries, API calls, models, RAG, agents) are not path-scoped: their paths are only the places a dependency is used, so a new import keeps the decision. `flagged` is always applied.
- The migration backfills one decision per identity from existing findings: the most recently changed finding (`governance_updated_at`) decides, including a cleared one, so a clear after an approval leaves no decision. Backfilled decisions get the decided finding's file paths.

### Suggested Risk Actions Table

What a user did with an LLM-suggested risk on a scan.

```
ai_detection_suggested_risk_actions
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL, RLS tenant_isolation)
├── scan_id (FK → ai_detection_scans, CASCADE)
├── suggestion_key (VARCHAR(255))      -- LOWER(TRIM(risk_name))
├── risk_name (VARCHAR(500))
├── action (VARCHAR(20))               -- added | ignored
├── risk_id (FK → risks, SET NULL)     -- set when added
├── ignore_reason (VARCHAR(50))        -- already_added | not_real_risk
├── acted_by (FK → users, SET NULL)
└── acted_at (TIMESTAMPTZ)

Constraints:
└── UNIQUE(organization_id, scan_id, suggestion_key)
```

Adding goes through `POST /v1/ai-detection/scans/:scanId/suggested-risks/risks`: the risk is created through `createRiskService` (same validation as `POST /projectRisks`, needs `aiDetection.edit` and `risks.edit`) and the `added` action is written in the same transaction, under an advisory lock on (organization, scan, suggestion key). A suggestion linked to a live risk is refused with 409 and `risk_id`; nothing is created. The post-commit steps of a normal risk create run after (`runRiskCreatedSideEffects` in `risks.ctrl.ts`). If the risk is later deleted (`risks.is_deleted`), the list returns `risk_deleted: true` and the suggestion can be added again. Ignoring takes the same lock. Only ignored actions can be deleted (undo).

### Vulnerability Details Table

```
ai_detection_vulnerability_details
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL)
├── finding_id (FK → ai_detection_findings, UNIQUE)
├── mitigation (TEXT)
├── data_flow_summary (TEXT)
├── vulnerability_details (JSONB)
└── created_at (TIMESTAMPTZ)

Constraints:
└── UNIQUE(finding_id)
```

### Vulnerability Config Table

```
ai_detection_vulnerability_config
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL, UNIQUE)
├── vulnerability_scan_enabled (BOOLEAN, nullable: NULL = not chosen = off)
├── vulnerability_types_enabled (JSONB)
├── updated_by (INTEGER)
└── updated_at (TIMESTAMPTZ)

Constraints:
└── UNIQUE(organization_id)
```

### Risk Scoring Config Table

```
ai_detection_risk_scoring_config
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL)
├── llm_enabled (BOOLEAN, default: false)
├── llm_key_id (INTEGER, FK → llm_keys)
├── dimension_weights (JSONB)
├── updated_by (INTEGER)
└── updated_at (TIMESTAMPTZ)
```

### Repositories Table

```
ai_detection_repositories
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL)
├── repository_url (VARCHAR(500) NOT NULL)
├── repository_owner (VARCHAR(255))
├── repository_name (VARCHAR(255))
├── schedule_frequency (VARCHAR(20))
├── schedule_day_of_week (INTEGER)
├── schedule_day_of_month (INTEGER)
├── schedule_hour (INTEGER)
├── schedule_minute (INTEGER)
├── next_scan_at (TIMESTAMPTZ)
├── last_scan_at (TIMESTAMPTZ)
├── last_scan_id (INTEGER, FK → ai_detection_scans, ON DELETE SET NULL)
├── github_token_id (INTEGER)
├── webhook_secret (VARCHAR(255))            -- HMAC secret for GitHub deliveries
├── ci_enabled, ci_min_score, ci_max_critical, ci_post_comments, ci_status_checks
├── last_webhook_at (TIMESTAMPTZ)            -- most recent verified GitHub delivery
├── last_webhook_status (VARCHAR(30))        -- ok | error
├── created_by (INTEGER NOT NULL)
├── created_at (TIMESTAMPTZ)
└── updated_at (TIMESTAMPTZ)
```

### GitHub Tokens Table

```
github_tokens
├── id (PK, SERIAL)
├── organization_id (INTEGER NOT NULL)
├── encrypted_token (TEXT NOT NULL)
├── token_name (VARCHAR(100))
├── created_by (INTEGER NOT NULL)
├── created_at, updated_at (TIMESTAMPTZ)
└── last_used_at (TIMESTAMPTZ)
```

## Enums

### Scan Status

```typescript
type ScanStatus =
  | 'pending'    // Queued for processing
  | 'cloning'    // Cloning repository
  | 'scanning'   // Analyzing files
  | 'completed'  // Successfully finished
  | 'failed'     // Error occurred
  | 'cancelled'; // User cancelled
```

### Finding Types

```typescript
type FindingType =
  // Inventory findings (detected via pattern matching)
  | 'library'              // Import statements
  | 'dependency'           // Dependency file entries
  | 'api_call'             // SDK method invocations
  | 'secret'               // Hardcoded credentials
  | 'model_ref'            // Model references (Hugging Face)
  | 'rag_component'        // Vector DBs, embeddings
  | 'agent'                // AI agent frameworks
  | 'model_security'       // Threats in model files
  // Vulnerability findings (detected via 2-phase LLM pipeline)
  | 'prompt_injection'     // LLM01: Prompt injection
  | 'pii_exposure'         // LLM06: Sensitive information disclosure
  | 'excessive_agency'     // LLM08: Excessive agency
  | 'jailbreak_risk'       // LLM02: Insecure output handling
  | 'training_data_poisoning' // LLM03: Training data poisoning
  | 'model_dos'            // LLM04: Model denial of service
  | 'supply_chain'         // LLM05: Supply chain vulnerabilities
  | 'insecure_plugin'      // LLM07: Insecure plugin design
  | 'overreliance'         // LLM09: Overreliance
  | 'model_theft';         // LLM10: Model theft
```

### Confidence Levels

| Level | Description |
|-------|-------------|
| `high` | Definitive AI/ML library, no false positive risk |
| `medium` | Likely AI/ML but could have other uses |
| `low` | Possibly AI/ML, requires context |

### Risk Levels

| Level | Criteria |
|-------|----------|
| `high` | Data leakage threat (cloud APIs, exposed secrets, agents) |
| `medium` | Configurable risk (frameworks, RAG components) |
| `low` | Local processing (local ML libraries) |

### Governance Status

```typescript
type GovernanceStatus = 'reviewed' | 'approved' | 'flagged' | 'suppressed' | 'accepted_risk' | null;
```

## API Endpoints

### Scan Operations

| Method | Endpoint | Description | Role |
|--------|----------|-------------|------|
| POST | `/ai-detection/scans` | Start scan | Admin, Editor |
| GET | `/ai-detection/scans` | List scan history | All |
| GET | `/ai-detection/scans/:scanId` | Get scan details | All |
| GET | `/ai-detection/scans/:scanId/status` | Poll status | All |
| GET | `/ai-detection/scans/active` | Get active scan | All |
| POST | `/ai-detection/scans/:scanId/cancel` | Cancel scan | Admin (any scan), Editor (own scans) |
| DELETE | `/ai-detection/scans/:scanId` | Delete scan | Admin |

**Status.** `getScanStatus` answers from the in-memory progress only for the scan's own organization; everyone else gets the same 404 as for an unknown scan.

**Starting from the advisor.** `agent_start_ai_detection_scan` starts a full scan of a registered repository through `startScan`, as the requester, with `aiDetectionRepository.edit`.

**Scans of given commits** (pull request scans and API incremental scans). `executeScan` fetches the history of every branch without file contents, resolves the SHAs (a short SHA must match one commit on a branch; a commit on no branch, such as a fork's pull request head, needs its full SHA) and checks out the head commit. A commit that cannot be resolved fails the scan with a message that names it. A pull request scan compares the head with the merge base (`base...head`), an API incremental scan compares the two commits (`base head`). The head commit is scanned in full, not incrementally, when the repository has no baseline, when more than 500 files changed, when a model file was added or changed (only a full scan reads model files), or when `git diff` fails (no common history). Symlinked files are not read. The baseline is the latest completed full scan of the default branch (manual, scheduled or push): a scan of given commits is never one, so a repository that is only ever scanned incrementally is scanned in full each time.

**Pull request scans and the repository's state.** A pull request is not part of the repository until merged. "New since the last scan" in notifications and automations, and the "latest completed scan" that review decisions are stored from, ignore pull request scans; a pull request scan additionally sees the earlier scans of the same pull request. API scans of a given commit are ignored in the same way, except by other scans of given commits.

**Cancelling.** `cancelScan` (`services/aiDetection.service.ts`) is the one cancel path, used by the route and by the advisor tool `agent_cancel_ai_detection_scan` (as the requester, with `aiDetection.edit`). `updateScanProgressQuery` keeps it in the database: a `cancelled` scan takes no other status, and a `completed` or `failed` one cannot become cancelled. A full scan running elsewhere (scheduled scans run in the BullMQ worker) reads its own status every 50 files, after the last file and before each LLM vulnerability call, so it makes no further call. A cancel in the same process also aborts the call in flight. A scan past its last check sees its next status write refused, stops, and rolls back its findings.

### Findings

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/ai-detection/scans/:scanId/findings` | Get findings (paginated) |
| GET | `/ai-detection/scans/:scanId/security-findings` | Security threats |
| GET | `/ai-detection/scans/:scanId/security-summary` | Security summary |
| PATCH | `/ai-detection/scans/:scanId/findings/:findingId/governance` | Update governance (frozen response shape; also stores the repository-level decision on the latest scan) |
| GET | `/ai-detection/scans/:scanId/governance-summary` | Governance stats |
| GET | `/v1/ai-detection/scans/:scanId/suggested-risks/actions` | Added/ignored suggested risks for the scan |
| GET | `/v1/ai-detection/scans/:scanId/findings` | Findings with `governance_updated_by_name`, plus `is_latest_scan` |
| PATCH | `/v1/ai-detection/scans/:scanId/findings/:findingId/governance` | Update governance; answers who set it (null once cleared) and `decision_scope` |
| POST | `/v1/ai-detection/scans/:scanId/suggested-risks/risks` | Create a risk from a suggestion and link it (body as `POST /projectRisks` plus `suggestion_name`); 409 with `risk_id` if already linked |
| PUT | `/v1/ai-detection/scans/:scanId/suggested-risks/actions` | Ignore a suggestion: `{ risk_name, action: "ignored", reason }` |
| DELETE | `/v1/ai-detection/scans/:scanId/suggested-risks/actions/:actionId` | Restore an ignored suggestion |

Only the v1 findings response includes `governance_updated_by_name` (joined from `users`) and `is_latest_scan`; the legacy routes keep their response shapes. The UI shows the status control, Ignore, Restore and Add to risk register only to users with `aiDetection.edit` (Add also needs `risks.edit`).

### Analysis & Export

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/ai-detection/scans/:scanId/export/ai-bom` | Export AI-BOM JSON |
| GET | `/ai-detection/scans/:scanId/dependency-graph` | Dependency graph |
| GET | `/ai-detection/scans/:scanId/compliance` | EU AI Act mapping |
| GET | `/ai-detection/stats` | Overall statistics |

### Risk Scoring

| Method | Endpoint | Description | Role |
|--------|----------|-------------|------|
| GET | `/ai-detection/scans/:scanId/risk-score` | Get risk score details | All |
| POST | `/ai-detection/scans/:scanId/risk-score/recalculate` | Recalculate score | Admin, Editor |
| GET | `/ai-detection/risk-scoring/config` | Get scoring config | All |
| PATCH | `/ai-detection/risk-scoring/config` | Update scoring config | Admin |

### Repository Management

| Method | Endpoint | Description | Role |
|--------|----------|-------------|------|
| GET | `/ai-detection/repositories` | List repositories | All |
| GET | `/ai-detection/repositories/:id` | Get single repository | All |
| POST | `/ai-detection/repositories` | Create repository | Admin, Editor |
| PATCH | `/ai-detection/repositories/:id` | Update repository | Admin, Editor |
| DELETE | `/ai-detection/repositories/:id` | Delete repository | Admin |
| POST | `/ai-detection/repositories/:id/scan` | Trigger scan for repo | Admin, Editor |
| GET | `/ai-detection/repositories/:id/scans` | Get repo scan history | All |
| POST | `/ai-detection/repositories/:id/webhook-secret` | Regenerate the webhook secret | Admin, Editor |
| GET | `/v1/ai-detection-repositories/webhook-config` | Public webhook URL (`webhook_url`, `is_public`); optional `api_base_url` query = the app's absolute API base | All |
| POST | `/webhooks/github` | GitHub webhook receiver (HMAC, no JWT) | Public |

### Start Scan Request

```json
{
  "repository_url": "https://github.com/owner/repo"
}
```

### Scan Status Response

```json
{
  "status": "scanning",
  "progress": 45,
  "files_scanned": 234,
  "total_files": 520,
  "findings_count": 12
}
```

### Finding Response

```json
{
  "id": 1,
  "finding_type": "library",
  "category": "Cloud AI Provider",
  "name": "openai",
  "provider": "OpenAI",
  "confidence": "high",
  "risk_level": "high",
  "description": "OpenAI Python SDK for GPT models",
  "file_count": 3,
  "file_paths": [
    {"path": "src/ai/chat.py", "line_number": 5, "matched_text": "import openai"}
  ],
  "governance_status": null
}
```

## LLM Vulnerability Detection

### Overview

A 2-phase pipeline that detects all 10 OWASP Top 10 for LLM Applications vulnerability types through static code analysis.

### Phase 1: Regex Pre-filter (`vulnerabilityPreFilter.ts`)

Fast pattern scanning identifies vulnerability candidates without LLM cost:

1. Scans all code files against regex indicator patterns per vulnerability type
2. Each type has 4–7 regex patterns targeting known risky code constructs
3. Returns `VulnerabilityCandidate` objects with file path, line, matched text, and surrounding context (5 lines before/after)
4. Applies deduplication (file+line key) and caps at 50 candidate files, ~100K token context

### Phase 2: LLM Deep Analysis (`vulnerabilityAnalyzer.ts`)

Candidates from phase 1 are sent to an LLM with type-specific rubric prompts:

1. Groups candidates by vulnerability type with code snippets
2. Makes up to 10 LLM calls (one per vulnerability type with candidates)
3. LLM evaluates each candidate against a detailed rubric and returns severity, confidence, and mitigation
4. Converts confirmed findings to `ICreateFindingInput[]` for batch insert
5. Caps findings at 20 per vulnerability type

### OWASP LLM Top 10 Coverage

| ID | Type Key | Name | Detection Method |
|----|----------|------|-----------------|
| LLM01 | `prompt_injection` | Prompt injection | Untrusted input concatenated into prompts |
| LLM02 | `jailbreak_risk` | Insecure output handling | LLM output → code exec, SQL, HTML, shell |
| LLM03 | `training_data_poisoning` | Training data poisoning | Insecure deserialization, untrusted model sources |
| LLM04 | `model_dos` | Model denial of service | No token limits, no timeouts, no rate limits |
| LLM05 | `supply_chain` | Supply chain vulnerabilities | Unpinned versions, untrusted model URLs |
| LLM06 | `pii_exposure` | Sensitive information disclosure | Direct PII fields, session leaks |
| LLM07 | `insecure_plugin` | Insecure plugin design | Raw input without validation, no schemas |
| LLM08 | `excessive_agency` | Excessive agency | Overly broad tool access, no human-in-loop |
| LLM09 | `overreliance` | Overreliance | No human review, no confidence thresholds |
| LLM10 | `model_theft` | Model theft | Model files in public dirs, unauthenticated endpoints |

### Vulnerability Settings

Per-organization configuration in `ai_detection_vulnerability_config`:
- Toggle vulnerability scanning on/off. The checks send code snippets to the LLM provider, so they need explicit consent: NULL means "not chosen", which is off. The effective value (`resolveVulnerabilityScanEnabled` in `utils/aiDetectionRiskScoring.utils.ts`) is on only when the stored value is `true` and the risk scoring config has `llm_enabled` and an `llm_key_id`. The API returns the effective value plus `vulnerability_scan_explicit`. `PATCH` only stores the toggle while LLM analysis is on, so saving other settings never turns "not chosen" into a choice.
- Consent is tied to the provider: a `PATCH` that changes `llm_key_id` (including clearing it, which the Settings page does when LLM analysis is turned off) or turns `llm_enabled` from false to true resets `vulnerability_scan_enabled` to NULL in the same transaction (`shouldResetVulnerabilityConsent` in `upsertRiskScoringConfigQuery`), unless the same request sets `vulnerability_scan_enabled` explicitly. This holds for every API client; no MCP tool writes this config. The Settings page asks again (consent dialog) on such a save when the toggle would be on. Editing the LLM key itself (`PATCH /api/llm-keys/:id`) to another provider or endpoint URL also resets a `true` consent to NULL for the organization using that key, in the key update's transaction (`resetVulnerabilityConsentOnProviderChangeQuery`); model-only or API-key-only edits keep it.
- Each scan records `vulnerability_check_status` (`runVulnerabilityChecks` in `services/aiDetection/vulnerabilityAnalyzer.ts` for full scans): `ran` (every file pre-filtered and every LLM call finished; findings may be zero), `off` (not chosen, off, no key, or every type disabled), `failed` (key couldn't be resolved, or any LLM call threw; findings from types that finished are kept), `incremental` (incremental scan with checks on: changed files weren't checked, vulnerability findings for unchanged files carry over from the last full scan). An incremental scan records `off` when the org's checks are off. The UI shows a neutral "not checked" state instead of a clean result, and marks the governance score partial, for anything but `ran`
- Enable/disable individual vulnerability types via `vulnerability_types_enabled` JSONB field
- Managed through the settings page and `PATCH /ai-detection/risk-scoring/config`

### Cross-referencing

After scan completes, `crossReferenceFindings()` links vulnerability findings to non-vulnerability findings that share file paths:
- Queries all findings for the scan
- For each vulnerability finding, checks if any library/agent/security findings reference the same files
- Updates `vulnerability_details` JSONB with `related_finding_ids` and `related_finding_types`
- Displayed as a teal "Cross-ref" badge in the vulnerability findings UI

## AI Governance Risk Score (AGRS)

### Overview

Calculates a 0–100 score across 5 governance dimensions (higher = safer), with an A–F letter grade. The UI calls it the **governance score**; API and DB names keep `risk_score`. Optionally enhanced by LLM for contextual analysis.

**When it runs:** `scoreCompletedScan()` in `aiDetection.service.ts` stores the rule-based score as the last step of every completed scan (manual, scheduled, webhook; full and incremental), after the findings transaction commits and the stored review decisions are applied (`applyDecisionsThenScore`), and before the in-memory progress reports `completed` and before the GitHub status report. A scoring failure is logged and never fails the scan (the score stays NULL; "Recalculate score" fills it in). `POST /scans/:id/risk-score/recalculate` uses the same path.

**LLM enhancement is background work:** `calculateAndStoreRiskScore()` stores the rule-based score with `risk_score_details.llm_status = "pending"` and an `llm_run_id`, returns it, then runs the LLM call (2-minute timeout). The result replaces the stored score only while `llm_run_id` still matches (a newer recalculation wins), with `llm_status` `done` or `failed`. `getScan` reports a `pending` older than 10 minutes as `failed` (covers a restart). The scan details page and the scan page's completion card poll every 5 s while `pending` and show the final score when it finishes. While the stored analysis is `pending` (and not stale), `POST /scans/:id/risk-score/recalculate` returns 409 without recalculating: a new run would start a second paid LLM call and orphan the running one. The Recalculate button is disabled meanwhile. `llm_status` is `off` when LLM analysis isn't configured or there are no findings; older scores have no `llm_status`.

### Dimensions

| Dimension | Default Weight | What it measures |
|-----------|---------------|-----------------|
| Data sovereignty | 25% | Data leaving the organization via cloud AI providers (API calls, RAG components, libraries, prompt injection, PII exposure, model theft) |
| Transparency | 20% | Ability to explain and audit AI behavior (model references, libraries, agents, overreliance) |
| Security | 20% | Credential exposure and vulnerabilities (secrets, API calls, OWASP LLM findings) |
| Autonomy | 15% | Autonomous decision-making without human oversight (agents, excessive agency, insecure plugins) |
| Supply chain | 20% | Third-party AI dependency and provider concentration (dependencies, libraries, API calls) |

Defaults come from `DIMENSION_DEFINITIONS` in `Servers/config/riskScoringConfig.ts`. Weights are configurable per organization via `PATCH /ai-detection/risk-scoring/config`.

### Scoring Algorithm

1. Each dimension starts at 100
2. For each finding, calculate: `penalty = base_penalty × confidence_multiplier × risk_level_multiplier`
3. **Inventory items** (library, dependency, api_call, model_ref, rag_component, agent) only penalize dimensions when `risk_level` is medium or high — low-risk inventory items are informational only
4. **Vulnerability findings** always penalize regardless of risk level
5. Apply diminishing returns: findings sorted by penalty descending, each subsequent finding damped by `1/(1 + 0.25 × index)`
6. Cap maximum penalty at 85 per dimension
7. Overall score = weighted average of dimension scores

### Base Penalties

| Finding Type | Base Penalty | Category |
|-------------|-------------|----------|
| secret | 20 | Risk indicator |
| prompt_injection | 18 | Risk indicator |
| pii_exposure | 16 | Risk indicator |
| training_data_poisoning | 16 | Risk indicator |
| excessive_agency | 14 | Risk indicator |
| supply_chain (vuln) | 14 | Risk indicator |
| model_theft | 14 | Risk indicator |
| jailbreak_risk | 12 | Risk indicator |
| insecure_plugin | 12 | Risk indicator |
| model_dos | 10 | Risk indicator |
| overreliance | 10 | Risk indicator |
| agent | 5 | Inventory |
| api_call | 3 | Inventory |
| rag_component | 2 | Inventory |
| model_ref | 1 | Inventory |
| library | 0.5 | Inventory |
| dependency | 0.2 | Inventory |

### Multipliers

| Confidence | Multiplier | Risk Level | Multiplier |
|-----------|-----------|-----------|-----------|
| high | 1.0 | high | 1.0 |
| medium | 0.6 | medium | 0.6 |
| low | 0.3 | low | 0.3 |

### Grade Thresholds

| Grade | Score Range | Label |
|-------|------------|-------|
| A | >= 90 | Excellent |
| B | >= 80 | Good |
| C | >= 70 | Acceptable |
| D | >= 60 | Needs improvement |
| F | < 60 | Critical |

### LLM Enhancement (Optional)

When enabled with an LLM key:
- Sends findings summary and dimension scores to LLM
- LLM returns adjustments (capped at ±10 per dimension), narrative, recommendations, and suggested risks
- Suggested risks include category, lifecycle phase, likelihood, severity, and mitigation plan

## Scheduled Scans

### Repository Management

The repositories page allows registering repos for recurring scans:
- Add repository URL with optional GitHub token
- Configure schedule: frequency (once, hourly, daily, weekly, monthly), day of week/month, hour, minute
- View scan history per repository
- Trigger manual scans

### Scheduled Scan Processor (`scheduledScanProcessor.ts`)

- BullMQ worker runs every 5 minutes via `ai_detection_scheduled_scan_check` job
- Queries repositories where `next_scan_at <= NOW()` and no active scan is running
- Uses Redis distributed lock per tenant to prevent concurrent workers on same repos
- Calculates `next_scan_at` before triggering scan to prevent reprocessing
- Handles stale scan recovery (marks scans stuck >30 minutes as failed)

## Notifications

`services/aiDetection/scanNotifications.ts` announces the end of every scan. `executeScan` and `executeIncrementalScan` call it once, fire-and-forget (`void`, never awaited):

- `notifyAiDetectionScanFinished(scanId, organizationId)` as the last step after the completed status is committed and `scoreCompletedScan` has stored the governance score (full and incremental paths). Nothing after it can fail the scan, so a scan is never announced as completed and then rewritten as failed.
- `notifyAiDetectionScanFailed(scanId, organizationId)` in the failure handler, and from the scheduled scan check (`scheduledScanProcessor.ts`) for every scan id `markStaleScansFailed` returns (scans stuck after a crash or restart). A cancelled scan is not announced.

The notifier never throws, and each channel (in-app write, email, automation enqueue) is isolated, so a notification failure cannot fail a scan or block the other channels.

| Event | In-app | Email | Recipients |
|-------|--------|-------|------------|
| Scan completed | "Scan of owner/repo finished: 7 findings, grade B" (`ai_detection_scan_completed`) | No | Triggering user |
| Scan needs attention (see below) | `ai_detection_scan_attention` | Yes (`ai-detection-scan-alert.mjml`) | Triggering user + org Admins |
| Scan failed, manual | "Scan of owner/repo failed: <reason>" (`ai_detection_scan_failed`) | No (the user sees it on screen) | Triggering user |
| Scan failed, scheduled or webhook | Same | Yes | Triggering user + org Admins |

- **Triggering user** is `ai_detection_scans.triggered_by`. Scheduled and webhook scans run as the repository's `created_by`, so that user is the triggering user for them.
- **Recipients** come from `organization_members` (the triggering user plus `role_id = 1`), de-duplicated, and only while they are still members of the organization. This is the same "owner plus every Admin" rule the deadline escalation sweep uses.
- **Needs attention** compares the scan with the previous completed scan of the same repository (any scan mode; a pull request scan only counts for a later scan of the same pull request). It fires when there are new exposed secrets, new high-risk findings (`risk_level = 'high'`, matched on finding type + name + provider), or a lower governance grade. On a repository's first scan every high-risk finding counts as new. One notice per recipient per scan lists every reason.
  - This scan's side counts only findings that still count: not suppressed by a rule, not suppressed or accepted by a reviewer, not marked `fixed`. The previous scan's side (`getPreviousScanFindingsQuery`) keeps suppressed and accepted findings, because those decisions are stored per finding row and are not copied to the next scan; a finding accepted on the previous scan is therefore not "new" on this one. Revisit once reviewer decisions carry over to new scans.
  - A scan stores one row per name and provider, with every file it was found in, and a vulnerability finding's name only carries the file's basename (`Prompt injection: index.ts`). A secret or vulnerability the previous scan had counts again when it appears in a file the previous scan did not list; the notice names it with the new paths (`AWS key (deploy/prod.env)`).
  - Vulnerability findings (`VULNERABILITY_FINDING_TYPES`) are compared only when both scans have `vulnerability_check_status = 'ran'`. An incremental, failed or off run does not check every file, so its missing vulnerabilities would otherwise look new on the next full run.
- **Score.** The notices use the rule-based governance score that `scoreCompletedScan` stores before the notifier runs. Optional LLM analysis can adjust the score later; the notices are not re-sent. If scoring failed, the notices leave the grade out and the grade-drop check is skipped. The rule-based write also stores `risk_score_details.rule_grade`, and the LLM write keeps it, so the grade-drop check compares this scan's rule-based grade with the previous scan's `rule_grade` even when that scan was LLM-adjusted. Scores stored before `rule_grade` existed fall back to comparing the stored grades only when neither or both are LLM-adjusted (`llm_enhanced`). `previous_grade` in the notices and Automations is the grade that was compared.
- **Findings count** in the notices and `{{scan.findings_count}}` is `ai_detection_scans.findings_count`, the number the scan page shows. The high-risk and secret counts use the counted findings (same filter as the score).
- **Announced once.** Before sending, the notifier claims the scan with `UPDATE ai_detection_scans SET notified_at = NOW() WHERE id = :id AND organization_id = :orgId AND status = :status AND notified_at IS NULL RETURNING id` (`claimScanNotificationQuery`). Only the call that wins sends anything, so a retry or a concurrent call cannot repeat notices or Automations. The claim comes first: if the notifier then fails, the scan stays unannounced rather than announced twice.
- **Failure reason** is the first line of `error_message`, capped at 200 characters, with any credentials in a URL removed.
- **Language.** In-app titles, messages and email subjects are passed as keys (`titleKey`, `messageKey`, `subjectKey`) and translated by `sendInAppNotification` into each recipient's language (`Servers/locales`), read once per recipient. Email bodies are English, like the other notification emails.
- **Stale scans.** A scan stuck in `pending`/`cloning`/`scanning` for 30 minutes (crash or restart) is marked failed by `markStaleScansFailed` and announced as a failed scan, best-effort: an announcement error is logged and never fails the scheduled check. That notice does not take the `notified_at` claim (`claim: false`): the sweep's `UPDATE ... RETURNING` returns each scan once, and a scan that was only slow and later completes still claims and announces its completion.

### Automations triggers

Three triggers, seeded by `20261112143741-ai-detection-notifications-and-triggers.js` and linked to `send_email`:

| Key | Fires |
|-----|-------|
| `ai_detection_scan_completed` | Every completed scan |
| `ai_detection_high_risk_finding` | A completed scan with new high-risk findings (exposed secrets included) |
| `ai_detection_scan_failed` | Every failed scan (manual, scheduled or webhook) |

Every active automation of the trigger runs (not only the first). Template variables (`utils/automation/aiDetection.automation.utils.ts`): `{{scan.repository}}`, `{{scan.url}}`, `{{scan.id}}`, `{{scan.status}}`, `{{scan.trigger}}`, `{{scan.findings_count}}`, `{{scan.high_risk_count}}`, `{{scan.secret_count}}`, `{{scan.grade}}`, `{{scan.score}}`, `{{scan.previous_grade}}`, `{{scan.new_high_risk_count}}`, `{{scan.new_high_risk_findings}}` (first 10 names), `{{scan.new_secret_count}}`, `{{scan.error}}`, `{{date_and_time}}` (UTC, for example "Nov 13, 2026, 14:00 UTC"; the email's sent time uses the same format). A grade or score that could not be calculated reads "Not calculated".

## CI/CD Webhooks

- **Setup:** creating a repository with `ci_enabled: true`, or turning CI/CD on for a repository without a secret, generates `webhook_secret` server-side (`generateWebhookSecret`). The add/edit modal then shows a "Connect GitHub" step with the URL, the secret and the GitHub steps.
- **Secret exposure:** `webhook_secret` is never part of a read response. `toRepositoryResponse` (`utils/aiDetectionRepository.utils.ts`) strips it from list, get and update responses and adds `has_webhook_secret`. The secret is returned only once, to the editor whose request generated it: the create response, the update response that turned CI/CD on and generated it, and `POST /:id/webhook-secret`. Anyone with read access (Auditors included) would otherwise be able to sign forged deliveries. The edit modal shows "A webhook secret is set" with a "Regenerate secret" button; a regenerated secret is shown once. This was fixed in place on the legacy routes as a security bug fix; the change is additive for clients except that `webhook_secret` no longer appears on reads.
- **Null CI/CD fields:** on `POST`/`PATCH /ai-detection/repositories`, a `ci_*` field sent as `null` means its default (`ci_enabled` false, `ci_min_score` 70, `ci_max_critical` 0, `ci_post_comments` and `ci_status_checks` true), as older clients send it (`applyCiDefaults`). Absent fields are left unchanged on update.
- **Webhook URL:** `getPublicBaseUrl` (`utils/publicUrl.utils.ts`) picks the API's public address: `API_PUBLIC_URL` when set, then the app's absolute `VITE_APP_API_BASE_URL` (sent as `api_base_url`) when it is on a public host, then `FRONTEND_URL` (deployments proxy `/api/` from the app's public host), then the app's private address as a last resort. There is no localhost default. `buildGitHubWebhookUrl` in `services/webhook.service.ts` appends `/api/webhooks/github` (a base already ending in `/api` is accepted). `is_public` (`isPublicHostname`) is false for a missing address, loopback (`127/8`, `::1`), `0.0.0.0`, private (`10/8`, `172.16/12`, `192.168/16`, `fc00::/7`), link-local (`169.254/16`, `fe80::/10`), carrier-grade NAT (`100.64/10`), single-label hosts and `.local`/`.localhost`/`.internal`/`.lan`/`.home.arpa` names (`host.docker.internal`); the modal then warns that GitHub must be able to reach the address. Set `API_PUBLIC_URL` when the API is served on a different host from the app. The modal fetches the config only once CI/CD is on, cached for an hour (`useWebhookConfig`).
- **Matching a delivery:** `getRepositoriesForWebhookQuery` returns every enabled, CI-enabled repository with the payload's owner/name, compared case-insensitively (GitHub names are case-insensitive), across organizations (the endpoint has no tenant context; capped at 50 rows). The signature is checked against each candidate's secret with a constant-time compare, and the delivery is processed for every repository whose secret verifies. Secrets are random per repository, so in practice that is the one organization that set up the webhook; if two ever verify, each is handled and recorded on its own row.
- **Events:** `push` to the default branch starts a full scan; `pull_request` with action `opened`, `synchronize` or `reopened` starts an incremental scan; `ping` is acknowledged. Everything else is ignored.
- **Delivery tracking:** `webhook.ctrl.ts` writes `last_webhook_at` / `last_webhook_status` for each verified repository (`recordWebhookDeliveryQuery`, scoped by id and organization) only after the HMAC signature verifies: `ok`, or `error` when processing fails. Unsigned, bad-signature and no-secret requests are logged and never written, so an unauthenticated caller cannot overwrite the status. The route is rate-limited (`webhookLimiter`, 100/min). Recording never fails the response to GitHub.
- **Results:** `githubStatusReporter.ts` posts a commit status ("VerifyWise AI Detection") and, for pull requests, a comment, using the organization's GitHub token, after a webhook-triggered scan completes.

## Detection Patterns

### Supported Technologies (100+)

**Cloud AI Providers (High Risk):**
- OpenAI, Anthropic, Google AI, Microsoft Azure AI
- AWS Bedrock, Cohere, Mistral AI, Replicate
- HuggingFace Inference, Together AI, Groq, Perplexity

**ML Frameworks (Medium/Low Risk):**
- PyTorch, TensorFlow, Keras, JAX
- scikit-learn, MXNet, ONNX
- LangChain, LlamaIndex, Haystack, CrewAI

**File Extensions Scanned:**
```
Python: .py
JavaScript: .js, .mjs, .cjs
TypeScript: .ts, .tsx, .jsx
Java, Go, Ruby, Rust, C/C++, C#
Scala, Kotlin, Swift, R, Julia
```

**Dependency Files:**
```
requirements.txt, setup.py, pyproject.toml
package.json, Cargo.toml, go.mod
pom.xml, build.gradle, Gemfile
```

**Directories Skipped:**
```
node_modules, .git, venv, .venv
__pycache__, dist, build, target
```

### Risk Classification

**High Risk (data transmission):**
- All `secret` findings
- All `api_call` findings
- All `agent` findings
- Cloud provider libraries
- Cloud vector databases (Pinecone, Weaviate)

**Medium Risk (configurable):**
- Framework libraries (LangChain, LlamaIndex)
- RAG components

**Low Risk (local processing):**
- Local ML frameworks (PyTorch, TensorFlow)
- Ollama, NVIDIA local inference
- Data processing libraries

## Scanning Process

### Flow

```
1. URL Parsing & Validation
   ├── GitHub URL formats: https, SSH, shorthand
   └── Repository existence check

2. Size Validation
   └── Max repository size: 2.5 GB

3. Git Clone
   ├── Shallow clone: --depth 1
   └── Temp directory: /tmp/verifywise-scan-{timestamp}-{random}

4. File Enumeration
   ├── Walk directory tree
   ├── Skip excluded directories
   └── Filter by supported extensions

5. Pattern Matching
   ├── Code file analysis (100+ patterns)
   ├── Dependency file parsing
   └── Model file security scan

6. LLM Vulnerability Detection (if enabled)
   ├── Phase 1: Regex pre-filter on all code files
   ├── Phase 2: LLM deep analysis of candidates
   └── Store confirmed findings with vulnerability details

7. Finding Aggregation
   ├── Deduplicate by name + provider (case-insensitive) + finding type
   ├── Merge case variants of one library (see Findings Table)
   └── Aggregate file paths per finding

8. Cross-referencing
   └── Link vulnerability findings to overlapping non-vulnerability findings

9. Database Insert
   └── Batch insert findings, then mark the scan completed

10. Governance Score Calculation (after the findings commit, before completion is reported)
    ├── Calculate dimension scores from all findings and store score, grade, details
    └── Optional LLM enhancement continues in the background (llm_status: pending → done | failed)

11. Report and announce
    ├── Report webhook-triggered scans to GitHub from the stored row, which has the score (see CI status checks)
    └── Announce the scan (see Notifications)

12. Cleanup
    └── Remove temp clone directory
```

### Progress Tracking

- In-memory Map for real-time updates
- Database updates every 50 files
- Progress calculation: 5% cloning + 95% scanning
- Stale progress cleanup: every 60 seconds

## Frontend Components

### Page Structure

```
AIDetection/
├── index.tsx              # Main container with routing
├── ScanPage.tsx           # Scan initiation
├── HistoryPage.tsx        # Scan history list with risk scores
├── ScanDetailsPage.tsx    # Finding details (multi-tab)
├── SettingsPage.tsx       # GitHub tokens, risk scoring, vulnerability settings
├── RepositoriesPage.tsx   # Repository registry and scheduling
├── AddRepositoryModal.tsx # Repository registration modal
├── AIDetectionSidebar.tsx # Left sidebar navigation
└── components/
    └── RiskScoreCard.tsx  # Risk score visualization with 5 dimensions
```

### Scan Details Tabs

| Tab | Content |
|-----|---------|
| Libraries | AI/ML library findings with license info |
| Vulnerabilities | OWASP LLM Top 10 findings with StatCard summaries |
| Security | Security threats with CWE/OWASP references |
| API Calls | REST API invocations |
| Secrets | Exposed credentials |
| Models | Model references |
| RAG | Vector DBs, embeddings |
| Agents | AI agent frameworks |
| Compliance | EU AI Act requirement mapping with checklist |

### Settings Page Sections

| Section | Content |
|---------|---------|
| GitHub tokens | Add, test, delete encrypted tokens |
| Risk scoring | Dimension weight sliders (0–100) |
| LLM enhancement | Toggle + LLM key selection for enhanced scoring |
| Vulnerability types | Per-type toggles for all 10 OWASP LLM types |

### Status Polling

```typescript
// Poll every 2-3 seconds during active scan
useEffect(() => {
  const interval = setInterval(async () => {
    const status = await getScanStatus(scanId);
    setProgress(status);
    if (status.status === 'completed' || status.status === 'failed') {
      clearInterval(interval);
    }
  }, 2500);
  return () => clearInterval(interval);
}, [scanId]);
```

## GitHub Integration

### CI status checks (`githubStatusReporter.ts`)

Webhook-triggered scans report back to GitHub when the repository has
`ci_status_checks` (commit status, context "VerifyWise AI Detection") and/or
`ci_post_comments` (PR comment). `executeScan` and `executeIncrementalScan` in
`aiDetection.service.ts` await `scoreCompletedScan` first and only then call
`reportStoredScanToGitHub`, which re-reads the scan row, so the check always reads
the stored rule-based score. Failed and cancelled scans are reported too
(`error`), so a required check never stays pending.

`evaluateThresholds(scan, repo, criticalCount)`:

| Result | When | Example description |
|--------|------|---------------------|
| `failure` | `round(risk_score) < ci_min_score` (score is 0–100, higher is safer; equal passes) | `Governance score 62 is below the minimum of 70` |
| `failure` | critical findings `> ci_max_critical` | `3 critical findings exceed the limit of 0` |
| `success` | both thresholds pass | `Governance score 85 (minimum 70), 0 critical findings (limit 0)` |
| `error` | scan not completed, no governance score (scoring failed), or the critical count could not be read | `Governance score is not available, so thresholds could not be evaluated` |

A critical finding (`countCriticalFindingsQuery`) is one with `severity = 'critical'`
or `finding_type = 'secret'` (hardcoded credentials carry no severity but always
block). Model security findings write `severity` in
`createModelSecurityFindingsBatchQuery`; LLM vulnerability findings write it in
`createFindingsBatchQuery` (the analyzer sets `severity` on the input). Before
`20261112143747` vulnerability severity was stored only in
`ai_detection_vulnerability_details.vulnerability_details`, so the migration backfills
empty severities from that JSON; incremental scans carry severity forward with the
baseline finding. Findings that are suppressed or have governance status `suppressed`
or `accepted_risk` are not counted, as the governance score also leaves them out.
Findings marked `fixed` by an incremental scan are not counted either, although the
score still includes them. The total `findings_count` is not used for the gate.

The score comparison uses the whole-number score shown in the status, so a stored
69.6 is shown as 70 and passes a minimum of 70. A webhook scan that fails or is
cancelled is reported as `error`, so a required check does not stay pending.

### Token Management

- Encrypted storage with AES-256-GCM (via `encryption.utils.ts`; legacy CBC values still decrypt)
- Token formats supported:
  - Classic: `ghp_...` (40+ chars)
  - Fine-grained: `github_pat_...` (30+ chars)
  - OAuth legacy: 40 hex characters
- Last used timestamp tracking
- Admin-only configuration

### Private Repository Access

```typescript
// Token validation
const response = await fetch('https://api.github.com/user', {
  headers: { Authorization: `Bearer ${token}` }
});

// Rate limit headers
X-RateLimit-Limit: 5000
X-RateLimit-Remaining: 4999
X-RateLimit-Reset: 1642089600
```

## Model Security Scanning

### File Types

```
.pt, .pth       # PyTorch
.onnx           # ONNX
.h5, .hdf5      # HDF5/Keras
.safetensors    # Safe Tensors
Serialized Python objects
```

### Threat Detection

| Threat Type | CWE | OWASP ML |
|-------------|-----|----------|
| Unsafe deserialization | CWE-502 | ML-A04 |
| Code injection | CWE-94 | ML-A06 |
| Arbitrary code execution | CWE-913 | ML-A04 |

## Compliance Mapping

### EU AI Act Requirements

The system maps findings to EU AI Act articles:

| Requirement | Article | Detection |
|-------------|---------|-----------|
| Risk Management | Art. 9 | High-risk libraries |
| Data Governance | Art. 10 | Data processing libs |
| Transparency | Art. 13 | API call findings |
| Human Oversight | Art. 14 | Agent findings |
| Cybersecurity | Art. 15 | Security findings |

## Rate Limiting

| Operation | Limit |
|-----------|-------|
| Start scan | 30 per 15 minutes |
| Status polling | Unlimited |
| Finding queries | 100 per minute |

## Key Files

### Backend

| File | Purpose |
|------|---------|
| `services/aiDetection.service.ts` | Core scanning logic |
| `services/aiDetection/riskScoring.ts` | AGRS risk score engine |
| `services/aiDetection/vulnerabilityPreFilter.ts` | Regex pre-filter for vulnerability candidates |
| `services/aiDetection/vulnerabilityAnalyzer.ts` | LLM deep analysis of vulnerability candidates |
| `services/aiDetection/scheduledScanProcessor.ts` | BullMQ worker for recurring scans |
| `services/aiDetection/scanNotifications.ts` | In-app, email and Automations notices when a scan ends |
| `utils/aiDetectionNotification.utils.ts` | Queries for the scan notifier (previous scan, recipients, dedup) |
| `utils/automation/aiDetection.automation.utils.ts` | Template variables for the AI Detection triggers |
| `config/llmVulnerabilityPatterns.ts` | OWASP LLM Top 10 regex patterns and LLM rubrics |
| `config/riskScoringConfig.ts` | Risk scoring dimensions, penalties, grades |
| `config/aiDetectionPatterns.ts` | 100+ AI/ML detection patterns |
| `routes/aiDetection.route.ts` | Scan, finding, and risk scoring routes |
| `routes/aiDetectionRepository.route.ts` | Repository management routes |
| `utils/aiDetection.utils.ts` | Scan and finding database queries |
| `utils/aiDetectionRiskScoring.utils.ts` | Risk scoring database queries |
| `utils/aiDetectionDecisions.utils.ts` | Governance decisions across scans, suggested risk actions |
| `services/aiDetectionSuggestedRisks.service.ts` | Suggested risk add/ignore/restore rules |
| `domain.layer/interfaces/i.aiDetection.ts` | Type definitions |

### Frontend

| File | Purpose |
|------|---------|
| `pages/AIDetection/index.tsx` | Main container with routing |
| `pages/AIDetection/ScanPage.tsx` | Scan initiation |
| `pages/AIDetection/ScanDetailsPage.tsx` | Finding details (9 tabs) |
| `pages/AIDetection/HistoryPage.tsx` | Scan history with risk scores |
| `pages/AIDetection/SettingsPage.tsx` | Tokens, risk scoring, vulnerability settings |
| `pages/AIDetection/RepositoriesPage.tsx` | Repository registry and scheduling |
| `pages/AIDetection/AddRepositoryModal.tsx` | Repository registration modal |
| `pages/AIDetection/components/RiskScoreCard.tsx` | Risk score visualization |
| `repository/aiDetectionScan.repository.ts` | API client |

## Related Documentation

- [Integrations](../infrastructure/integrations.md) - GitHub token setup
- [Model Inventory](./models.md) - Model management
- [Risk Management](./risk-management.md) - Risk tracking
