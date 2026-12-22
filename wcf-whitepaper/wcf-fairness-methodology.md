# How VerifyWise Calculates Fairness and Bias of AI Decisions

**Prepared for:** WCF Insurance
**Prepared by:** VerifyWise
**Date:** May 20, 2026
**Version:** 1.0
**Audience:** Risk, compliance and model-governance officers

---

## Executive summary

This document explains how the VerifyWise Bias and Fairness module measures and reports the fairness of AI-driven decisions. It is written for risk and compliance teams at a US insurer who need to satisfy NAIC and state insurance department expectations for AI systems used in underwriting, claims handling, pricing and fraud detection.

The module rests on three commitments that a regulated insurer should expect from a fairness tool:

1. **Calculations are transparent and reproducible.** Every fairness figure in a VerifyWise report can be recalculated from the input CSV using the published formulas. There is no proprietary or black-box score that cannot be explained to a regulator.
2. **Each audit is anchored to a named regulatory framework.** The analyst selects a preset that fixes the jurisdiction, the underlying statute or guidance, and the thresholds the audit will apply. The report cites the legal basis for every flag raised.
3. **The output is a regulator-ready artifact.** Each audit produces a dated PDF that documents the methodology, the input data, the per-group results and the known limitations, formatted to align with the cited framework.

---

## 1. Where the Bias and Fairness module fits

The Bias and Fairness module is one component of the VerifyWise AI governance platform. It runs inside the Evals workspace and integrates with the platform's risk register, policy manager, model inventory and use case register.

A typical workflow for an insurer is:

1. The AI use case (for example, "personal auto pricing model v3") is recorded in the VerifyWise model inventory and linked to the applicable regulatory frameworks: NIST AI RMF, the NAIC Model Bulletin on AI, and any state-specific rules.
2. Before deployment, and on a recurring cadence (typically quarterly or after each model retrain), the model owner runs a Bias and Fairness audit against a representative sample of decisions.
3. The audit report is stored in the Evidence Hub, attached to the use case, and linked to the policy obligations it satisfies.
4. Flagged results prompt a remediation entry in the risk register, with an assigned owner and a due date. The handoff is currently manual; see Section 6.

The audit module does not connect to a live production model. It operates on a CSV of decisions the model has already produced. This keeps production systems isolated from the audit tool and introduces no additional operational risk.

---

## 2. What the module measures

The module calculates fairness in one of three modes. The mode chosen depends on the type of output the model produces.

### Mode A. Selection rate analysis

Used when the AI system produces a binary decision: approve or deny, refer or auto-issue, flag for fraud review or clear.

For each demographic group (within a protected attribute, meaning a demographic characteristic such as sex or race/ethnicity that anti-discrimination law treats as protected), the module first calculates the **selection rate**: the share of applicants in that group who received a positive decision.

It then calculates the **adverse impact ratio**: each group's selection rate divided by the selection rate of the group the system treats most favorably. This is the four-fifths-rule comparison required by the New York City Local Law 144 final rule and consistent with the EEOC's Uniform Guidelines on Employee Selection Procedures (1978).

A group is flagged when its impact ratio is strictly below the configured threshold. The default threshold is **0.80**, the four-fifths rule that US enforcement agencies have applied to disparate-impact analysis since 1978.

### Mode B. Scoring rate analysis

Used when the AI system produces a continuous score rather than a binary decision: an underwriting score, a fraud likelihood, or a customer-lifetime-value estimate.

The module calculates the share of records in each group that scored above the overall median, then applies the same impact-ratio logic as Mode A. This mode fits cases where downstream business processes use the score to rank or tier applicants without a fixed accept/deny cutoff.

### Mode C. Classification fairness metrics

Used when the AI system produces a prediction and the actual outcome is later known. A fraud model where investigated cases were later confirmed or refuted is the typical case.

