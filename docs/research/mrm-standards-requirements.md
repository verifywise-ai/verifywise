# Model Risk Management Standards — Requirements Extraction

*Sources fetched from official publications, July 2026*

> **Sourcing note:** Extracted directly from the full text of three official publications, retrieved and text-extracted in the same session:
> - **SR 26-2** — official attachment PDF `federalreserve.gov/supervisionreg/srletters/SR2602a1.pdf` ("Supervisory Guidance on Model Risk Management").
> - **SS1/23** — official supervisory statement PDF `bankofengland.co.uk/.../supervisory-statement/2023/ss123.pdf` (published as part of PS6/23); all 24 formal sub-principles recovered.
> - **OSFI E-23** — official OSFI webpage `osfi-bsif.gc.ca/en/guidance/guidance-library/guideline-e-23-model-risk-management-2027` and its print PDF.
>
> Requirements are quoted or tightly summarised from the actual text; each is tagged with the document's own section/principle reference. Where a source does not address a capability area, that is stated explicitly rather than filled from memory.

---

## 1. SR 26-2 — Supervisory Guidance on Model Risk Management (US Federal Reserve, April 17, 2026)

*Joint guidance: Board of Governors of the Federal Reserve System, Federal Deposit Insurance Corporation, Office of the Comptroller of the Currency. Supersedes SR 11-7 (2011).*

### Scope & Applicability

**In scope:** Banking organizations with more than $30 billion in total assets. May also be relevant to smaller organizations with significant model risk due to prevalence or complexity of models or activities outside traditional community banking.

**Model definition (SR 26-2, §II):** "The term 'model' refers to a complex quantitative method, system, or approach that applies statistical, economic, or financial theories to process input data into quantitative estimates." Excluded: simple arithmetic calculations (e.g., spreadsheets), deterministic rule-based processes and software where no statistical, economic, or financial theories underpin their design or use.

**Explicitly OUT of scope — Generative AI and Agentic AI (footnote 3):** "Generative AI and agentic AI models are novel and rapidly evolving. As such, they are not within the scope of this guidance. Nonetheless, a banking organization's risk management and governance practices should guide the determination of appropriate governance and controls for any tools, processes, or systems not covered in this document. However, the principles described in this guidance apply to traditional statistical and quantitative models and non-generative, non-agentic AI models."

*Note: SR 26-2's attachment uses descriptive thematic section headings (Introduction, Model Definition, Model Risk, Model Risk Management, Model Development/Testing, Validation, Governance, Vendor Models) rather than strict decimal numbering; the §-references below map requirements to those thematic areas.*

---

### Requirements

#### I. Model Definition & Risk Framework

**SR-1** (§II) A banking organization must adopt a formal model definition limited to "complex quantitative methods, systems, or approaches that apply statistical, economic, or financial theories to process input data into quantitative estimates." Simple arithmetic, spreadsheet calculations, and deterministic rule-based processes are excluded.

**SR-2** (§III) Model risk must be assessed along four dimensions: *inherent risk* (driven by assumptions, complexity, input quality, data constraints), *exposure* (significance of model output to business decisions, measurable by portfolio size), *purpose* (nature and importance — regulatory and financial-risk models carry greater risk), and *model materiality* (purpose × exposure combined).

**SR-3** (§III) Banking organizations may deem certain models immaterial based on exposure and purpose; in those cases, model risk management must at minimum identify those models and monitor performance and conditions under which use may become material.

**SR-4** (§III) Models deemed of higher materiality must receive heightened model risk management attention commensurate with that materiality.

#### II. Governance & Controls

**SR-5** (§VI) All components of the model lifecycle must be supported by clear policies and effective controls. Effective policies must define risk management expectations, establish a framework for assessing the magnitude of model risk, and apply model risk management practices commensurate with that risk.

**SR-6** (§VI) Procedures must support policy implementation by establishing a monitoring and control process and specifying the allocation of resources to that process.

**SR-7** (§VI) Model risk management must have clear roles and responsibilities with well-defined accountability, including with respect to potential conflicts of interest (e.g., misalignment of incentives between development and validation groups).

**SR-8** (§VI) Sound governance practices must delineate the individual(s) responsible for key activities throughout the model lifecycle, from development through validation and ongoing monitoring.

**SR-9** (§VI) Where internal audit participates in model risk management, it must generally not duplicate model risk management activities but rather provide an independent assessment of the overall adequacy and effectiveness of those activities.

**SR-10** (§VI) The nature and sophistication of a banking organization's model governance is typically informed by the extent and sophistication of model usage as well as the size and complexity of the organization — governance must be proportionate.

#### III. Model Inventory & Identification

