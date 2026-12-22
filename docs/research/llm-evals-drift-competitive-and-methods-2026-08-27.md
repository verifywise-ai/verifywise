# LLM Evals — Drift Detection: Competitive Analysis, Methods & Governance Framing

> **Date:** 2026-08-27
> **Purpose:** Research feeding the design of a drift-detection feature in VerifyWise's LLM Evals module.
> **Status:** Research only — no design committed. Synthesizes four parallel investigations (competitor platforms, statistical methods, governance framing, existing VerifyWise architecture).

---

## TL;DR / Executive summary

1. **"Drift" splits into two engineering lineages.** *Classical ML-monitoring* (Arize, WhyLabs, Fiddler, Evidently, NannyML) measures drift as **distributional divergence** between a reference and a current window — real statistics (PSI, JS, KS, Wasserstein, embedding methods). *LLM-eval / LLMOps* tools (Langfuse, Braintrust, Opik, DeepEval/Confident, HoneyHive, Galileo) mean **eval-score regression over time / run-to-run** — a scalar judge score tracked as a time series. Very few LLM-eval tools do real distributional drift.

2. **The label-free reality.** Without graded ground truth (the normal LLM-eval case), you can rigorously detect **data drift (prompt/input)** and **prediction/output drift (response + eval-score distributions)**. You **cannot** directly detect **concept drift** or **label drift** — only infer them. The honest, defensible framing is "we detect that eval behavior shifted," not "we detect the model got worse."

3. **The differentiator is governance, not the statistic.** Ops tools surface drift to the ML engineer as an ephemeral chart. Every serious framework (EU AI Act Art. 72/15, NIST RMF MEASURE/MANAGE, ISO 42001 §9.1, SR 11-7, PRA SS1/23, **OSFI E-23 — which names drift explicitly**) mandates the *thing drift is*: ongoing performance monitoring tied to a documented response. VerifyWise's edge is the **trigger → workflow → evidence → attestation** layer: a drift breach opens a revalidation, files a risk entry, notifies the risk owner, and leaves an audit trail.

4. **Recommended feature shape (three tiers):** (T1) eval-score / scalar-metric drift using normed Wasserstein + JS + PSI; (T2) prompt/response **semantic drift** via embedding domain-classifier ROC-AUC (+ MMD, centroid distance); (T3) interpretable text descriptors (length, OOV, toxicity, sentiment, format) to explain the "why". Plus a **fairness-drift** track (subgroup-disaggregated) as a first-class type. Wrap all of it in the governance layer.

