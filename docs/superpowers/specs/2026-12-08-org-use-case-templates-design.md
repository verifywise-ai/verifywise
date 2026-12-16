# Organization use case templates

Date: 2026-12-08
Status: approved 2026-12-08

## Why

v2.8.0 shipped six built-in use case templates (`Servers/structures/use-case-templates/`). They are fixed, ship in code, fill only text, classification, roles and frameworks, and show "likely risks" for reference. Real inventories are full of repeated kinds of AI system (the same agent deployed for several teams, a "v2" of an existing one) that none of the six fit.

What organizations need is their own library: "this is how we govern a refund agent". A template should prefill a new use case with the organization's standard frameworks and risks, the use case should remember which template it came from, and when the standard changes, the Admin should be able to bring existing use cases up to it.

## Goals

- Admins build and edit a library of their organization's use case templates.
- A new use case can start from one of those templates. On save it gets the template's frameworks and risks, and it remembers the template.
- The use cases table shows each use case's template.
- When a template gains frameworks or risks, an Admin can see which use cases are missing them and add them in one action.

## Non-goals (this version)

- Template versions. There are none; "missing" is worked out by comparing the template as it is now with the use case.
- Tasks, custom field values, intake form links, approval workflow or owner in a template.
- Copying a built-in into the library, or "save this use case as a template".
- Switching or detaching a use case's template after creation. The link is set once, at creation, and cleared only when the template is deleted.
- Retiring a template. Delete only.
- Picking template risks from the MIT/IBM catalogs. They are typed by hand.
- A "missing items" note on the use case page.
- A new permission key.
- A template filter on the use cases table (the column only).
- MCP / AI advisor support for templates.

## Anti-goals

- A push must never overwrite or remove anything on a use case. It only adds what is missing.
- A code change to a built-in template must never change a customer's use cases. Built-ins are never linked.
- Template risks must never appear in the risk register, counts, dashboards or exports. They live in their own table and become real risks only when a use case is created or pushed to.
- No cross-organization reads or writes. Every new table is org-scoped.

## Approaches considered

1. **Normal tables (chosen).** A template table plus a frameworks table and a risks table; a nullable link on use cases and on risks. "Missing items" is one SQL query, the database keeps references valid, and it follows the pattern of every other org-scoped entity.
2. One table with JSON lists for frameworks and risks. Fewer tables, but "missing" moves into app code, nothing stops a template naming a deleted framework, and the risk → template-risk link is unenforced. It weakens the push, which is the core feature.
3. Template risks as real register rows flagged as templates. Reuses the risk form, but every risk list, count, visibility rule, dashboard and export must exclude them; one missed filter shows fake risks. Rejected.

## Who can do what

| Action | Permission |
|---|---|
| List the organization's templates (picker) | `useCase.edit` (as the built-ins endpoint) |
| Create, edit, delete templates; see missing items; push | `organization.admin` |
| Create a use case from a template | `useCase.edit` (same as creating a use case) |

`organization.admin` is a permission key, so a custom role holding it manages templates too.

## Data model

New org-scoped tables. Each is added to `tenantIsolation.registry.ts` with an RLS policy migration, as other org tables are.

**`use_case_templates`**
- `id`, `organization_id` (FK, cascade on org delete)
- `name` (required, max 128 chars, unique per organization, case-insensitive: unique index on (`organization_id`, `lower(name)`))
- `description`, `goal` (max 256 chars, matching the use case `goal` limit), `target_industry`: text, optional
- `ai_risk_classification`: one of the stored classification names, optional
- `high_risk_roles`: `TEXT[]`, only `Provider` / `Deployer`, stored normalised with the existing `highRiskRoles.utils.ts`
- `created_by`, `created_at`, `updated_at`

**`use_case_template_frameworks`**
- `template_id` (FK, cascade), `framework_id` (FK to `frameworks`), `organization_id` (FK, cascade)
- Primary key (`template_id`, `framework_id`)
- Only frameworks a use case can take: EU AI Act (1) or a bundled framework with `is_organizational: false`. Validated on save, as `resolveUseCaseFrameworkIds` / the built-in template tests do.

**`use_case_template_risks`**
- `id`, `template_id` (FK, cascade), `organization_id` (FK, cascade)
- `risk_name` (required), `risk_description`, `risk_category` (`TEXT[]`, as on `risks`), `likelihood`, `severity`, `ai_lifecycle_phase`, `impact`: the same columns, types and allowed values as `risks` (`Servers/domain.layer/models/risks/risk.model.ts`). A risk in the register needs only `risk_name` and `risk_owner`; the rest are copied when present.
- `sort_order`