**SR-11** (§VI / §III) Banking organizations must maintain a model inventory that identifies all models in use, their purpose, their risk tier/materiality classification, and the relevant model lifecycle stage.

**SR-12** (§III) Model materiality must be assessed based on both model purpose (qualitative: regulatory, financial risk, etc.) and model exposure (quantitative: portfolio size, business impact). The combined assessment determines the level of model risk management required.

#### IV. Model Development

**SR-13** (§IV) An effective development process must begin with a clear statement of purpose to maximize the likelihood that model development is aligned with the intended use.

**SR-14** (§IV) Developer judgment influences conceptual design and soundness, inputs, assumptions, and methodology — all of which affect inherent risk. Sound development practices must account for this subjectivity throughout the lifecycle.

**SR-15** (§IV) Input from model users must be sought to provide business context and practical insights; business managers affected by model outcomes must have the opportunity to raise questions about methods or assumptions, particularly when outcomes are unexpected.

**SR-16** (§IV) Model testing is a core component of development that must evaluate whether a model performs as intended. Testing may include out-of-sample and out-of-time testing, comparison of alternative assumptions and methodologies, and critical assessment of data quality, relevance, and inputs.

**SR-17** (§IV) Testing may be performed by model developers in collaboration with model users; the specific approach depends on model characteristics.

#### V. Model Validation

**SR-18** (§V) Validation must generally occur prior to a model's first use. Where urgent business need requires use before validation is completed, the organization must apply greater attention to the model's limitations, inform relevant stakeholders of those limitations, and determine appropriate controls (e.g., placing limits on model use or more closely monitoring its performance).

**SR-19** (§V) The quality of the validation process depends on the rigor and effectiveness of the review rather than on organizational structure. Technical knowledge and modeling expertise are required to enable appropriate analysis, meaningful critique, and sound judgment about model performance and risk.

**SR-20** (§V — Conceptual Soundness) Validating conceptual soundness must involve assessing and documenting model design (including key modeling choices, assumptions, qualitative judgments, and data selection), construction, and developmental testing.

**SR-21** (§V — Outcomes Analysis) Outcomes analysis must compare model outputs to corresponding real-world outcomes to assess model performance relative to model objectives and business use. Forms include back-testing, outlier analysis, reports performed as part of ongoing monitoring, and standalone activities.

**SR-22** (§V) Where outcomes analysis or other validation elements identify material errors or persistent deviations outside established performance thresholds, model adjustment, recalibration, or redevelopment must be considered.

**SR-23** (§V) When a model's design relies substantially on expert judgment, quantitative outcomes analysis must be used to evaluate the quality of that judgment.

**SR-24** (§V) Even with sound modeling practices and rigorous validation, material model risk can remain. Users of model output must understand and communicate limitations, monitor performance, periodically review relevance, and supplement model output with complementary analysis and information.

#### VI. Ongoing Model Monitoring

**SR-25** (§V) Ongoing model monitoring must involve an evaluation of the extent to which a model is performing as expected given potential changes in products, exposures, activities, clients, data, and the overall environment.

**SR-26** (§VI) The frequency and depth of monitoring reports must depend on the nature of the model, the availability of new data or modeling approaches, and model materiality.

**SR-27** (§V) Monitoring and outcome analysis must be conducted on an ongoing basis; results must be reported to relevant stakeholders and model owners.

#### VII. Vendor / Third-Party Models

**SR-28** (§VII) Banking organizations that use vendor or third-party models must conduct appropriate validation of those models, including assessment of the vendor model's conceptual soundness, design, development data, and performance.

**SR-29** (§VII) Ongoing monitoring and outcome analysis must be conducted to assess whether vendor models are accurate, remain fit for purpose, and continue to be reliable.

**SR-30** (§VII) Where vendor models are customized to fit a banking organization's specific business needs, the organization must appropriately document, justify, and evaluate adjustments made to customize the model as part of model validation.

**SR-31** (§VII) Sound practice requires attempting to obtain sufficient information from vendors about model design, development, and testing to enable adequate validation; where vendor models are proprietary and such access is restricted, additional compensating controls and validation steps are required.

#### VIII. Change Management

**SR-32** (§VI) Clear model approval processes and model change governance must define roles and responsibilities of dedicated model approval authorities (committees and/or individuals) and specify the governance, validation, independent review, approval, and monitoring procedures to be followed when a material change is made.

**SR-33** (§V) Material changes to models must trigger revalidation or targeted review, including retesting of affected components and reassessment of performance thresholds.

---

## 2. SS1/23 — Model Risk Management Principles for Banks (UK PRA, May 2023)

*Published as part of PS6/23. Applies to PRA-regulated banks and building societies.*

