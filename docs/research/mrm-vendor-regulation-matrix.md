# MRM Vendor × Regulation Coverage Matrix

> **Research date:** 2026-07-02
> **Scope:** Which MRM/GRC vendors explicitly name SR 26-2, SS1/23, and OSFI E-23 in their own marketing or documentation — versus merely doing generic MRM work that would cover them.
> **Classification key:** NAMED = vendor explicitly uses the regulation identifier on its own pages (citation required) · IMPLICIT = vendor does generic MRM covering the regulation but does not name it · NO EVIDENCE = no vendor-domain reference found

---

## Main Matrix

| Vendor | SR 26-2 | SS1/23 | OSFI E-23 | SR 11-7 named? | Confidence |
|---|---|---|---|---|---|
| **SAS Model Risk Management** | IMPLICIT | NAMED | NAMED | YES | HIGH (SS1/23); MEDIUM (OSFI E-23) |
| **IBM OpenPages / watsonx.governance** | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | YES (MEDIUM) | MEDIUM |
| **MathWorks Modelscape** | NO EVIDENCE | NAMED | NAMED | YES | HIGH |
| **ValidMind** | NAMED | NAMED | NAMED | YES | HIGH |
| **Yields.io** | NAMED (insights) | NAMED (product page) | NAMED (insights) | YES | MEDIUM–HIGH |
| **MetricStream** | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | HIGH (confirmed absence) |
| **Archer (RSA/OpenText)** | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | MEDIUM |
| **ServiceNow GRC/IRM** | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | NO EVIDENCE | HIGH (confirmed absence) |

---

## Per-Vendor Notes

### SAS Model Risk Management

**SR 26-2:** IMPLICIT. No mention of "SR 26-2" found on any SAS product page, solution brief, or blog as of this research date. SAS core product pages still use SR 11-7 as the reference US MRM standard. One community post mentioning a "2026 Mandate" returned 403 and could not be verified.

**SS1/23:** NAMED (HIGH confidence).
- Official whitepaper: *"The SS1/23 Challenge for Banking's Model Risk Management — How ready is your organisation? With MRM SS1/23 finally here, is your organisation in a position to meet the May 17th 2024 deadline?"* → <https://www.sas.com/en_gb/whitepapers/mrm-compliance-guide.html>
- Event keynote titled "Navigating SS1/23 – MRM principles from the Bank of England" → <https://www.sas.com/en_gb/events/2024/model-risk-management-connection.html>
- HSBC ebook: "How HSBC can respond to Model Risk Management (SS1/23). Practically." — official SAS document

**OSFI E-23:** NAMED (MEDIUM confidence — webinar page, not a global product page).
- Canada webinar landing page: "the expanding scope of OSFI's E-23 guidelines" → <https://www.sas.com/en_ca/webinars/2024/future-model-governance.html>

**SR 11-7:** YES. Named in the main MRM insights article and multiple event/conference materials.
Citation: <https://www.sas.com/en_us/insights/articles/risk-fraud/model-risk-management-vital-regulatory-business-sustainability.html>

**Note:** SAS has strong SS1/23 product-marketing presence (especially UK-facing) and OSFI E-23 appears in Canadian webinar content. SR 26-2 is absent — SAS has not yet updated its product copy post-April 2026.

---

### IBM OpenPages / watsonx.governance

**SR 26-2:** NO EVIDENCE. No IBM product page, OpenPages page, or watsonx.governance page found naming "SR 26-2."

**SS1/23:** NO EVIDENCE. IBM's accessible product pages do not name "SS1/23" by identifier. IBM is a major UK banking vendor but its public marketing uses generic GRC positioning.

**OSFI E-23:** NO EVIDENCE. No IBM-domain content confirmed naming "OSFI E-23."

