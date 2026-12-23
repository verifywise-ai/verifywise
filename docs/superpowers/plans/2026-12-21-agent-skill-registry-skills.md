# Agent skill registry, part 1 (skills) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People can record agent skills, have versions approved, and see which agents use them, on the AI agents page.

**Architecture:** Four org-scoped tables, one lifecycle service that owns every rule, a thin v1 controller, and three React screens (list, skill page, review drawer). Visibility is decided in one SQL condition shared by lists, counts and single reads.

**Tech Stack:** Express, Sequelize raw queries, PostgreSQL, React 19, React Query, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-21-agent-skill-registry-design.md`. Teams and Agent Control key links are part 2 and get their own plan.

## Global Constraints

- Every query filters by `organization_id`; every id in a body is checked against the caller's organization.
- Limits: name 1–255, description 1–1,024, content 1–100,000 characters, `source_url` up to 2,000 and `http`/`https` only, tools up to 100 names of up to 255, decision note up to 2,000.
- A skill the caller may not see answers the same 404 body as a missing one.
- An approved version is never updated or deleted by any statement.
- Skill text is rendered as plain text, never as HTML.
- No wording may suggest that approval is enforced on running agents.
- Sentence case; house components; colours and radius from tokens; pixel strings for spacing; new strings in de, fr and es, in the `agentDiscovery` module (Settings text in `settings`, Home text in `homeQueue`).
- Backend messages go through `req.t` with entries in `Servers/locales/{en,de,fr}.json`. Never run `i18n:extract`.
- No buyer, vendor or competitor names in code, commits or docs.
- Tests: never run plain `npx jest <pattern>` in `Servers` (it can wipe the dev database). Unit tests: `./node_modules/.bin/jest --runTestsByPath <file> --maxWorkers=2`. Integration tests: only with `DB_NAME` set to a scratch database. One build or test process at a time.

## Review Focus

1. Two Admins decide the same version at once: one succeeds, the other gets 409 and nothing changes twice (Task 2).
2. A text with Windows line endings or a byte-order mark before the front matter: name and description are still read (Task 4).
3. A long unbroken line or a 100,000-character text on the skill page and in the review drawer: it wraps, and the page stays usable (Task 5).
4. The owner loses `agentSkill.write` or leaves the organization: they can no longer edit, the skill shows "No owner", and Admins can still act (Tasks 1 and 2).
5. A name that differs from an approved one only in case or outer spaces: refused with 409, also when both were drafts and one was approved first (Task 2).

## File Structure

| File | Responsibility |
|---|---|
| `Servers/database/migrations/20261221200000-create-agent-skills.js` | Tables, indexes, row policies, switch column |
| `Servers/domain.layer/interfaces/i.agentSkill.ts` | Types |
| `Servers/utils/agentSkill.utils.ts` | SQL only |
| `Servers/services/agentSkills/agentSkill.service.ts` | Rules: visibility, lifecycle, transactions, history, notices |
| `Servers/services/agentSkills/agentSkill.validation.ts` | Body parsing and limits |
| `Servers/controllers/agentSkill.ctrl.ts`, `Servers/routes/v1/agentSkills.route.ts` | HTTP |
| `Clients/src/domain/interfaces/i.agentSkill.ts`, `Clients/src/application/repository/agentSkill.repository.ts`, `Clients/src/application/hooks/useAgentSkills.ts` | Client data |
| `Clients/src/presentation/pages/AgentDiscovery/AgentRegistryTabs.tsx` | Tab bar shared by the pages |
| `Clients/src/presentation/pages/AgentDiscovery/Skills/{index,SkillTable,SkillFormModal,SkillDetail,SkillReviewDrawer}.tsx` | Screens |
| `Clients/src/presentation/pages/AgentDiscovery/Skills/{parseSkillFrontMatter,lineDiff}.ts` | Pure helpers |

---

### Task 1: Tables, permissions, switch and owner clean-up

**Files:**
- Create: the migration and `i.agentSkill.ts` above
- Modify: `Servers/config/rolePermissions.config.ts`, `Clients/src/application/constants/permissions.ts`, `Servers/config/changeHistory.config.ts`, `Servers/utils/featureSettings.utils.ts`, `Servers/controllers/featureSettings.ctrl.ts`, `Servers/utils/user.utils.ts` (`usersFK` list), `Servers/scripts/orgScope/orgScopedTables.json`, `Servers/scripts/auditTenantIsolationCoverage.ts`, `Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts`
- Test: `Servers/config/__tests__/rolePermissions.config.test.ts`, the feature settings controller test, `Servers/tests/integration/agentSkills.test.ts` (created here)

**Interfaces — Produces:**
- Permission keys `agentSkill.write` (`EDITOR`) and `agentSkill.audit` (`["Admin", "Auditor"]`), module "Agent skills"
- Change history entity `agent_skill` (table `agent_skill_change_history`, key `agent_skill_id`)
- `FeatureSettingsRow.skill_second_approver_required: boolean`
- `type SkillVersionStatus = "draft" | "in_review" | "approved"`; `interface IAgentSkill`, `interface IAgentSkillVersion` with the spec's columns

- [ ] **Step 1:** Write failing tests: the two permission keys resolve for exactly the roles above; `PATCH /feature-settings` accepts `{skill_second_approver_required: true}`, refuses `"yes"` with 400 and refuses an Editor with 403; removing a user from an organization sets `agent_skills.owner_id` to null there and leaves another organization's skill alone.
- [ ] **Step 2:** Run them; expect failures for the missing keys, field and table.
- [ ] **Step 3:** Write the migration in the shape of `20261208090500-create-policy-clauses.js` (transaction, `tenant_isolation` policy on all four tables). Exact constraints:
  - `agent_skill_versions`: `UNIQUE (skill_id, version)`, CHECK on `status`, `revision INTEGER NOT NULL DEFAULT 1`, and `CREATE UNIQUE INDEX uq_agent_skill_open_version ON verifywise.agent_skill_versions (skill_id) WHERE status <> 'approved'`
  - `agent_skills`: `CREATE UNIQUE INDEX uq_agent_skill_approved_name ON verifywise.agent_skills (organization_id, lower(name)) WHERE current_version_id IS NOT NULL`; the `current_version_id` foreign key is added after the versions table exists, with no cascade
  - `agent_skill_links`: `UNIQUE (skill_id, agent_primitive_id)`, index on `(organization_id, agent_primitive_id)`
  - `agent_skill_change_history`: the columns of `evidence_hub_change_history`, cascade from the skill
  - `ALTER TABLE verifywise.feature_settings ADD COLUMN IF NOT EXISTS skill_second_approver_required BOOLEAN NOT NULL DEFAULT false`
  - `down` drops all of it, the self-referencing foreign key first
- [ ] **Step 4:** Add the keys, entity config, setting (utils default, controller validation, "No valid fields" check), `usersFK` entry `{ table: "agent_skills", fields: ["owner_id"] }` and the three registries.
- [ ] **Step 5:** Run migration up, down, up on the scratch database, then the tests; expect PASS. Run `npm run build` in `Servers`.
- [ ] **Step 6:** Commit `feat(agents): add tables, permissions and the second approver switch for agent skills`.

### Task 2: Skill rules and API

**Files:**
- Create: `agentSkill.utils.ts`, `agentSkill.service.ts`, `agentSkill.validation.ts`, `agentSkill.ctrl.ts`, `agentSkills.route.ts`, `Servers/services/agentSkills/__tests__/agentSkill.validation.test.ts`, `Servers/tests/integration/tenant-isolation/agent-skills.isolation.test.ts`
- Modify: `Servers/routes/v1/index.ts`, `.github/workflows/backend-checks.yml` (add `agentSkills` to the integration allowlist; other files do not run in CI), `Servers/locales/*.json`
- Test: `Servers/tests/integration/agentSkills.test.ts`

**Interfaces:**
- Consumes: Task 1's types, keys and entity
- Produces:
```ts
interface SkillViewer { userId: number; organizationId: number; canWrite: boolean; canAudit: boolean; canAdmin: boolean }
// service, all throw NotFoundException | ConflictException | ForbiddenException | ValidationException
listSkills(v, filters: { search?: string; status?: "approved" | "in_review" | "draft" | "retired"; ownerId?: number; agentId?: number }): Promise<SkillListItem[]>
getSkill(v, id): Promise<SkillDetail>   // skill, versions the viewer may see, agents, allowed: string[]
createSkill(v, body); updateSkill(v, id, { name?, owner_id? })
startVersion(v, id); updateDraft(v, id, versionId, body & { revision }); discardDraft(v, id, versionId)
submitVersion | withdrawVersion | approveVersion(v, id, versionId, { revision }); sendBackVersion(v, id, versionId, { revision, note })
retireSkill(v, id); restoreSkill(v, id); setSkillAgents(v, id, agentIds: number[]); getSkillHistory(v, id, limit, offset)
countSkillsInReview(organizationId): Promise<number>
```
- `allowed` lists what this viewer may do now: `edit`, `submit`, `withdraw`, `discard`, `approve`, `send_back`, `new_version`, `rename`, `change_owner`, `set_agents`, `retire`, `restore`, `view_history`. When only the second-approver rule stops an approval, `approve` is absent and `approve_blocked_reason: "second_person"` is set. The client shows buttons from this list and repeats no rule.

- [ ] **Step 1:** Write failing validation tests at each limit (accepts the limit, refuses one more), `javascript:` and `ftp:` URLs refused, tools trimmed and de-duplicated, name trimmed.
- [ ] **Step 2:** Write failing integration tests:
  - create → submit → approve makes version 1 current; `startVersion` copies it as version 2, and version 1 stays current until 2 is approved
  - each action from each wrong state answers 409; a stale `revision` answers 409 for save, submit, approve and send back; send back without a note answers 400
  - two parallel approvals: one 200, one 409, one "approved" history entry
  - an SQL-level check that the approved row's `content` and `updated_at` are unchanged after every refused call
  - visibility per role for a draft: owner, creator, Admin and Auditor see it; another Editor and a Reviewer get 404 on the skill and history, and it is missing from their list
  - once approved, a Reviewer sees the approved version only, with approver and date, and 404 on history; the Auditor sees history and gets 403 on every write
  - an owner whose role lost `agentSkill.write` can read their draft and gets 403 on edit
  - switch on: whoever created, last edited or submitted gets 403 on approve and can still send back; another Admin can approve; switch off: self-approval works
  - names: two hidden drafts may share a name; `" Fraud Check "` against approved `fraud check` answers 409 on create, rename and approve
  - only an Admin renames after the first approval; only an Admin changes the owner, who must be a member of the organization
  - discarding the only draft removes the skill; discarding version 2 keeps version 1; an approved version answers 409
  - retire turns a version in review into a draft, blocks every write except restore, and keeps links; a never-approved skill cannot be retired
  - agents: refused for a skill with no approved version; an unknown id answers 400
- [ ] **Step 3:** Write the isolation test in the shape of `policy-clauses.isolation.test.ts`: every route answers 404 to the other organization, and foreign `owner_id` and agent ids are refused.
- [ ] **Step 4:** Run them; expect failures.
- [ ] **Step 5:** Implement. Decisions:
  - One exported SQL fragment `SKILL_VISIBLE_CONDITION` (`current_version_id IS NOT NULL OR owner_id = :viewerId OR created_by = :viewerId OR :seesAll`), used by list, single read and count. `seesAll` is `canAdmin || canAudit`.
  - Every write runs in a transaction that first takes `SELECT … FOR UPDATE` on the skill row; version updates also carry `AND status = … AND revision = :revision` and raise `revision`.
  - The unique index violation on approval is mapped to 409 with "Another approved skill already uses this name. Send it back or rename it."
  - History uses `recordEntityChange` inside the transaction. Content changes are recorded as "Text changed (version N)".
  - Writes: `authorize("agentSkill.write")` or `authorize("agentDiscovery.admin")` on the route, ownership in the service. An owner or creator action needs `canWrite`; Admins act through `canAdmin`.
- [ ] **Step 6:** Run all tests of this task; expect PASS. Run `npm run build`, `npm run generate:swagger`, `npm run generate:endpoints`.
- [ ] **Step 7:** Commit `feat(agents): add the agent skills API with versions and approval`.

### Task 3: Home count and decision notice

**Files:**
- Modify: `Servers/services/homeQueue/counts.ts`, `Servers/domain.layer/interfaces/i.homeQueue.ts`, `Servers/domain.layer/interfaces/i.notification.ts` (`AGENT_SKILL = "agent_skill"`), `Servers/services/inAppNotification.service.ts` (`buildEntityUrl` → `/agent-discovery/skills/:id`), `agentSkill.service.ts`, `Clients/src/domain/types/homeQueue.types.ts`, `CountsStrip.tsx`, `Clients/src/i18n/modules/homeQueue.ts`, any client map keyed by notification entity type
- Test: `Servers/services/homeQueue/__tests__/counts.test.ts`, `CountsStrip` test, `agentSkills.test.ts`

**Interfaces — Consumes:** `countSkillsInReview`. **Produces:** count id `skillsToReview`, label "Skills to review", path `/agent-discovery/skills?status=in_review`.

- [ ] **Step 1:** Write failing tests: the count is present with `agentDiscovery.admin` and absent without it; it excludes retired skills and other organizations. Approve and send back call `notifyReviewApproved` / `notifyReviewRejected` once for the submitter, after the commit, and not when the submitter decided it; a failing notification leaves the decision in place.
- [ ] **Step 2:** Run them (FAIL), implement, run again (PASS).
- [ ] **Step 3:** Commit `feat(agents): show skills to review on Home and notify the submitter`.

### Task 4: Skills tab and form

**Files:**
- Create: client interface, repository, hooks, `AgentRegistryTabs.tsx`, `Skills/index.tsx`, `SkillTable.tsx`, `SkillFormModal.tsx`, `parseSkillFrontMatter.ts`, tests beside them in `__tests__`
- Modify: `AgentDiscovery/index.tsx` (tab bar only), `Clients/src/application/config/routes.tsx`, `Clients/src/i18n/modules/agentDiscovery.ts`

**Interfaces:**
- Consumes: Task 2's API and `allowed`
- Produces: `parseSkillFrontMatter(text: string): { name?: string; description?: string }`; `<AgentRegistryTabs active="agents" | "skills" />`; `<SkillFormModal open skill? version? onClose onSaved />`

- [ ] **Step 1:** Write failing tests. Front matter: plain, quoted values, `\r\n`, a leading byte-order mark, no closing `---` (returns `{}`), `name` below the block (ignored). Form: pasting fills only empty fields; the server's 409 text is shown and input is kept; a double click submits once. List: columns and filters from the spec, `?status=in_review` applied from the address, "Add skill" only with `agentSkill.write`, empty state, load error with retry.
- [ ] **Step 2:** Run with `npx vitest run <files> --maxWorkers=2`; expect FAIL.
- [ ] **Step 3:** Implement. Routes `/agent-discovery/skills` and `/agent-discovery/skills/:id` come before `/agent-discovery/:id`. Text under the content field: "Don't include passwords, keys or other secrets. Once approved, everyone in your organization can read this text."
- [ ] **Step 4:** Run again plus the existing `AgentDiscovery` tests; expect PASS. Run `npm run typecheck` and `npm run i18n:audit:strict`.
- [ ] **Step 5:** Commit `feat(agents): add the Skills tab and skill form`.

### Task 5: Skill page, review drawer, agent card and settings switch

**Files:**
- Create: `SkillDetail.tsx`, `SkillReviewDrawer.tsx`, `lineDiff.ts`, tests
- Modify: `AgentDetail/index.tsx` ("Skills" card; part 2 renames it), `SettingsPage/Features/index.tsx`, `featureSettings.repository.ts`, `useFeatureSettings.ts`, `Clients/src/i18n/modules/{agentDiscovery,settings}.ts`

**Interfaces — Produces:** `diffLines(before: string, after: string): { type: "same" | "added" | "removed"; text: string }[]`

- [ ] **Step 1:** Write failing tests. `diffLines`: equal, added, removed, changed line, empty before, `\r\n` equal to `\n`, and two different 100,000-character texts finish within a second. Skill page: buttons follow `allowed`; versions and history appear only when allowed; an HTML string in the text shows as text; the source link has `rel="noopener noreferrer"`; "No owner" and "Retired" states. Review: Send back needs a note; the comparison appears from version 2; a 409 reloads the version and says it changed; `second_person` disables Approve with "Your organization requires a second person to approve skills." Agent page: lists linked skills, marks retired ones, and still renders when the skills request fails. Settings: the switch saves and returns to its old state on error.
- [ ] **Step 2:** Run (FAIL).
- [ ] **Step 3:** Implement. `diffLines` trims the common start and end, then runs a longest-common-subsequence on the rest, and falls back to "all removed, all added" when the remaining lines multiply to more than 4,000,000. Text blocks use `white-space: pre-wrap; overflow-wrap: anywhere` with a maximum height and scroll. The page says under the status: "Approval is a record. It doesn't stop an agent from loading another skill."
- [ ] **Step 4:** Run again plus existing `AgentDetail` and settings tests; expect PASS. Run typecheck and the strict i18n audit.
- [ ] **Step 5:** Commit `feat(agents): add the skill page, review and second approver setting`.

### Task 6: Documentation and full gates

**Files:**
- Create: `docs/technical/domains/agent-registry.md`
- Modify: `shared/user-guide-content/content/ai-governance/agent-discovery.ts`, the Home and settings guide articles, `CLAUDE.md` (reference row, date), `docs/technical/domains/home-queue.md`, `docs/technical/domains/notifications.md`

- [ ] **Step 1:** Write the docs. The guide covers adding, reviewing, versions, retiring, who sees what, the switch, and that approval is a record. Do not run prettier on `shared/`.
- [ ] **Step 2:** Run every gate: `Servers` build, format-check, unit suite (`NODE_OPTIONS=--max-old-space-size=6144`, two workers) and the two integration files; `Clients` typecheck, build, format-check, strict i18n audit and `npx vitest run --maxWorkers=2`; `node scripts/claude/check.mjs`; Semgrep 1.178.0 on the changed files. All pass, or the failure is shown to exist on `develop`.
- [ ] **Step 3:** Use the feature in a running app as Editor, Admin, Reviewer and Auditor: add, submit, send back, resubmit, approve, new version, compare, link an agent, retire, restore. Check the Agents tab, agent page and sync still work, and a narrow window.
- [ ] **Step 4:** Commit `docs(agents): document the skill registry`. Then `/code-review` on the full range, fix, push, open the pull request.