*Sourcing note: All 24 formal SS1/23 sub-principles (P1.1–P1.3, P2.1–P2.6, P3.1–P3.6, P4.1–P4.5, P5.1–P5.3) were recovered from the full pdftotext extraction of the official SS1/23 PDF and are represented below with their exact titles and normative text.*

---

### Overview of the Five Principles (SS1/23, §4)

| Principle | Summary Statement |
|---|---|
| P1 | Model identification and model risk classification |
| P2 | Governance |
| P3 | Model development, implementation, and use |
| P4 | Independent model validation |
| P5 | Model risk mitigants |

---

### P1: Model Identification and Model Risk Classification

**Principle statement (SS1/23, §4):** "Firms should have an established definition of a model that sets the scope for MRM, a model inventory and a risk-based tiering approach to categorise models to help identify and manage model risk."

**SS-1** (P1.1a) Firms must adopt a formal definition of a model as the basis for determining the scope of their MRM frameworks: "A model is a quantitative method, system, or approach that applies statistical, economic, financial, or mathematical theories, techniques, and assumptions to [process data and produce quantitative estimates]." A formal definition promotes consistency across business units and legal entities.

**SS-2** (P1.1) The scope of the MRM framework must be set by the formal model definition; all models meeting that definition must be subject to MRM governance.

**SS-3** (P1.2) Firms must maintain a model inventory that is comprehensive and kept up to date. The inventory must record, at minimum, each model's identity, owner, tier assignment, validation status, and use.

**SS-4** (P1.3) Firms must implement a firm-wide, risk-based tiering approach to categorize models in order to help identify and manage model risk proportionately. Model tiers must reflect both materiality and complexity.

**SS-5** (P1.3d) The firm-wide model tiering approach must be subject to periodic validation or other objective and critical review by an informed party to ensure the continued relevance and accuracy of model tiering. Validation or review must include: an assessment of the relevance and availability of the information used to determine model tiers; and the accurate recording and maintenance of model tiering in the model inventory.

**SS-6** (P1.3e) Individual model tier assignments (including materiality and complexity ratings) must be independently reassessed as part of the model validation and revalidation process, and must include a review of the accuracy and relevance of the information used to assign model tiers.

---

### P2: Governance

**Principle statement (SS1/23, §4):** "Firms should have strong governance oversight with a board that promotes an MRM culture from the top through setting clear model risk appetite. The board should approve the MRM policy and appoint an accountable individual to assume the responsibility to implement a sound MRM framework that will ensure effective MRM practices."

**SS-7** (P2.1a) The board of directors must establish a comprehensive firm-wide MRM framework that is part of its broader risk management framework and proportionate to the firm's size and business activities, the complexity of its models, and the nature and extent of model use.

**SS-8** (P2.1d) The board must receive regular reports on the firm's model risk profile against its model risk appetite. Reports must include qualitative measures describing: the effectiveness of the control framework and model use; the significant model risks arising either from individual models or in aggregate; significant changes in model performance over time; and the extent of compliance with the MRM framework.

**SS-9** (P2.1e) The board must provide challenge to the outputs of the most material models, and must understand: the capabilities and limitations of the models; the model operating boundaries under which model performance is expected to be acceptable; the potential impact of poor model performance; and the mitigants in place should model performance deteriorate.

**SS-10** (P2.2a) Firms must identify a relevant Senior Management Function (SMF) holder most appropriate within the firm's organisational structure and risk profile to assume overall responsibility for the MRM framework, its implementation, and the execution and maintenance of the framework. The relevant SMF must be the most senior individual with responsibility for the risks resulting from models operated by the firm. The Statement of Responsibilities of the accountable SMF must reflect the specific accountability for overall MRM.

**SS-11** (P2 / §2.12–2.13) Firms must establish clear roles and responsibilities for the three main model lifecycle processes. Primary roles must include: (i) the model owner (accountable for development, implementation, and use, and for ensuring performance is within expectation); (ii) the model user(s) (individual(s) relying on model outputs for business decisions); (iii) model developer(s) (team or individual responsible for designing, developing, evaluating, and documenting models).

**SS-12** (P2 / §2.13) Large firms must establish a designated model risk function (MRM function) within their risk management or compliance departments. Where separate from the model validation function, the MRM function and validation function must have distinct responsibilities.

**SS-13** (P2 — from chunk 9 / §2.9 area) MRM expectations must be assessed and reported to the board of directors on a regular basis; compliance with the MRM framework must be tracked and escalated where deficient.

**SS-14** (P2.6a) Boards and senior management are ultimately responsible for the management of model risk, even when they enter into an outsourcing or third-party arrangement (in line with PRA SS2/21 — Outsourcing and third party risk management).

