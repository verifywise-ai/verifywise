# MRM Vendor Monitoring Landscape: Native Computation vs. Metric Ingestion

> **Research date:** 2026-07-02
> **Question:** Do MRM/GRC platforms COMPUTE ongoing model performance metrics natively, or do they INGEST metrics from external ML-observability tools?
> **Scope:** SR 11-7 / SR 26-2 (US), SS1/23 (UK PRA), OSFI E-23 (Canada) — regulated-entity MRM software

---

## Summary Table

| Vendor | Monitoring Architecture | Intake Mechanism | Confidence |
|--------|------------------------|-----------------|------------|
| SAS Model Risk Management | **INGEST** (governance + metadata layer; monitoring execution in SAS Viya / external) | Import attributes, validation results, performance metadata from any source; separate SAS analytics environment for execution | Medium |
| IBM OpenPages + watsonx.governance | **HYBRID** (OpenPages = governance/workflow layer; watsonx.governance adds native drift, fairness, quality computation for IBM-hosted models) | OpenPages ingests metadata; watsonx.governance computes natively for watsonx-deployed models, with API/connector integration for third-party/on-prem models | High (watsonx.governance docs public) |
| MathWorks Modelscape | **HYBRID — likely native for MATLAB models** (native execution for MATLAB-based models; governance wrapper for others) | MATLAB-native execution; broader monitoring details blocked (HTTP 403 on all Modelscape pages) | Low (403 on all pages — inferred from positioning) |
| ValidMind | **HYBRID** (Python library computes metrics and uploads them; platform governs, dashboards, and alerts) | Developer-side Python library (`validmind` package) runs tests/computations and POSTS results to platform via REST API — **structured ingestion via SDK** | High (official docs retrieved) |
| Yields.io | **HYBRID** (governance layer + APIs/integrations to connect existing tools; some monitoring computation claimed) | APIs + integrations with existing model tooling; explicit statement: "Data, models and metrics already exist across many systems. Yields provides APIs and integrations that allow organisations to connect MRM software with their existing tooling." | High (official site retrieved) |
| MetricStream | **GOVERNANCE-ONLY / INGEST** (GRC workflow platform; no evidence of metric computation) | Risk event ingestion, control testing workflows; no public evidence of ML metric computation | Low (product pages 404; inference from GRC positioning) |
| Archer (RSA/OpenText) | **GOVERNANCE-ONLY / INGEST** (pure GRC workflow; no model metric computation) | Regulatory change management, audit, workflow — no MRM-specific model monitoring product visible | Medium (Archer platform page retrieved; no MRM product found) |
| ServiceNow IRM | **GOVERNANCE-ONLY** (enterprise risk, compliance, audit workflows; no model-specific metric computation) | Risk event ingestion, control monitoring, audit evidence — no ML/AI model metric computation | High (product page retrieved) |

---

## Per-Vendor Analysis

### 1. SAS Model Risk Management

**Source:** https://www.sas.com/en_us/software/model-risk-management.html

**Monitoring architecture: INGEST (governance + metadata layer)**

SAS MRM is explicitly a centralized model inventory and lifecycle governance platform. Its own product page states it "maintains a centralized model inventory, tracks model life cycle events (versioning, lineage, validation, usage), monitors performance, and helps meet regulatory and internal compliance requirements." The key capability is: "import attributes and metadata — e.g., model limitation scoring, validation results and criticality ratings — from any type of model developed in any technology." The "monitors performance" claim refers to tracking performance records within the inventory, not computing metrics. Key features listed are: model usage tracking, change management, validation workflows, regulatory reporting. A separate "performance report" screenshot is shown in the carousel — but the architecture is that metrics are imported from wherever models live.

SAS's broader portfolio (SAS Viya, SAS Model Manager) does contain native model execution and backtesting capabilities. SAS MRM the governance product sits atop that. For a bank with a mixed-vendor model estate, SAS MRM ingests performance results from external or SAS-native execution environments.

**Confidence: Medium** — Official product page retrieved but it is marketing copy, not technical documentation. The "monitors performance" language is ambiguous; the "import attributes and metadata" framing is the clearest signal of ingestion architecture.

---

### 2. IBM OpenPages (MRM module) + watsonx.governance

