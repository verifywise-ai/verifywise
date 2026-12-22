# Agent and skill registry: skills, teams and the Agent Control link

Date: 2026-12-21 · Status: design settled with the user 2026-12-21

## Why

Enterprise buyers ask for one permissioned place to catalogue and share custom
agents, reusable skills and multi-agent teams. The AI agents page covers agents
only. Skills and teams cannot be recorded at all, and an agent's inventory
record is not connected to the key it acts with, so nobody can go from "who
owns this agent" to "what did it do".

A **skill** here is packaged instructions and tools that an agent loads into
its context, usually a `SKILL.md` file. VerifyWise records and approves skills.
It does not run agents and does not install skills into them.

## Goals

1. Record a skill with its owner, text, source, tools and the agents that use it.
2. Keep fixed, numbered versions, and show others only approved ones.
3. Record a team of agents, with who leads it.
4. Connect an inventory agent to its Agent Control keys and show its activity.
5. Find agents, skills and teams on one page.

## Non-goals

- Sharing with chosen departments or groups (roadmap).
- Syncing agents or skills from a cloud registry or a Git repository (roadmap).
- Hosting packages (ZIP files, scripts), installing skills, or serving them to
  agents at run time.
- A security scanner, a visual agent map, semantic search, a public marketplace.
- Rules about which agent may call which. Teams only record membership; the
  agent-to-agent rules are a separate task that can build on them.
- Changing how agents are added, synced or reviewed.

## Anti-goals

- Wording that suggests approval is enforced at run time. Approving a skill
  here does not stop an agent from loading another one.
- An approved version whose text can change afterwards.
- A draft visible to people who should not see it, through any endpoint.

## Approaches

| Decision | Options | Choice |
|---|---|---|
| Where skills live | (a) Another `primitive_type` in `agent_primitives`. Little code, but that table is built for synced agents: no versions, and Admin-only writes. (b) Own tables | **(b)** |
| Approval | (a) The configurable approval workflows: multi-step, but a new entity type and far more to build. (b) Submit, then approve or send back, as MCP servers do today | **(b)**. The workflow engine can be added later |
| Teams | (a) Free links between any two agents. (b) A named team with members and a lead | **(b)**: it is what buyers ask for, and simpler to read |
| Key link | (a) One key column on the agent. (b) A link table, several keys per agent | **(b)**: replacing a key would otherwise lose the older activity |

The user approved the five features and the exclusions on 2026-12-21. The
choices in this table are the author's.

## Design

### 1. Data

One backend migration per pull request. Every table has `organization_id` and the
`tenant_isolation` policy, and is registered where new tenant tables must be
(`tenantIsolation.registry.ts`, `orgScopedTables.json`,
`auditTenantIsolationCoverage.ts`).

**`agent_skills`**: `id`, `organization_id`, `name` (1–255; unique per
organization, ignoring case, among skills that have an approved version),
`owner_id` (user, or null), `current_version_id` (the approved version others see, null until the
first approval), `retired_at`, `retired_by`, `created_by`, `created_at`,
`updated_at`.

**`agent_skill_versions`**: `id`, `organization_id`, `skill_id` (cascade),
`version` (1, 2, 3…, unique per skill), `status` (`draft`, `in_review`,
`approved`), `description` (1–1,024), `content` (the `SKILL.md` text, 1–100,000
characters), `source_url` (optional, `http` or `https` only, up to 2,000),
`tools` (text array, up to 100 names of up to 255), `created_by`,
`submitted_by`, `submitted_at`, `decided_by`, `decided_at`, `decision_note`
(up to 2,000), `updated_by`, `renamed_by` (who last renamed the skill while the
version was open), `revision` (integer, raised by one on every write except
renaming the skill while the version is a draft),
`created_at`, `updated_at`.
A partial unique index allows one version per skill that is not approved.

**`feature_settings`** gets `skill_second_approver_required` (boolean, not null,
default false).

**`agent_skill_links`**: `organization_id`, `skill_id`, `agent_primitive_id`,
unique together, both cascade.

**`agent_teams`**: `id`, `organization_id`, `name` (1–255, unique per
organization ignoring case), `purpose`
(up to 5,000), `owner_id`, `created_by`, `created_at`, `updated_at`.

**`agent_team_members`**: `organization_id`, `team_id` (cascade),
`agent_primitive_id` (cascade), `role` (`lead` or `member`), unique per team and
agent. A partial unique index allows at most one lead per team.

**`agent_primitive_keys`**: `organization_id`, `agent_primitive_id` (cascade),
`agent_key_id`. A key belongs to at most one agent. `agent_key_id` has no
foreign key, because the gateway's own migrations create
`ai_gateway_mcp_agent_keys`; `policy_clauses` does the same. Reads join the key
table by organization, so a link to a deleted key is not shown. A revoked key
keeps its activity. Deleting a revoked key removes that connection for good,
because the gateway then clears the key from its log rows; the guide says to
revoke a key, not delete it, when its activity should stay with the agent.