For each group the module compares the model's predictions to the actual outcomes (the **confusion matrix**, meaning the count of correct and incorrect predictions for each group) and reports six per-group performance figures: the share of actual positives correctly caught, the share of actual negatives wrongly flagged, the share of actual positives missed, the share of actual negatives correctly cleared, the share of flagged cases that were genuinely positive, and overall accuracy.

It then reports three cross-group fairness gaps:

- **Catch-rate gap** — the largest minus the smallest catch rate across groups, also known in the academic literature as the equal opportunity difference.
- **Combined error gap** — the larger of the catch-rate gap and the false-alarm gap, taken as a worst-case view, also known as the equalized odds difference.
- **Precision gap** — the largest minus the smallest precision across groups, also known as the predictive parity difference.

These three are the gaps NIST AI RMF and ISO/IEC 42001 conformity assessors most commonly request. The academic names are noted so the WCF data team can reconcile them with internal vocabulary.

### Score distribution analysis (all modes)

Whenever a score column is present, the module also calculates a per-group histogram (20 bins), per-group mean, median and standard deviation, and a **distribution comparison test** (a two-sample Kolmogorov-Smirnov test) that flags cases where one group's score distribution differs significantly from the overall distribution.

This catches situations where the average outcome is similar across groups but the spread of scores differs in ways that affect borderline decisions.

### Intersectional analysis

Intersectional analysis examines combinations of protected attributes — for example, women in a specific age band — that can reveal bias which single-attribute analysis misses.

When configured, the module calculates the impact ratio for combinations such as sex by race/ethnicity, or age band by disability status. Combinations representing less than 2% of the population (the NYC LL144 preset default; configurable per preset) are excluded from flagging and labeled "N/A" to prevent statistically unreliable findings.

---

## 3. How an audit is configured

An analyst configures an audit in four steps inside the VerifyWise UI.

**Step 1. Compliance framework.** The analyst selects one of sixteen built-in presets, each anchored to a specific statute or guidance document. Presets most relevant to a US insurer include:

- Colorado SB 169 / Reg 10-1-1 (insurance-specific AI bulletin)
- NIST AI Risk Management Framework
- ISO/IEC 42001 conformity assessment
- New Jersey, Texas (TRAIGA), Illinois (HB 3773) and California (FEHA) anti-discrimination frameworks
- Custom (analyst-defined thresholds and categories)

Additional presets for international frameworks, including the EU AI Act, are available in the product and listed in Appendix B.

Each preset fixes the protected categories, the groups within each category, the threshold, the small-sample exclusion rule, the required metadata and the metric mode. The preset cannot be modified mid-audit, so an audit run against a regulatory framework will apply that framework's thresholds and categories without analyst override.

**Step 2. AI system information.** System name, model version, auditor identity, deployment context and the date range covered by the data. The wizard labels this step "AEDT information" for NYC LL144 audits and "AI system information" for other frameworks. This metadata appears on the report cover.

**Step 3. Demographic data.** The analyst uploads the CSV and maps columns. The CSV must contain:

- One column per configured protected category (for example `sex`, `race_ethnicity`, `age_band`)
- An outcome column (`selected`, boolean) for Mode A
- A score column (`score`, numeric) for Mode B
- A prediction column plus a ground-truth column (`prediction`, `ground_truth`, boolean) for Mode C

The UI reads the CSV headers and lets the analyst map each required field. Records with missing or unrecognized values for the protected attribute are excluded from the analysis, with the excluded count reported in the limitations section.

**Step 4. Review and run.** The configuration is locked, the audit is submitted to the EvalServer, and the analyst receives an audit ID for tracking.

---

## 4. What the audit produces

### In-app results screen

- Summary cards: total records, total positive decisions, overall selection rate, total flags raised
- One results table per protected category with columns: group, count, positive decisions, selection rate, impact ratio, status (Pass or Flag)
- One intersectional results table when intersectional analysis is enabled
- A score distribution section with per-group histograms, descriptive statistics and the distribution comparison result, when a score column is present
- Per-group classification metrics with the three fairness gaps, when Mode C is used

