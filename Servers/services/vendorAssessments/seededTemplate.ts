/**
 * The system questionnaire an organization gets a copy of the first time it lists its
 * templates: "AI vendor due diligence", 23 questions in 6 sections, signed off 2026-12-17.
 * The organization edits its copy; this file only decides what a new copy starts as.
 *
 * Clauses cite VerifyWise's own framework texts in Servers/structures by the id stored
 * there. VerifyWise numbers the ISO 42001 annex differently from the published standard
 * (third-party controls are A.11 here, A.10 in the standard), and EU AI Act ids are
 * compliance tracker order numbers. No regional or sector frameworks are cited:
 * organizations add those to their own copy.
 *
 * Every question is required. A middle answer ("Partially", "Longer", "Occasionally")
 * carries a lower default risk than the weakest answer.
 */
import {
  IVendorOptionRisk,
  IVendorQuestion,
  IVendorQuestionOption,
  IVendorQuestionnaireSchema,
  VendorEvidenceMode,
  VendorQuestionType,
  VendorRiskLikelihood,
  VendorRiskSeverity,
} from "../../domain.layer/interfaces/i.vendorAssessment";

export const SEEDED_TEMPLATE_NAME = "AI vendor due diligence";
export const SEEDED_TEMPLATE_DESCRIPTION =
  "Due diligence for a vendor of an AI product: company and product, data handling, model and training data, security, incidents and changes, human oversight.";

const risk = (
  description: string,
  impact: string,
  actionPlan: string,
  likelihood: VendorRiskLikelihood,
  severity: VendorRiskSeverity,
): IVendorOptionRisk => ({ description, impact, actionPlan, likelihood, severity });

const opt = (
  value: string,
  label: string,
  optionRisk?: IVendorOptionRisk,
): IVendorQuestionOption => (optionRisk ? { value, label, risk: optionRisk } : { value, label });

interface QuestionExtras {
  options?: IVendorQuestionOption[];
  evidence?: VendorEvidenceMode;
  evidenceRequiredFor?: string[];
  evidenceHint?: string;
  clauses: string[];
}

const question = (
  id: string,
  sectionId: string,
  type: VendorQuestionType,
  label: string,
  extras: QuestionExtras,
): Omit<IVendorQuestion, "order"> => ({
  id,
  type,
  label,
  sectionId,
  validation: { required: true },
  ...(extras.options ? { options: extras.options } : {}),
  evidence: extras.evidence ?? "none",
  ...(extras.evidenceRequiredFor ? { evidenceRequiredFor: extras.evidenceRequiredFor } : {}),
  ...(extras.evidenceHint ? { evidenceHint: extras.evidenceHint } : {}),
  clauses: extras.clauses,
});

const NOT_ENCRYPTED_AT_REST = risk(
  "Customer data is not encrypted at rest.",
  "Stored data is exposed if storage is compromised.",
  "Require encryption at rest before sending sensitive data.",
  "Possible",
  "Major",
);