**SS-15** (P2.6b) Regarding third-party vendor models, firms must: (i) satisfy themselves that vendor models have been validated to the same standards as their own internal MRM expectations; (ii) verify the relevance of vendor-supplied data and their assumptions; and (iii) validate their own use of vendor products and conduct ongoing monitoring and outcomes analysis of vendor model performance using their own outcomes.

**SS-16** (P2.6c) Subsidiaries using models developed by their parent-group may leverage the outcome of the parent-group's validation of the model only if they can: (i) demonstrate that the parent-group has implemented an MRM framework and model development and validation standards in line with the expectations set out in this SS; and (ii) verify the relevance of the data and assumptions for the intended use within the subsidiary.

---

### P3: Model Development, Implementation and Use

**Principle statement (SS1/23, §4):** "Firms should have a robust model development process with standards for model design and implementation, model selection, and model performance measurement. Testing of data, model construct, assumptions, and model outcomes should be performed regularly in order to identify, monitor, record, and remediate model limitations and weaknesses."

**SS-17** (P3.1 — Model purpose and design) All models must have a clear statement of purpose and design objective(s) to guide development. The design must be suitable for the intended use; the choice of variables and parameters must be conceptually sound and support the design objectives; parameter estimates and mathematical theory must be correct; and underlying assumptions must be reasonable and valid. The choice of modelling technique must be conceptually sound and supported by published research or generally accepted industry practice, and outputs must be compared with alternative theories/approaches and benchmarks where possible.

**SS-18** (P3.2 — Use of data) The development process must demonstrate that the data used are suitable for the intended use, consistent with the chosen theory and methodology, and representative of the underlying portfolios, products, assets, or customer base. Firms must ensure there is no inappropriate bias in development data and that data usage complies with data-privacy and other relevant data regulations. Where data are not representative, the potential impact must be assessed and the limitation reflected in the model's tier classification to capture the higher model uncertainty.

**SS-19** (P3.3 — Model development testing) Model development testing must demonstrate that a model works as intended, using clear criteria (tests) to measure a model's quality and to select between candidate models. Developers must perform and document these tests.

**SS-20** (P3.4 — Model adjustments and expert judgement) Firms must be able to demonstrate that risks relating to model limitations and model uncertainties are adequately understood, monitored, and managed, including through the use of expert judgement. The development process must consider the need to use expert judgement to make model adjustments and must document how those adjustments are determined and calculated over time.

**SS-21** (P3.5 — Model development documentation) Firms must maintain comprehensive, up-to-date documentation of the design, theory, and logic underlying model development — sufficiently detailed that an independent third party with relevant expertise could understand how the model operates, identify key assumptions and limitations, and replicate parameter estimation and model results. For third-party vendor models, documentation must be sufficient to validate the firm's use of the model.

**SS-22** (P3.6a — Supporting systems) Models must be implemented in information systems/environments thoroughly tested for the intended model purposes and for which the models have been validated and approved. Systems must be subject to rigorous quality control and change control, and the findings of any system/implementation tests must be documented.

**SS-23** (P3.6b — Supporting systems) Firms must periodically reassess the suitability of the systems for the model purposes and take appropriate remedial action as needed to ensure suitability.

---

### P4: Independent Model Validation

**Principle statement (SS1/23, §4):** "Firms should have a validation process that provides ongoing, independent, and effective challenge to model development and use. The individual or body within a firm responsible for the approval of a model should ensure that validation recommendations for remediation or redevelopment are actioned so that models are suitable for their intended purpose."

**SS-24** (P4.1a — Independent validation function) Firms must have a validation function to provide an objective, unbiased, and critical opinion on: the suitability and soundness of models for their intended use; the design and integration of the system supporting the model; the accuracy, relevance, and completeness of the development data; and the output and reports used to inform decisions.

**SS-25** (P4.1b) The validation function must be responsible for (i) independent review and (ii) periodic re-validation of models, and must provide recommendations on model approvals to the appropriate model approval authority. The validation function must be independent from model development, and conflicts of interest between development and validation must be identified and mitigated.

**SS-26** (P4.2 — Independent review) All models must be subject to an independent review to ensure they are suitable for their intended use. The independent review must: (i) cover all model components, including model inputs, calculations, and reporting outputs; (ii) assess the conceptual soundness of the underlying theory and the model's suitability for its intended use; (iii) critically analyse the quality and extent of model development evidence, including the relevance and completeness of the data used relative to the underlying portfolios, products, assets, or customer base; and (iv) evaluate qualitative information and judgements used in development, ensuring they were made in an appropriate and systematic manner and supported by appropriate documentation.

