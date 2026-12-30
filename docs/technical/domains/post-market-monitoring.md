# Post-Market Monitoring Domain

> **Last Updated:** 2026-12-25

## Overview

Post-Market Monitoring (PMM) is a systematic compliance feature that enables organizations to conduct periodic reviews of AI use cases to ensure continued compliance with EU AI Act requirements (Articles 9, 72). PMM automates recurring questionnaires, tracks responses, generates audit-ready PDF reports, and implements escalation workflows.

## Key Features

- Configurable monitoring frequency per use case
- Periodic questionnaires for stakeholder assessment
- Risk, model, and vendor context tracking
- Automated reminder and escalation notifications
- PDF report generation for audit trails
- Flag concerns for immediate attention

## Database Schema

### PMM Configuration

```
post_market_monitoring_configs
├── id (PK)
├── project_id (FK, UNIQUE)
├── is_active (BOOLEAN, column default FALSE; a create sets TRUE unless the body says otherwise)
├── frequency_value (INTEGER, default: 30)
├── frequency_unit (days/weeks/months)
├── start_date (DATE, optional)
├── reminder_days (INTEGER, default: 3)
├── escalation_days (INTEGER, default: 7)
├── escalation_contact_id (FK → users)
├── notification_hour (INTEGER, default: 9)
├── created_by (FK → users)
├── created_at
└── updated_at
```

### PMM Questions

```
post_market_monitoring_questions
├── id (PK)
├── config_id (FK, nullable for global templates)
├── question_text
├── question_type (yes_no/multi_select/multi_line_text)
├── options (JSONB, for multi_select)
├── suggestion_text (shown when "No")
├── is_required (BOOLEAN)
├── is_system_default (BOOLEAN; TRUE only for the seeded defaults, which cannot be deleted)
├── allows_flag_for_concern (BOOLEAN)
├── display_order (INTEGER)
├── eu_ai_act_article (e.g., "Article 9")
└── created_at
```

### PMM Cycles

```
post_market_monitoring_cycles
├── id (PK)
├── config_id (FK)
├── cycle_number (INTEGER)
├── status (pending/in_progress/completed/escalated)
├── started_at
├── due_at
├── initial_notification_sent_at
├── reminder_sent_at
├── escalation_sent_at
├── completed_at
├── completed_by (FK → users)
├── assigned_stakeholder_id (FK → users)
└── created_at
```

### PMM Responses

```
post_market_monitoring_responses
├── id (PK)
├── cycle_id (FK)
├── question_id (FK)
├── response_value (JSONB)
├── is_flagged (BOOLEAN)
├── flag_reason (TEXT, nullable; why it was flagged, cleared on unflag)
├── created_at
├── updated_at
└── UNIQUE(cycle_id, question_id)
```

### PMM Reports

```
post_market_monitoring_reports
├── id (PK)
├── cycle_id (FK, UNIQUE)
├── file_id (FK → files)
├── context_snapshot (JSONB)
├── generated_at
└── generated_by (FK → users)
```

## Configuration

### Frequency Settings

| Setting | Description | Default |
|---------|-------------|---------|
| frequency_value | Number of units | 30 |
| frequency_unit | days/weeks/months | days |
| start_date | When to start cycles | Now |

Due date of a scheduled cycle: the first cycle is due one period after `start_date`. Later cycles, and a first cycle with no `start_date` or whose first period is already over, are due one period after they open, so a new cycle is never born overdue.

Create and update reject out-of-range values with 400 (`services/postMarketMonitoring/pmmConfigValidation.ts`): `frequency_value` a whole number ≥ 1, `frequency_unit` days/weeks/months, `reminder_days` and `escalation_days` whole numbers ≥ 0, `notification_hour` a whole number 0-23, `is_active` a boolean. Fields left out of a create take the defaults below (`??`, so 0 is kept: a 0 hour means midnight, not 9).

### Notification Settings

| Setting | Description | Default |
|---------|-------------|---------|
| reminder_days | Days before due to remind | 3 |
| escalation_days | Days after due to escalate | 7 |
| notification_hour | Hour to send (0-23) | 9 |
| escalation_contact_id | User for escalations | Admin |

## Default Questions