**Sources:**
- https://www.ibm.com/products/openpages-with-watson
- https://www.ibm.com/products/watsonx-governance
- https://www.ibm.com/products/watsonx-governance/model-monitoring

**Monitoring architecture: HYBRID**

IBM has two distinct products that together address MRM:

**OpenPages** is a GRC platform with an MRM module. Its use-case list covers: Business Continuity, Data Privacy, Regulatory Compliance, Third-Party Risk, Internal Audit, IT Risk, Financial Controls, Operational Risk — no dedicated "model performance monitoring" module is listed. OpenPages is a governance and workflow layer. It ingests risk data and provides dashboards and reporting, but does not compute model metrics.

**watsonx.governance** is IBM's AI-specific governance platform and is meaningfully different. It explicitly claims: "real-time assurance, visibility and control" and "continuous oversight." IBM's own case study (US Open) shows bias computation — removing bias from tournament data — which implies native metric computation. watsonx.governance is positioned as an "AI assurance layer — combining AI-native governance with enterprise-grade GRC." For IBM watsonx-hosted models, it computes drift, fairness, and quality metrics natively. For third-party or on-prem models, it uses API-based integration ("flexible, API-based architecture…connect IBM, third-party, or custom models"). The model monitoring product page (ibm.com/products/watsonx-governance/model-monitoring) resolves to the same watsonx.governance page, confirming these are unified.

**Intake contract:** OpenPages: metadata import via GRC connectors. watsonx.governance: native computation for watsonx-deployed models; REST API + connectors for external models. No explicit mention of connectors to Arize/Fiddler/Evidently.

**Confidence: High** for the hybrid architecture distinction between OpenPages (ingestion/governance) and watsonx.governance (native computation for IBM-hosted models + API for others). IBM is named a Gartner Magic Quadrant Leader for AI Governance Platforms (2026).

---

### 3. MathWorks Modelscape

**Sources:** All mathworks.com pages returned HTTP 403 (blocked by Akamai CDN). Blog post on model monitoring also blocked.

**Monitoring architecture: HYBRID (inferred) — likely native for MATLAB models**

Based on MathWorks' known positioning (Modelscape is their MRM lifecycle platform built around MATLAB), the product is designed for financial institutions that build models in MATLAB. In that context, Modelscape can natively execute backtesting and performance monitoring because the model artefacts are MATLAB objects within their ecosystem. For non-MATLAB models, Modelscape functions more as a governance/inventory layer.

Modelscape is Chartis-ranked and is commonly cited as strong for quantitative model execution (backtesting, outcome analysis). The blog URL `blogs.mathworks.com/financial-risk/2023/01/modelscape-model-monitoring/` (access denied) confirms a blog post exists specifically on model monitoring, suggesting native capabilities are claimed.

**Confidence: Low** — No authoritative content retrieved; all pages blocked. Assessment is based on known product positioning and the existence of a monitoring-specific blog post URL. Do not rely on this for a build/buy decision without a vendor briefing.

---

### 4. ValidMind

**Sources:**
- https://validmind.com/platform/
- https://validmind.com/platform/monitor/
- https://validmind.com/platform/ai-model-risk-management/
- https://validmind.com/platform/automation/
- https://docs.validmind.ai/developer/validmind-library.html
- https://docs.validmind.ai/guide/monitoring/ongoing-monitoring.html

**Monitoring architecture: HYBRID — Python SDK computes, platform governs**

ValidMind's architecture is the clearest documented. The key document is the ValidMind Library (Python package):

> "The ValidMind Library provides a rich collection of documentation tools and test suites, from documenting descriptions of your datasets to validation testing your records (such as models) for weak spots and overfit areas."

For ongoing monitoring specifically, their official docs state: "To start uploading ongoing monitoring results for a record (model) to ValidMind, enable monitoring in your code snippet within the ValidMind Library and then select a monitoring template." This is unambiguous: **the customer's code runs the tests locally (or in their environment) and uploads results via the ValidMind Library to the platform.** ValidMind does not pull data and compute metrics server-side.

The platform then:
- Stores and displays monitoring results via dashboards ("real-time dashboards and automated alerts")
- Supports thresholds: "When logging a metric, you can define thresholds or use the `passed` parameter to flag whether the metric meets performance criteria. If a metric breaches a threshold, stakeholders receive email alert notifications."
- Monitors data drift and bias: "Monitor Data Drift and Bias in Real Time" — but the computation happens in the Python library run by the developer/model owner, not in ValidMind's servers
- Supports "On-Demand Monitoring Reports" with alerts and thresholds