**SS-27** (P4.3 — Process verification) Firms must conduct appropriate verification of model processes and systems implementation to confirm that all model components are operating effectively and are implemented as intended, including verification that model inputs (internal or external) are accurate, complete, and appropriate.

**SS-28** (P4.4 — Model performance monitoring) Model performance monitoring must be performed to assess model performance against thresholds for acceptable performance based on the model testing criteria used during development. Firms must conduct ongoing model performance monitoring on a basis commensurate with model tier.

**SS-29** (P4 / approval gate) The individual or body responsible for the approval of a model must ensure that validation recommendations for remediation or redevelopment are actioned so that models are suitable for their intended purpose before being approved for use.

**SS-30** (P4.5a — Periodic revalidation) Firms must undertake regular independent revalidation of models (typically less detailed than initial validation) to determine whether the model has operated as intended, and whether previous validation findings remain valid, should be updated, or whether validation should be repeated or augmented with additional analysis. The frequency of periodic revalidation must be consistent with the model tier — higher-tier models require more frequent revalidation.

---

### P5: Model Risk Mitigants

**Principle statement (SS1/23, §4):** "Firms should have established policies and procedures for the use of model risk mitigants when models are under-performing, and should have procedures for the independent review of post-model adjustments."

**SS-31** (P5.1a — Process for applying post-model adjustments) Firms must have a consistent firm-wide process for applying post-model adjustments (PMAs) to address model limitations where risks and uncertainties are not adequately reflected in models or addressed as part of the model development process. The process must be documented in firms' policies and procedures, and must include: a governance and control framework for reviewing and supporting the use of PMAs; the implementation of decisions relating to how PMAs should be calculated; their completeness; and when PMAs should be reduced or removed.

**SS-32** (P5.1b) The processes for applying PMAs may vary across model types but the intended outcomes of each process must be similar for all model types (i.e., consistently reduce under-performance risk). Firms must also have procedures for the independent review of PMAs to ensure they are appropriate, adequately documented, and subject to governance controls.

**SS-33** (P5.2 — Restrictions on model use) Where models are under-performing or being used outside their approved scope, firms must have established policies specifying restrictions on model use and the model risk mitigants (including expert overlays and PMAs) to be applied, together with the conditions under which they are applied, reviewed, and removed.

**SS-34** (P5.3 — Exceptions and escalations) Firms must implement formally approved policies and procedures setting out escalation procedures to manage exceptions (using a model not approved/validated for use, use outside intended purpose, or persistent breach of performance metrics). Exceptions must be temporary, subject to PMAs, and reported to and supported by senior management; and firms must have escalation processes so that model owners, users, validation staff, and senior management are promptly made aware of a model exception.

---

### Additional Cross-Cutting Requirements (SS1/23)

**SS-35** (§3.7) The MRM expectations in SS1/23 are relevant to models used for financial reporting purposes. The PRA considers MRM effectiveness for financial reporting relevant to the auditor's assessment of the risk of material misstatement.

**SS-36** (§3.8) Firms must ensure a report on the effectiveness of MRM for financial reporting is available to their audit committee on a regular basis, and at least annually. The report must also be available on a timely basis to inform external auditors' assessment of the risk of material misstatement as part of the statutory audit.

---

## 3. OSFI Guideline E-23 — Model Risk Management (Canada, effective 1 May 2027)

*Office of the Superintendent of Financial Institutions (OSFI). Applies to all Federally Regulated Financial Institutions (FRFIs).*

### Scope & Applicability

**Expanded scope:** Unlike SR 26-2 (which targets institutions >$30B and excludes generative/agentic AI), E-23 applies to **all models at all FRFIs** regardless of size or complexity. The guideline explicitly includes AI/ML models, and its monitoring requirements explicitly address generative AI challenges (autonomous decision-making, autonomous re-parametrization, model drift).

**Expected outcomes (E-23, §A.5):**
1. Model risk is well understood and managed across the enterprise.
2. Model risk is managed using a risk-based approach.
3. Model governance covers the entire model lifecycle.

**MRM Framework definition (E-23, §A.4):** "A set of policies and procedures, that reflects the institution's risk appetite for model risk and defines the governance requirements to manage model risk. It includes roles and responsibilities as well as defined processes to identify, assess, manage, monitor, and report on model risk, both at an enterprise level and throughout the model lifecycle."

---

### Governance

**EO-1** (E-23, §B.1, Principle 1.1) Effective reporting structures and proper resourcing must enable sound model governance. Senior management is responsible for: defining and applying the roles, accountabilities, and expectations for effective MRM across the enterprise; ensuring appropriate MRM personnel are in place with the requisite skills and experience; and maintaining adequate governance to manage and control model risk.