**`agent_skill_change_history`**, **`agent_team_change_history`**: the tables
the shared change history needs for each entity. As with the other history
tables, the rows go when the skill or team is deleted, and the audit ledger
keeps the entries when it is on. An approved skill cannot be deleted, so its
history is never lost that way. An organization's own audit retention period
does prune `agent_skill_change_history`, as it does every change history table.
The version rows are not pruned: they keep who approved each version and when.

**Owners who leave.** A user can belong to several organizations, so leaving one
does not always delete the account. `agent_skills.owner_id` and
`agent_teams.owner_id` are added to `clearOrganizationReferencesToUser`
(`Servers/utils/user.utils.ts`). A record without an owner shows "No owner".
Deleting an account clears who submitted and who approved on the version rows.
The dates stay, and history entries keep the names written in them.

### 2. Skill lifecycle

```
create -> draft -> submit -> in review -> approve -> approved (current)
            ^                    |
            +---- send back -----+   (a note is required)
            +---- withdraw ------+
draft -> discard
approved -> new version (a draft copied from the current one)
approved skill -> retire <-> restore
```

- A new version gets the highest existing number plus one. A discarded number is
  used again: it was never approved.
- Only a draft can be edited. An approved version is never changed: the update
  statement itself requires `status = 'draft'`.
- While a new version is a draft or in review, the approved one stays current.
- Approving locks the skill row, sets the version to approved and moves
  `current_version_id` in one transaction. A decision on a version that is no
  longer in review answers 409.
- Saving, submitting, discarding, withdrawing, approving and sending back all
  send the `revision` the person read. If it differs, the answer is 409, so
  nobody approves or discards text they have not seen and two editors cannot
  overwrite each other. A counter is used
  because database timestamps are finer than the ones JavaScript sends back.
- A draft can be discarded, which deletes that version row. If it was the
  skill's only version, the skill goes with it. A version in review has to be
  withdrawn or sent back first. An approved version cannot be deleted.
- Only a skill with an approved version can be retired, so retiring never
  reveals a hidden draft. Retiring keeps the versions and links, hides the skill
  from the default list, and turns a version in review back into a draft.
  Nothing, linked agents included, can be edited, started, submitted or approved
  until it is restored.
- An approved skill can only be retired, never deleted, so the record survives.
- Names: hidden drafts may share a name, so creating one never reveals another.
  A name already used by an approved or retired skill is refused on create and
  rename, and checked again on approval (409, "send it back or rename it").

### 3. Who can do what

New permissions `agentSkill.write` (Admin and Editor by default) and
`agentSkill.audit` (Admin and Auditor by default, read only). Both can be
granted to custom roles. Approval, teams and key links use the existing
`agentDiscovery.admin` (Admin by default).

| Action | Who |
|---|---|
| See approved and retired skills, teams, key links | Everyone signed in to the organization |
| See drafts, versions in review, decision notes and the change history | The skill's owner, its creator, `agentDiscovery.admin`, `agentSkill.audit` |
| Create a skill | `agentSkill.write` |
| Edit a draft, submit, withdraw, start a version, discard a draft, set the agents that use it, rename before the first approval | Owner or creator with `agentSkill.write`, or `agentDiscovery.admin` |
| Approve, send back, retire, restore, change the owner, rename after the first approval | `agentDiscovery.admin` |
| Create, edit, delete teams; link keys | `agentDiscovery.admin` |

An Admin may approve a skill they submitted, so an organization with one Admin
can still work. The history shows both names. The organization switch "Require a
second person to approve skills" (off by default, Admins only, in Settings)
changes that: whoever created, last edited or submitted a version, or last
renamed the skill while that version was open, cannot approve it (403 with the
reason, and the button is disabled with the same text). Sending back is always
allowed. The switch is read when the decision is made, so it also
covers versions already in review.

Someone who may not see a draft gets the same 404 as for a skill that does not
exist. Counts and lists leave out what the caller may not see. Everyone else
sees the approved versions with who approved each one and when, in place of the
change history. Skill history gets its own route so that it follows the skill's
visibility. Team history is open to everyone.
The audit ledger also holds draft changes; only people allowed to read the
ledger see those (Admins by default), which is intended.

"Admin" in the rest of this document means whoever holds `agentDiscovery.admin`.

### 4. API

New routers in `routes/v1/`. The existing `/api/agent-primitives` mount is frozen
and stays as it is; the new key-link routes go into a v1 router.

- `GET /agent-skills` (search, status, owner, agent), `GET /agent-skills/:id`
  (the skill, the versions the caller may see, its agents)
- `POST /agent-skills` (skill and first draft)
- `PATCH /agent-skills/:id` (name and owner, by the rules above)
- `POST /agent-skills/:id/versions`, `PATCH | DELETE /agent-skills/:id/versions/:versionId`
- `POST /agent-skills/:id/versions/:versionId/submit | withdraw | approve | send-back`
- `POST /agent-skills/:id/retire | restore`, `GET /agent-skills/:id/history`
- `PUT /agent-skills/:id/agents` (the full list of agent ids)
- `GET | POST /agent-teams`, `GET | PATCH | DELETE /agent-teams/:id`
  (members are sent as a full list)
