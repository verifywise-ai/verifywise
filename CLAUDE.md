# VerifyWise - Development Guide

> **Last Updated:** 2027-01-01

This document contains cross-cutting rules for the VerifyWise codebase. Directory-scoped guides load automatically when working in each area:

- **Backend:** `Servers/CLAUDE.md` — multi-tenancy, migrations, backend patterns
- **Frontend:** `Clients/CLAUDE.md` — clean architecture, component patterns
- **EvalServer:** `EvalServer/CLAUDE.md` — Alembic migrations, FastAPI patterns
- **AI Gateway:** `AIGateway/CLAUDE.md` — LLM proxy, guardrails, spend tracking
- **MCP Server:** `Servers/mcp/` — the deployment's own MCP server, served over Streamable HTTP at `POST /api/mcp`. Open to super admins and organization Admins (gate in `routes/mcp.route.ts`). `toolsFor` in `mcp/server.ts` is the single source of truth for which tools a caller gets: super admins get the deployment tools (`organizationTools`, `userTools`: organizations and their users) and no governance tools, since the SuperAdmin role holds no use case or risk permission over REST and `docs/technical/security/tenant-isolation.md` §3 allows no super-admin write into another organization; Admins get the organization tools (`organizationAdminTools`), each pinned to their token's organization by `scopeToOrganization` (`mcp/scope.ts`); a user who is both gets both, and where a name is in both the super-admin tool is kept. Tools call the same services and queries the REST controllers do, so an MCP write behaves like a console one; the super admin tools pass an `mcp` actor to those services, which records the write in the super admin activity log (`services/superAdminActivity.service.ts`, Super Admin → Activity) with its channel. Every call to `/api/mcp` is also logged per request in `mcp_call_logs` (`mcp/callLog.ts`; who, which client, tool, redacted arguments, outcome, latency), shown under Call log in the MCP tab (`GET /api/v1/mcp-calls`; flow in `docs/technical/architecture/authentication.md`, MCP Call Log). The connect tab (`Clients/.../SettingsPage/McpConnect`, in Super Admin → Settings and, for Admins, in Settings) lists the signed-in user's tools by sending `tools/list` to `/api/mcp` (`useMcpTools`), so no tool list is kept in the frontend. A client connects with `claude mcp add --transport http verifywise https://<deployment>/api/mcp`, or as a Claude or ChatGPT connector with that URL, and signs in through the browser (OAuth, `mcp/oauth.ts`; flow in `docs/technical/architecture/authentication.md`, MCP Sign-in), or with `--header "Authorization: Bearer <api token>"` for a client without browser sign-in.

### Custom Agents

- **verifywise-explorer** (`.claude/agents/verifywise-explorer.md`) — Codebase explorer agent that finds conventions, patterns, and relevant code for any task. Auto-delegates when implementing features, fixing bugs, or understanding existing functionality. Invoke explicitly with `@verifywise-explorer` or `claude --agent verifywise-explorer`.

---

## Instructions for Claude

**Keep documentation up to date.**

