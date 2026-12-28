# Agent registry: skills

> **Last Updated:** 2026-12-22

## Overview

The AI agents page (`/agent-discovery`) has two tabs, Agents and Skills. This document covers skills.

A skill is a set of instructions, usually a `SKILL.md` file, that an agent loads into its context. The registry stores the text of each skill in numbered versions, with an owner, the tools it uses, a source link and the agents that use it. A version is written as a draft, submitted, and then approved or sent back.

**Approval is a record. It is not enforced on running agents.** VerifyWise does not install skills or serve them to agents, and an agent can load a skill that was never approved. The skill page says so. Keep any new text on these screens in line with this.

Design: `docs/superpowers/specs/2026-12-21-agent-skill-registry-design.md`. Teams of agents and links from an agent to its Agent Control keys are planned as part 2 and are not built.

| Layer | Where |
|-------|-------|
| Routes | `Servers/routes/v1/agentSkills.route.ts` |
| Handlers | `Servers/controllers/agentSkill.ctrl.ts` |
| Request bodies, filters and limits | `Servers/services/agentSkills/agentSkill.validation.ts` |
| Rules, transactions, notices | `Servers/services/agentSkills/agentSkill.service.ts` |
| Queries | `Servers/utils/agentSkill.utils.ts` |
| Types | `Servers/domain.layer/interfaces/i.agentSkill.ts`, client copy in `Clients/src/domain/interfaces/i.agentSkill.ts` |
| Migrations | `20261221200000-create-agent-skills.js`, `20261221213751-agent-skill-notification-entity-type.js` |

## Tables

All four tables have `organization_id` and the `tenant_isolation` row level security policy.

| Table | Holds |
|-------|-------|
| `agent_skills` | Name, `owner_id`, `current_version_id`, `retired_at`, `retired_by`, `created_by`. `current_version_id` is the approved version everyone sees, null until the first approval |
| `agent_skill_versions` | `version`, `status` (`draft`, `in_review`, `approved`), `description`, `content`, `source_url`, `tools`, who created, last edited, submitted and decided it, who renamed the skill while the version was open (`renamed_by`), `decision_note`, `revision` |
| `agent_skill_links` | The agents (`agent_primitives`) recorded as using a skill. A link names the skill, not a version |
| `agent_skill_change_history` | The shared change history columns |

