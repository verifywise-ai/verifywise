import React, { useRef, useState, useEffect, useCallback } from "react";
import { colors, typography, spacing, border } from "./styles/theme";

interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  summary: string;
  items: string[];
}

const CHANGELOG: ChangelogEntry[] = [
  {
    version: "v2.9.1",
    date: "January 2, 2027",
    title: "Webhooks, guardrails for model answers and clearer intake decisions",
    summary:
      "VerifyWise can tell your other systems when a record changes. AI Gateway guardrails can check what a model answers, not only what you send it. Reviewers can have the reason for a rejected intake drafted, and EU AI Act (organization) has AI readiness scores.",
    items: [
      "Webhooks: send a signed request to your own address when a record such as a risk, incident or task changes. Each request names the record and the changed fields, never their values. You can send a test, see each delivery and send a failed one again. Webhooks are off until an Admin turns them on in Settings → Webhooks",
      "Guardrails for answers: a personal data or content filter rule can apply to prompts, answers or both, and can block or mask what it finds. While a rule checks answers, streamed answers arrive all at once after the check",
      "Intake rejections: a rejection now needs a reason and a suggested fix, and the submitter sees both. You can have them drafted with the form's LLM key, or from the risk results when the form has none",
      "Intake scores: the review dialog shows the four score bands with their ranges. Submissions scored by keywords also show the weight of each dimension",
      "Prohibited use cases: approving an intake classified as Prohibited needs a written justification, which is saved with the approval",
      "EU AI Act (organization): score how ready each control is for an audit in the new AI readiness tab. Reports include the scores",
      "Helm: a deployment can use an external PostgreSQL database instead of the one in the chart",
    ],
  },
  {
    version: "v2.9.0",
    date: "December 28, 2026",
    title: "Tool roles for agents, a skill registry and audit logs in your own storage",
    summary:
      "You can decide which tools each agent may use, and hold a tool whose definition changed until an Admin approves it. Agent skills now have a registry with versions and approval. Audit logs can be copied to a bucket you lock or sent to your SIEM. The AI Gateway connects to Google Vertex AI and to agents built with Google ADK.",
    items: [
      "Tool roles: group MCP servers and tools with a highest risk level, and assign the role to agent keys. The arguments of each MCP tool call are checked against the tool's own schema",
      "Changed tools: the gateway compares each MCP server's tools with the approved definitions every 10 minutes. New tools wait for an Admin's approval. Changed tools wait too, unless you set the server to alert only",
      "Skill registry: the AI agents page has a Skills tab. Keep each skill's text in numbered versions with an owner and tools, send a version for review, and see which agents use it. Approval is a record and does not control what an agent loads",
      "Locked copy of logs: a nightly job can copy the gateway logs and the audit ledger to a Google Cloud Storage or Amazon S3 bucket that you own and lock. It is off by default and set up by whoever runs the deployment",
      "SIEM export: audit events can go to your SIEM as JSON lines or through OpenTelemetry. It is off by default and meant for a deployment that serves one customer",
      "Original prompts: the AI Gateway can keep originals encrypted in a restricted store while the normal log shows a redacted prompt. Only a custom role with that permission can open one, and each opening is recorded in the audit ledger",
      "Google Vertex AI: use Gemini, Claude and Google text embedding models through the AI Gateway with a Vertex AI key",
      "Google ADK: connect agents built with Google's Agent Development Kit for Python, so one agent session shows as one run",
      "Anthropic Messages API: the Anthropic SDK and Claude Code can send requests to the AI Gateway in Anthropic's own format, with a virtual key",
      "Agent-to-agent calls: a run shows which agent made each call, which agent it called, the message and the answer",
      "Alberta POPA: the Protection of Privacy Act and its regulation are a new built-in framework with 29 requirements",
      "Single sign-on by email domain: verify your email domains in Settings → SSO, and people find your organization by typing their work email",
      "Copilot usage: when the deployment has no Microsoft app registration, an Admin can add the organization's own",
      "Audit records: notifications that were sent and approval decisions on agent actions are now recorded",
    ],
  },
  {
    version: "v2.8.1",
    date: "December 16, 2026",
    title: "Two-factor authentication, Copilot usage checks and AI Gateway spend limits",
    summary:
      "You can protect your sign-in with an authenticator app and recovery codes. A new extension checks Microsoft 365 Copilot prompts against your list of sensitive uses. The AI Gateway can cap spend per key, team or end user, and its logs are now tamper-evident. Policies can show what carries out each of their clauses.",
    items: [
      "Two-factor authentication: turn on codes from an authenticator app in Settings → Password, and keep 10 single-use recovery codes. A deployment can require it for Admins, who get 7 days by default to set it up",
      "Microsoft 365 Copilot usage: a new extension checks the Copilot prompts of chosen teams against your list of sensitive uses, with your organization's LLM key. Each finding names the employees behind it, Admins are notified, and a finding can be dismissed with a reason. It is listed when the deployment has its Microsoft app credentials set",
      "AI Gateway spend limits: cap spend or tokens per virtual key, per key tag such as a team, or per end user, by day, week or month. Tokens and requests per minute can be capped too",
      "Tamper-evident gateway logs: spend, guardrail and Agent Control logs are sealed in hash-chained batches, and Admins and Auditors can check the chain in the gateway settings. A copy of every seal can be kept in a second database",
      "Agent Control export: Admins and Auditors can export Agent Control activity as CSV or JSON from AI Gateway → Activity. Each row carries its seal",
      "Policy clauses: list a policy's clauses and link each one to the guardrail, Agent Control key, Shadow AI rule, approval workflow or training that carries it out. The Carried out by column says whether a clause is enforced or written only",
      "Organization use case templates: Admins keep their own templates in Settings → Use case templates and can add later template changes to the use cases built from them",
      "Automations: a Send Teams message step posts to a Microsoft Teams channel through a Workflows webhook",
      "MCP: Claude and ChatGPT connectors can sign in to the MCP server, and Admins see every MCP call in the call log under Settings → MCP",
      "Sidebar: hovering a top-level item opens a card that says what the area is for and links to its guide article",
      "OSFI E-23: each requirement shows the NIST AI RMF and ISO 42001 items it relates to, in the requirement drawer",
    ],
  },
  {
    version: "v2.8.0",
    date: "December 8, 2026",
    title: "OpenID Connect sign-in, use case templates and evidence suggestions",
    summary:
      "Admins can set up single sign-on through Okta or any other OpenID Connect provider. A new use case can start from a built-in template. A use case now shows the risks of the models and vendors linked to it. When a framework is added, VerifyWise can suggest evidence you already have. Home says why each item needs you.",
    items: [
      "OpenID Connect SSO: set up sign-in through Okta or another OpenID Connect provider in Settings → SSO, next to Microsoft Entra ID. A person's first sign-in creates their account, and provider groups can map to VerifyWise roles",
      "Use case templates: start a new use case from one of 6 templates, such as resume screening or a customer support chatbot. A template fills in the description, goal, industry and risk classification. It shows the EU AI Act article behind the classification and adds recommended frameworks",
      "Risks from linked models and vendors: the risks tab of a use case also lists the active risks of the models and vendors linked to it, each with a link to its source",
      "Evidence suggestions: when a framework is added to a use case, VerifyWise can suggest files the use case already has as evidence for its requirements. You accept or dismiss each one. It is off by default. An Admin turns it on in Settings → Organization, and it uses your organization's LLM key",
      "Home: each item under Needs your attention says why it is on your list, and its button names the next step, such as Plan mitigation or Review request",
      "LLM keys: 8 more providers, including Gemini, Mistral, xAI and Groq. After you paste a key, its model list is loaded from the provider",
      "AI Gateway: send requests to a model you host yourself, such as one served by vLLM or Ollama, through a custom OpenAI-compatible provider",
    ],
  },
  {
    version: "v2.7.1",
    date: "December 1, 2026",
    title: "EU AI Act for the organization, Saudi NAII and MCP sign-in",
    summary:
      "The EU AI Act obligations that apply to your whole organization now sit in one framework on the organization instead of on every use case. The Saudi National AI Index is a new built-in framework. MCP clients such as Claude Code can sign in through the browser. Super admins can manage organizations, invitations and locked-out users from their pages.",
    items: [
      "EU AI Act (organization): prohibited practices, AI literacy, the quality management system and other organization-wide obligations form one framework on the organizational project. It is added when a use case takes the EU AI Act. Its items no longer repeat on each use case",
      "Saudi National AI Index (NAII): SDAIA's index is a new built-in framework with 7 sub-pillars covering 23 domains, with SDAIA's questions and evidence examples. You record a self-assessed adoption level from 0 to 5 for each domain. Each sub-pillar's heading and its report section show how many domains are assessed, with their range of levels",
      "MCP sign-in: connect an MCP client such as Claude Code with one command, then sign in through the browser in place of pasting an API token. Admins and super admins see their connected clients in Settings → MCP, where they can disconnect them",
      "Super admin: rename or delete organizations and see each organization's admins. Resend or revoke invitations, or create a password reset link for a locked-out user. When email isn't set up, the link shows on screen",
      "Super admin activity: an Activity page records what super admins change across the deployment, such as organizations, users, invitations and monitoring settings",
      "First-run setup: on a new deployment, the super admin gets a checklist to create the first organization and add its first admin",
      "Intake forms: a form with no LLM key gets a basic keyword score, so its submissions are scored and routed",
      "FRIA and CE marking: these tabs show only on use cases with the EU AI Act, unless they already hold saved work",
    ],
  },
  {
    version: "v2.7.0",
    date: "November 25, 2026",
    title: "Vendor research, framework requirements in reports and use case approvals",
    summary:
      "VerifyWise can now research a vendor on the open web and suggest risks for you to accept. Reports can include the requirements of the 24 bundled frameworks. You can attach an approval workflow to an existing use case and resubmit one that was rejected. Tasks can link to incidents, and LLM keys are checked with their provider before they are saved.",
    items: [
      "Vendor research: research a vendor on the open web with your organization's LLM key, by hand, when the vendor is created or on a schedule. Findings are suggested risks, and nothing reaches the vendor risk register until someone accepts one",
      "Vendor risk database: research also draws on 31 public lists, most of them official, that come with each release, such as sanctions lists, known exploited vulnerabilities, AI incident records or recalls. Each finding carries a credibility label based on its sources",
      "Brave Search: add a Brave Search API key for vendor research. It searches the web and news through Brave when the research key is not an Anthropic key, and falls back to Brave when it is",
      "Vendors page: research findings and insights have tabs of their own",
      "Framework requirements in reports: a report on a use case with a bundled framework (such as SOC 2, GDPR or HIPAA) lists each requirement with its status, owner, due date, evidence and linked risks",
      "Use case approvals: attach or change an approval workflow on an existing use case from its Overview, and resubmit a rejected use case for approval. A resubmission is never auto-approved, even when the workflow allows it",
      "Tasks and incidents: link a task to an incident. The incident drawer lists its linked tasks",
      "LLM keys: a key is checked with its provider when you save it, and a problem shows under the field to fix. Anthropic keys can carry a workspace ID",
      "File storage: deployments can keep uploaded files in Amazon S3 or an S3-compatible store. By default files are kept in the database, as before",
    ],
  },
  {
    version: "v2.6.9",
    date: "November 18, 2026",
    title: "A new look, a Home page, OSFI E-23, EN 18286 and risk approvals",
    summary:
      "VerifyWise has a new look with one sidebar and a Home page that lists what needs you today. You can switch back to the classic look until January 2027. OSFI Guideline E-23 on model risk management is now a built-in framework. EN 18286, the European standard for an AI quality management system under the EU AI Act, is a new built-in framework you can add to your organization and to each AI system. Risks follow use case access, and only a risk's approver or an Admin decides its approval.",
    items: [
      "OSFI E-23: OSFI's Guideline E-23 on model risk management is a new built-in framework, with 16 groups and 83 requirements that keep OSFI's own numbering. Add it on the Frameworks page. It is an organization-level checklist you assess yourself, separate from the model records in Model Risk Management",
      "EN 18286: EN 18286:2026, the European standard for an AI quality management system supporting Article 17 of the EU AI Act, comes as two frameworks. Add EN 18286 (18 requirements on the organization-wide clauses) on the Frameworks page. Add EN 18286 AI systems (14 requirements on building, running and monitoring a system) on the Frameworks/regulations tab of each use case it applies to",
      "New look: new colours, type and icons, with one sidebar in place of the app switcher and module sidebars. You can switch back in Settings → Preferences → Interface style until January 2027. Tables no longer have a group-by control",
      "Home: the Today tab lists what needs your attention, with counts for your organization. Start here is now on the Get started tab",
      "What's changed: a card tells you what changed when you open a page whose place or layout changed in the new look. Accounts created after the update don't see these cards",
      "Risk approval: approval status is Pending, Approved, Rejected or Not required. Naming an approver sets it to Pending and notifies them. Only the approver or an Admin can approve or reject. Approver and assessment date are optional",
      "Risk visibility: Admins see every risk. Other users see risks linked to use cases they can access, risks linked to no use case and risks they own or approve. When you delete a use case and can edit risks, you choose whether to archive the risks linked only to it",
      "Use case go-live: a use case can't be marked live while its approval is pending or rejected. The lifecycle panel says why",
      "Policies: approve policies through approval workflows",
      "AI Detection: every scan gets a governance score and says when a check didn't run. The CI gate fails only when the score is below your threshold. Review decisions carry over to new scans",
      "Slack: you can connect Slack from the app. Slack connections belong to the organization",
      "Demo data: creating demo data shows a progress screen while it runs",
    ],
  },
  {
    version: "v2.6.8",
    date: "November 13, 2026",
    title: "Training assignments, groups and custom roles, and framework import",
    summary:
      "You can now assign trainings to people with due dates and reminders, put users in groups with custom roles, and import your own frameworks from a spreadsheet. Intake forms can fill custom fields, Settings has a section sidebar, and LLM Evals gets a long list of fixes.",
    items: [
      "Training assignments: assign a training to named people with a due date. They see it under My training and get a reminder before the due date and another once it is overdue",
      "Groups and custom roles: put users in groups, give a group access to use cases, and create custom roles with allow or deny per permission. Groups are in Settings",
      "Framework import: with the extension enabled, import your own framework from an Excel template and assess it on a use case",
      "Policy templates: save a policy as a template for your organization, and duplicate system templates to edit them",
      "Intake forms: map answers to custom fields on the use case, model or AI app that approval creates",
      "Settings: sections are in a sidebar, and Team shows when each member was added and last logged in",
      "User guide: opens on the topic for the page you are viewing",
      "LLM Evals: RAG retrieval context reaches the model and the judge, simulated datasets run as simulated conversations, DeepEval is upgraded to 4.3.4, and Arena is an organization setting that is off by default",
      "Security: LLM Evals no longer stores provider keys in experiment configs, and screens and routes check permissions instead of role names",
      "Fixes: OpenRouter key checks, provider key management for custom roles with LLM key admin rights, a working help menu, and translated server messages and notification subjects",
    ],
  },
  {
    version: "v2.6.7",
    date: "November 9, 2026",
    title: "AI app bulk import and bulk assessment",
    summary:
      "You can now load AI apps from a spreadsheet and risk-assess many of them at once with a reusable questionnaire. App owners can answer for their own apps, on screen or through an Excel worksheet.",
    items: [
      "AI app import: upload up to 1000 apps from an Excel template and review a preview before anything is written. Apps already in your inventory are skipped",
      "Bulk assessment: select apps across pages and request an assessment from a reusable questionnaire of weighted questions rated 1 to 5",
      "App owners: owners can answer for their own apps without edit rights. Each owner can get one summary of new assessments, in the app and by email",
      "Worksheets: answer up to 1000 assessments in Excel. Rows left blank remain pending, so you can finish over several uploads",
      "Risk scores: a completed assessment sets the app's risk score and stays in its history with its answers",
    ],
  },
  {
    version: "v2.6.6",
    date: "November 1, 2026",
    title: "Use case and AI app lifecycles, intake form logic and MCP server auth",
    summary:
      "Use cases and AI apps now move through lifecycle stages from planned to retired. Each has a go-live step, followed by periodic still-live checks. The intake form builder gets a Logic overview, readable formulas, a preview for each role and threshold tooltips. Applicants see a suggested risk level before they submit, and the AI Gateway can connect to MCP servers that use OAuth client credentials or AWS IAM.",
    items: [
      "Use case lifecycle: lifecycle stages, go-live and retirement, plus a regular still-live check with an org-wide interval of 30, 90 or 180 days",
      "Existing records after the upgrade: use cases with an open approval and AI apps under review start in review, closed use cases and banned AI apps start as retired, and everything else starts as planned until its owner marks it live",
      "Use cases: pending intake requests appear in the In review tab, and Admins can set a default region and frameworks for new use cases",
      "AI apps: lifecycle tabs, an intake flow and a retirement flow, with each lifecycle change recorded in the change history",
      "Intake form builder: formulas and show/hide rules show field names and can read any field in the form. A Logic overview lists the form's rules, and you can preview the form and review flow as each role",
      "Intake routing: thresholds have info tooltips, and routing and lane labels use plain terms",
      "Intake submissions: applicants see a suggested risk level before they submit, the confirmation email names the reviewer and the review time, and the submissions list refreshes while the tab is open",
      "AI Gateway: MCP servers can authenticate with OAuth client credentials or AWS IAM",
      "Change history: framework controls, lifecycle values and read paths are now covered",
      "Fixes: form builder edits made during a save are kept, Save is enabled on the first edit, generated guidance goes on the right field, and URL checks, empty answers and placeholders are handled",
      "Security: follow-redirects and pyasn1 updated, fixing GHSA-mrwp-f3q8-3g9p and 4 high-severity pyasn1 CVEs",
    ],
  },
  {
    version: "v2.6",
    date: "October 7, 2026",
    title: "Risk inheritance, evidence retention, and security hardening",
    summary:
      "Release that links risks across projects, vendors, and models so related risks can inherit from each other, and adds retention rules to the Evidence hub. It also tightens who can invite users and manage LLM keys, shows dates in your preferred format across the app, and fixes a broad set of issues found during release testing.",
    items: [
      "Risk inheritance — link project, vendor, and model risks as related or as parent and child, review suggested links, see when a parent risk's level changes, and explore the links on a new Risk inheritance page with reports on duplicates and control coverage",
      "Evidence hub retention — set a retention policy and expiry for evidence",
      "Dashboard — each recent activity row now opens the use case, risk, task, or other record it describes",
      "LLM API key prompt — when no LLM API key is set up, Start here offers to add one and takes admins straight to the key form, so the AI Advisor and reporting are ready to use",
      "Date format everywhere — dates on the dashboard, in tables, the AI Gateway, the inventory, and monitoring now follow your date format preference",
      "LLM Evals — a failed experiment now shows why it failed, with credentials removed from the error text",
      "Integrations — MLflow and Azure AI Foundry sync failures now show their reason, and MLflow applies its configured request timeout",
      "Invitations — invitation links stay valid for 30 days, and only Admins can invite users, into their own organization only",
      "Security hardening — only admins manage LLM keys, roles can only be assigned within your organization, every organization keeps at least one Admin, other organizations' user records stay hidden, and signing out clears cached data",
      "Deployment — separate liveness and readiness health checks, so an AI Gateway outage no longer restarts the backend",
      "Fixes — ISO 27001 clauses overview, Annex chart control counts, adding a risk from a use case, translated table pagination, clearer form validation for incidents and training, bias audit dataset uploads, and the Colorado AI Act citation (SB 24-205)",
    ],
  },
  {
    version: "v2.5",
    date: "August 20, 2026",
    title: "Built-in frameworks, Model Risk Management, and Extensions",
    summary:
      "Major release that lets you shape the platform around your organization. 21 compliance frameworks, including SOC 2, GDPR, HIPAA, and DORA, are now built in with no plugin install needed, you can turn framework features on and off, and integrations now live in the new Extensions area. Model Risk Management gains a revalidation and simulation workflow, threshold breach alerts, and retention controls. This release also adds support for more than one super admin, plus broad accessibility, reliability, and security work.",
    items: [
      "Built-in compliance frameworks — 21 frameworks, including SOC 2, GDPR, HIPAA, and DORA, now ship with the platform with no plugin install needed, each with its own requirements, evidence, and risk tracking",
      "Optional framework features — turn individual framework capabilities on or off to match how your organization works",
      "Model Risk Management — adds a revalidation workflow, a model simulator and dashboard for what-if analysis, threshold breach and overdue-validation alerts with email delivery and auto-generated findings, configurable alert recipients, and record retention controls",
      "Extensions — integrations that used to be plugins are now seven built-in extensions (Slack, MLflow, Azure AI Foundry, Jira Assets, Model Lifecycle, Risk Import, and Dataset Bulk Upload) that admins enable and configure from the Extensions page, with no marketplace or install step",
      "Multiple super admins — more than one super admin can now manage the platform",
      "Accessibility — keyboard navigation with focus traps, accessible custom overlays, and automated accessibility checks across the app",
      "Observability — OpenTelemetry metrics and logs for monitoring the platform in production",
      "Reliability and polish — standardized API error handling with clearer toasts, optimistic updates that keep tables in sync, server-side rich text sanitization, dashboard metric accuracy fixes, improved email templates, and table empty states across more pages",
      "Security and quality hardening — expanded code, dependency, and container scanning, cross-tenant isolation test coverage, and raised automated test coverage across the codebase",
    ],
  },
  {
    version: "v2.4",
    date: "June 22, 2026",
    title: "AI Trust Index, AI Apps inventory, and Agent Control",
    summary:
      "Major release with three new modules. The AI Trust Index grades and tracks third-party AI apps, the AI Apps inventory governs the AI tools your teams use, and Agent Control governs what AI agents do. This release also adds AI Agents that suggest risks and review content, custom fields, a deadline warning banner, Microsoft Entra ID single sign-on, and design system updates.",
    items: [
      "AI Trust Index — browse a curated catalog of AI apps with letter-grade trust scores and per-domain breakdowns, open app pages with verdicts and watch-outs, track the apps you care about, and get a weekly digest email of what changed",
      "AI Apps inventory — keep a register of the AI applications your teams use, with detail pages, an approval center, policy and model dependency mapping, and risk assessment templates; you can also promote a discovered Shadow AI tool into a governed app",
      "Agent Control — govern what AI agents do with tool-call approval and file-write content gating. Run correlation joins an agent's model calls and tool calls into one run on the new Runs page, and it works with Claude Code and Cursor",
      "AI Agents — agents that suggest model risks, draft tasks, and review evidence and AI-generated content, so the platform does more of the analysis for you",
      "Custom fields — define your own fields to capture the data your organization needs",
      "Deadline warning banner — see upcoming deadlines across the dashboard and tasks, with configurable thresholds and per-user snooze",
      "Microsoft Entra ID single sign-on — sign in with your organization's Microsoft identity",
      "Design system updates — unified chip component, icon-only and small button sizes, table skeleton loaders on more pages, and a consistent empty state",
      "Added Spanish (es) language coverage across the application",
    ],
  },
  {
    version: "v2.3.4",
    date: "May 19, 2026",
    title: "Training evidence uploads, governance score helper, and policy ownership",
    summary:
      "Patch release adding evidence uploads inside training records, a context-sensitive helper icon next to the AI governance score, a dedicated policy owner field, and broader German/French coverage. Also fixes governance score calculations and a minified React error in the training modal.",
    items: [
      "Training evidence uploads — attach certificates, attendance records, course completions, assessment results, and other evidence files to any training record, with optional expiry dates",
      "AI governance score helper — new (i) icon on the dashboard opens the user guide directly at the governance score explanation",
      "Policy owner field — assign an accountable owner to every policy, automatically excluded from the reviewer list",
      "Policy title limit raised to 128 characters",
      "Governance score calculation fixes for more accurate posture reporting",
      "Fixed minified React error #306 in the new training modal",
      "Expanded German and French translations across training, evidence, and policy forms",
      "Updated nginx base image and frontend dependency bumps",
    ],
  },
  {
    version: "v2.3.1",
    date: "May 4, 2026",
    title: "EU AI Act control workflow, clearable selects, and AI advisor fix",
    summary:
      "Maintenance and polish release on top of v2.3. Moves owner, reviewer, approver, due date, and risk review up to the EU AI Act control level; adds a (none) clear option across framework drawers; fixes the AI advisor for non-OpenAI providers; and ships a 77-fix user guide truthfulness audit plus a wave of dependency and security updates.",
    items: [
      "EU AI Act control-level workflow — owner, reviewer, approver, due date, and risk review now live at the control level with assignee validation against the organization and a date-typed due_date column",
      "EU AI Act progress counter now respects tier and role filters",
      "EU AI Act second tab renamed from Controls to Assessments",
      "(none) clear option added to optional dropdowns across EU AI Act, ISO 42001, ISO 27001, and NIST AI RMF drawers",
      "GRS adds Accountability & Transparency as a 5th scoring dimension",
      "Approval workflow replaces inline validation with a reusable hook",
      "Risk section, ProjectForm, and use case fields migrated from raw MUI Autocomplete to AutoCompleteField",
      "Column visibility (ColumnSelector) added to Datasets, AI Trust Center Resources, and Subprocessors tabs",
      "Notifications polish — delete button, action_url routing fix, graceful handling of stale training ids",
      'AI advisor fix — Chat Completions now used for non-OpenAI providers (OpenRouter, custom endpoints), fixing the "Invalid Responses API request" error',
      "AI Gateway /providers endpoint now returns model objects with mode",
      "RBAC fixes and auto demo data creation flow",
      "User guide truthfulness audit — 77 documentation fixes across 91 articles",
      "Backend domain layer unit test coverage completed; additional frontend unit tests",
      "Repo-wide Prettier format check added; OpenAPI YAML unblocked",
      "Dependency updates across backend, frontend, EvaluationModule, AI Gateway, MJML, postcss, and Trivy CI",
    ],
  },
  {
    version: "v2.2",
    date: "April 2, 2026",
    title: "AI Gateway, Policy Radar, and CI/CD scanning",
    summary:
      "Major release introducing the AI Gateway for centralized LLM traffic control with guardrails, spend tracking, and virtual keys. Adds Policy Radar for automated vendor policy monitoring, incremental AI detection scans, GitHub webhook CI/CD integration, super admin management, and intake form builder for use case registration.",
    items: [
      "AI Gateway — proxy all LLM traffic through a single control plane with spend dashboards, request/response logging, and per-endpoint analytics",
      "AI Gateway guardrails — PII detection (Presidio) and content filtering with block/mask actions on any endpoint",
      "AI Gateway virtual keys — scoped API keys with model/provider access controls and budget limits",
      "AI Gateway prompt library — save, version, and reuse prompt templates across endpoints",
      "Incremental AI detection scans — scan only changed files between two commits, carrying forward baseline findings",
      "GitHub webhook CI/CD integration — trigger AI detection scans automatically on push events with status reporting",
      "Super admin panel — manage organizations, users, and platform settings across all tenants",
      "Intake form builder — create custom use case registration forms with public submission links",
    ],
  },
  {
    version: "v2.1",
    date: "February 19, 2026",
    title: "Shadow AI, agent discovery, and bias audits",
    summary:
      "Major release introducing Shadow AI detection for discovering unauthorized AI tool usage, an AI agent discovery and inventory system, law-aware bias audits for LLM evaluations, self-hosted scorer and judge support, and a plugin ecosystem expansion with Jira integration and dataset bulk upload.",
    items: [
      "Shadow AI detection module — discover unauthorized AI tool usage across the organization",
      "AI agent discovery and inventory — catalog and monitor AI agents org-wide",
      "Law-aware bias audit module for LLM evaluations",
      "Self-hosted local LLM scorer support (e.g. Ollama)",
      "Self-hosted judge provider and saved model dropdowns for evals",
      "GRS judge scoring and leaderboard aggregation",
      "Resumable multi-model inference with OpenRouter and audit manifests",
      "Jira integration plugin",
      "Model inventory lifecycle plugin",
      "Dataset bulk upload plugin",
      "AI detection extended to workflows, containers, and configs",
      "Lifecycle initialization in Shadow AI governance wizard",
      "Pending invitations table in team settings",
      "Configurable API key expiration",
      "Release notes tab in right sidebar and user menu",
    ],
  },
  {
    version: "v2.0",
    date: "February 6, 2026",
    title: "Plugin marketplace and notifications",
    summary:
      "Major release introducing a plugin marketplace for extensibility, a virtual file manager with tag-like folder behavior, real-time notifications via SSE, and dataset inventory for EU AI Act Article 10 compliance.",
    items: [
      "Plugin marketplace with install/uninstall and generic execute endpoint",
      'Virtual file manager — hierarchical folders, multi-folder tagging, "All files" and "Uncategorized" views',
      "Real-time notification system with SSE, email integration, mark-as-read, and load-more pagination",
      "Dataset inventory — training, validation, testing, and production datasets with PII tracking and bias documentation",
      "Post-market monitoring module for EU AI Act compliance",
      "Governance score widget on dashboard",
      "Task deadline view with priority-colored flags and inline editing",
      "Unified upload component across modules",
      "Selectable cards to filter vendor risk tables",
    ],
  },
  {
    version: "v1.9",
    date: "January 15, 2026",
    title: "Entity graph and AI detection",
    summary:
      "Introduces an interactive entity graph for visualizing relationships between models, risks, vendors, and controls. Adds a code-scanning AI detection module, an AI-powered governance advisor, and an LLM evaluation arena for model comparison.",
    items: [
      "Entity graph — interactive visualization of model, risk, vendor, and control relationships",
      "AI detection module — scans repositories to identify AI-generated content",
      "Governance advisor — AI chat providing contextual compliance and risk guidance",
      "LLM evaluation arena — run experiments, compare models, and measure performance metrics",
      "Multi-tenancy with schema-per-tenant isolation",
      "Redesigned dashboard with executive and operations views",
      "Policy export to PDF and Word formats",
    ],
  },
  {
    version: "v1.8",
    date: "December 19, 2025",
    title: "LLM evals module and docs sidebar",
    summary:
      "Adds a dedicated LLM evaluation module with project dashboards and dataset management. Introduces the in-app documentation sidebar, activity history tracking across all modules, and a rich text policy editor with image and table support.",
    items: [
      "LLM evals module with project overview stats, grouping, and tenant-aware datasets",
      "In-app user guide sidebar with search, breadcrumbs, and navigation history",
      "Activity history tracking for vendor risks, vendors, policies, incidents, use cases, and project risks",
      "Rich text policy editor with image and table support (PlateJS)",
      "Reporting system with native DOCX generation and PDF export",
      "App switcher sidebar for multi-module navigation",
      "Modern tabular structure for ISO 42001, ISO 27001, and EU AI Act frameworks",
      "Stricter TypeScript compiler options enabled",
    ],
  },
  {
    version: "v1.7",
    date: "December 3, 2025",
    title: "Model versioning and compliance frameworks",
    summary:
      "Adds model versioning to track description changes over time, NIST AI RMF framework support with risk linking, and CE marking for EU AI Act compliance. Introduces Wise Search for app-wide search and a user onboarding wizard.",
    items: [
      "Model versioning — view historical changes to model descriptions",
      "NIST AI RMF framework with function breakdown dashboard and risk linking",
      "CE marking workflow for EU AI Act compliance",
      "Wise Search — app-wide search across all modules",
      "User onboarding wizard for first-time setup",
      "Kubernetes deployment support",
      "Table export, print, and advanced GroupBy and Filter functionality",
      "Vendor icons auto-fetched from BrandFetch",
      "Geist font with Inter fallback adopted app-wide",
    ],
  },
  {
    version: "v1.6.4",
    date: "November 17, 2025",
    title: "IBM AI Risk database and organization projects",
    summary:
      "Integrates the IBM AI Risk database, adds organization-level project creation, and includes report interface improvements and demo data fixes.",
    items: [
      "IBM AI Risk database integration for enriched risk intelligence",
      "Organization-level project creation workflow",
      "Report interfaces and data type improvements",
      "Use case and demo data bug fixes",
    ],
  },
  {
    version: "v1.6.1",
    date: "November 4, 2025",
    title: "MLflow integration and file uploads",
    summary:
      "Brings MLflow integration for experiment tracking, Ollama support for local LLM inference in the bias and fairness module, and a mega dropdown menu for quick entity creation across modules.",
    items: [
      "MLflow integration for experiment tracking",
      "File manager with upload support in evidence modules",
      "Ollama support for local model inference (bias and fairness)",
      "Reporting automations for scheduled and on-demand reports",
      "Mega dropdown menu for quick entity creation",
      "Standardized form modals with consistent design system",
      "Model-project and model-framework linking",
      "Count badges on tab labels",
      "Geography field for use cases",
    ],
  },
  {
    version: "v1.6",
    date: "October 28, 2025",
    title: "Automations and integrations hub",
    summary:
      "Introduces a full automations module with drawer-based creation, update, and delete workflows. Adds a dedicated integrations hub with Slack connectivity and a new AI incident management module built for EU AI Act compliance.",
    items: [
      "Automations module — drawer UI for creating, updating, and deleting workflow rules",
      "Integrations hub with dashboard buttons for Slack and third-party tools",
      "AI incident management — structured incident tracking with evidence linkage for EU AI Act",
      "Bias and fairness module backend logic and redesigned UI",
      "Improved report selection component with module-level filtering",
      "Revamped dashboard layout with better spacing and navigation links",
      "Unified sidebar behavior — no more shrink on browser resize",
    ],
  },
  {
    version: "v1.5",
    date: "October 14, 2025",
    title: "UI overhaul and enterprise auth",
    summary:
      "A major UI refresh with ~40 merged PRs — complete icon migration to Lucide React, reusable EmptyState component, command palette with keyboard navigation, and enterprise SSO via Microsoft Azure AD (EntraID).",
    items: [
      "Microsoft Azure AD (EntraID) single sign-on integration",
      "API keys management interface",
      "Framework dashboard with analytics and tabbed navigation",
      "Slack connectivity for notifications",
      "PlateJS rich text editor for policy management",
      "Command palette with keyboard navigation",
      "Complete SVG icon migration to Lucide React — removed @mui/icons-material",
      "Reusable EmptyState component and standardized table backgrounds",
      'Terminology update: "Project" renamed to "Use case" throughout the app',
      "Bundle size optimized through icon migration",
    ],
  },
  {
    version: "v1.4",
    date: "September 24, 2025",
    title: "Task management and model risk",
    summary:
      "Adds a full task management page for project and compliance tracking, completes model risk management with Swagger API documentation, and introduces fairness metric visualizations for bias assessments.",
    items: [
      "Task management page with assignment workflow and compliance tracking",
      "Model risk management completed with full API documentation in Swagger",
      "Fairness metric visualizations for bias assessments",
      "Deployment and session management system",
      "Event tracker enabled for OSS builds",
      "Training API endpoints added to Swagger",
      "Redesigned sidebar and helper drawer for clarity",
      "Search and pagination improvements across modules",
    ],
  },
  {
    version: "v1.2.2",
    date: "August 26, 2025",
    title: "Vendor risk refactor and Redux migration",
    summary:
      "Restructures and expands vendor risk management, migrates state management to Redux for a single source of truth, and adds project dashboard improvements including search and card/table toggle with persistence.",
    items: [
      "Vendor risk repository refactored and expanded",
      "Redux state management migration — single source of truth",
      "Bias and fairness module unit tests",
      "Project dashboard — search, card/table toggle with localStorage persistence",
      "Risk visualization enhancements for project risks",
      "Model inventory — separated provider and model fields with migration",
      "Organization logo support in settings",
      "TanStack Query adopted on AI Trust Center page",
    ],
  },
];