const QUESTIONS: Array<Omit<IVendorQuestion, "order">> = [
  // 1. Company and product
  question("q1_1", "company", "text", "Which product and version does this assessment cover?", {
    clauses: ["EU AI Act 2.1.1 (Art. 13, intended use)"],
  }),
  question(
    "q1_2",
    "company",
    "textarea",
    "Describe the intended use of the product and the uses you do not support.",
    {
      evidence: "allowed",
      evidenceHint: "Instructions for use",
      clauses: [
        "EU AI Act 2.4.2 (Art. 13, forbidden uses and foreseeable misuse)",
        "ISO 42001 A.13 2.1 (Intended use documentation)",
      ],
    },
  ),
  question(
    "q1_3",
    "company",
    "select",
    "Do you provide instructions for use and technical documentation to deployers?",
    {
      options: [
        opt("yes", "Yes"),
        opt(
          "partially",
          "Partially",
          risk(
            "The vendor's instructions for use or technical documentation are incomplete.",
            "Gaps in what the organization knows about intended use and limits.",
            "List the missing documents and agree a date for them.",
            "Possible",
            "Moderate",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "The vendor provides no instructions for use or technical documentation, so the organization cannot confirm the product is used as intended.",
            "Misuse and failure to meet deployer obligations.",
            "Require documentation as a contract condition before go-live.",
            "Likely",
            "Major",
          ),
        ),
      ],
      evidence: "required",
      evidenceRequiredFor: ["yes", "partially"],
      clauses: ["EU AI Act 2.2.1, 2.4.1 (Art. 13)", "ISO 42001 A.13 2.1"],
    },
  ),
  question(
    "q1_4",
    "company",
    "select",
    "Does the product rely on an AI model from another provider (for example a general-purpose model)?",
    {
      options: [
        opt("yes", "Yes (name it in the note)"),
        opt("no", "No"),
        opt(
          "dont_know",
          "Don't know",
          risk(
            "The vendor cannot identify the model providers its product depends on.",
            "Risks from upstream components cannot be assessed.",
            "Ask for the list of third-party models and their providers.",
            "Possible",
            "Moderate",
          ),
        ),
      ],
      clauses: [
        "NIST MAP 4.1, MAP 4.2",
        "EU AI Act 5.3.1 (Art. 25)",
        "ISO 42001 A.11 1.1 (Management of third-party AI related risks)",
      ],
    },
  ),

  // 2. Data handling and privacy
  question("q2_1", "data", "select", "Will our data be used to train or improve your models?", {
    options: [
      opt("no", "No"),
      opt("opt_in", "Only if we opt in"),
      opt(
        "default",
        "Yes, by default",
        risk(
          "The vendor uses customer data to train or improve its models unless the customer opts out.",
          "Confidential or personal data may be exposed through the model.",
          "Opt out in writing and confirm it in the contract.",
          "Likely",
          "Major",
        ),
      ),
    ],
    evidence: "allowed",
    evidenceHint: "Data processing terms",
    clauses: [
      "ISO 42001 A.9 5.1 (Data privacy)",
      "ISO 27001 5.34 (Privacy and protection of personal information)",
      "NIST MANAGE 3.2",
    ],
  }),
  question("q2_2", "data", "multiselect", "Where is our data processed and stored?", {
    options: [
      opt("eu_eea", "EU or EEA"),
      opt("uk", "United Kingdom"),
      opt("us", "United States"),
      opt("canada", "Canada"),
      opt("other", "Other (name it in the note)"),
    ],
    clauses: ["ISO 42001 A.9 11.1 (Data transfer)"],
  }),
  question("q2_3", "data", "select", "Do subprocessors handle our data?", {
    options: [
      opt("yes_list", "Yes, and we provide a list"),
      opt(
        "yes_no_list",
        "Yes, no list available",
        risk(
          "The vendor uses subprocessors but does not disclose them.",
          "Data reaches parties the organization has not assessed.",
          "Request the subprocessor list and notice of changes.",
          "Possible",
          "Moderate",
        ),
      ),
      opt("no", "No"),
    ],
    evidence: "allowed",
    evidenceHint: "Subprocessor list",
    clauses: [
      "ISO 27001 5.21 (Managing information security in the ICT supply chain)",
      "ISO 42001 A.11 1.1",
    ],
  }),
  question(
    "q2_4",
    "data",
    "select",
    "Will you delete our data on request and at the end of the contract, and confirm it in writing?",
    {
      options: [
        opt("yes", "Yes"),
        opt(
          "no",
          "No",
          risk(
            "The vendor does not commit to deleting customer data on request or at contract end.",
            "Data is kept beyond the organization's control.",
            "Add deletion and written confirmation to the contract.",
            "Possible",
            "Major",
          ),
        ),
      ],
      evidence: "allowed",
      evidenceHint: "Retention and deletion policy",
      clauses: ["ISO 42001 A.9 9.1 (Data retention), A.9 10.1 (Data deletion and disposal)"],
    },
  ),
  question(
    "q2_5",
    "data",
    "select",
    "Can you provide the information we need for a data protection impact assessment?",
    {
      options: [
        opt("yes", "Yes"),
        opt(
          "partially",
          "Partially",
          risk(
            "The vendor can provide only part of the information needed for a data protection impact assessment.",
            "The assessment has gaps.",
            "List the missing items and request them.",
            "Possible",
            "Minor",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "The vendor cannot provide the information needed for a data protection impact assessment.",
            "The organization cannot complete its own assessment.",
            "Request the provider information before deployment.",
            "Possible",
            "Moderate",
          ),
        ),
      ],
      evidence: "allowed",
      clauses: ["EU AI Act 18.2 (Art. 26, use of provider information for the DPIA)"],
    },
  ),

  // 3. Model and training data
  question(
    "q3_1",
    "model",
    "select",
    "Can you describe the training, validation and test data, including where it came from?",
    {
      options: [
        opt("yes", "Yes"),
        opt(
          "partially",
          "Partially",
          risk(
            "The vendor describes its training, validation and test data only in part.",
            "Some data quality and bias risks cannot be judged.",
            "Request the missing parts of the data description.",
            "Possible",
            "Moderate",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "The vendor does not describe the data used to train, validate and test the model.",
            "Data quality, bias and legal risks cannot be judged.",
            "Request a data sheet or model card.",
            "Possible",
            "Major",
          ),
        ),
      ],
      evidence: "allowed",
      evidenceHint: "Data sheet or model card",
      clauses: ["EU AI Act 2.5.1 (Art. 13)", "ISO 42001 A.9 4.1 (Data provenance)"],
    },
  ),
  question(
    "q3_2",
    "model",
    "select",
    "Have you tested the model for bias, and will you share the results?",
    {
      options: [
        opt("yes_shared", "Yes, results shared"),
        opt(
          "yes_not_shared",
          "Yes, results not shared",
          risk(
            "The vendor has tested for bias but does not share the results.",
            "The organization cannot check the testing covers its use.",
            "Request a summary of results under confidentiality.",
            "Possible",
            "Moderate",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "The vendor has not tested the model for bias.",
            "Unfair outcomes for people affected by the system.",
            "Run bias testing on the organization's own use before go-live.",
            "Likely",
            "Major",
          ),
        ),
      ],
      evidence: "required",
      evidenceRequiredFor: ["yes_shared"],
      clauses: ["EU AI Act 2.6.1 (Art. 13)", "ISO 42001 A.9 8.1 (Data bias assessment)"],
    },
  ),
  question(
    "q3_3",
    "model",
    "select",
    "Do you publish accuracy and robustness figures for the intended use?",
    {
      options: [
        opt("yes", "Yes"),
        opt(
          "no",
          "No",
          risk(
            "The vendor publishes no accuracy or robustness figures for the intended use.",
            "Performance cannot be checked against requirements.",
            "Agree acceptance tests and measure performance in a pilot.",
            "Possible",
            "Moderate",
          ),
        ),
      ],
      evidence: "required",
      evidenceRequiredFor: ["yes"],
      clauses: ["EU AI Act 2.7.1 (Art. 13), 16.5.1 (Art. 15)"],
    },
  ),
  question("q3_4", "model", "select", "Do you have a policy on copyright in training content?", {
    options: [
      opt("yes", "Yes"),
      opt(
        "no",
        "No",
        risk(
          "The vendor has no policy on copyright in training content.",
          "Outputs may infringe third-party rights.",
          "Seek an indemnity for intellectual property claims.",
          "Possible",
          "Moderate",
        ),
      ),
      opt("not_applicable", "Not applicable"),
    ],
    evidence: "allowed",
    clauses: [
      "EU AI Act 13.3.1 (GPAI copyright policy), 5.5.1 (Art. 25, third-party impacts)",
      "NIST GOVERN 6.1",
    ],
  }),

  // 4. Security and certifications
  question(
    "q4_1",
    "security",
    "multiselect",
    "Which certifications do you hold for this product?",
    {
      options: [
        opt("iso_27001", "ISO 27001"),
        opt("soc_2_type_2", "SOC 2 Type II"),
        opt("iso_42001", "ISO 42001"),
        opt("other", "Other (name it in the note)"),
        opt(
          "none",
          "None",
          risk(
            "The vendor holds no security or AI management certification for the product.",
            "No independent assurance of its controls.",
            "Request a security questionnaire or penetration test report.",
            "Likely",
            "Major",
          ),
        ),
      ],
      evidence: "required",
      evidenceRequiredFor: ["iso_27001", "soc_2_type_2", "iso_42001", "other"],
      clauses: [
        "ISO 27001 5.19 (Information security in supplier relationships)",
        "ISO 42001 A.11 1.1",
      ],
    },
  ),
  question("q4_2", "security", "select", "Is our data encrypted in transit and at rest?", {
    options: [
      opt("both", "Both"),
      opt("in_transit_only", "In transit only", NOT_ENCRYPTED_AT_REST),
      opt("neither", "Neither", NOT_ENCRYPTED_AT_REST),
    ],
    clauses: ["ISO 27001 8.24 (Use of cryptography)", "ISO 42001 A.10 3.1 (Security of AI data)"],
  }),
  question(
    "q4_3",
    "security",
    "select",
    "Do you test for AI-specific attacks such as prompt injection, data poisoning or model extraction?",
    {
      options: [
        opt("regularly", "Yes, regularly"),
        opt(
          "occasionally",
          "Occasionally",
          risk(
            "The vendor tests for AI-specific attacks only occasionally.",
            "New attack methods may go untested.",
            "Ask for the test schedule and the date of the last test.",
            "Possible",
            "Moderate",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "The vendor does not test for AI-specific attacks.",
            "The model can be manipulated or leak data.",
            "Ask for a test plan and results before go-live.",
            "Possible",
            "Major",
          ),
        ),
      ],
      evidence: "allowed",
      clauses: [
        "EU AI Act 16.5.3 (Art. 15, AI-specific vulnerabilities)",
        "ISO 42001 A.10 2.1 (Security of AI models)",
      ],
    },
  ),
  question(
    "q4_4",
    "security",
    "select",
    "Do you keep activity logs that we can access, and for how long?",
    {
      options: [
        opt("six_months", "Yes, for at least 6 months"),
        opt(
          "shorter",
          "Yes, for a shorter period",
          risk(
            "The vendor keeps accessible activity logs for less than 6 months.",
            "Older incidents and decisions cannot be traced.",
            "Agree a longer retention period in the contract.",
            "Possible",
            "Minor",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "The vendor keeps no activity logs the organization can access.",
            "Incidents and decisions cannot be traced.",
            "Require log access and retention in the contract.",
            "Possible",
            "Moderate",
          ),
        ),
      ],
      clauses: [
        "EU AI Act 6.9.1, 18.1 (Art. 26, logging and log retention)",
        "ISO 27001 8.15 (Logging)",
      ],
    },
  ),

  // 5. Incidents and changes
  question(
    "q5_1",
    "incidents",
    "select",
    "How soon do you notify customers of a security or AI incident that affects them?",
    {
      options: [
        opt("24_hours", "Within 24 hours"),
        opt("72_hours", "Within 72 hours"),
        opt(
          "longer",
          "Longer",
          risk(
            "The vendor notifies customers of incidents later than 72 hours.",
            "The organization has less time to respond and meet its own reporting duties.",
            "Negotiate a shorter notification deadline.",
            "Possible",
            "Moderate",
          ),
        ),
        opt(
          "no_commitment",
          "No commitment",
          risk(
            "The vendor makes no commitment to notify customers of incidents.",
            "The organization learns of incidents late or not at all.",
            "Add a notification deadline to the contract.",
            "Likely",
            "Major",
          ),
        ),
      ],
      evidence: "allowed",
      evidenceHint: "Incident response policy",
      clauses: [
        "ISO 27001 5.24, 5.26",
        "EU AI Act 5.7.1 (Art. 25), 12.5.1 (Art. 73)",
        "NIST MANAGE 3.3, MANAGE 4.3",
      ],
    },
  ),
  question(
    "q5_2",
    "incidents",
    "select",
    "Do you notify customers before material changes to the model or product?",
    {
      options: [
        opt("in_advance", "Yes, in advance"),
        opt(
          "after",
          "Yes, after the change",
          risk(
            "The vendor notifies customers of material changes only after making them.",
            "Changes go live before the organization can review them.",
            "Ask for advance notice of material changes.",
            "Possible",
            "Moderate",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "The vendor changes the model or product without notifying customers.",
            "Behaviour changes without review.",
            "Require advance notice of material changes.",
            "Possible",
            "Major",
          ),
        ),
      ],
      clauses: [
        "EU AI Act 11.5.1 (Art. 72, change documentation)",
        "ISO 42001 A.11 3.1 (Monitoring of third-party AI services)",
        "NIST MANAGE 4.1",
      ],
    },
  ),
  question(
    "q5_3",
    "incidents",
    "select",
    "Do you have a contingency plan if the service fails or is withdrawn, including export of our data?",
    {
      options: [
        opt("yes", "Yes"),
        opt(
          "no",
          "No",
          risk(
            "The vendor has no contingency or exit plan for failure or withdrawal of the service.",
            "Business disruption and loss of data.",
            "Agree an exit plan with data export.",
            "Possible",
            "Major",
          ),
        ),
      ],
      evidence: "allowed",
      clauses: ["NIST GOVERN 6.2, MANAGE 3.3", "ISO 42001 A.10 4.1 (Resilience of AI systems)"],
    },
  ),

  // 6. Human oversight and transparency
  question(
    "q6_1",
    "oversight",
    "select",
    "Can our staff review, override or switch off the product's AI outputs?",
    {
      options: [
        opt("yes", "Yes"),
        opt(
          "partially",
          "Partially",
          risk(
            "Deployers can review, override or switch off only some AI outputs.",
            "Some errors reach people without a check.",
            "Identify the outputs without oversight and add a manual review step.",
            "Possible",
            "Moderate",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "Deployers cannot review, override or switch off the AI outputs.",
            "Errors reach people without a check.",
            "Design a manual review step or restrict the use.",
            "Likely",
            "Major",
          ),
        ),
      ],
      evidence: "allowed",
      clauses: [
        "EU AI Act 3.1.3 (Art. 14), 5.6.1 (Art. 25, deactivation)",
        "ISO 42001 A.13 3.1 (Transparency for users of AI systems)",
      ],
    },
  ),
  question(
    "q6_2",
    "oversight",
    "select",
    "Where the law requires it, does the product tell people that they are interacting with AI?",
    {
      options: [
        opt("yes", "Yes"),
        opt(
          "no",
          "No",
          risk(
            "The product does not tell people that they are interacting with AI.",
            "Breach of transparency duties.",
            "Add a disclosure in the organization's deployment.",
            "Possible",
            "Moderate",
          ),
        ),
        opt("not_applicable", "Not applicable"),
      ],
      clauses: ["EU AI Act 8.1 (Art. 50)"],
    },
  ),
  question(
    "q6_3",
    "oversight",
    "select",
    "Will you support our compliance requests for information, audits and technical access?",
    {
      options: [
        opt("contract", "Yes, in the contract"),
        opt(
          "best_effort",
          "Yes, best effort",
          risk(
            "The vendor supports compliance requests on a best-effort basis only.",
            "Help may not come when the organization needs it.",
            "Put information and audit rights in the contract.",
            "Possible",
            "Moderate",
          ),
        ),
        opt(
          "no",
          "No",
          risk(
            "The vendor will not support the organization's compliance requests.",
            "The organization cannot show compliance for this product.",
            "Make audit and information rights a contract condition.",
            "Likely",
            "Major",
          ),
        ),
      ],
      clauses: [
        "EU AI Act 5.4.1, 5.2.1 (Art. 25)",
        "ISO 42001 A.11 2.1 (Supplier agreements for AI)",
        "NIST MANAGE 3.2",
      ],
    },
  ),
];

/** A fresh copy each call, so a caller can never change what the next organization gets. */
export function buildSeededTemplateSchema(): IVendorQuestionnaireSchema {
  return {
    version: "1",
    sections: [
      { id: "company", title: "Company and product" },
      { id: "data", title: "Data handling and privacy" },
      { id: "model", title: "Model and training data" },
      { id: "security", title: "Security and certifications" },
      { id: "incidents", title: "Incidents and changes" },
      { id: "oversight", title: "Human oversight and transparency" },
    ],
    fields: structuredClone(QUESTIONS).map((field, index) => ({ ...field, order: index })),
  };
}
