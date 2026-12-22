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