const WhatsNewSection: React.FC = () => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [currentVersion, setCurrentVersion] = useState(CHANGELOG[0].version);
  const [showStickyBar, setShowStickyBar] = useState(false);

  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const scrollTop = container.scrollTop;
    setShowStickyBar(scrollTop > 40);

    // Find which card is currently most visible at the top
    for (let i = 0; i < cardRefs.current.length; i++) {
      const card = cardRefs.current[i];
      if (!card) continue;
      const rect = card.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const relativeTop = rect.top - containerRect.top;
      if (relativeTop > -rect.height / 2) {
        setCurrentVersion(CHANGELOG[i].version);
        break;
      }
    }
  }, []);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleScroll);
  }, [handleScroll]);

  const currentEntry = CHANGELOG.find((e) => e.version === currentVersion);

  return (
    <div
      ref={scrollContainerRef}
      style={{
        height: "100%",
        overflowY: "auto",
        position: "relative",
      }}
    >
      {/* Sticky version bar */}
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 10,
          backgroundColor: colors.background.white,
          borderBottom: border.default,
          padding: "8px 24px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          opacity: showStickyBar ? 1 : 0,
          transform: showStickyBar ? "translateY(0)" : "translateY(-4px)",
          transition: "opacity 150ms ease, transform 150ms ease",
          pointerEvents: showStickyBar ? "auto" : "none",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span
            style={{
              fontFamily: typography.fontFamily.sans,
              fontSize: typography.fontSize.base,
              fontWeight: typography.fontWeight.semibold,
              color: colors.text.primary,
            }}
          >
            {currentVersion}
          </span>
          <span
            style={{
              fontFamily: typography.fontFamily.sans,
              fontSize: typography.fontSize.xs,
              color: colors.text.muted,
            }}
          >
            {currentEntry?.date}
          </span>
        </div>
      </div>

      {/* Content */}
      <div style={{ padding: `${spacing.md} ${spacing.xl} ${spacing.xl}` }}>
        <h2
          style={{
            fontFamily: typography.fontFamily.sans,
            fontSize: typography.fontSize.lg,
            fontWeight: typography.fontWeight.semibold,
            color: colors.text.primary,
            marginBottom: spacing.sm,
            marginTop: 0,
          }}
        >
          What's new
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: spacing.lg }}>
          {CHANGELOG.map((entry, index) => (
            <div
              key={entry.version}
              ref={(el) => {
                cardRefs.current[index] = el;
              }}
              style={{
                backgroundColor: colors.background.white,
                border: border.default,
                borderRadius: border.radius,
                padding: spacing.lg,
              }}
            >
              {/* Date and version */}
              <div
                style={{
                  fontFamily: typography.fontFamily.sans,
                  fontSize: typography.fontSize.base,
                  color: colors.text.muted,
                  marginBottom: spacing.sm,
                }}
              >
                {entry.date} &middot; {entry.version}
              </div>

              {/* Title */}
              <div
                style={{
                  fontFamily: typography.fontFamily.sans,
                  fontSize: typography.fontSize.md,
                  fontWeight: typography.fontWeight.semibold,
                  color: colors.text.primary,
                  marginBottom: spacing.sm,
                }}
              >
                {entry.title}
              </div>

              {/* Summary */}
              <p
                style={{
                  fontFamily: typography.fontFamily.sans,
                  fontSize: typography.fontSize.base,
                  color: colors.text.secondary,
                  lineHeight: typography.lineHeight.relaxed,
                  margin: 0,
                  marginBottom: spacing.md,
                }}
              >
                {entry.summary}
              </p>

              {/* Items */}
              <ul
                style={{
                  margin: 0,
                  paddingLeft: spacing.lg,
                  listStyle: "disc",
                }}
              >
                {entry.items.map((item, i) => (
                  <li
                    key={i}
                    style={{
                      fontFamily: typography.fontFamily.sans,
                      fontSize: typography.fontSize.base,
                      color: colors.text.secondary,
                      lineHeight: typography.lineHeight.relaxed,
                      paddingBottom: "2px",
                    }}
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default WhatsNewSection;