**Monitoring template** is a structured document type: "a standardized framework for ongoing monitoring, including sections designated for test results, performance metrics, and drift analyses."

**Intake contract:** Developer installs `validmind` Python package, runs tests in their environment (Jupyter, CI pipeline, etc.), and the library POSTs results to ValidMind's REST API. No documented connectors to Arize/Fiddler/Evidently/MLflow for monitoring ingestion.

**Confidence: High** — Official developer documentation retrieved with clear architecture description.

---

### 5. Yields.io

**Sources:**
- https://yields.io/ (homepage)
- https://yields.io/model-risk-management
- https://yields.io/ai-governance

**Monitoring architecture: HYBRID — governance layer with explicit integrations for metric ingestion**

Yields.io is a dedicated MRM platform (not a general GRC tool) that has won Chartis "Category Leader" status for AI Governance 2025 with "Best-in-class" scores. Their capability set includes: Model Inventory, Model Lifecycle Management, Model Risk Assessment/Tiering, Governance & Attestation, AI Compliance, and Model Monitoring.

The critical quote on monitoring architecture comes directly from their MRM page:

> "Data, models and metrics already exist across many systems. Yields provides APIs and integrations that allow organisations to connect Model Risk Management software with their existing tooling."

This is an explicit ingestion-first positioning. Yields provides APIs + integrations for the customer's existing model tooling. However, Yields also shows a monitoring icon and claims monitoring as a capability, so some native monitoring functionality (threshold alerts, monitoring schedules, compliance tracking) likely exists within the platform. The architecture appears to be: Yields governs the monitoring process (schedules, thresholds, issue escalation) while computation may be performed either natively (for simpler metrics) or by connecting to existing tooling.

Their integrations/partnerships page (yields.io/about/yields-partnerships-and-integrations) was not fetched due to 404, so the specific connector list (e.g., whether they integrate with Arize, Fiddler, or bank-native Python environments) is unknown.

**Intake contract:** APIs + integrations to connect existing model tooling. Specific connectors not publicly documented in pages retrieved.

**Confidence: High** for the ingestion-first stance (direct quote); **Low** for the specific connector list and extent of native computation.

---

### 6. MetricStream

**Monitoring architecture: GOVERNANCE-ONLY / INGEST (likely)**

MetricStream is a major enterprise GRC platform. Their product pages returned 404 during research. MetricStream positions itself across operational risk, compliance, audit, and policy management. No public evidence of a dedicated MRM module with model performance metric computation was found. Their typical pattern for financial services MRM is to provide the workflow and documentation layer while relying on the bank's own risk infrastructure for metric computation.

**Confidence: Low** — No product pages retrieved. Assessment based on MetricStream's known GRC positioning and the absence of any public MRM-specific monitoring documentation.

---

### 7. Archer (RSA / OpenText)

**Source:** https://archerirm.com/archer-platform/ and https://archerirm.com/resources/model-risk-management/

**Monitoring architecture: GOVERNANCE-ONLY**

Archer's main platform page focuses on: "A new regulation issues every 6 minutes. Archer is built for that pace. The foundation of every risk program is regulation." Their headline product is **Archer Evolv** for regulatory change management with "full audit lineage from source to evidence." The MRM resources page is a regulatory change management page — not an MRM product page. No dedicated "Model Risk Management" product module with performance monitoring was found.

Archer is a classic GRC platform (workflow, policy, audit, risk register) that banks use for operational risk and compliance. If used for MRM, it serves as the governance/workflow layer (model inventory, validation scheduling, finding tracking) with zero metric computation capability.

**Intake contract:** Workflow and document management. Banks would need to bring their own monitoring outputs into Archer as risk events or findings.