**Links**
- `projects.use_case_template_id`: nullable FK to `use_case_templates`, `ON DELETE SET NULL`.
- `risks.use_case_template_risk_id`: nullable FK to `use_case_template_risks`, `ON DELETE SET NULL`. Says which template risk a register risk was made from.

## Creating a use case from a template

**Picker.** The existing "Start from a template" select on the create form lists the organization's templates first, then the six built-ins, under two group labels ("Your templates", "Built-in"). The picker shows when either list has entries. Choosing any template fills the form with the existing fill logic (`useCaseTemplateFill.ts`): description, goal, industry, classification, roles, and frameworks added to the selected ones. Blank use case and switching templates keep their current behaviour.

**Preview** for an organization template: classification, frameworks, and "Risks added to the risk register" with the risk names. Built-in previews are unchanged (likely risks for reference only).

**Save.** The create request carries `use_case_template_id` only for an organization template. In `createUseCaseService`, in the same transaction:
1. Load the template, checking it belongs to the organization (else 400).
2. Store `use_case_template_id` on the use case.
3. For each of the template's risks, create a register risk through `createRiskService`, linked to the new use case (`projects_risks`), with `use_case_template_risk_id` set. Owner: the use case owner; for an externally owned use case (no owner), the creating user. Mitigation fields empty.
4. Record "Created from template <name>" in the use case change history.

The risks are created on save even when the use case goes into an approval request (its frameworks are then parked in `projects.pending_frameworks` as today). Risks help the approver judge the use case, and deferring them would need a new pending column and a change to the approval path.

**Notifications.** Template-created risks do not send the usual per-risk owner notification (`notifyRiskAssignee` in `runRiskCreatedSideEffects`). Instead, each use case owner gets one notification per action, e.g. "8 risks from the Refund agent template were added to Refund agent v3", through the existing notification service. No notification when the owner is the acting user, or when the use case has no user owner (external owner). The other risk side effects (event log, risk link recompute) run as usual. The same rule applies on push.

The risks come from the template on the server, never from the client. Frameworks come from the form as today: if the user removed a template framework before saving, it stays removed (it will later show as missing, see below).

The create form never offers templates when editing a use case, and organizational projects (`framework_type` organization-wide) never get one.

Template text is shown and copied as the Admin typed it; unlike the built-ins it is not translated.

## Missing items

For a use case linked to a template:
- a **missing framework** is a template framework the use case neither has (`projects_frameworks`) nor has parked for approval (`projects.pending_frameworks`). A use case created under an approval workflow therefore shows no false missing frameworks;
- a **missing risk** is a template risk with no register risk linked to this use case whose `use_case_template_risk_id` points at it. An archived (deleted) risk still counts as present: the owner removed it on purpose.

Use cases whose `lifecycle_stage` is `retired` are left out: nothing is pushed to a retired system.

A risk the owner archived is not offered again and a push never re-creates it: the push only adds, and must not undo an owner's deletion. A risk the owner only unlinked from the use case (risk kept) counts as missing and is listed in the push preview, where the Admin can untick it.

Computed by one query per template, returning per use case the missing framework ids and template risk ids.

## Push

On a template's page, a section "Use cases from this template" shows the count and how many are missing items, and a button "Review and add missing items".

The review modal (`StandardModal`) lists each use case with missing items: its title and owner, then the missing frameworks and risks, each with a checkbox, all ticked by default. "Add selected" applies them.

Applying, per use case, in its own transaction (a failure on one does not undo the others):
- **Risks:** created as on create (owner rule, links, `use_case_template_risk_id`). The missing set is re-checked inside the transaction with the use case row locked, so a double click or two Admins pushing at once cannot create duplicates.
- **Frameworks:** added through the same path as adding a framework by hand (`addFrameworkToProject` in `framework.ctrl.ts`). Its body (pending-approval check, `canAddFrameworkToProjectQuery`, `addFrameworkToProjectQuery`) is extracted into a service that takes the caller's transaction, so a use case's risks and frameworks commit together; the controller calls the same service. Post-commit work (event log, evidence suggestions) runs after the use case's transaction commits, as today. When the use case has a pending approval request, that path refuses; the frameworks are skipped for that use case and the reason is shown. Its risks are still added.
- **Rejected or withdrawn approval:** a use case whose latest approval request was rejected or withdrawn is skipped entirely ("Skipped: approval rejected" / "withdrawn"), so a push never adds what an approver turned down. The add-framework path only blocks a *pending* request (`framework.ctrl.ts:121-144`), so this check is new.
- Each addition is written to the use case change history, e.g. "Added from template Refund agent: framework NYC Local Law 144". The manual add-framework path writes no change history today, so this is new code in the push service.
- Cost to note: when the organization has turned on `suggest_evidence_on_add` (off by default), each framework added starts an evidence suggestion run on its LLM key, as a manual add does. A push multiplies that. Accepted as is.