Rows are color-coded: green for Pass, red for Flag, and a neutral color for groups excluded by the small-sample rule (labeled "N/A"). The audit does not produce an overall pass/fail label. Each group's status is reported separately so that a small but legally significant gap in one group is visible rather than averaged into an overall figure.

### Downloadable PDF report

Every audit produces a formal PDF using a template that matches the preset. The PDF includes a cover page (system name, version, auditor, framework, audit date), a methodology section describing the formulas and data inputs, the full results tables, a limitations section documenting excluded records and missing data, and a citation to the underlying statute or guidance.

Presets with codified reporting requirements (NYC LL144 and Colorado SB 169) use a template that follows the format the regulator has indicated it expects. Other presets use a generic template.

### Raw data export

A JSON export of the full results is available for ingestion into an internal data warehouse or model risk management system.

---

## 5. Continuous monitoring vs. point-in-time assessment

A Bias and Fairness audit in VerifyWise is a point-in-time assessment by design: it analyses a specific batch of decisions against a fixed threshold and produces a dated artifact documenting what was true on that date. This is the format US insurance regulators and the EEOC require when evaluating disparate impact.

Continuous monitoring is achieved by running the audit on a recurring cadence and retaining the resulting reports over time. The pattern WCF would typically follow is:

- **At every model retrain**, the model owner runs an audit against a representative sample of decisions produced by the new model version. The PDF is stored in the Evidence Hub and attached to the model record in the inventory.
- **On a scheduled cadence** (typically quarterly, set by WCF policy), an audit is run on the most recent decision window even if the model has not been retrained. This catches changes caused by shifts in the input population rather than changes to the model itself.
- **When a flag is raised**, the audit triggers a remediation entry in the AI risk register (covered in Section 6).

Each PDF is timestamped and retained. When an exam team asks how fairness changed between January and June, the answer is two reports and the difference between them, rather than a single live dashboard. This evidence-trail approach matches how state insurance examiners read model risk documentation today.

For teams that also want a live signal between scheduled audits, VerifyWise's separate Post-Market Monitoring module tracks drift indicators on the underlying model. The two modules are complementary: monitoring tells WCF when an unscheduled audit is warranted, and the audit produces the documented finding.

---

## 6. How findings feed the AI risk register

VerifyWise ships a separate AI risk register module. The two modules are independent: the audit produces evidence, the risk register tracks the response. The handoff is currently a manual step. When a fairness audit flags a group, the model owner (or a designated fairness reviewer) creates a corresponding entry in the risk register and attaches the audit PDF as evidence.

A risk-register entry carries a description, an assigned owner, a due date, a risk classification consistent with WCF's existing risk taxonomy, and any linked controls. Remediation actions tracked there can include retraining the model with rebalanced data, adjusting decision thresholds for affected groups, adding human review for borderline cases, or documenting why the result is an artifact of the data rather than the model.

The two modules are intentionally loosely coupled. The audit produces a dated artifact that does not depend on the rest of the platform; the risk register records the operational response. A regulator reviewing the file later sees what was found in the PDF and what was done in the register, with the relationship between them captured by the attached evidence rather than an automated workflow.

---

## 7. Why this approach suits an insurer

WCF, like other US insurers, operates inside a layered regulatory environment for AI:

- The **NAIC Model Bulletin on the Use of Artificial Intelligence Systems by Insurers** (adopted by 20+ states as of 2026) requires insurers to test for and document algorithmic bias.
- The **Colorado Division of Insurance Reg 10-1-1** sets specific testing and reporting requirements for life insurers using external consumer data and predictive models, with similar rules being drafted for P&C lines.
- The **New York DFS Insurance Circular Letter No. 7** on external consumer data and AI requires documentation of fairness analysis.
- **State-level anti-discrimination statutes** in CA, IL, NJ and NY prohibit unfair discrimination in rates, eligibility and claims handling based on protected attributes.