5. **Our data model is ~halfway there.** `llm_evals_metrics` is already a timestamped time-series table; `baseline_experiment_id` already exists on experiments (but is dead/unused). The main gap: no key linking "reruns of the same eval," no comparison logic, no scheduling. (Warning: the frontend's existing "delta indicator" is *fake* — splits one run's scores in half; comment says "simulated". Don't mistake it for a drift precursor.)

---

## Part 1 — Competitor landscape

### The category split (most important framing)

| Lineage | Who | What "drift" means | Math |
|---|---|---|---|
| **Classical ML-monitoring** | Arize, WhyLabs*, Fiddler, Evidently, NannyML | Distributional divergence: reference vs current window, per-feature + per-embedding | PSI, KL, JS, KS, Wasserstein, Hellinger, MMD, domain classifier |
| **LLM-eval / LLMOps** | Langfuse, Braintrust, Opik, DeepEval/Confident, HoneyHive, Galileo | Eval-score / quality **regression** over time or run-to-run | Scalar judge/code/human score, time series + diff. Little/no distributional math |

\* WhyLabs the company has shut down; its Hellinger approach is documented and historically important.

### Per-platform (drift-relevant)

- **Arize (Phoenix / AX)** — strongest classical drift story. **PSI** primary (binned, symmetric KL/Jeffreys form), plus **KL** and **JS**. **Embedding drift = Euclidean distance between centroid embeddings** (cosine alt), with UMAP cluster views. Reference = training set OR trailing production window; recommends **auto-thresholds off trailing production**, not fixed 0.2 PSI folklore. Continuous Monitors + Slack/PagerDuty/etc. alerts. A monitor's source can be an **eval label / span attribute** → eval-score drift is first-class. [PSI](https://arize.com/blog/population-stability-index-psi/) · [embedding drift](https://arize.com/blog-course/embedding-drift-euclidean-distance/) · [monitors](https://arize.com/docs/ax/observe/production-monitoring)
- **WhyLabs / LangKit** *(discontinuing)* — single algorithm: **Hellinger distance** (symmetric, num+cat). Baseline = rolling window OR pinned Reference Profile. JSON analyzers (`type: drift, algorithm: hellinger, threshold, baseline, schedule`) + `minBatchSize` false-positive gate. LangKit emits LLM text metrics into the same machinery. [config](https://docs.whylabs.ai/docs/advanced-monitor-configuration/)
- **Fiddler** — **Jensen-Shannon Distance (JSD)** as core drift metric, plus **PSI**; ~35 built-in metrics. Baseline dataset vs production. Per-feature drift drill-down time-series. Extends to LLM enrichment metrics (toxicity/PII/embeddings). [data drift](https://docs.fiddler.ai/product-guide/monitoring-platform/data-drift-platform)
- **Evidently (open source)** — the best documented "which metric for which type." Auto-selects by column type + volume (see table in Part 2). 20+ tests selectable (PSI, KL, Wasserstein, Hellinger, Cramér-von Mises). **Dataset-level drift = share of drifted columns > 0.5**. **5 embedding-drift methods** (Euclidean, cosine, domain-classifier ROC-AUC, share-of-drifted-components, MMD). **Text drift = domain classifier** + characteristic words. [drift algo](https://docs.evidentlyai.com/metrics/explainer_drift) · [embedding drift](https://www.evidentlyai.com/blog/embedding-drift-detection) · [text drift](https://www.evidentlyai.com/blog/tutorial-detecting-drift-in-text-data)
- **Langfuse** — eval-score regression, not distributional. Scores (judge/code/human) trended in Score Analytics; offline experiments compare variants; CI/CD can block deploys on regressions. [scores](https://langfuse.com/docs/scores/overview)
- **Braintrust** — experiment-to-experiment **diff mode** vs a designated baseline; per-row improvements/regressions. No distributional math. [interpret](https://www.braintrust.dev/docs/guides/evals/interpret)
- **Comet Opik** — LLM-as-judge online rules auto-score production traces; feedback-score trend over time. [monitoring](https://www.comet.com/docs/opik/production/production_monitoring)
- **DeepEval / Confident AI** — regression-testing dashboard comparing metric scores across runs/hyperparams. 50+ metrics. **(Note: VerifyWise's EvalServer is built on DeepEval — so our eval metrics already align with this lineage.)** [eval](https://docs.confident-ai.com/docs/llm-evaluation)
- **HoneyHive / Galileo** — eval-metric trend + alerting over production traces (score-based); Galileo adds model-based "Luna" evaluators + Data Error Potential.

### Recurring approaches across serious platforms

1. **Binned distribution divergence on scalars** — PSI (most adopted), JS distance (Fiddler primary; symmetric/bounded), KL (disfavored: asymmetric/unbounded), Hellinger (WhyLabs).
2. **Hypothesis tests by type + sample size** — KS (numeric small-N), Wasserstein (numeric large-N), chi-square (categorical), Z-test (binary).
3. **Embedding/semantic drift via vector geometry** — Euclidean/cosine between centroid embeddings. Most transferable to LLM prompt/response.
4. **Domain-classifier drift** — train a binary reference-vs-current classifier; **ROC-AUC** is the drift score (0.5 none → 1.0 total; alert ~0.55). The "Failing Loudly" method; standard for text/embeddings.
5. **Eval-score / quality-regression tracking** — the LLM-native "drift": judge score as time series or run-to-run diff, with CI gating.

**Two universal operational patterns:** (a) reference vs current window (fixed golden set OR trailing window); (b) threshold + scheduled monitor + alert.

---

## Part 2 — Statistical methods toolkit

### Drift taxonomy (label-free detectability flagged)

| Drift type | What shifts | Label-free? | LLM-eval meaning |
|---|---|---|---|
| **Data / covariate drift** | P(inputs) | **Yes** | Prompt/input distribution shift |
| **Prediction / output drift** | P(outputs) | **Yes** | Response + eval-score distribution shift |
| **Upstream / feature drift** | P(inputs), pipeline cause | **Yes** | Prompt-template change, new data source, format change |
| **Label / target drift** | P(labels) | **No** | Needs graded ground truth per run |
| **Concept drift** | P(output\|input) | **No** (proxy only) | Judge criteria / task semantics changed — inferred |

**Central lesson:** data/output drift is the *symptom you can always measure*; concept drift is the *thing that hurts but usually can't be measured directly*. Prediction drift is the pragmatic proxy when labels are absent.

### Methods table

| Method | Data type | Detects | Typical threshold | Caveats |
|---|---|---|---|---|
| **PSI** | numeric (binned) + categorical | Univariate shift, magnitude | <0.1 none / 0.1–0.25 moderate / >0.25 major (lib default ≥0.1) | Bin-sensitive; empty-bin ln blow-up; misses small-segment shift |
| **KL divergence** | numeric + categorical | Info difference (asymmetric) | ≥0.1 | Asymmetric, unbounded — rarely the raw alarm |
| **JS distance** | numeric + categorical | Symmetric bounded shift | ≥0.1, range [0,1] | Low sensitivity to tiny shifts |
| **KS test** | numeric/continuous | Max CDF gap | p<0.05 | **Hypersensitive at large N** (flags 0.5% at N>100k); p ≠ magnitude |
| **Chi-square** | categorical (>2) | Category-freq shift | p<0.05 | Same large-N oversensitivity |
| **Wasserstein (normed)** | numeric | How far mass moved | ≥0.1 (std-devs) | Numeric only |
| **MMD** | embeddings | Kernel two-sample difference | perm-test calibrated | Compute-heavy; kernel choice |
| **Domain classifier (AUROC)** | any / embeddings | Multivariate/joint/semantic shift | ≈0.55–0.6 | Compute cost; black-box on *what* moved |
| **PCA reconstruction error** | multivariate tabular | Correlation-structure drift | beyond reference σ-band | Doesn't say which feature |
| **Euclidean/cosine centroid** | embeddings | Semantic centroid shift | tuned per corpus | Only catches mean shift |
| **Share of drifted components** | embeddings | Fraction of dims drifted | >20–30% | Depends on per-dim test |
| **Text descriptors** (length, OOV, toxicity, sentiment, format) | derived scalars | Prompt/response length/format/toxicity/sentiment drift | via KS/WD/JS/χ² | Descriptor design is manual |
| **CBPE / DLE (NannyML)** | predictions + confidence | Estimated *performance* w/o labels | metric-specific | Needs calibrated probs; **cannot detect concept drift** |

**Evidently default-selection table (the cleanest blueprint to implement against):**

| Data | Condition | Default test | Rule |
|---|---|---|---|
| Numerical | ≤1000 obs | Kolmogorov–Smirnov | p<0.05 |
| Numerical | >1000 obs | Wasserstein (normed) | ≥0.1 |
| Categorical (>2) | ≤1000 obs | Chi-square | p<0.05 |
| Categorical (binary) | ≤1000 obs | Z-test | p<0.05 |
| Categorical | >1000 obs | Jensen-Shannon | ≥0.1 |

**Key engineering lesson: switch from p-value tests to magnitude/distance metrics as N grows** — KS/χ² false-alarm at scale.

### Text/LLM-specific
- **Interpretable descriptors** (cheap, explainable): length, OOV share, special-char share, sentiment, toxicity, readability, format markers (JSON validity) → apply univariate tests. Covers prompt drift, response length/format drift, toxicity/sentiment shift.
- **Embedding-distribution drift** (semantic/topic): per-feature PSI **does not work** on 384–1536 correlated dims. Use domain-classifier AUROC (recommended default), MMD, centroid distance, or share-of-drifted-components (+PCA).

### NannyML standout: performance estimation without labels
**CBPE** uses calibrated predicted probabilities to estimate the confusion matrix (and any metric) **without ground truth** — but assumes **no concept drift** (covariate shift only). This is the key conceptual move for label-free eval: estimate the metric from model confidence, catch covariate drift, be honest that concept drift is uncatchable.

---

## Part 3 — Governance framing (the differentiator)

**No framework uses the word "drift" in binding text (except OSFI E-23), but every one mandates what drift IS: ongoing detection of performance change over the model's life, tied to a documented response.**

| Framework | Names drift? | Mandate |
|---|---|---|
| **EU AI Act Art. 72** | implied | High-risk providers must establish a **post-market monitoring system** that "actively and systematically collect[s], document[s] and analyse[s]… performance… throughout their lifetime." Part of Annex IV technical docs. Feeds Art. 73 serious-incident reporting. |
| **EU AI Act Art. 15** | implied | Must "perform consistently… throughout their lifecycle"; declared accuracy in instructions for use. Degradation below *declared* accuracy = compliance breach. In force **2026-08-02**. |
| **NIST AI RMF** | implied | **MEASURE 2.6** (validity/reliability documented), **MANAGE 4.1** ("mechanisms for monitoring risks over time"). Continuous across lifecycle. |
| **ISO/IEC 42001** | implied | **§9.1** (what/how/when to monitor), **§8.2** (ongoing risk assessment reflecting current conditions), **§10** (corrective action), **§6.3** (retraining = governed change), Annex A.10, Annex C.3.4 ("behaviour changes over time"). Certifiable → auditable evidence. |
| **SR 11-7** | "performance deterioration" | Ongoing monitoring = process verification + benchmarking; track outputs vs outcomes; determines whether change needs "adjustment, redevelopment, or replacement." |
| **PRA SS1/23** | no | Principle 4 (validation incl. ongoing monitoring), **proportionate by model tier** (cadence scales with tier). |
| **OSFI E-23** (in force **2027-05-01**) | **YES, explicit** | Principle 3.6: monitor performance/usage/input data by tier, **"defining thresholds for breaches,"** explicit **"elevated potential for model drift."** Principle 3.4: a **drift/threshold breach is a mandatory trigger for independent model review.** |
| **GDPR / NYC LL144** | no | Accuracy-over-time + recurring bias audits (fairness-drift by another name). |

**Governance vendors vs ops-eval vendors:** ops tools (Evidently/NannyML/WhyLabs/Arize/Datadog) answer "did the distribution change?" and page an **ML engineer** with a disposable chart. Governance vendors (Credo AI, IBM watsonx.governance, Monitaur, Fiddler-gov) wrap the same statistic in **policy mapping + workflow + accountable non-technical owner + durable audit record**. Credo AI: drift logs + fairness metrics become *governance evidence* mapped to Policy Packs, re-assessed continuously. IBM: drift feeds "obligation mapping + compliance evidence capture — continuously." The four-capability ladder: **Observability → Alerting → Governance workflows → Audit trails** — ops gives the first two, governance owns the last two.

**Positioning line:** *A Datadog-style tool tells your ML engineer the number moved. VerifyWise tells your compliance owner which control just went out of tolerance, opens the revalidation, files the risk entry, and keeps the evidence an auditor will ask for.*

### Drift → action mapping (tiered)

| Tier | Condition | Triggers |
|---|---|---|
| **1 — Informational** | Minor shift within variance | Log to performance history (evidence); no action |
| **2 — Investigate** | Sustained degradation past warning threshold | Increase monitoring frequency; notify owner + compliance; manual sample review; open investigation |
| **3 — Breach** | Below minimum / material drift | **Mandatory independent review / revalidation (OSFI 3.4)**; risk-register entry; possible incident (Art. 73); suspension/rollback; retraining **only via governed change (ISO 42001 6.3) with validation + fairness test + human approval** |

**Fairness drift = first-class, distinct type.** Aggregate accuracy *masks* subgroup degradation (a 2025 JAMIA study: 11 years of stable aggregate accuracy while subgroup performance diverged progressively). Must monitor **disaggregated by subgroup, independently**, with its own baselines/thresholds. Compliance exposure under EU AI Act Art. 15, GDPR, NYC LL144.

### What a governance-grade drift feature must do beyond the statistic

- **Baseline & evidence:** governed, versioned baseline per model at deployment; tamper-evident performance history + change log (satisfies Art. 72 / §9.1 / SR 11-7 documentation).
- **Threshold & mapping:** tiered thresholds per model, calibrated by risk tier; **map each metric to the framework control it evidences** → breach reports as a *control status change*.
- **Trigger & workflow (core):** breach auto-raises a **risk-register entry**, opens an **independent model review = revalidation trigger** (wire into VerifyWise's existing MRM revalidation-trigger types — add "drift/threshold breach" as first-class), optionally an **incident**; route escalation to the **risk/compliance owner** (not just ML); gate retraining behind approval; support recordable fallback/rollback.
- **Fairness:** subgroup-disaggregated monitoring independent of aggregate accuracy.
- **Attestation:** roll drift status into model attestation / compliance posture ("this model still meets its declared Art. 15 accuracy + fairness bounds"), backed by the evidence trail.

---

## Part 4 — How this maps onto VerifyWise's existing LLM Evals

*(From the architecture scoping pass.)*

**What exists:**
- **EvalServer** (FastAPI + DeepEval): Organization → Project → Experiment → Logs/Metrics. Experiment has `config` JSONB (dataset/model/judge/scorers), produces `results` JSONB + per-item `llm_evals_logs` + `llm_evals_metrics` rows.
- **`llm_evals_metrics`** is a **proper timestamped time-series table** keyed `(project_id, experiment_id, metric_name)` — eval-score-over-time drift is queryable **today**.
- **`llm_evals_experiments.baseline_experiment_id`** (self-FK) **already exists** — accepted, persisted, but **never read** (dead column). A ready-made hook for run-to-run comparison.
- **`model_inventory_id`** on experiments links an eval to the Servers-side Model Inventory → a path for drift to flow into MRM.
- DeepEval metrics: answer_relevancy, faithfulness, contextual_*, bias, toxicity, hallucination, use-case-specific (chatbot/agent), custom scorers.

**What's missing (the gaps to design around):**
- **No grouping key** links "reruns of the same eval" (experiment N ↔ N+1). Need `baseline_experiment_id` activation or a config-signature "eval group" key.
- **Zero** drift/comparison/scheduling/alerting code (`monitor/dashboard` endpoint only does last-24h aggregates).
- **Trap:** the frontend "delta indicator" (`ExperimentDetailContent.tsx`) is **fake** — splits one run's item scores first-half vs second-half; comment says "simulated". Replace or clearly distinguish; not a drift precursor.
- **No wiring** from LLM Evals into main Dashboard, Risk Register, Notifications, or MRM — the governance trigger layer needs new plumbing.

**Where drift plugs in:**
- Backend: new Alembic table (`llm_evals_drift_*`, `verifywise.` naming, FK to orgs/projects/experiments) + new router (`src/routers/drift.py` per the `evaluation_logs.py` pattern) + *activate* baseline linkage. Register org-scoped tables in `tenantIsolation.registry.ts` if touched from Node.
- Frontend: new `ProjectDrift.tsx` sibling to `ProjectExperiments.tsx`, reusing `PerformanceChart.tsx`'s recharts LineChart. Route near `/evals/:projectId`.
- Governance: wire breach → MRM revalidation trigger + Risk Register + Notifications.
- Consider creating `docs/technical/domains/llm-evals.md` (doesn't exist).

---

## Recommended feature shape (for the design phase)

**Tier 1 — Eval-score & scalar-metric drift (primary, most defensible, ships first).** Per-run distributions of judge scores, pass rates, latency, token/length → **normed Wasserstein** (numeric, N-robust, ≥0.1) + **JS distance** (categorical/pass-fail, [0,1], ≥0.1); **PSI (0.1/0.25 bands)** as the stakeholder-friendly headline. Avoid raw KS/χ² p-values unless run size ≤~1000. Answers "did our eval results shift between run A and run B." Uses `llm_evals_metrics` + activated `baseline_experiment_id` — minimal new infra.

**Tier 2 — Prompt/response semantic drift (embedding-based, advanced tier).** Embed prompts + responses; **domain-classifier ROC-AUC** headline (alert ~0.55–0.6), backed by **MMD** and **centroid distance** tripwire. Never per-feature PSI on embedding dims.

**Tier 3 — Interpretable descriptors (the "why").** Response length, OOV share, format/JSON-validity, toxicity, sentiment → Tier-1 tests on each. Explains a Tier-2 alarm in human terms.

**Fairness-drift track.** Subgroup-disaggregated metric baselines + thresholds, independent of aggregate — flag widening subgroup gaps even when aggregate is stable.

**Governance layer (the differentiator, wrap around all tiers).** Governed baselines + tamper-evident history; tiered thresholds per model by risk tier; metric→control mapping; breach → revalidation trigger + risk entry + incident + owner escalation; retraining behind approval; attestation roll-up.

**Honest-framing requirement (truthful-copy rule).** UI must state this detects **covariate/output drift, not concept drift** — "we detect that eval behavior shifted," not "the model got worse." No overclaiming label-free detection as ground-truth degradation.

---

## Open questions for the design phase
1. **Scope of v1:** Tier 1 only (eval-score drift, small build, leverages existing tables), or Tier 1 + governance wiring (the differentiator), or all three tiers?
2. **Baseline model:** pinned baseline run vs trailing window of runs vs both?
3. **Scheduling:** on-demand comparison only, or scheduled re-runs (needs BullMQ/cron — none exists for evals today)?
4. **Governance depth in v1:** just surface drift in the Evals UI, or wire the breach → MRM revalidation trigger + Risk Register from the start?
5. **Fairness drift:** in v1 or a fast-follow? (Requires subgroup metadata on eval datasets.)
6. **Embedding drift (Tier 2):** in v1 or fast-follow? (Requires an embedding step in EvalServer.)

## Sources
Competitor: Arize/WhyLabs/Fiddler/Evidently/Langfuse/Braintrust/Opik/DeepEval docs (URLs inline in Part 1). Methods: Evidently drift docs, NannyML docs, Wikipedia (KS/Wasserstein/KL/JS/MMD/concept-drift), Gretton et al. (MMD, arXiv:0805.2368), Rabanser et al. (Failing Loudly, arXiv:1810.11953). Governance: EU AI Act Art. 72/15/17, NIST AI RMF, ISO 42001, SR 11-7, PRA SS1/23, OSFI E-23, Credo AI, IBM watsonx.governance, Warden AI, JAMIA 2025 fairness-drift study (URLs inline in Part 3).