When making changes to the codebase:
- **Core architecture changes** (new patterns, conventions, multi-tenancy, migration rules) → Update this CLAUDE.md or the relevant directory CLAUDE.md
- **Feature-specific changes** (new routes, APIs, middleware, services) → Update the relevant reference doc (see [Detailed References](#detailed-references))

Always update the "Last Updated" date when modifying any CLAUDE.md file.

---

## Frameworks and Extensions

Everything is in this repository. There is no separate plugin repository. The former plugin system and marketplace were removed in August 2026.

| What | Where | Reference |
|------|-------|-----------|
| Core frameworks (EU AI Act, ISO 42001, ISO 27001, NIST AI RMF; ids 1–4), and EU AI Act (organization) (id 29): EU AI Act controls and questions held on the organizational project | Hand-built tables, routes and pages (EU AI Act (organization) uses the EU AI Act ones) | `docs/technical/domains/compliance-frameworks.md` |
| 26 bundled frameworks (SOC 2, GDPR, HIPAA, EN 18286, ...; ids 5–28, 30 and 31) | `Servers/structures/<Name>/*.structure.ts`, registry `Servers/structures/index.ts` | `docs/technical/guides/adding-new-framework.md` |
| 10 extensions (Slack, MLflow, Azure AI Foundry, Model lifecycle, Risk import, Jira Assets, Jira incidents, Dataset bulk upload, Framework import, Copilot usage: every organization, on a deployment with the Microsoft app credentials set; checks the Microsoft 365 Copilot prompts of chosen teams against a list of sensitive uses) | `Servers/extensions/<key>/` + `Clients/src/presentation/pages/Extensions/` (Framework import: `Framework/Components/FrameworkImportModal.tsx`) | `docs/technical/infrastructure/extensions.md` |

---

## Project Overview

VerifyWise is an AI governance platform supporting EU AI Act, ISO 42001, ISO 27001, NIST AI RMF, and 26 more built-in frameworks (SOC 2, GDPR, HIPAA, etc.), plus built-in extensions (integrations an Admin enables per organization).

### Tech Stack

| Layer | Technologies |
|-------|-------------|
| **Frontend** | React 19, TypeScript, Vite, Material-UI 7, Redux Toolkit, React Query |
| **Backend** | Node.js 22, Express.js 4, TypeScript, Sequelize 6 |
| **Database** | PostgreSQL (shared schema, org_id isolation) |
| **Cache/Queue** | Redis + BullMQ |
| **Python Services** | FastAPI, Python 3.12 (EvalServer, AI Gateway) |

### Request Flow

```
Browser → React Component → Redux/React Query → Axios
    ↓
Express Router → Middleware Chain → Controller → Service → Utils → PostgreSQL
```

---

## Authentication & Authorization

### JWT Token Payload

```typescript
interface TokenPayload {
  id: number;              // User ID
  email: string;
  organizationId: number;  // Chosen at login, fixed for the session; null for a pure super admin.
                           // A user can belong to several orgs (organization_members), a role in each.
  tenantId: string;        // Tenant hash
  roleName: string;        // "Admin" | "Reviewer" | "Editor" | "Auditor"
  expire: number;            // Unix timestamp (Date.now() + ms)
}
```

### Roles

| Role ID | Name | Permissions |
|---------|------|-------------|
| 1 | Admin | Full access |
| 2 | Reviewer | Read + approve/reject |
| 3 | Editor | Read + write |
| 4 | Auditor | Read only |

---

## Development Workflow

### Starting Development

```bash
cd Servers && npm install && npm run watch    # Backend + BullMQ worker (Terminal 1)
cd Clients && npm install && npm run dev      # Frontend (Terminal 2)
cd Servers && npm run worker                  # BullMQ worker alone (only if not using `watch`)
cd EvalServer/src && alembic upgrade head && uvicorn app:app --port 8000 --workers 4  # EvalServer (Terminal 4, optional)
```

### Git Workflow

**Always work on a branch — never commit directly to `main`, `master`, or
`develop`.** One branch per feature or fix.

Pushes to `main`, `master` or `develop`, `gh pr merge`, destructive git
commands (`reset --hard`, `clean`, `restore`, `checkout --`, `stash drop`) and
`.env` reads are deny rules in `.claude/settings.json`. Change them there.

```bash
# Branch naming
feature/description    fix/description    docs/description

# Commit format: type(scope): description
# Types: feat, fix, docs, style, refactor, test, chore
feat(auth): add password reset functionality
fix(dashboard): resolve chart rendering issue
```

### PR Checklist

- [ ] Build passes locally (`cd Servers && npm run build` and `cd Clients && npm run typecheck && npm run build`)
      — `typecheck` is not optional: the frontend `build` does not run `tsc`, so type errors pass a green build
- [ ] `npm run format-check` clean in **both** `Servers` and `Clients` — if either
      reports issues, run `npm run format`, then recommit before opening the PR
- [ ] Self-review completed
- [ ] Issue number included
- [ ] No hardcoded values
- [ ] UI elements use theme references
- [ ] Tests written/updated
- [ ] No console.log statements
- [ ] No sensitive data exposed

**Never open a PR without explicit permission.** "Ship it", "go ahead", "looks
good" refer to the work in progress, not to opening a PR. Pushing a branch is
fine unasked; `gh pr create` is not.

---

## Testing

- **Minimum coverage:** 80%
- **Frontend:** `cd Clients && npx vitest run` (Vitest — `npm run test` is `vitest watch` and never exits)
- **Backend:** `cd Servers && npm run test` (Jest — this is `test:unit`; it *excludes* `tests/integration/`, which must be run separately)
- **Changed files only:** `node scripts/claude/check.mjs` runs prettier, typecheck, eslint and the i18n audit of `Clients/` and `Servers/` against `origin/develop` (about 30 s); add `--tests` for the related tests too. Claude Code's push hook runs it without `--tests` (`docs/technical/guides/claude-checks.md`).

---

## Environment

### Required Services

| Service | Default Port | Required |
|---------|-------------|----------|
| PostgreSQL | 5432 | Yes |
| Redis | 6379 | Yes |
| Backend | 3000 | Yes |
| Frontend | 5173 | Yes |
| EvalServer | 8000 | For LLM Evals |
| AI Gateway | 8100 | For LLM governance |

---

## Naming Conventions

| Element | Convention | Example |
|---------|------------|---------|
| Variables/Functions | camelCase | `getUserData`, `isValid` |
| Components/Classes | PascalCase | `UserProfile`, `AuthService` |
| Constants | UPPER_SNAKE_CASE | `MAX_RETRIES` |
| Files (Components) | PascalCase | `UserProfile.tsx` |
| Files (Utilities) | camelCase | `formatDate.ts` |
| Database Tables | snake_case | `user_profiles` |
| API Endpoints | kebab-case | `/api/user-profiles` |

---

## UI Component Patterns

**Prefer VerifyWise components over MUI where one exists.** MUI is a dependency
(`@mui/material`, `@mui/lab`, `@mui/x-charts`, `@mui/x-date-pickers`) and is
fine underneath, but a screen should reach for the house component first so
behaviour stays consistent.

| Need | Use | In use |
|------|-----|--------|
| Modal | `StandardModal` with `useStandardModal` + `onSubmitRef` | ~137 files |
| Dropdown | `CustomizableButton` + `Popover` | ~220 files |
| Search input | `SearchBox` | ~57 files |

Check for an existing pattern before implementing a new one — these are already
used across most of `Clients/src`, so a bespoke version is nearly always a
duplicate.

House UI rules: sentence case for all screen text; colours, corners and fonts
from tokens only (`themes/palette`: `border.*`, `brand.primary`, `radiusPx.*`,
never a hex or `"4px"` typed into a screen — the phase 1 restyle values are
`border.dark` `#D1D5D5`, `radiusPx.sm` 2px, `brand.primary` `#14715B`, and the
classic look stays switchable until January 2027, see
`docs/technical/guides/design-tokens.md`); 34px control height on desktop (buttons,
inputs, selects, search boxes, dropdown triggers). That is the default of the
house components (`CustomizableButton` medium, `Field`, `Select`, `SearchBox`),
so use the defaults and don't force another height per page.

---

## Detailed References

Read the relevant file BEFORE implementing changes in that area:

| When working on... | Read this file |
|---------------------|---------------|
| Adding a new feature (full guide) | `docs/technical/guides/adding-new-feature.md` |
| Adding a new framework (`Servers/structures` registry) | `docs/technical/guides/adding-new-framework.md` |
| Code style (short version) | `docs/technical/guides/code-style.md` |
| Detailed coding standards (TS, React, backend, security, testing) | `CodeRules/README.md` |
| Extensions (built-in integrations: catalog, enablement, gate middleware) | `docs/technical/infrastructure/extensions.md` |
| Shadow AI syslog listener (TCP port 6514, per-source keys, parsers, drop reasons, env vars, Helm/Compose) | `docs/technical/infrastructure/shadow-ai-syslog.md` |
| Change history (Activity tab: which helper to use, who is recorded, transactions, audit ledger) | `docs/technical/infrastructure/change-history.md` |
| Approval workflows | `docs/technical/domains/approvals.md` |
| Agent Control (AI Gateway native tool-call hook, file-write gating, approval, result capture, run correlation, multi-agent wiring) | `docs/technical/domains/agent-control.md` |
| AI Gateway guardrails on prompts and model answers (scope and direction, what an answer check reads, unknown fields, provider labels and how to add one) | `docs/technical/domains/gateway-guardrails.md` |
| Agent Control integrator/developer docs (connect an agent, Claude Code + Cursor, generic contract, API ref) | `shared/user-guide-content/content/developers/` |
| Agent registry (agent skills: versions, review and approval, who sees drafts, second approver switch) | `docs/technical/domains/agent-registry.md` |
| AI Trust Index | `docs/technical/domains/ai-trust-index.md` |
| Readiness scoring (requirements + assessments + evidence) | `docs/technical/domains/readiness.md` |
| Model Risk Management (MRM: bank model-risk governance — tiering, validation, findings, monitoring/ingestion, threshold eval, revalidation triggers, attestation; SR 26-2 / SS1/23 / OSFI E-23) | `docs/technical/domains/mrm.md` |
| Data retention (audit record periods, ledger pruning and checkpoints, daily prune job, AI Gateway auto purge) | `docs/technical/domains/data-retention.md` |
| Outbound webhooks (off per organization until an Admin turns them on, lock order; event capture: event types, merge rules, when an event can be missing, adding a record type; delivery: requests, retries, limits, turning off, cleanup; API: routes, refusals, tests, resending; settings screen) | `docs/technical/infrastructure/webhooks.md` |
| SIEM export (deployment-level audit event stream: sources, event shape, redaction, outputs, delivery, status) | `docs/technical/infrastructure/siem-export.md` |
| AI Detection | `docs/technical/domains/ai-detection.md` |
| Risk management | `docs/technical/domains/risk-management.md` |
| Vendors | `docs/technical/domains/vendors.md` |
| Vendor risk database (VRDB): mirrored official lists, read-through databases, gated sources, the status job, credibility labels, the backfill of the label (maintainer script) | `docs/technical/domains/vendors.md` |
| Policies | `docs/technical/domains/policies.md` |
| Use cases / projects | `docs/technical/domains/use-cases.md` |
| Models / model inventory | `docs/technical/domains/models.md` |
| AI Apps bulk import and bulk assessment (spreadsheet import, questionnaires, worksheets) | `docs/technical/domains/ai-apps-bulk.md` |
| Datasets | `docs/technical/domains/datasets.md` |
| Tasks | `docs/technical/domains/tasks.md` |
| Home queue (`/home` Today tab: "needs your attention" sources, counts, failure semantics, adding a source) | `docs/technical/domains/home-queue.md` |
| Incidents | `docs/technical/domains/incidents.md` |
| Intake forms (AI scoring with rule minimums, suggested risks, assessment job, one-time email, approval risks) | `docs/technical/domains/intake-forms.md` |
| Evidence hub | `docs/technical/domains/evidence.md` |
| Training registry | `docs/technical/domains/training.md` |
| Search | `docs/technical/domains/search.md` |
| Notifications | `docs/technical/domains/notifications.md` |
| Share links | `docs/technical/domains/share-links.md` |
| Dashboard | `docs/technical/domains/dashboard.md` |
| Post-market monitoring | `docs/technical/domains/post-market-monitoring.md` |
| FRIA (Fundamental Rights Impact Assessment) | `docs/technical/domains/fria.md` |
| Compliance frameworks | `docs/technical/domains/compliance-frameworks.md` |
| Observability (OTel metrics + logs → Grafana/Prometheus/Loki) | `docs/technical/infrastructure/observability.md` |
| Web research toolkit (page guard, search engine, research loop) | `docs/technical/infrastructure/web-research.md` |
| Docker & deployment | `docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md` |
| Database schema | `docs/technical/architecture/database-schema.md` |
| Authentication architecture | `docs/technical/architecture/authentication.md` |
| Multi-tenancy architecture | `docs/technical/architecture/multi-tenancy.md` |
| Change notices (what's changed card for restyles and moves; add an entry in every PR that moves or renames a page) | `docs/technical/frontend/change-notice.md` |

> Backend-specific refs (middleware, logging, BullMQ, email, PDF) are in `Servers/CLAUDE.md`.
> Frontend-specific refs (styling, components, design tokens) are in `Clients/CLAUDE.md`.

---

## Additional Resources

- [Code Rules](./CodeRules/README.md) - Detailed coding standards
- [Extensions](./docs/technical/infrastructure/extensions.md) - Built-in extensions architecture
- [Technical Docs](./docs/technical/) - Architecture documentation
- [API Docs](./Servers/swagger.yaml) - OpenAPI specification
- [Agent Roles](./agents/) - AI-assisted development roles