Creating a configuration goes through one path, `createPMMConfigWithDefaults` (`services/postMarketMonitoring/pmmConfigCreate.ts`), used by `POST /pmm/config` (the Monitoring tab's toggle) and the advisor's `agent_create_pmm_config`. It validates, refuses a second config for the use case, and writes the config and its defaults in one transaction, so an active config never exists without questions. It seeds 7 default questions with `is_system_default = true`: they can be edited but not deleted. The flag is set only by the seeding path (`addPMMQuestionQuery(..., isSystemDefault = true)`), never from a request body. Migration `20261128204220-pmm-mark-seeded-default-questions` marked the defaults of configurations created before this (matched on exact text).

PMM is seeded with 7 default questions:

1. **Risk Review** (yes_no, required)
   - "Have you reviewed all identified risks and their mitigations for this use case?"
   - Article: 9

2. **Model Review** (yes_no, required)
   - "Have you reviewed the connected AI models and their associated risks?"
   - Article: 9

3. **Vendor Review** (yes_no, required)
   - "Have you reviewed the connected vendors and their associated risks?"
   - Article: 72

4. **Incident Reporting** (yes_no, required)
   - "Have there been any incidents, malfunctions, or unexpected behaviors to report?"
   - Article: 72

5. **System Changes** (yes_no, required)
   - "Have any changes been made to the AI system or its operating environment since the last review?"
   - Article: 9

6. **Documentation** (yes_no, required)
   - "Are all required technical documentation and logs up to date?"
   - Article: 9

7. **Additional Concerns** (multi_line_text, optional)
   - "Any additional concerns or observations to report?"

## Cycle Lifecycle

```
[Cycle Created]
    ↓
[Pending] → Initial notification sent
    ↓
[In Progress] → Stakeholder completes questionnaire
    ↓
[Completed] → Report generated, completion email sent

Alternative path:
[Pending/In Progress]
    ↓ (overdue)
[Escalated] → Escalation notification to admin
```

### Status Transitions

| From | To | Trigger |
|------|-----|---------|
| (new) | Pending | Cycle created |
| Pending | In Progress | First answers saved (`POST /cycles/:id/responses`, `POST /cycles/:id/flag`, advisor `agent_submit_pmm_responses`) via `markCycleInProgressQuery`, which only moves a `pending` cycle |
| In Progress | Completed | All required answered + submit |
| Pending/In Progress | Escalated | Overdue + escalation_days |

## Notification Workflow

### Email Templates

| Template | Trigger | Recipient | Color |
|----------|---------|-----------|-------|
| pmm-initial-notification | Once per cycle: first hourly run while the cycle is `pending` and `initial_notification_sent_at` is NULL | Stakeholder | Green |
| pmm-reminder | Days until due ≤ reminder_days | Stakeholder | Orange |
| pmm-escalation | Days overdue ≥ escalation_days | Escalation contact | Red |
| pmm-flagged-concern | A newly flagged response is saved (save, flag or submit) | Escalation contact | Red |
| pmm-completed | Cycle submitted | Assigned stakeholder | Green |

The scheduler queues the first three. The controller queues the last two through `services/postMarketMonitoring/pmmNotifications.ts`, after the write (after the commit, for submit). All five are the `send_pmm_notification` job on the automation queue, rendered from the MJML templates and sent by `sendPmmNotificationEmail` (`services/postMarketMonitoring/pmmEmail.ts`). An error thrown while rendering or sending fails the job; a failure the mail provider reports without throwing is recorded in the audit ledger only, and the job completes.

- **Saving responses:** a response saved without `is_flagged` keeps its stored flag and reason (`COALESCE` in the upsert); `is_flagged: false` unflags and clears `flag_reason`; a flag without a new reason keeps the old one. Saves, flags and submits of one cycle lock the cycle row (`lockCycleForUpdateQuery`, `SELECT ... FOR UPDATE`) and read, compare and save in one transaction, so concurrent saves cannot both treat a flag as new, and nothing is written to a cycle completed meanwhile (409). The advisor's `agent_submit_pmm_responses` refuses a completed cycle the same way.
- **Flagged concern:** "newly flagged" means flagged in this request and not flagged in the saved responses before it (`findNewlyFlagged` in `pmmNotificationContent.ts`), so a flag is emailed once per cycle, not on every draft save. One email lists all newly flagged questions with their answers (question text is escaped; `flagged_questions_html` is the only raw-HTML key). Skipped and logged when the configuration has no escalation contact, or the contact is no longer a member of the organization. The link opens the form while the cycle is open and the use case's report archive once it is submitted.
- **Completed:** to the cycle's assigned stakeholder, whoever submitted it; skipped and logged when the cycle has no stakeholder email. Links to the use case's report archive. The PDF is not attached.
- Queueing failures are logged and never fail the request: the answers and the submission are already saved.
- Every lookup (escalation contact, question texts, organization, flagging user) is scoped to the cycle's organization, and the job carries `organizationId`.
- The escalation contact and a reassigned stakeholder must be members of the organization (400 otherwise; an unchanged stored contact does not block other edits). Cycle and configuration reads return a name and email only for members, so no email goes to anyone else.

### Scheduler

Runs hourly via BullMQ automation queue:
- Cron pattern: `0 * * * *` (every hour)
- Checks configs matching current notification_hour
- Creates new cycles if none active
- Processes pending cycles for notifications (initial once, then reminder and escalation, each recorded on the cycle)

Migration `20261128204219-pmm-initial-notification-sent-at` added `initial_notification_sent_at` and backfilled existing cycles with their start time, so no existing cycle gets an initial email after the upgrade. Before it, the initial email went out on every hourly run of the cycle's start day.

### Notification Data

```typescript
interface IPMMNotificationData {
  stakeholder_name: string;
  stakeholder_email: string;
  use_case_title: string;
  use_case_id: number;
  cycle_number: number;
  due_date: string;
  days_remaining: number;
  monitoring_link: string;
  organization_name: string;
}

interface IPMMEscalationData extends IPMMNotificationData {
  escalation_contact_name: string;
  escalation_contact_email: string;
  days_overdue: number;
}
```

## PDF Report Generation

### Report Contents

- **Header**: Organization logo + VerifyWise branding. `organizations.logo` is free text, so `buildPMMReportData` keeps it only when it is an inline `data:image/(png|jpeg|webp|gif);base64,...` URI and drops anything else (a URL would make the server's Chromium fetch it: SSRF). The render also aborts every page request that is not `data:` or `about:blank` (`blockExternalRequests` in `pmmPdfGenerator.ts`)
- **Metadata**: Use case, cycle number, date, submitter
- **Context Snapshot**: Risk/model/vendor counts at report time
- **Questions & Responses**: With flag indicators
- **EU AI Act References**: Article citations
- **Footer**: Page numbers

### Context Snapshot

```typescript
interface IPMMContextSnapshot {
  use_case_title: string;
  use_case_status: string;
  total_risks: number;
  high_risks: number;
  medium_risks: number;
  low_risks: number;
  total_models: number;
  model_risks: number;
  total_vendors: number;
  vendor_risks: number;
  captured_at: Date;
}
```

### Generation Process

1. Cycle submitted
2. Context snapshot captured
3. EJS template rendered to HTML
4. Playwright converts to PDF (A4, 0.75in margins)
5. File uploaded via file service
6. Report record created

## API Endpoints

### Configuration

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/pmm/config/:projectId` | Get config |
| POST | `/pmm/config` | Create config |
| PUT | `/pmm/config/:configId` | Update config |
| DELETE | `/pmm/config/:configId` | Delete config |

### Questions

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/pmm/config/:configId/questions` | Get questions |
| GET | `/pmm/org/questions` | Get org template |
| POST | `/pmm/config/:configId/questions` | Add question |
| PUT | `/pmm/questions/:questionId` | Update question |
| DELETE | `/pmm/questions/:questionId` | Delete question |
| POST | `/pmm/questions/reorder` | Reorder |

### Cycles

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/pmm/active-cycle/:projectId` | Get active cycle |
| GET | `/pmm/cycles/:cycleId` | Get cycle details |
| GET | `/pmm/cycles/:cycleId/responses` | Get responses |
| POST | `/pmm/cycles/:cycleId/responses` | Save responses |
| POST | `/pmm/cycles/:cycleId/submit` | Submit cycle |
| POST | `/pmm/cycles/:cycleId/flag` | Flag concern |

### Reports

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/pmm/reports` | List reports |
| GET | `/pmm/reports/:reportId/download` | Download PDF |

### Admin

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/pmm/cycles/:cycleId/reassign` | Reassign stakeholder |
| POST | `/pmm/projects/:projectId/start-cycle` | Manual cycle start |

## Frontend Structure

### Pages

| Page | Location | Purpose |
|------|----------|---------|
| MonitoringForm | `pages/PostMarketMonitoring/MonitoringForm/` | Stakeholder questionnaire |
| ReportsArchive | `pages/PostMarketMonitoring/ReportsArchive/` | Report listing |
| Configuration | `pages/ProjectView/PostMarketMonitoring/` | PMM settings |

### MonitoringForm Features

- Question display by type
- Autosave for partial responses
- Flag concern button
- Submit with validation
- Progress tracking
- Breadcrumb navigation

### ReportsArchive Features

- Paginated report table
- Date range filtering
- Flagged concerns filter
- PDF download button
- Responsive design

### Configuration Features

- Enable/disable toggle. The first switch-on creates the configuration with `is_active: true` and the toggle shows the saved `is_active`, not the click
- Frequency settings
- Notification timing
- Escalation contact picker
- Drag-and-drop question ordering
- Question editor modal
- Question type selection

## Question Types

### yes_no

```typescript
{
  question_type: "yes_no",
  response_value: true | false
}
```

Displays as radio buttons (Yes/No).

### multi_select

```typescript
{
  question_type: "multi_select",
  options: ["Option 1", "Option 2", "Option 3"],
  response_value: ["Option 1", "Option 3"]
}
```

Displays as checkboxes.

### multi_line_text

```typescript
{
  question_type: "multi_line_text",
  response_value: "Free text response..."
}
```

Displays as textarea.

## Flag for Concern

When `allows_flag_for_concern` is true:
- A **Flag concern** button appears on the question card; the flag is saved with the answers (Save draft or Submit)
- Saving a newly flagged response emails the escalation contact (see Notification Workflow)
- Report marks flagged responses
- `POST /pmm/cycles/:cycleId/flag` and the advisor's `agent_flag_pmm_concern` tool share one path, `flagPMMConcern` (`services/postMarketMonitoring/pmmFlagConcern.ts`): it saves the flagged response (keeping the saved answer when none is given), moves a pending cycle to in progress and emails the escalation contact once per flag per cycle. It refuses a completed cycle (409 on the API) and a question that is not the cycle's. The concern text (`concern_text` on the API, ≤ 2,000 characters, else 400) is saved as `flag_reason` and shown in the email and under the question in the PDF. `notifyFlaggedConcerns` returns `queued`, `no_contact`, `nothing_new` or `failed`, and the advisor tool's message says which

Cycle reads (`getCycleByIdQuery`, the active-cycle queries) return `is_overdue` (open and past `due_at`), which the form's status bar shows as "Overdue".

## Key Files

### Backend

| File | Purpose |
|------|---------|
| `domain.layer/interfaces/i.postMarketMonitoring.ts` | Interfaces |
| `routes/postMarketMonitoring.route.ts` | Routes |
| `controllers/postMarketMonitoring.ctrl.ts` | Controller |
| `utils/postMarketMonitoring.utils.ts` | Queries |
| `services/postMarketMonitoring/pmmScheduler.ts` | Scheduler |
| `services/postMarketMonitoring/pmmNotifications.ts` | Flagged-concern and completion emails |
| `services/postMarketMonitoring/pmmNotificationContent.ts` | Newly-flagged detection, email formatting |
| `services/postMarketMonitoring/pmmPdfGenerator.ts` | PDF gen |
| `services/postMarketMonitoring/defaultQuestions.ts` | Defaults |
| `templates/pmm-*.mjml` | Email templates |
| `templates/reports/pmm-report.ejs` | PDF template |

### Frontend

| File | Purpose |
|------|---------|
| `domain/types/PostMarketMonitoring.ts` | Types |
| `infrastructure/api/postMarketMonitoringService.ts` | API service |
| `pages/PostMarketMonitoring/MonitoringForm/` | Form page |
| `pages/PostMarketMonitoring/ReportsArchive/` | Reports page |
| `pages/ProjectView/PostMarketMonitoring/` | Config page |

## Integration Points

- **File Upload Service**: PDF report storage
- **Automation Queue**: Scheduled notifications
- **Email Service**: MJML template rendering
- **User Service**: Stakeholder lookups
- **Project Service**: Use case relationships

## EU AI Act Compliance

- Questions reference specific articles (9, 72)
- Reports include article citations
- Context captures risk/model/vendor state
- Audit trail with timestamps

## Related Documentation

- [Use Cases](./use-cases.md)
- [Risk Management](./risk-management.md)
- [Email Service](../infrastructure/email-service.md)
- [PDF Generation](../infrastructure/pdf-generation.md)