- `GET | PUT /agent-primitives/:id/agent-keys` (the full list of key ids)

Every id in a body is checked against the caller's organization. Only a skill
with an approved version that is not retired can be linked to an agent;
existing links stay when a skill is retired, and are shown as retired. The links
record what is in use, so they need no approval, and an agent in any review
state can be linked. They point at the skill, not at one version: VerifyWise
cannot know which version an agent has loaded. A revoked key can be linked, to keep its past activity. Linking
a key that belongs to another agent answers 409 and names that agent. A team
is saved with 1 to 50 members; a lead is optional. Deleting an agent removes it
from its teams and never blocks, so a team can end up with no lead or no
members. It stays and shows "No lead" or "No members".

### 5. History

Skills and teams use the shared change history (`changeHistory.config.ts`), so
entries reach the audit ledger as other entities' do. Recorded: create, every
field change, submit, withdraw, approve, send back with its note, retire,
restore, discard, delete, and changes to linked agents or members. The skill text is
recorded as "text changed" with the version number, not copied: the version row
holds it. Key links go into the agent's existing `agent_audit_log`.

### 6. Screens

The **AI agents** page (`/agent-discovery`) gets a `TabBar`: Agents, Skills,
Teams, each with its own search. The Agents tab is today's page, unchanged. The
sidebar item and existing links stay. The tabs have their own addresses,
`/agent-discovery/skills` and `/agent-discovery/teams`, which must be matched
before `/agent-discovery/:id`. The Teams tab arrives with the second pull request.

- **Skills tab:** table with name, owner, status, current version, number of
  agents and last update. Filters for status, owner and agent. "Add skill" for
  those who may create one.
- **Skill page** (`/agent-discovery/skills/:id`): description, owner, tools,
  source link, the text with a Copy button, the agents that use it, versions
  and history. The main button follows the state: Submit for review, Review, or
  New version. The text is shown as plain text, never as HTML.
- **Review:** a drawer with the submitted fields and text, Approve, and Send back
  with a note. From the second version on, it marks the lines that differ from
  the current version, so a small change in a long text is not missed.
- **Decision notice:** the person who submitted gets the existing "Review
  approved" or "Changes requested" notification, unless they decided it
  themselves.
- **Add or edit skill:** pasting a `SKILL.md` that starts with `name` and
  `description` front matter fills in those two fields if they are empty. A
  line under the text says not to include passwords or keys.
- **Teams tab:** table with name, purpose, lead, members and owner. Adding and
  editing happen in a `StandardModal`; a row opens a drawer with the members,
  each linking to its agent page.
- **Agent page:** a "Skills and teams" card, and an "Agent Control activity"
  card. The activity card has a row per linked key with calls, denied calls and
  last activity over 30 days, and opens the existing `AgentActivityDrawer`.
  With no key: "No Agent Control key linked", plus "Link key" for Admins. If
  the gateway cannot be reached, the card says so and the rest of the page works.
  The drawer's texts are in the `aiGateway` translation module, which
  `/agent-discovery` does not load today, so the route has to load them.
- **Home page:** a "Skills waiting for review" count next to the agent one,
  shown only to Admins. It is a count, not a queue item: queue items need a named
  person, and any Admin can review a skill.

All text in sentence case, with de, fr and es translations.

### 7. Documentation

User guide article `ai-governance/agent-discovery` updated and mirrored to the
website after the merge. New `docs/technical/domains/agent-registry.md`, listed
in `CLAUDE.md`. Swagger regenerated. A What's new entry at the next release.

## Testing

- Unit: each lifecycle step from each state, the permission table, field
  limits, front matter parsing.
- Integration, real database: tenant isolation for all eight tables; ids from
  another organization refused in every body; two approvals at the same time;
  approving text that changed since it was read; an approved version cannot be
  edited; drafts missing from lists, counts, history, name conflicts and direct
  reads for other users; an owner removed from the organization is cleared.
- Frontend: tabs, buttons per state and role, gateway unavailable, empty lists.
- After changing it: the agent list, agent page, review drawer and Azure sync
  still work, since they share the page and the `agent_primitives` table.

## Delivery

Two pull requests, each usable alone:

1. Skills: data, lifecycle, permissions, tab, skill page and review, Home count,
   decision notice, guide (four tables).
2. Teams, key links, the two agent page cards, guide (four tables). The skills
   part of the "Skills and teams" card ships with the first pull request.

## Decisions by the user, 2026-12-21

1. No group sharing now. It stays a non-goal.
2. Approving your own skill is allowed, with an organization switch, off by
   default, that requires a second person.
3. Auditors can read drafts, decision notes and the change history of every
   skill, and change nothing.

## Left to the builder

File layout, query shapes, column widths, exact error texts, and the order of
work inside each pull request.