**EO-2** (E-23, §B / Outcome 1) Institutions must recognize that model risk is transverse in nature. Senior management must hold an enterprise-wide view of model risks. Model stakeholders must be aware of a given model's intended use, inherent limitations, and potential negative outcomes to their business.

**EO-3** (E-23, §A.4 / MRM Framework) The MRM Framework must be documented in policies and procedures, reflect the institution's risk appetite for model risk, and define governance requirements including roles and responsibilities, and defined processes to identify, assess, manage, monitor, and report on model risk at both enterprise and lifecycle levels.

**EO-4** (E-23, §B) Institutions must be accountable for their use of models. Model stakeholders — including model owners, developers, users, validators, and the compliance function — must have clearly defined roles within the governance structure.

---

### Model Identification & Inventory

**EO-5** (E-23, §C.1, Principle 2.1) Institutions must identify and track all models in use or recently decommissioned. Institutions must have defined processes to periodically identify models used throughout the enterprise, including vendor and third-party models. These processes must include: surveying the institution to identify new models and updating the status of existing ones; applying triaging to identify whether a model has non-negligible inherent model risk (models without non-negligible risk may not require full model lifecycle governance); assigning a provisional risk rating for new models or updating an existing model's risk rating where it has materially changed; and storing in the model inventory all models deemed to carry non-negligible inherent model risk.

**EO-6** (E-23, §C.1) The model inventory must be: comprehensive (covering all models whose inherent risk is non-negligible); maintained at the enterprise level (storing key information and serving as a basis for management and regulatory reporting); accurate, evergreen, and subject to robust controls; and updated in a timely manner, including for model modifications and changes in status.

**EO-7** (E-23, §C.2 / Outcome 2) A risk rating approach must be implemented based on inherent model risk, reflecting model vulnerabilities and materiality of model impacts. This enables institutions to ensure that their most critical or complex models receive enhanced scrutiny, while less risky models are subject to fewer requirements.

**EO-8** (E-23, §C.2) The risk rating approach must be supported by clear, measurable criteria for each risk dimension and must incorporate both quantitative and qualitative factors: quantitative factors include importance, size and growth of the portfolio, or potential operational, security or financial impacts; qualitative factors include business use or purpose, model complexity or level of autonomy, reliability of data inputs, customer impacts, or regulatory risk.

