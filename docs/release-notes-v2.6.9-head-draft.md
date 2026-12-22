## A new look, a Home page, OSFI E-23, EN 18286 and risk approvals

VerifyWise has a new look with one sidebar, plus a Home page that lists what needs you today. The classic look can be switched back on until January 2027. OSFI Guideline E-23 on model risk management is a new built-in framework. EN 18286, the European standard for an AI quality management system under the EU AI Act, is a new framework for the organization and for each AI system. Risks follow use case access, and only a risk's approver or an Admin decides its approval. Audits of risks, policies, use cases, models, extensions and AI Detection brought permission checks and fixes across those areas. This release also fixes the "Too many requests" errors seen on v2.6.8.

### Upgrade notes

Database changes run on startup by themselves (#5354, #5355, #5356, #5357, #5358, #5369, #5376, #5380, #5381, #5387, #5389, #5413, #5418, #5422, #5426, #5429, #5433, #5442).

- **`ENCRYPTION_KEY` is required in production** (#5385): the backend and the worker refuse to start without it. Helm installs keep the key in their existing secret. For Docker Compose and `install.sh` installs, set it in your env file, without quotes. Both now stop before starting any container when it is missing (#5449). If your install ran without `ENCRYPTION_KEY` before, its stored credentials were encrypted with the old default key. The startup error prints that key: set `ENCRYPTION_KEY` to it so the credentials keep decrypting, then rotate to a new random key and save each credential again (extension settings, LLM API keys, GitHub tokens).
- **Kubernetes worker** (#5385): the worker Deployment now reads `ENCRYPTION_KEY` from the same secret as the backend. Plain manifest users should apply the updated `kubernetes/worker-deployment.yaml`.
- **Outbound addresses for extensions** (#5385): MLflow, Azure AI Foundry and Jira refuse loopback, link-local and cloud metadata addresses. Private networks (10.x, 172.16.x, 192.168.x) are allowed unless you set `OUTBOUND_BLOCK_PRIVATE_NETWORKS=true`. `OUTBOUND_ALLOW_LOOPBACK=true` is for local development only.
- **Slack app permissions** (#5389): connecting Slack now requests bot scopes `incoming-webhook,chat:write,chat:write.public,channels:read,groups:read` and user scopes `channels:read,groups:read,groups:write.invites`. Enable them on your Slack app before connecting.
- **Slack connections** (#5387): existing connections keep sending only their owner's events. New connections, and connections whose routing an Admin saves, send organization events. Managing connections needs `extension.admin`.
- **Deprecated: `/api/slackWebhooks`** (#5387): it works as before as an alias of `/api/extensions/slack/oauth/workspaces`. It will be removed in a later release.
- **AI Detection webhook URL** (#5355): set the optional `API_PUBLIC_URL` when your API is served from a different address than `FRONTEND_URL`.
- **Risk visibility** (#5412, #5415): non-Admin users now see only risks linked to use cases they can access, risks linked to no use case and risks they own or approve. Users may see fewer risks after the upgrade.
- **Risk approval status** (#5418): stored values are migrated to Pending, Approved, Rejected or Not required.
- **Permission checks** (#5416, #5424, #5426): the server now checks the framework, audit, evals and use case permissions that only the screens checked before. API clients and custom roles without those permissions get 403.
- **API rate limit** (#5437): the per-IP limit is now 600 requests a minute (was 300).
- **Extension names** (#5413): catalog entries are renamed to sentence case (Model lifecycle, Risk import, Dataset bulk upload, Framework import, Jira Assets).

### License

VerifyWise is now licensed under the VerifyWise Community & Evaluation License (VCEL) 1.1 (#5435). Free use covers personal use, training and demonstrations, a 60-day evaluation and contributions. Beyond the evaluation, every organization needs a written license, including educational, governmental, research and nonprofit ones. Releases made under VCEL 1.0 keep the 1.0 terms. See `LICENSE.md` and `LICENSING-FAQ.md`.

### Highlights

- **New look** (#5353, #5362, #5364, #5368, #5375): new colours, type and icons. One sidebar replaces the app switcher and module sidebars, with AI Trust Index as its own item. The classic look can be switched back on in Settings → Preferences → Interface style until January 2027. Tables lose the group-by control.
- **Home** (#5367): the Today tab lists what needs your attention, with counts for your organization. Start here is on the Get started tab.
- **What's changed** (#5373, #5380): a card explains what changed when you open a page that changed place or layout. Accounts created after the update don't see these cards.
- **OSFI E-23** (#5442): OSFI Guideline E-23 on model risk management is a built-in organization-level framework, with 16 groups and 83 requirements in OSFI's own numbering.
- **EN 18286** (#5422): EN 18286:2026, the European standard for an AI quality management system supporting Article 17 of the EU AI Act, comes as two frameworks. EN 18286 covers the organization-wide clauses (18 requirements). EN 18286 AI systems covers realization, operation and post-market monitoring for each use case (14 requirements).
- **Risks** (#5412, #5415, #5418, #5376, #5379, #5391, #5365, #5369, #5370): approval statuses with approver-only decisions, visibility by use case access and a choice to archive a deleted use case's risks. The risk form keeps the values you set. Change history records only real changes. Risk levels use one formula. Reports leave out archived risks. Bulk actions notify owners and run automations. A risk import with an invalid row imports nothing.
- **Policies** (#5384, #5381, #5366, #5388, #5386): approval goes through approval workflows. Deleting a policy removes its folder, task and share links. History records content changes. One review reminder sweep covers overdue policies and skips archived ones. The share link API warns what a policy link exposes.
- **Use cases** (#5424, #5425, #5427, #5429): a use case under pending or rejected review can't go live. Settings saves only changed fields, and change history records only real changes. Bundled frameworks picked at creation or approval are built, and a migration builds the ones left empty.
- **Models** (#5426, #5433): "Keep risks" on model delete keeps them. "Delete risks too" archives them. Approvers, linked use cases and frameworks must belong to the organization. Model links to a use case need access to that use case.
- **AI Detection** (#5354, #5355, #5356, #5357, #5358, #5360): a finished or failed scan sends an in-app notice and an email. Scans can also trigger Automations. Every scan gets a governance score and reports checks that didn't run. The CI gate fails only below your threshold. Review decisions carry over to new scans. CI/CD setup works end to end.
- **Extensions** (#5382, #5383, #5385, #5387, #5389, #5390, #5393, #5413): Slack connects from the app and its connections belong to the organization. Model Lifecycle decisions are approver-only. Stored secrets are no longer returned. Turning an extension off asks for confirmation. Jira Assets ids must be numeric.
- **Onboarding** (#5428): creating demo data shows a progress screen.
- **Fixes** (#5432, #5437, #5421, #5371, #5372, #5361, #5446, #5414, #5417, #5359, #5352, #5377): the Home and Use cases pages no longer refetch in a loop, and 429 responses are not retried. Post-market monitoring cycles save and submit. The AI Advisor links risks to use cases again. Folder controls follow permissions. Imported frameworks are managed on the Frameworks settings tab. Rejected uploads return 415 or 413 with a reason. A rejected password on the reset page no longer uses up the reset link.
- **Security** (#5416, #5365, #5385, #5424, #5426, #5382, #5383, #5452, #5453): server-side permission checks for frameworks, audit, evals and use case child routes. Owners, approvers, folders and links must belong to your organization. Outbound requests from extensions are checked. Email fields in extension settings are checked in linear time. The risk import escapes backslashes in categories.
- **Translations** (#5420): German, French and Spanish load only the translations the current page needs.
- **What's new** (#5450, #5454): an entry for this release, and the latest blog post on the Start here page.
- **Internals** (#5346, #5363, #5434, #5436, #5441): palette tokens on the evals dashboard. Faster CI.
- **Dependencies** (#5349, #5417): `@hono/node-server` 2.1.8 and grouped Dependabot updates.

---

