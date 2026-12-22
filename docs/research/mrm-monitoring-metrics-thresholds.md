# MRM Model Monitoring Metrics & Threshold Conventions

> **Purpose:** Product spec input for a "threshold definition per (model, metric)" feature.
> **Research date:** 2026-07-02
> **Scope:** Banking/financial-services MRM. AI/ML-era additions marked explicitly.

---

## How to read the confidence column

| Tag | Meaning |
|-----|---------|
| **REGULATORY** | Numeric value appears verbatim in a regulatory text or standard (Basel, SR 26-2, OSFI E-23, FRTB). |
| **CITED CONVENTION** | Widely cited in peer-reviewed or industry literature with a traceable source; not in regulatory text. |
| **RULE-OF-THUMB** | Common practitioner heuristic; circulates widely but has no single authoritative source. |
| **SET-AT-VALIDATION** | No standard numeric value; the model owner sets the threshold at validation time based on model type and materiality. |

---

## 1. Primary Sources Consulted

| Source | Abbreviation used below |
|--------|------------------------|
| BCBS, *Supervisory framework for the use of "backtesting" in conjunction with the internal models approach to market risk capital requirements*, Jan 1996 (BIS publ/bcbs22) | **Basel-1996** |
| BCBS, *Minimum capital requirements for market risk* (FRTB), Jan 2019, rev. Feb 2019 (BIS bcbs/publ/d457) | **FRTB-2019** |
| Federal Reserve / OCC / FDIC, *Revised Guidance on Model Risk Management*, SR 26-2, April 17, 2026 (supersedes SR 11-7, 2011) | **SR 26-2** |
| OSFI, *Guideline E-23 – Model Risk Management*, September 2025, effective May 2027 | **OSFI E-23** |
| ValidMind, *Ongoing monitoring guide and threshold/alert documentation*, docs.validmind.ai | **ValidMind** |

---

## 2. Metric & Threshold Reference Table

### 2A. Population / Input Stability