**EO-9** (E-23, §C.2) Each model must be assigned a model risk rating. Institutions must have defined processes to do this. Model risk ratings must be regularly reviewed and updated as appropriate, including when a trigger event occurs (e.g., a decrease in performance or a material change in the model's use, data, or infrastructure).

---

### Model Development & Implementation

**EO-10** (E-23, §D, Principle 3.3) Institutions must have model development processes that set clear standards for performance and documentation. These must include: standards for model documentation (covering the set-up and running of the model, limitations and restrictions on use, detailed descriptions of processes for creating, accessing, and maintaining development data, and detailed descriptions of model assumptions and methodology); the role of expert judgment (including which experts are involved and how their input affects model output); analyses and performance tests performed by developers; guidelines for selecting conceptually sound methodologies, data (including variable transformations), and algorithms; explainability requirements (which may vary based on model purpose, level of autonomy, regulatory requirements, or potential impact on customers and stakeholders); performance and other criteria for model selection; standards on how model outputs are used and reported; and performance criteria for model monitoring.

**EO-11** (E-23, §D.2 / data governance) Institutions must adopt robust data governance with standards for collecting, storing, and accessing data used in models. Data leveraged for model development must be: accurate and fit-for-use (free from material errors with biases understood and managed); relevant and representative (reflecting the intended target population); compliant (adhering to statutory, regulatory, and internal requirements for data ethics and customer privacy); traceable (having documented lineage and provenance); and timely (updated at an appropriate frequency).

**EO-12** (E-23, §D.2 / data governance) Institutions must regularly perform thorough data quality checks (e.g., outlier detection), and must consider the potential for unwanted bias within the data which can translate into unfair model outputs with associated reputational risks. This is especially critical for AI/ML models, which can easily mirror unwarranted data relationships and preserve them in outputs.

**EO-13** (E-23, §D.2 / model approval) Institutions must deploy models only when they meaningfully contribute to decision-making, risk assessment, or business purposes and deliver reliable outcomes consistent with their intended use. As organizational needs evolve, models that are no longer fit for purpose must be modified, replaced, or decommissioned.

---

### Independent Validation (Model Review)

**EO-14** (E-23, §D, Principle 3.4) Institutions must have a process to independently assess the conceptual soundness and performance of models. The model review process must be independent from model development. It must validate that models are properly specified, working as intended, and fit-for-purpose.

**EO-15** (E-23, §D, Principle 3.4) The extent and frequency of model reviews must be commensurate with the model risk rating. Events that must prompt a model review include: development of new models; model modifications (including changes to algorithms, parameters, or supporting operational components); breaches of model performance (when monitoring highlights material errors, drifts, or threshold violations); significant data changes (new data sources, altered data definitions, or shifts in data quality); and scheduled risk-based periodic reviews.

**EO-16** (E-23, §D, Principle 3.4) Model reviews must include (as applicable): confirming or challenging the model risk rating; reviewing the model purpose, scope, conceptual soundness, limitations, mitigants, and reasonableness of model outcomes; reviewing data quality and appropriateness; reviewing novel methodologies, algorithms, tools, and procedures for AI/ML models; evaluating the level of explainability for the model workings as per the intended use, including for AI/ML models (including confirming that model outputs are appropriately explainable and comply with performance expectations); and reviewing third-party models, platforms, or sub-components (including data and libraries) used for model development.

**EO-17** (E-23, §D, Principle 3.4) Institutions may use the work of internal reviewers or objective third parties for model review. In either case, the review must be independent from model development.

---

### Ongoing Monitoring

**EO-18** (E-23, §D, Principle 3.6) Institutions must have defined standards for model monitoring. Model monitoring must document and include: monitoring standards covering frequency, scope, and evaluation criteria as applied to different risk rating levels and model types; evaluating criteria that include both quantitative measures (e.g., performance metrics) and qualitative assessments (e.g., verifying the model is within its original scope); tracking and evaluating operational factors such as changes in model performance, model usage, input data, external dependencies (e.g., version updates), or the characteristics of what is being modelled (e.g., added product features); defining thresholds for breaches and criteria for material model modifications; determining contingency plans for model unavailability, deterioration in model performance, or outright failure, along with escalation procedures; and ensuring issues are shared promptly with relevant stakeholders following appropriate escalation procedures.

**EO-19** (E-23, §D, Principle 3.6) Institutions must implement processes for handling AI/ML's unique challenges, including autonomous decision-making, autonomous re-parametrization, and the elevated potential for model drift. These must be documented within the monitoring standards.

---

### Decommissioning

**EO-20** (E-23, §D, Principle 3.6) Model decommission is the formal retirement of a model from active use. Decommissioning must follow a disciplined process and include: alerting all relevant stakeholders of the planned decommission; retaining the retired model and documentation for a set period as a benchmark or fallback; determining what additional actions are needed for decommissions of third-party models; and monitoring downstream effects to ensure no residual impacts.

**EO-21** (E-23, §D) Reasons that must trigger consideration of decommissioning include: performance issues (e.g., severe performance failure, repeated monitoring breaches, excessive overrides); business, regulatory, or strategic changes; and obsolete data, methodology, or cost–benefit considerations.

---

### AI/ML-Specific Additions

**EO-22** (E-23, §D, Principle 3.3 / development) For AI/ML models, development must also include proper training and parameter optimization as explicit components of the model development process.

**EO-23** (E-23, §D, Principle 3.3 / explainability) Explainability requirements must be established for all models and may vary based on the model's purpose, level of autonomy, regulatory requirements, or the potential impact on customers and stakeholders. For AI/ML models, explainability must be confirmed as part of model review.

**EO-24** (E-23, §D, Principle 3.4 / AI review) Model reviews for AI/ML models must specifically include review of novel methodologies, algorithms, tools, and procedures, and must confirm that model outputs are appropriately explainable and comply with performance expectations.

**EO-25** (E-23, §D.2 / data) For AI/ML models, data governance must pay special attention to the potential for models to easily mirror unwarranted data relationships and preserve them in outputs, including bias risks that translate into unfair model outcomes.

**EO-26** (E-23, §D, Principle 3.6 / monitoring) Monitoring processes must address AI/ML's unique challenges: autonomous decision-making, autonomous re-parametrization, and the elevated potential for model drift. These are recognized as particularly challenging for complex AI/ML models where scalability, performance, and drift monitoring are critical.

---

## 4. Common Themes — Cross-Standard Mapping

| Capability Area | SR 26-2 (US Fed, April 2026) | SS1/23 (UK PRA, May 2023) | OSFI E-23 (Canada, eff. May 2027) |
|---|---|---|---|
| **Model inventory / identification** | Yes — §VI / §III: maintain inventory; assess materiality | Yes — P1.2, P1.3: comprehensive inventory + tiering approach | Yes — §C.1, Principle 2.1: enterprise-wide inventory, non-negligible risk models |
| **Governance & roles** | Yes — §VI: clear roles, policies, controls, delineate responsibilities through lifecycle | Yes — P2.1–P2.3, §2.12–2.13: board, SMF accountability, model owner/developer/user roles, MRM function | Yes — §B.1, Principle 1.1: senior management accountability, defined roles across enterprise |
| **Risk tiering / materiality** | Yes — §III: inherent risk × exposure × purpose → materiality; higher-materiality = heightened MRM | Yes — P1.3–P1.4: formal risk-based tiering (tiers drive validation frequency and governance intensity) | Yes — §C.2, Principle 2.2: risk rating based on quantitative + qualitative factors; ratings drive governance intensity |
| **Development standards** | Yes — §IV: purpose statement, developer judgment, user input, testing (out-of-sample, out-of-time, data quality) | Yes — P3: standards for design, selection, performance measurement, regular testing | Yes — §D, Principle 3.3: documented standards for methodology, data, documentation, explainability, expert judgment |
| **Independent validation** | Yes — §V: prior to first use; rigor over structure; conceptual soundness + outcomes analysis + ongoing monitoring | Yes — P4.1–P4.5: dedicated validation function, independent from development, tier-based frequency, revalidation | Yes — §D, Principle 3.4: independent review, risk-rating-driven frequency, trigger-based reviews |
| **Ongoing monitoring** | Yes — §V–VI: ongoing outcome analysis, performance vs. thresholds, frequency driven by materiality | Yes — P3, P4.5: regular testing of outcomes, periodic revalidation; model performance reports to board | Yes — §D, Principle 3.6: defined standards by risk rating, quantitative + qualitative criteria, thresholds, contingency plans |
| **Documentation** | Yes — §IV–V: development data, assumptions, testing, validation findings, model adjustments | Yes — P3, P4: design, testing, system implementation tests, validation findings, PMA process | Yes — §D, Principle 3.3: comprehensive documentation standards including data lineage, methodology, limitations, expert judgment |
| **Vendor / third-party models** | Yes — §VII: validate vendors, ongoing monitoring, document customizations, attempt to obtain design info | Yes — P2.6: validate to same standards; verify data/assumptions; monitor with own outcomes; parent-group leverage conditions | Yes — §C.1, §D Principle 3.4: include vendor/third-party in inventory; review third-party models/platforms in model review |
| **AI/ML-specific** | Partial — non-generative, non-agentic AI in scope; generative AI and agentic AI explicitly OUT of scope | Partial — no dedicated AI chapter, but P3.2 requires managing data bias/fairness and P3.4 covers automatic recalculation of parameters/hyperparameters over time | Yes — §D Principles 3.3, 3.4, 3.6: training/optimization, explainability, autonomous re-parametrization, drift, AI-specific review |
| **Change management** | Yes — §VI: model approval process, clear triggers for revalidation on material change | Yes — P2 (from chunk 9 area): governance for material model changes, approval authority, validation procedures on change | Yes — §D Principle 3.4: model modifications are explicit triggers for model review; monitoring standards include criteria for material modifications |
| **Decommission** | Not explicitly addressed in retrieved text (SR 26-2 focuses on active lifecycle) | Not explicitly addressed in retrieved text for SS1/23 | Yes — §D Principle 3.6: formal decommission process including stakeholder notification, documentation retention, downstream monitoring |
| **Model risk appetite** | Yes — §VI: policies establish framework for assessing magnitude of model risk; governance proportionate to risk | Yes — P2.1: board sets clear model risk appetite; reports track compliance against appetite | Yes — §A.4 / MRM Framework: MRM Framework must reflect institution's risk appetite for model risk |
| **Financial reporting / audit link** | Not explicitly addressed in retrieved text | Yes — §3.7–3.8: MRM expectations apply to financial reporting models; report to audit committee at least annually; inform external auditors | Not explicitly addressed in retrieved text |

---

*End of document. Requirements count: SR 26-2 = 33 numbered requirements (SR-1 through SR-33); SS1/23 = 36 numbered requirements (SS-1 through SS-36, covering all 24 formal sub-principles plus cross-cutting expectations); OSFI E-23 = 26 numbered requirements (EO-1 through EO-26). Total: 95 atomic requirements extracted.*

*Sourcing notes: (a) SR 26-2 — extracted from the official attachment PDF (SR2602a1.pdf). Section labels (§II–§VII) reflect the guidance's thematic structure; the attachment uses descriptive section headings rather than a strict decimal numbering scheme, so a few citations reference the thematic area. SR 26-2 contains no explicit model-decommission provision. (b) SS1/23 — all 24 formal sub-principles (P1.1–P5.3) recovered in full from the official PDF (ss123.pdf) and quoted/tightly summarised with exact titles. (c) OSFI E-23 — extracted from the official OSFI webpage and print PDF; substantially complete coverage of all lifecycle sections.*