The VerifyWise approach maps onto these expectations because:

- The four-fifths impact-ratio test is the benchmark federal agencies have used to evaluate disparate impact since 1978, and is the test US insurance regulators cite when defining unfair discrimination in algorithmic decision-making.
- The preset-driven design makes it clear to an examiner which legal standard each audit was run against, with the threshold and protected categories explicit on the cover page.
- The methodology is reproducible from the input CSV, so a regulator's data scientist can independently verify any figure in the report.
- The PDF is suitable for inclusion in an exam workpaper or an NAIC market conduct exam response.

### Mapping to NIST AI RMF and NAIC guidance

The table below shows how each output of a Bias and Fairness audit supports a specific obligation in NIST AI RMF 1.0 and the NAIC Model Bulletin.

| Audit output | NIST AI RMF function | NAIC Model Bulletin section |
|---|---|---|
| Selection rate per group + adverse impact ratio | MEASURE 2.11 (fairness and bias evaluated and results documented) | Section 4 (Testing) — algorithmic discrimination testing |
| Catch-rate gap, combined error gap, precision gap | MEASURE 2.11 + MEASURE 4.2 (testing, evaluation, validation and verification) | Section 4 (Testing) — model performance across demographic groups |
| Score distribution and distribution comparison per group | MEASURE 2.3 (system performance evaluated) | Section 4 (Testing) — drift and distributional analysis |
| Limitations section + small-sample disclosures | MANAGE 4.3 (uncertainty and limitations communicated) | Section 5 (Documentation) — transparency about model boundaries |
| Per-preset legal citation in PDF | GOVERN 1.1 (legal and regulatory requirements understood) | Section 2 (Governance) — regulatory alignment |
| Dated PDF + JSON export retained as evidence | GOVERN 1.2 (accountability structures) | Section 6 (Record Retention) — auditable records |

This is the same framing VerifyWise uses when supporting customers responding to a state insurance department inquiry or an NAIC market conduct exam.

---

## 8. Methodology transparency

Three points compliance teams typically raise:

**Implementation.** The fairness metrics are written in Python using only the language's standard library. There is no dependency on a proprietary fairness package whose internals could change between releases or whose source is not auditable. The distribution comparison statistic is computed from first principles. Every formula in this document corresponds line for line to the production code, and the relevant code is available for review on request.

**Small-sample handling.** The small-sample exclusion is configurable per preset. The NYC LL144 preset sets it at 2% of the population, consistent with the final-rule guidance; other presets set their own value. Groups falling below the configured threshold are excluded from the impact-ratio calculation, so that a selection rate based on a small number of records does not produce a flag. The excluded groups and their record counts are disclosed in the limitations section of the PDF.

**Missing data.** Records with missing values in either the outcome column or the protected-attribute column are excluded from the relevant calculation, and the counts are reported. The module does not impute protected attributes. Imputation would introduce a non-auditable assumption into a regulated report.

---

## 9. What the module does not do

The module's scope is intentionally narrow:

- It does not connect to a live production model. The model owner supplies a CSV of decisions.
- It does not produce a single aggregate fairness score. Group-level status is reported separately so that a small but legally significant gap in one group is not averaged into an overall figure.
- It does not replace a qualitative fairness review. The numerical analysis is one input to a broader review that includes model design, training data documentation and human review of borderline cases.
- It does not compute every fairness metric in the academic literature. It computes the measures US and EU regulators have indicated they will rely on in enforcement: the adverse impact ratio, the catch-rate gap, the combined error gap, the precision gap and a score-distribution comparison.
- It does not certify the model. Certification is a determination an insurer's compliance function or third-party assessor makes; the module produces the evidence on which that determination rests.

---

## 10. How this maps to WCF's likely use cases