The result shows how many use cases were updated, and lists any skipped items with the reason.

## Library screen

A new Settings tab, "Use case templates", visible to `organization.admin`.

- **List:** name, number of frameworks, number of risks, "used by" count. Search with `SearchBox`. "New template" button.
- **Template editor** (page or drawer, builder's call): the fields above; frameworks as a multi-select limited to use case frameworks; risks as an editable list (add, edit, remove, reorder) using the risk form's field components and value lists.
- **Delete:** confirmation says how many use cases use it and that they keep their frameworks and risks and lose only the link. Deleting a template risk keeps the register risks made from it (their link clears).
- **Used by / push** section as above.

Empty state for an organization with no templates: one line saying what a template does and the "New template" button.

## Use cases table

A "Template" column showing the template name, or empty; the use case list query joins the name, so every role that sees the list sees it. Sorting follows the table's existing column rules. No filter in this version.

## API

Under `/api/v1` (contract changes only there), documented in `swagger.yaml`, endpoints regenerated with `generate:swagger` + `generate:endpoints`:

| Method | Path | Permission |
|---|---|---|
| GET | `/v1/use-case-templates/organization` | `useCase.edit` (picker; includes frameworks and risks) |
| GET | `/v1/organization-use-case-templates` | `organization.admin` (list with counts) |
| POST | `/v1/organization-use-case-templates` | `organization.admin` |
| GET / PUT / DELETE | `/v1/organization-use-case-templates/:id` | `organization.admin` |
| GET | `/v1/organization-use-case-templates/:id/missing` | `organization.admin` |
| POST | `/v1/organization-use-case-templates/:id/apply` | `organization.admin`; body: per use case, the framework ids and template risk ids to add |

The paths are a proposal; the builder may align them with the router's conventions. The built-ins endpoint `GET /v1/use-case-templates` is unchanged. The use case create route the form calls accepts `use_case_template_id`.

## Everything else that ships with it

- de / fr / es strings for every new UI string (CI gates de and fr; es is expected), in an i18n module the Settings and overview routes load.
- In-app user guide: extend "Starting from a template" in `ai-governance/use-cases` and add a page or section for managing templates in Settings; mirror to the website copy.
- Technical doc: rewrite the "Use case templates" section of `docs/technical/domains/use-cases.md` to cover both kinds.
- Tests: tenant isolation for the new tables; permission tests (Editor can list for the picker, cannot manage; Admin can); create-from-template creates risks and the link; missing-items query (archived risk is not missing and is not re-added; unlinked risk counts as missing); push idempotency, the pending-approval frameworks skip, the rejected/withdrawn skip and the retired skip; one notification per owner per action (none to the actor); template delete clears links and keeps risks; framework validation refuses organizational frameworks.
- What's new entry at release time (not in this PR).

## Decisions log

Decided by the product owner (2026-12-08): a use case remembers its template; no template versions; changes reach use cases by Admin push (additions only); the trimmed scope above; normal tables; rejected/withdrawn use cases are skipped on push; risks are created at once under approval; one notification per owner per action.

Designer's calls (correct if wrong): Settings tab for the library; risk owner = use case owner, else the acting user; template risks matched by link, not by name; a framework removed in the create form shows as missing later; frameworks parked for approval are not missing; push changes are per use case transactions; retired use cases are left out of pushes; no notification to the acting user; org template text is not translated.

## Left to the builder

- Editor as a page or a drawer; exact layout and copy (sentence case, house components, tokens).
- Exact endpoint paths and response shapes, within the table above.
- Limits (e.g. at most 50 risks per template) and validation messages.
- Whether the "missing" query is per template or batched.
- Migration file names and order.
