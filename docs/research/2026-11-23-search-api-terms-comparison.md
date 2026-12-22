# Search API terms: Brave, Tavily and Exa for vendor research

Read on 2026-11-23 from each provider's live pages. Decision needed: which search API, if any, to offer as an organization-level "Search provider" for vendor research (option 2 of the GDELT fix).

## What we would do with the results

Each organization enters its own search API key (bring your own key), so the provider account is the customer's, not ours. A research run searches, then keeps the results: title, URL, snippet and sometimes a quote from the page. It keeps them in the run's evidence, in the sources ledger and in the findings. People in the organization see them as cited evidence. Later runs reuse them for weeks or months. Results also go to the organization's LLM in the same run.

So the questions are: may a customer **store** results for a long time, **show** them to its own users and **feed** them to an LLM? Do they need attribution? Is bring-your-own-key fine, both self-hosted and when we host?

## Summary

| | Brave Search API | Tavily | Exa |
|---|---|---|---|
| Keep results for weeks or months | **No** on standard plans: "transient storage" only (§3(b)(i)), and results must be erased when the agreement ends (§13(c)(ii)). Needs a custom "storage rights" plan, price not published | **Yes**: nothing in the terms or the acceptable use policy limits storing Output | **No** on self-serve: no copying, storing or displaying anything obtained through the service except the browser cache, unless Exa permits it in writing (§4.2(a)). **Yes** under the Master Subscription Agreement (an Order Form) |
| Show results to the organization's users | Yes, as "End Users" of the "Customer Application" | Yes, "integration with Customer Applications" is expressly allowed (§3.2) | Self-serve: no (same §4.2(a)). Agreement: yes (§2.1(b)) |
| Send results to an LLM | Not forbidden. Training on results is (§3(b)(xiii)) | The intended use. Do not use output to build competing models (§6.6) | Not forbidden. No competing products |
| Attribution | Optional. If shown, it must be "POWERED BY BRAVE" plus the logo (§4(d)) | None required | None found in its own terms (one third-party site claims there is; not on Exa's pages) |
| Bring your own key, self-hosted | Fine: the customer is Brave's "Customer", our product is its "Customer Application" | Fine | Fine for access; storing is blocked on self-serve |
| Bring your own key, hosted by us | Fine: the key may be shared with "contractors and agents" (§4(a)) | **Grey**: the key "may not be … made available to any third party … without Tavily's prior written consent" (§2) | Agreement §3.2: no sharing credentials beyond Authorized Personnel without consent |
| Price, standard search | $5 per 1,000 requests | 1 credit per basic search, 2 per advanced. Pay as you go $0.008 a credit ($8 / $16 per 1,000) | $7 per 1,000 (`auto`/`fast`), $4 `lite`, $12 `deep`; page contents $1 per 1,000 pages extra |
| Free tier | $5 of credits a month (about 1,000 searches). The same page also says "Up to $20". Card required | 1,000 credits a month, no card | $10 of credits a month (about 2,500 `lite` searches) plus $10 once, no card |
| Queries kept by the provider | Up to 90 days for billing and troubleshooting. Zero retention on Enterprise | May be used to train models (§6.5). An "Allow use of query data" switch turns it off | Used to improve and train its models (ToS §1.2(c), privacy policy). Zero retention on Enterprise ($12,000 upfront) |
| Governing law | California | New York, arbitration | California, arbitration |

A research run makes at most 8 searches (`MAX` in `webSession.ts`), so a run costs about 4 to 6 cents of search on any of the three. A free tier covers about 125 runs a month with Tavily or Brave.

## Recommendation

**Build Tavily first.** It is the only one of the three whose standard terms allow what the research already does with results: keep them as evidence, show them and reuse them. It also has a free tier without a card, so an organization can try it at no cost.

Conditions to build in or decide before release:

1. **Search endpoint only.** Tavily's §6.4 bars using its "AI Functionality or Outputs" for "regulatory compliance determinations" and other contexts "where accuracy and reliability are essential". The clause is about Tavily's generative features (answer, research), so we use plain search with no `include_answer`. Findings already need a person to accept them, which also meets §3.2(xvi) (no automated decisions without human oversight) and the acceptable use policy's "independently and thoroughly vetting" duty. The in-app guide should not call a finding a compliance determination.
2. **Hosted deployments need Tavily's written consent.** Under §2 a customer's key may not be "made available to any third party". Self-hosted is clean because the key never leaves the customer. For deployments we host, ask Tavily (sales or legal) in writing before offering it there, or hide the setting on hosted until we have an answer.
3. **Say in the settings that queries may be used for training**, and point to Tavily's "Allow use of query data" switch. The vendor name and the search words go to Tavily, the same as they go to Anthropic today.
4. **Companies only.** The acceptable use policy bars using Output as a "background screening report … or similar eligibility or risk-assessment product" about people. The research is about vendors (companies), which is fine. Keep it that way: no searches about named individuals such as directors.
5. **Terms can change on posting** (§17.7). Nebius announced on 2026-02-10 that it would buy Tavily. Re-read the terms before each release that touches this.

**Brave**: only with its custom storage-rights plan, which has no public price. Without that plan, the research would have to drop results at the end of each run and could no longer show the sources behind a finding. We would not build it unless a customer already has that plan.

**Exa**: not on self-serve terms. A customer with an Exa Order Form could use it, or we could get Exa's written permission under §4.2(a). Note that the PDF served at exa.ai/terms reads like a general website ToS (it also covers text messages) and has no "Last Revised" date, even though §10.2 says it has one. Ask Exa which document governs API use before relying on either reading.

The planned order is unchanged: the provider's own search (Anthropic) > the organization's search key > GDELT.

## Not verified

- Brave: which free amount applies ($5 or "up to $20" a month). The plan pages need a login.
- Brave: whether keeping only URLs, not titles or snippets, counts as storing "Search Results". The terms don't say.
- Tavily: the cost of the `fast` and `ultra-fast` search depths (not on the credits page).
- Tavily: whether the Nebius acquisition has closed. Secondary sources say 2026-02-19.
- Tavily: a separate "Search API Agreement" at tavily.com/policy is linked from older pages but now returns 404. We treated it as retired.
- Exa: pricing and privacy numbers were read through a summarizing fetch, not verbatim. Re-read them in a browser before quoting a price to a customer.
- Exa: the DPA (exa.ai/dpa) was not read.

## Clauses checked by hand

On 2026-11-23 the four clauses the decision rests on were re-read in the raw page text, not in a summary:

- Brave §3(b)(i), "store, cache, or create a database of Search Results … other than transient storage", and §4(d), "Customer may provide attribution", from https://api-dashboard.search.brave.com/terms-of-service ("Last updated: 1 Sep, 2026").
- Tavily: no storage limit for the customer (every "store", "cache", "retain" and "delete" in the text is about Tavily's own rights or Tavily's confidential information), §6.4 "regulatory compliance determinations", and §2 "intended solely for Customer's use, may not be transferred, assigned, shared, or otherwise made available to any third party", from https://tavily.com/terms ("Last updated: May 4, 2026").
- Exa §4.2(a), "except for temporary files that are automatically cached by your web browser for display purposes", and §4.2(e), from the PDF served at https://exa.ai/terms.

## Sources

Brave
- https://brave.com/search/api/ (pricing, FAQ on storage rights; no date)
- https://api-dashboard.search.brave.com/terms-of-service (Last updated: 1 Sep, 2026)
- https://api-dashboard.search.brave.com/terms-of-service/credit-terms (1 Sep, 2026)
- https://api-dashboard.search.brave.com/documentation/resources/privacy-notice (Updated 3 November 2026)

Tavily
- https://tavily.com/terms (Last updated: May 4, 2026)
- https://tavily.com/acceptable-use-policy (Last updated: October 21, 2026)
- https://www.tavily.com/privacy (Last updated: November 24, 2025)
- https://www.tavily.com/pricing and https://docs.tavily.com/documentation/api-credits (no date)
- https://help.tavily.com/articles/4205958832-understanding-the-allow-use-of-query-data-setting
- https://nebius.com/newsroom/nebius-announces-agreement-to-acquire-tavily-to-add-agentic-search-to-its-ai-cloud-platform (2026-02-10)

Exa
- https://exa.ai/terms (PDF, 8 pages, no date)
- Online Master Subscription Agreement, v2.2026-09-17 ("Effective September 16, 2026"), linked from https://exa.ai/msa
- https://exa.ai/pricing (no date), https://exa.ai/privacy-policy (Last updated: June 29, 2026)
- https://exa.ai/docs/reference/zero-data-retention

This is a reading of the terms to support a product decision, not legal advice. Before release, have someone with legal authority confirm points 1 and 2 of the recommendation.