`feature_settings.skill_second_approver_required` (default false) holds the [second approver switch](#second-approver-switch).

What the database itself guarantees:

- Versions, links and history point at `(id, organization_id)` of the skill, and links also at that of the agent, so no row can refer to another organization. The migration adds a unique index on `agent_primitives (id, organization_id)` for this.
- `current_version_id` must be a version of the same skill. That the version is approved is up to the service.
- `uq_agent_skill_open_version` allows one version per skill that is not approved. This document calls it the open version.
- `uq_agent_skill_approved_name` keeps names unique per organization, ignoring case, among skills with an approved version.
- Deleting a skill deletes its versions, links and history. Deleting an agent deletes its links and keeps the skill.

Limits, checked in `agentSkill.validation.ts` and again in the client form: name 255 characters, description 1,024, skill text 100,000, source link 2,000 (`http` or `https` only), 100 tools of up to 255 characters each, decision note 2,000.

### People who leave

- Removing someone from the organization clears `owner_id` on the skills they own there (`clearOrganizationReferencesToUser` in `Servers/utils/user.utils.ts`). The skill then shows "No owner", and its history gets an entry recorded as the system's (see [Removing a user](../infrastructure/change-history.md#removing-a-user)).
- Deleting an account sets the user columns of these tables to null. On version rows this includes who submitted and who approved. The dates stay, and the page shows "Approved on" with the date and no name. History entries lose the link to the person who made the change, but names written in an entry (the submitter and approver of an approval, an old or new owner) are text and stay.

## Lifecycle

```
create -> draft -> submit -> in review -> approve -> approved (current)
            ^                    |
            +---- send back -----+   (a note is required)
            +---- withdraw ------+
draft -> discard
approved skill -> new version (a draft copied from the current version)
approved skill -> retire <-> restore
```

`ACTIONS` in `agentSkill.service.ts` is the only place that says who may take a step and from which state. Writes check it, and `allowed` in the skill detail is computed from it, so the client shows its buttons without repeating a rule. Add or change a rule there.

"Editor" below means `agentDiscovery.admin`, or `agentSkill.write` held by the skill's owner or creator. "Admin" means `agentDiscovery.admin`.

| Action | Who | Allowed when |
|--------|-----|--------------|
| `edit`, `submit`, `discard` | Editor | The open version is a draft |
| `withdraw` | Editor | The open version is in review |
| `approve`, `send_back` | Admin | The open version is in review |
| `new_version` | Editor | There is no open version |
| `rename` | Editor before the first approval, Admin after it | Any time |
| `change_owner` | Admin | Any time |
| `set_agents` | Editor | The skill has an approved version |
| `retire` | Admin | The skill has an approved version |
| `restore` | Admin | The skill is retired |
| `view_history` | Whoever sees the drafts, see [Visibility](#visibility) | Any time, retired included |

While a skill is retired, only `restore` and `view_history` are possible. A step the state does not allow answers 409, one the person may not take answers 403.

Creating a skill needs `agentSkill.write` or `agentDiscovery.admin`. The creator becomes the owner.

On the skill page, **Edit**, **Restore** and the next step (**Submit for review**, **Review** or **New version**) are buttons. **Rename**, **Change owner**, **Withdraw from review**, **Discard draft** and **Retire skill** are under **More actions**. While the viewer can edit a draft, **Rename** is left out there, because the name is a field of the **Edit** form.

- **Approve** sets the version to approved and moves `current_version_id` in one transaction. Until then the earlier approved version stays current.
- **An approved version never changes.** The update statements name the status they expect (`draft` or `in_review`), so none of them matches an approved row. Only the foreign keys change one, when an account is deleted.
- **Submit** clears the decision and note of an earlier round. The history keeps them.
- **Discard** deletes the draft. If it was the only version, the skill is deleted with it. The next version takes the discarded number again.
- **Retire** hides the skill from the default list, keeps versions and links, and turns a version in review back into a draft. An approved skill cannot be deleted.
- **Save without a change** writes nothing: the revision and the last editor stay as they were.

### Permissions

| Key | Held by default | Gives |
|-----|-----------------|-------|
| `agentSkill.write` | Admin, Editor | Create skills, and work on the ones you own or created |
| `agentSkill.audit` | Admin, Auditor | Read every draft, decision note and history |
| `agentDiscovery.admin` | Admin | Everything above, plus approve, send back, retire, restore, change the owner and rename an approved skill |

Custom roles can hold each of them. Routes that several of these keys open carry only `authenticateJWT`, because `authorize()` takes one key. The service answers 403 there. Approve, send back, retire and restore use `authorize("agentDiscovery.admin")`.

## Visibility

A person sees the drafts of a skill, its versions in review, decision notes and history if they are its owner or creator, or hold `agentDiscovery.admin` or `agentSkill.audit`. The owner and creator need no write permission to read.

Everyone else in the organization sees approved and retired skills with their approved versions, and who approved each one and when. They do not see that a newer version is open.

- A skill the caller may not see answers 404, the same as a skill that does not exist. So does `/history` for someone who sees only the approved versions.
- The list, its search and its filters leave out what the caller may not see. `SKILL_VISIBLE_CONDITION` and the join of the open version in `listSkillsQuery` do this in SQL.
- The history has its own route so that it follows the skill's visibility.
- Request logs carry ids and no skill names.

The list hides retired skills unless `status=retired` or an agent filter is given. An agent keeps its links to retired skills, and its page marks them "Retired".

## Revision checks and locking

- Every write runs in a transaction that first locks the skill row (`FOR UPDATE`), so two people acting on one skill run one after the other. Changing the owner locks the new owner's membership row before the skill row, in the order that removing a member takes the two locks.
- `revision` on a version rises with every write to it. Save, submit, discard, withdraw, approve and send back send the revision the person read. A different one answers 409, so nobody approves or discards text they have not seen and two editors cannot overwrite each other.
- A rename sets `renamed_by` on the open version and leaves `updated_by`, the last editor of the text, as it was. It also raises the revision of a version in review: the name is part of what gets approved, so an open review has to be read again. A draft keeps its revision, because the form saves the name first and then the draft with the revision it holds. Sending the same name changes nothing.
- The review drawer keeps the version and revision it opened with. After a refusal it loads the skill again and says whether the version changed or is no longer in review.
- Discard sends the revision in the query string (`?revision=`), because the request has no body. The page sends the one shown when the confirmation opened, even if the skill loaded again behind it.

## Names

Drafts of skills that were never approved may share a name, so creating one does not reveal another. A name that an approved or retired skill uses is refused on create and rename, and checked again on approval (409, "Send it back or rename it"). The comparison ignores case and the spaces around the name.

## Second approver switch

Settings > Features > "Require a second person to approve skills", off by default. With it on, whoever created, last edited or submitted a version, or last renamed the skill while that version was open, cannot approve it (403). The person who starts a new version counts as its creator. Withdrawing, sending back and submitting again keep `renamed_by`; a new version starts without it. Sending back is always allowed.

The switch is read when the decision is made, so it also covers versions already in review. When it is the only thing that stops an approval, the detail leaves `approve` out of `allowed` and sets `approve_blocked_reason: "second_person"`. The drawer then shows a disabled Approve button with the reason.

The switch is saved with `PATCH /api/feature-settings`, which checks for the Admin role by name, not for a permission. An organization has no `feature_settings` row until its first save, and `updateFeatureSettingsQuery` creates it, under an advisory lock because the table has no unique key on `organization_id`. This applies to the other settings in that table too, such as `audit_ledger_enabled`.

## Home count and decision notice

- **Home.** `skillsToReview` counts the versions in review in the organization. It includes drafts most people may not see, so it is returned only to holders of `agentDiscovery.admin`. The label is "Skills waiting for review" and it opens `/agent-discovery/skills?status=in_review`. See [Home queue](./home-queue.md#counts).
- **Decision notice.** After an approval or send-back is committed, the person who submitted the version gets `review_approved` or `review_rejected`, in the app and by email, with entity type `agent_skill`. Nothing is sent if they made the decision themselves, or are no longer a member. A failure is logged and does not undo the decision. See [Notifications](./notifications.md#agent-skill-notifications).

## Change history and audit ledger

History entries are written in the same transaction as the change (`agent_skill` in `Servers/config/changeHistory.config.ts`), and go to the audit ledger after the commit when the ledger is on.

- Recorded: creation, each changed field, new version, submit, withdraw, approve with the names of the submitter and approver, send back with its note, discard, retire, restore, and changes to the linked agents.
- The skill text is never copied. A change to it is recorded as "Text changed (version N)", and the version row holds the text.
- An approved skill cannot be deleted, but its history does not always stay: an organization that sets an audit retention period also prunes `agent_skill_change_history` ([Data retention](./data-retention.md)). The version rows are not pruned. They keep who approved and when, unless that account is deleted.
- The history of a deleted draft skill goes with it. The ledger keeps its entries, and people who may read the ledger see draft changes there.

## API

Base path `/api/v1/agent-skills`. Request and response fields are in `Servers/swagger.yaml`.

| Method | Path | Body |
|--------|------|------|
| GET | `/` | Query: `search`, `status` (`approved`, `in_review`, `draft`, `retired`), `owner`, `agent` |
| POST | `/` | `name`, `description`, `content`, `source_url?`, `tools?` |
| GET | `/:id` | |
| PATCH | `/:id` | `name?`, `owner_id?` |
| GET | `/:id/history` | Query: `limit` (100 by default, 500 at most), `offset` |
| PUT | `/:id/agents` | `agent_ids`, the full list |
| POST | `/:id/versions` | |
| PATCH | `/:id/versions/:versionId` | `revision` and the changed fields |
| DELETE | `/:id/versions/:versionId` | Query: `revision` |
| POST | `/:id/versions/:versionId/submit`, `/withdraw`, `/approve` | `revision` |
| POST | `/:id/versions/:versionId/send-back` | `revision`, `note` |
| POST | `/:id/retire`, `/:id/restore` | |

Every write answers with the skill as `GET /:id` returns it, except DELETE, which answers `{ skill_deleted }`. The owner and agent ids in a body must belong to the caller's organization, or the answer is 400.

## Client

Screens are in `Clients/src/presentation/pages/AgentDiscovery/`:

| File | Purpose |
|------|---------|
| `AgentRegistryTabs.tsx` | The Agents and Skills tabs, each with its own address |
| `Skills/index.tsx`, `SkillTable.tsx` | List, filters (kept in the address) and search |
| `Skills/SkillDetail.tsx`, `SkillActions.tsx`, `SkillVersions.tsx` | Skill page, header buttons and versions |
| `Skills/SkillFormModal.tsx`, `skillFormFields.ts` | Add and edit form and its checks |
| `Skills/parseSkillFrontMatter.ts` | Reads `name` and `description` from a pasted `SKILL.md`. It runs on paste only and fills in only empty fields |
| `Skills/SkillFieldModals.tsx` | Rename, change owner, edit agents |
| `Skills/SkillReviewDrawer.tsx`, `SkillVersionContent.tsx`, `lineDiff.ts` | Review, with the lines that differ from the current version marked |
| `AgentDetail/AgentSkills.tsx` | Skills card on the agent page |

The switch is `SettingsPage/Features/SkillApproverSetting.tsx`. Data access is in `application/hooks/useAgentSkills.ts` and `application/repository/agentSkill.repository.ts`. Texts are in `i18n/modules/agentDiscovery.ts`.

- `/agent-discovery/skills` and `/agent-discovery/skills/:id` come before `/agent-discovery/:id` in `routes.tsx`.
- The skill text is shown as plain text, never as HTML, and a source link becomes a link only if it is an `http` or `https` address.
- The list uses `FilterChips`, not `TableFilter`. In the classic look `TableFilter` offers "is not" and "or", which the API cannot answer.
- Server refusals are translated on the client, so a new or changed message in the service needs its key in `agentDiscovery.ts`.

## Tests

| File | Covers |
|------|--------|
| `Servers/tests/integration/agentSkills.test.ts` | Tables, lifecycle, permissions, visibility, second approver, names, history, Home count, decision notice |
| `Servers/tests/integration/tenant-isolation/agent-skills.isolation.test.ts` | Row level security and every route from another organization |
| `Servers/services/agentSkills/__tests__/agentSkill.validation.test.ts` | Limits and request bodies |
| `Clients/src/presentation/pages/AgentDiscovery/Skills/__tests__/` | List, form, skill page, review drawer, comparison, front matter |

The integration tests truncate tables. Run them only through `test:integration`, with `DB_NAME` set to a scratch database. Its setup refuses the database named in `Servers/.env`, creates the scratch one and runs the migrations. `npx jest <pattern>` skips that check and can empty the development database.

```bash
cd Servers
DB_NAME=verifywise_it_skills npm run test:integration -- --runTestsByPath \
  tests/integration/agentSkills.test.ts \
  tests/integration/tenant-isolation/agent-skills.isolation.test.ts

./node_modules/.bin/jest --runTestsByPath services/agentSkills/__tests__/agentSkill.validation.test.ts

cd ../Clients
npx vitest run src/presentation/pages/AgentDiscovery
```

Run the integration tests a second time with `RLS_ENFORCEMENT_ENABLED=true` and `DB_APP_USER=verifywise_app` to cover row level security. `DB_APP_PASSWORD` must then be set too: the app connects as that role, with that password (`Servers/database/config/config.js`).

## Known limits

- `GET /:id` returns the full text of every version the caller may see.
- Decision notices are in English only, and the request waits for the email to be handed over. The approval email shows "No comment.", because approving takes no note.
- A submitter who is no longer the owner, is not the creator and cannot read all drafts gets a notice whose link answers 404 while the skill has no approved version.
- Skill rows in the table open with the mouse only, as agent rows do.
- With the switch on, an organization with one Admin cannot approve the skills that Admin created, last edited, last renamed or submitted.

## Related documentation

- [Home queue](./home-queue.md)
- [Notifications](./notifications.md)
- [Data retention](./data-retention.md)
- [Agent Control](./agent-control.md)
- User guide: `shared/user-guide-content/content/ai-governance/agent-discovery.ts`
