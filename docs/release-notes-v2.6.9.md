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

## What's Changed
* fix(ai-detection): correct CI gate, duplicate merging and scan data by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5354
* fix(ai-detection): working CI/CD setup and webhook secret handling by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5355
* feat(ai-detection): scan notifications, emails and Automations triggers by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5358
* fix(ai-apps): polish import preview tables and bulk assessment pill by @Innagl in https://github.com/verifywise-ai/verifywise/pull/5352
* fix(ai-detection): score every scan and say when checks didn't run by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5356
* fix(ai-detection): keep review decisions and suggested risk actions across scans by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5357
* feat(design): phase 1 restyle with a switchable classic look by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5353
* fix(ai-detection): apply stored review decisions before scoring a scan by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5360
* fix(ui): readable danger actions on the bulk actions bar by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5359
* fix(frameworks): manage imported frameworks on the settings tab by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5361
* feat(nav): one sidebar in the new look (phase 2) by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5362
* refactor(evals): palette tokens for dashboard colors (takes over #5346) by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5363
* refactor(evals): use palette tokens for dashboard colors by @Innagl in https://github.com/verifywise-ai/verifywise/pull/5346
* deps(backend): bump @hono/node-server from 2.1.5 to 2.1.8 in /Servers by @dependabot[bot] in https://github.com/verifywise-ai/verifywise/pull/5349
* fix(nav): permission keys for Intake and Trust Index settings, sidebar follow-ups by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5364
* fix(risks,policies): keep owners, reviewers, links and folders inside the organization by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5365
* feat(home): Home action queue (phase 3) by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5367
* fix(sidebar): AI Trust Index as its own Record item below Inventory by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5368
* fix(risks): risk form and change history correctness by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5369
* fix(folders): manage folders by permission, not role name by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5372
* fix(advisor): link risks to use cases through projects_risks by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5371
* fix(risks): approval errors and import dates after the risk form fixes by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5370
* fix(ui): new-look polish and group-by removal by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5375
* fix(observability): align @opentelemetry/core with the 3.x SDKs (login 500 on test) by @MuhammadKhalilzadeh in https://github.com/verifywise-ai/verifywise/pull/5377
* feat(change-notice): what's changed notices for the new look by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5373
* fix(risks): one effective risk level and one formula by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5376
* fix(policies): save returns what was stored, and invalid input is a 400 by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5366
* fix(change-notice): no notices for accounts created after the change by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5380
* fix(risks): archived risks out of reports, bulk actions with side effects by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5379
* fix(policies): one review reminder sweep, automations run every action after commit by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5381
* fix(policies): policy data integrity, history and advisor paths by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5386
* fix(model-lifecycle): permission checks, approver-only decisions and organization checks by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5382
* fix(jira-assets): numeric Jira ids, Admin-only discovery and use case visibility by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5383
* fix(policies): approve policies through approval workflows by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5384
* fix(extensions): keep secrets out of responses, check outbound addresses, require model.edit to sync by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5385
* fix(slack): organization-owned Slack connections, scoped delivery and Admin-only management by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5387
* fix(share-links): warn what a policy share link exposes by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5388
* fix(slack): finish the Slack connect flow and make the Slack panel safe to use by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5389
* fix(extensions): settings save rules, disable confirmation and flow errors (audit part F) by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5390
* fix(extensions): house components, sentence case and whole-sentence translation (audit part H) by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5413
* fix(extensions): enablement at job pickup, error hygiene and isolation coverage (audit part G) by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5393
* fix(risks): risks follow use case access by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5412
* fix(risks,policies): copy, sorting, risk import rules and docs (audit PR I) by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5391
* fix(risks): approval status values and only the approver or an Admin decides by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5418
* fix(use-cases): archive a deleted use case's risks and keep archived unlinked risks private by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5415
* fix(rbac): server checks for framework and evals permissions by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5416
* Fix password reset validation and token retry by @MuhammadKhalilzadeh in https://github.com/verifywise-ai/verifywise/pull/5414
* chore: one-fix-all dependency updates + password reset validation/token retry fix by @MuhammadKhalilzadeh in https://github.com/verifywise-ai/verifywise/pull/5417
* feat(i18n): lazy-load translation modules by route by @Innagl in https://github.com/verifywise-ai/verifywise/pull/5420
* fix(pmm): monitoring cycles can't be saved or submitted by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5421
* fix(dashboard): stop the Home page refetching users and the dashboard in a loop by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5432
* fix(ci): waive the picomatch ReDoS advisory in the npm audit gate by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5434
* docs(license): move to VCEL 1.1, free for personal and training use only by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5435
* fix(use-cases): check use case access on child routes, intake lists and the advisor by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5424
* feat(onboarding): animated demo data loader with estimated progress by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5428
* fix(use-cases): build every framework picked at creation or approval by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5429
* fix(models): keep or archive a deleted model's risks, and model data integrity fixes by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5433
* fix(models): organization checks, use case access on model links, share link and evidence permissions by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5426
* fix(use-cases): Settings saves, change history, last updated and start dates by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5427
* ci: cut PR queue time by starting fewer jobs per push by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5436
* fix(use-cases): guard approval workflow changes and block go-live under review by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5425
* fix: stop the users refetch churn, skip retries on 429, raise the API limit to 600/min by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5437
* ci(backend): run the coverage gate in parallel with transpile-only ts-jest by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5441
* fix(uploads): return 415/413 instead of 500 when an upload is rejected by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5446
* feat(frameworks): add OSFI E-23 Model Risk Management as a bundled framework by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5442
* chore(release): v2.6.9 chart bump, What's new and Start here posts by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5450
* fix(install,ansible): require ENCRYPTION_KEY before starting or updating by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5449
* fix(extensions): validate email config fields without polynomial backtracking by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5452
* fix(risk-import): escape backslashes in the risk category array literal by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5453
* Add EN 18286 for org and EN 18286 AI Systems for use-case by @HarshP4585 in https://github.com/verifywise-ai/verifywise/pull/5422
* feat(whats-new): add EN 18286 to the v2.6.9 entry by @gorkem-bwl in https://github.com/verifywise-ai/verifywise/pull/5454


**Full Changelog**: https://github.com/verifywise-ai/verifywise/compare/v2.6.8...v2.6.9