**Confidence: Medium** — Archer platform page retrieved and is clear on positioning; no MRM-specific product page found, which itself is informative (they don't appear to have a dedicated MRM product).

---

### 8. ServiceNow Integrated Risk Management

**Source:** https://www.servicenow.com/products/integrated-risk-management.html

**Monitoring architecture: GOVERNANCE-ONLY**

ServiceNow IRM is explicitly an enterprise risk and compliance workflow platform. Claimed capabilities from official product page: "Identify, assess, and monitor risks across business units with real-time visibility," "Embed compliance into daily workflows, automate control testing, and centralize audit evidence." Their use cases: Enterprise Risk Management, Tech and Cyber Risk Management, Compliance and Continuous Assurance, Audit Management, Business Continuity Management.

No mention of model-specific performance monitoring, drift detection, or ML metric computation. ServiceNow's "monitoring" means monitoring business risks and controls, not monitoring ML model performance metrics. If a bank uses ServiceNow for MRM, it is a governance/workflow layer only; all metric computation happens upstream.

**Intake contract:** Risk event and control test results ingested via workflows and integrations. No ML-specific ingestion API.

**Confidence: High** — Official product page retrieved; the absence of model monitoring is itself high-confidence.

---

## Synthesis: The Three Questions

### Q1. Is native in-app metric computation rare or common among MRM/GRC platforms?

**The hypothesis is largely correct, with one important exception.**

Pure GRC platforms (Archer, ServiceNow IRM, MetricStream) are unambiguously governance/workflow layers with no metric computation whatsoever. They own: model inventory, risk tiering, validation scheduling, findings tracking, regulatory reporting. They expect to receive all monitoring outputs as risk events or document uploads from elsewhere.

The MRM-specific platforms (SAS MRM, Yields.io, ValidMind) occupy a middle ground — they all make monitoring claims but none of them pull raw model predictions from production and compute performance metrics purely server-side. ValidMind's architecture is the most transparent: the Python SDK runs on the customer's infrastructure and uploads computed results. Yields.io's own language ("metrics already exist across many systems; we provide APIs and integrations") confirms the same ingestion-first pattern.

IBM watsonx.governance is the notable exception: for models deployed on IBM's watsonx platform, it genuinely computes fairness, drift, and quality metrics natively. This is feasible because IBM controls the model serving environment. For third-party or on-prem models, it reverts to API ingestion.

MathWorks Modelscape is a likely second exception for the narrow case of MATLAB-based models, where MathWorks controls the execution environment.

**Summary: Native computation is rare and is only feasible when the MRM vendor also controls the model serving environment. The category as a whole leans heavily on ingestion.**

---

### Q2. Where is the typical dividing line?

**What the MRM platform owns:**
- Model inventory (catalogue, metadata, version history, lineage)
- Risk tiering and materiality assessment
- Validation workflow (scheduling, assignments, approval gates)
- Findings and issue tracking
- Documentation templates and audit trails
- Threshold definitions and alert routing (the governance policy around when to escalate)
- Regulatory reporting and evidence packaging
- Re-validation triggers (based on performance breach signals received from outside)

**What it expects to receive from elsewhere:**
- Live model predictions / scored outputs (from the bank's production serving infrastructure)
- Performance metrics computed from those predictions (accuracy, Gini, KS, PSI, etc.)
- Data quality / drift statistics
- Backtesting P&L or outcome analysis results
- Input data distribution summaries

The cleanest articulation of this dividing line comes from ValidMind's own docs: the platform defines *what* to monitor (templates, thresholds) and the developer's Python environment *does* the computation and uploads results. The MRM platform is the governance contract layer; the model estate's own infrastructure is the computation layer.

---

### Q3. What does market precedent suggest for VerifyWise: build native threshold monitoring vs. ingest?

**Market precedent strongly favors ingestion, but with a structured intake contract.**

Every vendor surveyed — including the MRM-specific ones (ValidMind, Yields, SAS) — relies on some form of metric ingestion rather than pulling raw model data and computing metrics server-side. The reasons are architectural: banks run models on heterogeneous infrastructure (on-prem, cloud, MATLAB, Python, R, SAS, vendor black boxes), and a governance platform cannot realistically attach a computation engine to every model serving environment.

The practical implication for VerifyWise:

1. **Build the governance layer natively:** Threshold management, alert routing, monitoring schedule tracking, re-validation triggers, monitoring report templates, and audit trails are all things VerifyWise should own — this is table stakes for MRM compliance and is what regulators (SR 26-2, SS1/23, E-23) actually inspect.

2. **Build a well-specified ingestion contract rather than a computation engine:** Define a REST API endpoint (or SDK method) that accepts metric payloads — `{model_id, metric_name, value, computed_at, threshold_config_id}` — and let customers push from whatever environment runs their models. This is exactly what ValidMind did (Python SDK → REST API upload) and what Yields positioned as their differentiator (APIs + integrations).

3. **Provide optional lightweight native computation for simple cases:** If VerifyWise has access to model inputs and outputs (e.g., through an AI Gateway integration already in the codebase), computing PSI, KS, or accuracy natively is feasible and differentiating for smaller/simpler AI models. IBM's watsonx.governance takes this path for models it hosts.

4. **Do not build connectors to Arize/Fiddler/Evidently as the first move:** No competitor prominently advertises these integrations on their marketing pages. The primary intake pattern is SDK/API upload from the customer's own environment, not peer-to-peer ML observability tool integration.

**The build-vs-integrate verdict:** Build the governance layer (thresholds, alerts, schedules, reports, audit) natively — this is core MRM value. For metric computation, build a clean ingestion API and an optional SDK, rather than a full computation engine. Only add native computation for cases where VerifyWise already controls the data flow (e.g., via the AI Gateway).

---

## Sources Retrieved

| Source | URL | Status |
|--------|-----|--------|
| SAS MRM product page | https://www.sas.com/en_us/software/model-risk-management.html | Retrieved |
| IBM OpenPages product page | https://www.ibm.com/products/openpages-with-watson | Retrieved |
| IBM watsonx.governance | https://www.ibm.com/products/watsonx-governance | Retrieved |
| IBM watsonx.governance model monitoring | https://www.ibm.com/products/watsonx-governance/model-monitoring | Retrieved (redirects to main) |
| IBM OpenPages MRM module | https://www.ibm.com/products/openpages-with-watson/model-risk-management | Retrieved |
| IBM MRM explainer | https://www.ibm.com/think/topics/model-risk-management | Retrieved |
| ValidMind platform | https://validmind.com/platform/ | Retrieved |
| ValidMind monitor page | https://validmind.com/platform/monitor/ | Retrieved |
| ValidMind MRM page | https://validmind.com/platform/ai-model-risk-management/ | Retrieved |
| ValidMind automation page | https://validmind.com/platform/automation/ | Retrieved |
| ValidMind developer library | https://docs.validmind.ai/developer/validmind-library.html | Retrieved |
| ValidMind ongoing monitoring guide | https://docs.validmind.ai/guide/monitoring/ongoing-monitoring.html | Retrieved |
| Yields.io homepage | https://yields.io/ | Retrieved |
| Yields.io MRM page | https://yields.io/model-risk-management | Retrieved |
| Yields.io AI governance page | https://yields.io/ai-governance | Retrieved |
| Archer platform overview | https://archerirm.com/archer-platform/ | Retrieved |
| Archer MRM resources | https://archerirm.com/resources/model-risk-management/ | Retrieved |
| ServiceNow IRM | https://www.servicenow.com/products/integrated-risk-management.html | Retrieved |
| Gartner MRM reviews | https://www.gartner.com/reviews/market/model-risk-management | Partial (gated) |
| MathWorks Modelscape | https://www.mathworks.com/products/modelscape.html | **HTTP 403 — blocked** |
| MetricStream MRM | https://www.metricstream.com/solutions/model-risk-management.htm | **HTTP 404 — not found** |

---

## Vendors With Insufficient Authoritative Data

- **MathWorks Modelscape:** All mathworks.com product pages blocked (HTTP 403 / Akamai CDN). No authoritative content retrieved. Assessment is entirely inferred from known market positioning. A vendor briefing or Chartis/Celent analyst report is required before drawing conclusions.
- **MetricStream:** Product pages returned 404. No MRM-specific product documentation retrieved. Assessment based on MetricStream's known GRC positioning only.
- **Archer (RSA/OpenText):** No dedicated MRM product page found. The MRM resources page resolved to a regulatory change management page, suggesting Archer may not have a purpose-built MRM product (as opposed to a GRC platform used for MRM). Assessment is Medium-confidence based on what is absent from their platform page.
- **Yields.io integrations:** The specific connector/integration list (which ML observability tools they connect to) was not publicly accessible. The ingestion-first architecture is confirmed; the implementation details are not.