| WCF AI use case | Suggested audit mode | Suggested preset | Cadence |
|---|---|---|---|
| Personal auto pricing model | Mode A (selection rate) or Mode B (scoring rate) on accept-rate or tier-assignment | Colorado SB 169 or NAIC Model Bulletin | Per WCF policy and after each retrain |
| Property underwriting score | Mode B (scoring rate) | NAIC Model Bulletin + state-specific (e.g. NY DFS) | Per WCF policy and after each retrain |
| Fraud detection model | Mode C (fairness metrics) using investigated cases as ground truth | NIST AI RMF + state anti-discrimination | Per WCF policy and after each retrain |
| Claims segmentation or triage | Mode A (selection rate) on referral-to-adjuster outcome | NAIC Model Bulletin | Per WCF policy and after each retrain |
| Subrogation or recovery prioritization | Mode B (scoring rate) | NIST AI RMF | Per WCF policy and after each retrain |

Cadence should follow WCF's enterprise model risk management policy and any applicable state filing commitments.

---

## 11. Next steps

To make the upcoming meeting productive, the following items would help:

1. A list of WCF AI use cases that are candidates for Bias and Fairness auditing, including the model type, the decision the model produces, and whether ground-truth labels are available.
2. The protected attributes WCF tracks for each use case. Some attributes are likely to be inferred rather than self-reported, which is common in insurance; the module accepts inferred attributes and discloses the inference in the limitations section.
3. The regulatory framework or frameworks WCF wants each audit to anchor to. VerifyWise can preconfigure the presets ahead of the meeting demo.
4. WCF's intended cadence and ownership model: who runs the audits, who reviews the PDFs, and how flagged results escalate.

VerifyWise can run a live walkthrough of the module against a synthetic insurance dataset during the meeting.

---

## Appendix A. Formula reference

For readers who want to verify the figures directly.

| Quantity | How it is calculated |
|---|---|
| Selection rate (per group) | Number of records where the system selected applicants in the group, divided by the total number of records in that group |
| Impact ratio (per group) | The group's selection rate divided by the highest selection rate seen across all groups |
| Catch rate / true positive rate (per group) | Number of correctly predicted positives in the group, divided by the total number of actual positives in the group |
| False-alarm rate / false positive rate (per group) | Number of incorrectly predicted positives in the group, divided by the total number of actual negatives in the group |
| Precision (per group) | Number of correctly predicted positives in the group, divided by all predicted positives in the group |
| Catch-rate gap (equal opportunity difference) | The largest catch rate across groups minus the smallest |
| Combined error gap (equalized odds difference) | The larger of the catch-rate gap and the false-alarm gap |
| Precision gap (predictive parity difference) | The largest precision across groups minus the smallest |
| Distribution comparison statistic (Kolmogorov-Smirnov) | The greatest vertical distance between the group's cumulative score distribution and the overall cumulative score distribution |

## Appendix B. Regulatory anchors built into the presets

- New York City Local Law 144 final rule (automated employment decision tools)
- EEOC Uniform Guidelines on Employee Selection Procedures (1978)
- EU AI Act Article 9 (risk management) and Article 10 (data and data governance)
- NIST AI Risk Management Framework 1.0
- ISO/IEC 42001:2023 (AI management system)
- Colorado SB 169 and Reg 10-1-1
- Colorado SB 205 (Colorado AI Act)
- California Fair Employment and Housing Act
- Illinois House Bill 3773
- New Jersey AI Anti-Discrimination Bulletin
- Texas Responsible AI Governance Act (TRAIGA)
- Singapore Workplace Fairness Act
- South Korea AI Framework Act
- Brazil Bill 2338 (Marco Legal da IA)
- UK GDPR and Equality Act 2010

---

*This document describes the Bias and Fairness module as it ships in VerifyWise as of May 2026. Specific presets and thresholds may be updated as regulators issue new guidance; for the current state of any preset, contact your VerifyWise account team.*