| Metric | What it measures | Model types | Direction (which is worse) | Conventional threshold / bands | Source & confidence |
|--------|-----------------|-------------|---------------------------|-------------------------------|---------------------|
| **PSI** — Population Stability Index | Shift in the overall score or output distribution between development and monitoring periods. Formula: Σ (Actual% − Expected%) × ln(Actual% / Expected%) | All scoring / classification models (credit, fraud, AML, churn) | Higher PSI = worse (more shift) | **< 0.10** = no significant shift, no action required. **0.10–0.25** = moderate shift, investigate. **> 0.25** = significant shift, model review/recalibration required. | **CITED CONVENTION** — PSI bands appear consistently in credit-scoring validation literature (e.g., Siddiqi, *Credit Risk Scorecards*, Wiley 2006; Yeh & Lien 2009) and are reproduced in most bank model validation policies and vendor tools (ValidMind, SAS MRM). Not in regulatory text. |
| **CSI** — Characteristic Stability Index | Shift in the distribution of a single input feature between development and monitoring. Same formula as PSI applied per-variable. | All scoring models — applied to each predictor variable | Higher CSI = worse | Same bands as PSI by convention: **< 0.10** stable, **0.10–0.25** monitor/investigate, **> 0.25** action. | **RULE-OF-THUMB** — CSI is not a formal standard; it inherits PSI bands by analogy. Any single-variable application uses identical thresholds in practice. |
| **KL Divergence / JS Divergence** | Information-theoretic measure of distribution shift between reference and current data. | ML/AI models, feature drift monitoring | Higher = worse | **SET-AT-VALIDATION** — no industry standard numeric cutoff; alert thresholds are model-specific. PSI is preferred in banking MRM because its bands are established. | **SET-AT-VALIDATION** |
| **Wasserstein Distance (Earth Mover's Distance)** | Distance between two probability distributions; sensitive to tails. | ML/AI continuous-output models | Higher = worse | **SET-AT-VALIDATION** | **SET-AT-VALIDATION** — newer, well-sourced in ML literature (Arjovsky et al., 2017) but no banking threshold convention. Mark as AI/ML-era. |

---

### 2B. Discrimination / Predictive Performance (Classification & Scoring)

| Metric | What it measures | Model types | Direction | Conventional threshold / bands | Source & confidence |
|--------|-----------------|-------------|-----------|-------------------------------|---------------------|
| **AUC** (Area Under the ROC Curve) | Rank-ordering ability; probability that a positive instance is scored higher than a negative one. Range 0.5–1.0. | All binary classifiers: PD (probability of default), fraud, AML | Lower = worse | Absolute: **< 0.70** often flagged as poor discrimination (rule of thumb); **0.70–0.80** acceptable; **> 0.80** good. More important in practice: **relative decline** from validation baseline (see below). | **RULE-OF-THUMB** for absolute. Relative decline threshold is **SET-AT-VALIDATION**. |
| **Gini Coefficient** | Gini = 2 × AUC − 1. Measures separation between good/bad borrowers; 0 = random, 1 = perfect. | PD / credit scoring models | Lower = worse | Material deterioration trigger: a **drop of 5–10 percentage points (pp) from validation** Gini is a common MRM policy trigger for investigation; a **drop >10 pp** typically triggers re-validation. | **RULE-OF-THUMB** — the 5/10 pp bands are common in bank credit-model validation policies but are not specified in SR 26-2, OSFI E-23, or Basel text. SR 26-2 says track "ongoing performance" but leaves thresholds to the institution. |
| **KS Statistic** (Kolmogorov-Smirnov) | Maximum separation between cumulative distributions of positive and negative classes. Range 0–1 (or 0–100%). | PD / credit scoring models; most commonly used alongside Gini | Lower = worse | Absolute guidance (rule of thumb only): **< 20%** weak; **20–40%** acceptable; **> 40%** good. Monitoring trigger: KS drop **> 5 pp from validation** warrants investigation. | **RULE-OF-THUMB** — absolute bands reproduced in practitioner texts (Thomas, Edelman & Crook, *Credit Scoring and Its Applications*, SIAM 2002). No regulatory numeric value. |
| **Accuracy / Precision / Recall / F1** | Classification correctness metrics. | Binary classifiers (fraud, AML, document classification) | Lower = worse | **SET-AT-VALIDATION** — no banking-industry standard numeric. Threshold is model-specific, set at validation relative to an acceptable false-positive/false-negative trade-off. | **SET-AT-VALIDATION** |
| **Lift / Divergence** | Relative improvement over random; separation between predicted score buckets and observed default rates. | Scorecard models | Lower = worse | **SET-AT-VALIDATION** | **SET-AT-VALIDATION** |

---

### 2C. Calibration / Accuracy of Predictions

| Metric | What it measures | Model types | Direction | Conventional threshold / bands | Source & confidence |
|--------|-----------------|-------------|-----------|-------------------------------|---------------------|
| **A/E Ratio** (Actual-to-Expected) | Ratio of observed outcomes to model-predicted outcomes. A/E = 1.0 means perfect calibration. | PD models (credit), insurance loss models, LGD | Deviation in either direction is worse | Common alert bands: **A/E < 0.80 or > 1.20** (i.e., ±20% of expected) triggers investigation; **< 0.70 or > 1.30** triggers model review/recalibration. | **CITED CONVENTION** — ±20% / ±30% bands are widely documented in credit-risk model monitoring literature (Basel IRB model monitoring guidance; practitioner references). Not in a single mandatory regulatory text; treated as an industry-standard starting point that institutions may tighten. |
| **Hosmer-Lemeshow (HL) Test** | Chi-square test comparing observed vs. predicted event rates across decile groups. | PD / binary prediction models | p-value below threshold = worse (model fails calibration) | **p-value < 0.05** conventionally signals poor calibration (null hypothesis of good fit rejected). | **CITED CONVENTION** — standard statistical test; p < 0.05 threshold is statistical convention (Fisher), not MRM-specific regulation. Widely used in Basel IRB PD backtesting. |
| **Calibration Error / Expected Calibration Error (ECE)** | Average gap between predicted probability and actual observed rate across probability bins. | ML classifiers, neural networks | Higher = worse | **SET-AT-VALIDATION** — no banking standard. ECE < 0.05 is sometimes cited in ML literature as acceptable, but no banking-MRM convention exists. | **SET-AT-VALIDATION** (AI/ML-era metric). |
| **Brier Score** | Mean squared error between predicted probability and binary outcome. Range 0–1; 0 = perfect. | Binary prediction models | Higher = worse | **SET-AT-VALIDATION** — no industry-standard MRM threshold. | **SET-AT-VALIDATION** |

---

### 2D. Backtesting (Risk / Capital Models)

| Metric | What it measures | Model types | Direction | Conventional threshold / bands | Source & confidence |
|--------|-----------------|-------------|-----------|-------------------------------|---------------------|
| **VaR Exception Count** (daily P&L backtesting) | Number of trading days in a 250-day window where actual loss exceeded the predicted 99% 1-day VaR. Expected exceptions under the model = 2.5/year. | Market risk VaR models (internal models approach) | Higher count = worse | **Green zone: 0–4 exceptions** — model acceptable; no capital add-on. **Yellow zone: 5–9 exceptions** — elevated scrutiny; supervisory discussion; potential capital multiplier increase (scaling factor k increases from 3.0 toward 4.0 per number of exceptions). **Red zone: ≥ 10 exceptions** — presumption of model deficiency; supervisor may disallow internal model use; highest multiplier. | **REGULATORY** — Basel-1996, Chapter 4, Table 1 (BIS publ/bcbs22, January 1996). Reproduced without change in FRTB-2019. This is the single clearest regulatory numeric threshold convention in all of MRM. |
| **Expected Shortfall (ES) Backtesting** | Under FRTB, VaR is replaced by ES (97.5%). Backtesting is applied at the 97.5% and 99% confidence levels at the desk level. | Market risk models under FRTB IMA | Higher breach count = worse | Green / red pass/fail at desk level. Aggregate: if a desk fails, it loses IMA eligibility and reverts to standardised approach (SA). Specific exception count thresholds for ES are set in FRTB-2019 (d457) Article 325bf; green if P&L attribution tests pass, red if not. | **REGULATORY** — FRTB-2019 (BIS bcbs/publ/d457). |
| **PD Backtesting — Binomial / Traffic Light** | Compares realised default rate in a rating grade to the predicted PD. Binomial test or normal approximation. | Internal Ratings Based (IRB) PD models | Observed defaults > predicted = worse | No single universal numeric band. Basel IRB (Basel II / III, BCBS 128, §501–505) requires backtesting but does not set a numeric traffic light; institutions apply binomial test at p < 0.05 or p < 0.10 per grade. | **CITED CONVENTION** (binomial test p-value approach) / **REGULATORY** (requirement to do it, but not the numeric cutoff). |

---

### 2E. Regression / Forecast Models

| Metric | What it measures | Model types | Direction | Conventional threshold / bands | Source & confidence |
|--------|-----------------|-------------|-----------|-------------------------------|---------------------|
| **RMSE** — Root Mean Squared Error | Average magnitude of prediction error; penalises large errors. | LGD models, EAD models, macroeconomic/stress-test models, CECL/IFRS9 loss forecasts | Higher = worse | **SET-AT-VALIDATION** — no banking standard numeric. Compared to baseline RMSE from validation; a material increase (e.g., >20% relative rise) triggers review. | **SET-AT-VALIDATION** |
| **MAE** — Mean Absolute Error | Average absolute prediction error; more robust to outliers than RMSE. | Same as RMSE | Higher = worse | **SET-AT-VALIDATION** | **SET-AT-VALIDATION** |
| **MAPE** — Mean Absolute Percentage Error | Percentage version of MAE; allows cross-model comparison. | Forecast models with non-zero actuals | Higher = worse | Rule of thumb: **< 10%** highly accurate; **10–20%** good; **20–50%** reasonable; **> 50%** poor. MRM monitoring trigger: MAPE increase **> 5 pp from validation baseline**. | **RULE-OF-THUMB** — Lewis (1982) bands for MAPE are widely cited; monitoring trigger is practitioner convention, not a regulatory requirement. |
| **R²** (Coefficient of Determination) | Proportion of variance explained by the model. | Regression models (LGD, prepayment, property valuation) | Lower = worse | Absolute: **< 0.50** often flagged as inadequate for a production model. Relative: a **drop > 10 pp from validation** triggers review. | **RULE-OF-THUMB** |

---

### 2F. Data Quality

| Metric | What it measures | Model types | Direction | Conventional threshold / bands | Source & confidence |
|--------|-----------------|-------------|-----------|-------------------------------|---------------------|
| **Missing Rate** (per feature) | % of records with null/missing values for a given model input. | All models | Higher = worse | Common alert: **> 5% missing** on a previously complete field = data pipeline issue, warrants investigation. **> 20% missing** = material data quality event. | **RULE-OF-THUMB** — frequently cited in model monitoring runbooks; no regulatory numeric. SR 26-2 and OSFI E-23 both require data quality monitoring but do not specify numeric thresholds. |
| **Out-of-Range Rate** (per feature) | % of records where a feature value falls outside the range seen in training data (or a business-defined valid range). | All models | Higher = worse | **SET-AT-VALIDATION** — set per feature based on expected data ranges at validation. Common: alert at **> 1–5% out-of-range** depending on feature sensitivity. | **RULE-OF-THUMB** |
| **Schema / Type Drift** | Detection of unexpected change in data type, format, or cardinality of a field. | All models | Any occurrence = potential breach | Binary: any detected schema change triggers an alert and investigation. | **CITED CONVENTION** — standard data engineering practice; incorporated in monitoring frameworks (e.g., Great Expectations, ValidMind). |

---

### 2G. AI / ML and LLM-Era Additions

> **These metrics are newer and less standardised than the above. Thresholds are almost universally SET-AT-VALIDATION or not yet codified in banking MRM standards. SR 26-2 (2026) and OSFI E-23 (2027) both acknowledge AI/ML monitoring needs but do not specify numeric thresholds for these metrics.**

| Metric | What it measures | Direction | Status & note |
|--------|-----------------|-----------|---------------|
| **Concept Drift** | Change in the statistical relationship between features and the target variable over time (as opposed to input distribution shift, which is PSI). | Higher drift = worse | **SET-AT-VALIDATION**. Detected via performance degradation (AUC/Gini drop) rather than a single metric. OSFI E-23 explicitly calls out "elevated potential for model drift" as an AI/ML challenge to monitor. |
| **Embedding Drift** | Shift in the distribution of embedding vectors (for NLP/LLM components). | Higher = worse | **SET-AT-VALIDATION**. No banking MRM standard threshold. Cosine distance or MMD between reference and current embeddings; alert bands are model-specific. |
| **Hallucination / Groundedness Rate** | For LLMs: rate at which outputs contain fabricated information not supported by context. | Higher = worse | **SET-AT-VALIDATION**. No regulatory or industry standard numeric. Typically measured via automated reference-checking or LLM-as-judge. Emerging metric; not yet in any banking MRM standard. |
| **Toxicity / Bias Rate** | Rate of harmful or discriminatory outputs. | Higher = worse | **SET-AT-VALIDATION**. Fairness/bias monitoring thresholds are jurisdiction-specific (e.g., disparate impact ratio < 0.80 under ECOA/fair lending, but that is a legal threshold, not an MRM monitoring threshold per se). |

---

## 3. Threshold Structure in MRM Practice

### 3.1 Single threshold vs. RAG bands vs. warn+breach two-tier

The dominant pattern in banking MRM is **two-tier warn + breach** (effectively amber + red), often described as RAG (red/amber/green):

- **Green** — within tolerance, no action.
- **Amber (warn)** — elevated monitoring, investigate root cause, document findings. No immediate model action required.
- **Red (breach)** — material model issue; formal escalation required; contingency planning and possible re-validation or recalibration.

Basel-1996 traffic-light (green/yellow/red for VaR exceptions) is the most explicit regulatory embodiment of this pattern. PSI bands (< 0.10 / 0.10–0.25 / > 0.25) mirror it exactly. Most bank model monitoring policies adopt this three-band structure even for metrics where the bands are SET-AT-VALIDATION.

A **single hard threshold** (breach / no breach) is used for binary pass/fail tests such as Hosmer-Lemeshow (p < 0.05) and schema drift (any = alert).

### 3.2 Absolute value vs. relative-to-baseline

- **Absolute value thresholds** are used where a metric has universally recognised good/bad ranges: PSI, AUC absolute floor, KS absolute floor, VaR exception count.
- **Relative-to-baseline thresholds** are preferred for performance metrics (AUC/Gini/R²/RMSE) because the acceptable absolute level is model-specific. A threshold expressed as "Gini must not drop more than 10 pp from the value recorded at validation" is more meaningful than an absolute floor. SR 26-2 and OSFI E-23 both implicitly support relative thresholds by requiring institutions to define their own breach criteria.

Best practice: store **both** (absolute floor as a safety net, relative decline as the primary trigger).

### 3.3 Direction

Each metric needs a direction flag in the data model:

| Direction | Examples |
|-----------|---------|
| Higher is worse (one-sided upper bound) | PSI, CSI, RMSE, MAE, MAPE, missing rate, exception count |
| Lower is worse (one-sided lower bound) | AUC, Gini, KS, R², A/E ratio (if drift is always downward) |
| Deviation in either direction is worse (two-sided) | A/E ratio (over-prediction and under-prediction both matter), calibration error |

### 3.4 Per-segment thresholds

Most large banks apply **materiality-tiered monitoring**:

- **Tier 1 / High-materiality models** — monthly monitoring, tighter thresholds (e.g., PSI amber at 0.08 rather than 0.10).
- **Tier 2 / Medium-materiality models** — quarterly, standard thresholds.
- **Tier 3 / Low-materiality models** — annual, broader thresholds or qualitative-only.

**Portfolio / segment-level thresholds** are applied when a single model is used across multiple segments (e.g., retail vs. SME, by geography). A PSI that is stable overall can mask drift in a sub-segment; banks with regulatory scrutiny (IRB, IFRS9) are expected to monitor sub-portfolios separately. SR 26-2 describes a risk-based approach implying materiality tiers; OSFI E-23 §D Principle 3.6 explicitly requires monitoring standards to be applied at "different risk rating levels and model types."

### 3.5 Who sets thresholds and when

- **Set at model validation**, not by the monitoring team. The validator specifies the monitoring plan, including metrics, frequencies, and breach thresholds, as part of the validation report.
- **Approved by model risk / model governance committee**, typically the Model Risk Committee (MRC) or equivalent.
- **Reviewed on model anniversary or trigger event** (e.g., after a PSI breach, the amber band may be tightened).
- **SR 26-2 and OSFI E-23** both state that thresholds and monitoring criteria should be documented and that breaches must be escalated promptly with defined contingency plans. Neither standard specifies numeric values — that is explicitly the institution's responsibility.

---

## 4. What a Minimal Product Should Support

**The following is a synthesis for v1 product scope. It covers the vast majority of real-world MRM monitoring needs without over-building.**

### Minimum viable metric × threshold shape matrix

A v1 feature covering these five shapes handles ~90% of real MRM monitoring requirements:

| Shape | When used | Examples |
|-------|-----------|---------|
| **RAG (3-band absolute)** | Metric has an industry-accepted absolute scale | PSI (0/0.10/0.25), CSI (same), VaR exceptions (0/4/9) |
| **Warn + breach (2-band relative-to-baseline)** | Performance metrics where absolute level is model-specific | AUC/Gini/KS/R² — express as "drop from validation value" |
| **Two-sided absolute** | Calibration; deviation in either direction is bad | A/E ratio (lower bound + upper bound), e.g., 0.80–1.20 |
| **Single hard threshold (p-value or boolean)** | Statistical tests and data quality | Hosmer-Lemeshow p < 0.05; schema drift = any change |
| **Upper-bound absolute** | Error / count metrics | RMSE, MAPE, missing rate, exception count |

### Must-support data model fields per (model, metric) record

1. `metric_name` — standard vocabulary (PSI, AUC, Gini, KS, A/E, VaR-exceptions, RMSE, MAPE, missing-rate, etc.)
2. `direction` — `higher_worse` | `lower_worse` | `two_sided`
3. `threshold_type` — `absolute` | `relative_to_baseline`
4. `baseline_value` — value recorded at validation (for relative thresholds)
5. `amber_threshold` — warn level
6. `red_threshold` — breach level
7. `amber_direction` / `red_direction` — which side of the threshold triggers (for two-sided, store lower_bound + upper_bound separately)
8. `monitoring_frequency` — monthly / quarterly / annual
9. `materiality_tier` — 1 / 2 / 3 (drives frequency and threshold tightness)
10. `segment` — optional; enables sub-portfolio threshold overrides
11. `last_value` / `last_measurement_date` — current status
12. `status` — green / amber / red
13. `breach_date` / `breach_notes` — for escalation tracking

---

## 5. Source Confidence Summary

| Threshold value | Confidence | Primary source |
|----------------|-----------|---------------|
| VaR exceptions: green ≤ 4, yellow 5–9, red ≥ 10 (99% 1-day, 250 days) | **REGULATORY** | Basel-1996, Table 1 (BIS bcbs22); reproduced in FRTB-2019 (BIS d457) |
| PSI: < 0.10 stable, 0.10–0.25 investigate, > 0.25 action | **CITED CONVENTION** | Siddiqi (2006); widely reproduced in bank model validation policies and MRM vendor tools |
| CSI: same bands as PSI | **RULE-OF-THUMB** | Derived from PSI by analogy; no single authoritative source |
| AUC absolute floor ~ 0.70 | **RULE-OF-THUMB** | Practitioner convention; no regulatory value |
| Gini drop 5–10 pp = investigate, > 10 pp = re-validate | **RULE-OF-THUMB** | Common in bank internal policies; not in SR 26-2 / OSFI E-23 / Basel |
| KS drop > 5 pp | **RULE-OF-THUMB** | As above |
| A/E ratio: ±20% warn, ±30% breach | **CITED CONVENTION** | Basel IRB monitoring guidance; credit-risk literature |
| Hosmer-Lemeshow p < 0.05 | **CITED CONVENTION** (statistical standard) | Fisher / standard frequentist statistics |
| MAPE < 10% / 10–20% / 20–50% / > 50% | **RULE-OF-THUMB** | Lewis (1982); widely reproduced |
| Missing rate > 5% / > 20% | **RULE-OF-THUMB** | Practitioner runbooks; no regulatory numeric |
| Regulatory requirement to monitor (metrics, frequency, breach thresholds, escalation) | **REGULATORY** | SR 26-2 §IV; OSFI E-23 §D Principle 3.6 |
| Numeric threshold values must be set by the institution at validation | **REGULATORY** | SR 26-2 §IV; OSFI E-23 §D Principle 3.6 |