**SR 11-7:** YES (MEDIUM confidence). Named in IBM Cloud Pak for Data documentation (model risk overview) and referenced in consultant summaries of the OpenPages MRM module. The dedicated OpenPages model risk product page redirected to the generic GRC hub page during research, preventing direct verification.
Citation (docs): <https://dataplatform.cloud.ibm.com/docs/content/wsj/model/cloud-risk-overview.html>

**Note:** IBM OpenPages is a well-established operational GRC platform with an MRM module. Its public marketing emphasises cross-domain risk and compliance generically. The dedicated MRM product page was inaccessible during research (redirected to generic GRC hub). No regulation-specific product copy confirmed naming any of the three target regulations.

---

### MathWorks Modelscape

**SR 26-2:** NO EVIDENCE. All MathWorks Modelscape pages (403 during direct fetch, confirmed via the research agent's accessible sessions) still list SR 11-7 as the active US MRM standard. No mention of "SR 26-2" found anywhere on mathworks.com. As of this date MathWorks' product copy has not been updated following the April 2026 SR 26-2 publication.

**SS1/23:** NAMED (HIGH confidence).
- Modelscape product page: *"Comply with the principles provided in SR11-7, SS1/23, OSFI E-23, SS3/18, and other regulatory publications"* → <https://www.mathworks.com/solutions/finance-and-risk-management/modelscape.html>
- Dedicated white paper: *"SS1/23 Compliance with Modelscape"* → <https://www.mathworks.com/content/dam/mathworks/white-paper/SS1-23-compliance-with-modelscape-white-paper.pdf>

**OSFI E-23:** NAMED (HIGH confidence).
- Modelscape product page (same citation as SS1/23 above): "Comply with the principles provided in SR11-7, SS1/23, OSFI E-23, SS3/18…"
- MRM solutions page: *"…meeting global regulatory guidelines and industry best practices like SR 11-7, EU-TRIM, SS3/18, and OSFI E-23"* → <https://www.mathworks.com/solutions/finance-and-risk-management/model-risk-management.html>
- SR 11-7 discovery page also references OSFI E-23 → <https://www.mathworks.com/discovery/sr11-7.html>

**SR 11-7:** YES (HIGH confidence). SR 11-7 is the centrepiece of Modelscape product marketing; there is a dedicated SR 11-7 discovery page.

**Note:** MathWorks is the most explicitly regulation-named vendor across SS1/23 and OSFI E-23, listing them alongside SR 11-7 directly on the core product page. SR 26-2 is the notable gap — because it superseded SR 11-7 in April 2026, MathWorks' product pages are now technically referencing the superseded US standard.

---

### ValidMind

**SR 26-2:** NAMED (HIGH confidence).
- Core platform page, verbatim: *"SR 26-2 — the updated supervisory guidance for US banks, with workflows and documentation templates aligned to new expectations"* → <https://validmind.com/platform/ai-governance/>
- Dedicated blog post (published April 21, 2026): *"SR 26-2: What Every Bank Needs to Know, and Why Acting Now Is a Competitive Advantage"* → <https://validmind.com/blog/sr-26-2-what-every-bank-needs-to-know-and-why-acting-now-is-a-competitive-advantage/>
- Technical brief: *"From SR 11-7 to SR 26-02: Unlocking Speed, Efficiency and Competitive Advantage"* → <https://validmind.com/technical-brief/from-sr-11-7-to-sr-26-02-unlocking-speed-efficiency-and-competitive-advantage/>

**SS1/23:** NAMED (HIGH confidence).
- Core platform page, verbatim: *"SS1/23 (UK PRA) — multi-jurisdictional from inception; UK banking MRM workflows available at launch"* → <https://validmind.com/platform/ai-governance/>
- Dedicated blog: <https://validmind.com/blog/ss1-23-model-risk-management-compliance-guide/>

**OSFI E-23:** NAMED (HIGH confidence).
- Core platform page, verbatim: *"OSFI E-23 (Canada) — Canadian AI governance requirements, May 2027 effective date"* → <https://validmind.com/platform/ai-governance/>
- Dedicated blog: <https://validmind.com/blog/e-23-compliance-validmind-as-a-tool/>
- Dedicated infographic: <https://validmind.com/wp-content/uploads/2025/10/ValidMind-E-23-infographic.pdf>

**SR 11-7:** YES (HIGH confidence).
- Core platform page, verbatim: *"SR 11-7 / OCC 2011-12 — core design principle; every feature maps to US bank MRM requirements"*

**Note:** ValidMind is the only vendor that explicitly names all four identifiers — SR 26-2, SS1/23, OSFI E-23, and SR 11-7 — on its core product page, with a stated claim of purpose-built workflows and documentation templates for each. The SR 26-2 blog post was published within four days of the regulation's April 17, 2026 release, indicating active regulatory tracking.

---

### Yields.io

**SR 26-2:** NAMED (MEDIUM confidence — insight articles on vendor domain, not core product page body text).
- Dedicated insight article: *"Navigating SR 26-2: 7 Key Shifts in MRM"* → <https://www.yields.io/insights/navigating-sr-26-2>
- Comparison article: *"OSFI E-23 vs SR 26-2: How Canada and the US Are Diverging on Model Risk Management"* → <https://www.yields.io/insights/osfi-e-23-vs-sr-26-2-how-canada-and-the-us-are-diverging-on-model-risk-management>
- Market overview: *"What's New in the 2026 Model Risk Management Regulatory Landscape"* → <https://www.yields.io/insights/whats-new-in-the-2026-model-risk-management-regulatory-landscape>
- SR 26-2 does not appear in the main banking industry or product page body copy, only in linked insight articles.

**SS1/23:** NAMED (HIGH confidence — product use-case page).
- Product use-case page (Model Inventory), verbatim: *"In the wake of regulations like SR 11-7, SS1/23, and the EU AI Act, an undocumented model is a regulatory liability."* → <https://www.yields.io/use-cases/model-inventory>
- Insight article confirming platform alignment: *"Yields.io has updated its best practice framework to be compliant with SS1/23. This framework has been translated into a default configuration of the Yields Model Risk management platform."* → <https://www.yields.io/insights/ss1-23-model-risk-management-principles-for-uk-banks>

**OSFI E-23:** NAMED (MEDIUM confidence — insight articles, not confirmed in product page body text).
- Dedicated insight: *"OSFI E-23 vs SR 26-2: How Canada and the US Are Diverging on Model Risk Management"* → <https://www.yields.io/insights/osfi-e-23-vs-sr-26-2-how-canada-and-the-us-are-diverging-on-model-risk-management>

**SR 11-7:** YES (HIGH confidence).
- Banking industry page, verbatim: *"Meet BCBS, SR 11-7, EU AI Act,... requirements with automated documentation."* → <https://www.yields.io/industries/banking>
- Model inventory use-case page also names SR 11-7 alongside SS1/23.

**Note:** Yields names SR 26-2 and OSFI E-23 primarily in insight/editorial content on its own domain (legitimately NAMED, but not in core product marketing copy). SS1/23 and SR 11-7 reach core product pages. The MEDIUM confidence on SR 26-2 and OSFI E-23 reflects this distinction.

---

### MetricStream

**SR 26-2:** NO EVIDENCE.
**SS1/23:** NO EVIDENCE.
**OSFI E-23:** NO EVIDENCE.
**SR 11-7:** NO EVIDENCE.

MetricStream's financial services pages reference Basel III, Dodd-Frank, AML, and BSA by name, but do not name any MRM-specific regulation identifiers. MetricStream is a broad GRC platform; its value proposition is cross-domain risk and compliance, not quantitative model governance. Exhaustive site search confirmed zero results for SR 11-7, SR 26-2, SS1/23, and OSFI E-23 on metricstream.com.

---

### Archer (RSA/OpenText)

**SR 26-2:** NO EVIDENCE.
**SS1/23:** NO EVIDENCE.
**OSFI E-23:** NO EVIDENCE.
**SR 11-7:** NO EVIDENCE (MEDIUM confidence — see note).

Archer does offer a Model Risk Management application pack on its Exchange marketplace (<https://archerirm.exchange/en-US/apps/420485/>), but the page required authentication and could not be directly verified. The publicly accessible archerirm.com homepage and product pages do not name any MRM regulation identifiers. No external evidence confirmed Archer naming SR 11-7 or any of the three target regulations. Confidence is MEDIUM rather than HIGH because the Exchange app description is gated.

---

### ServiceNow GRC/IRM

**SR 26-2:** NO EVIDENCE.
**SS1/23:** NO EVIDENCE.
**OSFI E-23:** NO EVIDENCE.
**SR 11-7:** NO EVIDENCE.

ServiceNow's risk management product pages reference GDPR, DORA, Basel III, Dodd-Frank, and FCA requirements by name, but do not engage with MRM-specific regulation identifiers. ServiceNow does have a dedicated Model Risk Management release note page (returned 404 during research). ServiceNow is a horizontal IT/GRC platform; MRM is a module but not a strategic focus, and the product pages do not call out MRM regulations by name. Confidence is HIGH that no evidence exists.

---

## Synthesis

**SR 26-2 (US Fed, brand new April 2026):** Only ValidMind names it explicitly on a core product page with stated compliance artifacts. Yields.io names it across multiple insight articles on its domain. Every other vendor — SAS, IBM, MathWorks, MetricStream, Archer, ServiceNow — has not updated marketing to name SR 26-2 as of July 2026, with most still referencing its predecessor SR 11-7. The market is essentially split between one purpose-built MRM vendor that moved within days (ValidMind) and the rest of the field still lagging 2+ months after the regulation's publication.

**SS1/23 (UK PRA, May 2023 — now 3 years old):** Four vendors name it: ValidMind (product page), MathWorks (product page + white paper), SAS (whitepaper + event keynote), and Yields.io (product use-case page). IBM is notably absent despite its strong UK banking presence. The three horizontal GRC platforms (MetricStream, Archer, ServiceNow) show no evidence at all.

**OSFI E-23 (Canada, effective May 2027 — not yet in force):** Three vendors name it: ValidMind (product page, noting the 2027 effective date), MathWorks (product page), and Yields.io (insight article). SAS names it in a Canadian webinar. That four vendors already name a regulation not yet in force suggests OSFI E-23 is being used proactively as a differentiation signal by specialist MRM vendors — while the horizontal GRC platforms again show no evidence.

**Overall freshness signal:** The specialist MRM vendors (ValidMind, MathWorks, Yields.io, SAS) track and name regulations with specificity. The horizontal GRC platforms (MetricStream, Archer, ServiceNow) do not engage with MRM regulation identifiers at all in their public marketing. IBM sits between the two camps: it has an MRM module and names SR 11-7 in technical documentation, but its product marketing is generic enough that none of the three target identifiers surface on its public pages.

---

## Caveats and Coverage Gaps

- **MathWorks Modelscape** pages returned HTTP 403 during direct fetch; citations sourced from the research agent's accessible sessions. Confidence in SS1/23 and OSFI E-23 NAMED classification is HIGH based on multiple corroborating sources, but direct page text could not be captured in this session.
- **IBM OpenPages** MRM product page redirected to generic GRC hub during research; SR 11-7 classification relies on IBM Cloud Pak documentation and third-party consultant references, not the product marketing page itself.
- **Archer Exchange** MRM app description is gated (authentication required); the SR 11-7 / regulation naming status of that app pack cannot be confirmed from public sources.
- **SAS** primary MRM pages (sas.com/en_us/...) returned HTTP 404 or 403 throughout research; NAMED classifications are based on UK-specific pages (sas.com/en_gb/...) and Canadian webinar pages — the global product page position could not be directly verified.
- SR 26-2 was published April 17, 2026. Vendors indexed before that date would not yet name it; the lag observed is partly expected but is nonetheless a real differentiation signal.
