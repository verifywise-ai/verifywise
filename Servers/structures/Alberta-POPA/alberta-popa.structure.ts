import type { FrameworkStructure } from "../types";

/**
 * Alberta Protection of Privacy Act (POPA), SA 2024, c P-28.5, with the
 * Protection of Privacy (Ministerial) Regulation (AR 143/2025). Both came into
 * force on 11 June 2025 and replaced the privacy parts of FOIP. POPA applies
 * to Alberta public bodies; section 25(5) gave them until 11 June 2026 to
 * establish a privacy management program.
 *
 * Level 1 follows the Act's Parts and Divisions that place duties on a public
 * body (Parts 1, 3 and 4). Part 2 (archives) is left out; the Commissioner's
 * powers, reviews, complaints and offences (Parts 5 to 7) are gathered in the
 * last group as the duties they place on the public body. Level 2 is one
 * requirement, titled with its section ("s. 5(2)") or regulation section
 * ("Reg. s. 6(1)(d)"), so `alberta_popa` is in the client's
 * FRAMEWORKS_WITH_OWN_NUMBERING.
 *
 * Descriptions paraphrase the Act and regulation text as of the King's
 * Printer consolidation current to 2025 c11. `questions` and
 * `evidence_examples` are VerifyWise guidance, not official text: neither the
 * Government of Alberta nor the Commissioner publishes an assessment
 * questionnaire. The framework description says so.
 */
export const albertaPopaStructure: FrameworkStructure = {
  id: 31,
  key: "alberta-popa",
  framework_type: "alberta_popa",
  displayName: "Alberta Protection of Privacy Act (POPA)",
  tables: {
    l1_struct: "alberta_popa_parts_struct",
    l2_struct: "alberta_popa_requirements_struct",
    l2_impl: "alberta_popa_requirements",
    l2_risks: "alberta_popa_requirements__risks",
  },
  cols: {
    l2_struct_parent: "part_id",
    l2_impl_meta: "requirement_meta_id",
    l2_risks_impl: "requirement_id",
  },
  entity_types: {
    l2_impl: "requirement",
  },
  source_labels: {
    requirement: "Alberta POPA requirements",
  },
  seed: {
    name: "Alberta Protection of Privacy Act (POPA)",
    description:
      "Alberta's Protection of Privacy Act (SA 2024, c P-28.5) and its Ministerial Regulation (AR 143/2025), in force since 11 June 2025, covering how Alberta public bodies collect, use, disclose and protect personal information, including notice and accuracy duties for automated systems, data matching, non-personal data, privacy management programs and privacy impact assessments. The questions and evidence examples are VerifyWise guidance, not official text",
    version: "2025",
    is_organizational: true,
    hierarchy: {
      type: "two_level",
      level1_name: "Part",
      level2_name: "Requirement",
    },
    structure: [
      {
        title: "Part 1, Division 1: Collection, accuracy and protection",
        description:
          "When a public body may collect personal information, how it must collect it and tell individuals, and how it keeps the information accurate and secure",
        order_no: 1,
        items: [
          {
            title: "s. 4 Authority to collect personal information",
            description:
              "Personal information may be collected only if the collection is expressly authorized by an enactment of Alberta or Canada, is for law enforcement, or relates directly to and is necessary for an operating program or activity of the public body, including a common or integrated program or service",
            order_no: 1,
            summary: "Collect personal information only with a legal authority",
            questions: [
              "Is the legal authority for each collection of personal information identified and recorded?",
              "Is each data element collected necessary for the program or activity it serves?",
              "Are AI use cases that take in personal information tied to an authorized program or activity?",
            ],
            evidence_examples: [
              "Personal information inventory listing the authority for each collection",
              "Data minimization review of forms and intake channels",
              "AI use case register linking each use case to its program and authority",
            ],
          },
          {
            title: "s. 5(1) Direct collection",
            description:
              "Personal information must be collected directly from the individual it is about, unless one of the listed exceptions applies, such as consent to another method, authorization by another Act or the Commissioner, information that may be disclosed to the public body under Division 2, eligibility checks, or a common or integrated program or service",
            order_no: 2,
            summary: "Collect from the individual unless an exception applies",
            questions: [
              "Is personal information collected from the individual by default?",
              "Where it is collected indirectly, is the exception relied on recorded?",
              "Are data sources feeding AI systems checked for indirect collection?",
            ],
            evidence_examples: [
              "Data flow diagrams showing sources of personal information",
              "Register of indirect collections and the s. 5(1) exception for each",
              "Data sourcing records for AI training and input data",
            ],
          },
          {
            title: "s. 5(2) Notice at collection, including automated systems",
            description:
              "When collecting directly, the public body must tell the individual, at the time of collection, the purpose, the specific legal authority, contact information for questions and any intention at that time to input the information into an automated system to generate content or make decisions, recommendations or predictions",
            order_no: 3,
            summary:
              "Tell individuals the purpose, authority, contact and any automated system use",
            questions: [
              "Do collection notices state the purpose, the specific legal authority and a contact for questions?",
              "Do notices say when the information will be input into an automated system to generate content or make decisions, recommendations or predictions?",
              "Are notices updated before personal information is put into a new AI or automated system?",
            ],
            evidence_examples: [
              "Collection notices on forms, web pages and call scripts",
              "Notice wording for automated system and AI use",
              "Change log showing notices reviewed when an AI system is introduced",
            ],
          },
          {
            title: "s. 6 Accuracy and retention for decisions",
            description:
              "If personal information will be used to make a decision that directly affects the individual, including a decision made using an automated system, the public body must make every reasonable effort to ensure it is accurate and complete and must keep it for at least one year after using it, unless a shorter period is agreed in writing",
            order_no: 4,
            summary:
              "Keep decision data accurate and retain it for at least a year, including for automated decisions",
            questions: [
              "Are automated systems that make or support decisions about individuals identified?",
              "How is the accuracy and completeness of the personal information they use checked?",
              "Is personal information used in a decision kept for at least one year after use?",
            ],
            evidence_examples: [
              "Inventory of automated decision systems and the decisions they support",
              "Data quality checks and validation results for decision inputs",
              "Retention schedule entries showing the one-year minimum",
            ],
          },
          {
            title: "s. 7 to 9 Correction of personal information",
            description:
              "An individual may ask for their personal information to be corrected. If no correction is made, the public body must annotate or link the record, notify public bodies and third parties that received the information in the previous year, and reply in writing within 30 business days unless the Commissioner allows longer. Requests may be transferred to another public body within 15 business days",
            order_no: 5,
            summary: "Handle correction requests within the set time limits",
            questions: [
              "Is there a procedure to receive, track and answer correction requests within 30 business days?",
              "Are corrections and annotations passed on to recipients from the past year?",
              "Can corrections reach copies held in AI systems, derived datasets and models' input data?",
            ],
            evidence_examples: [
              "Correction request procedure and request log",
              "Template letters for corrections and annotations",
              "Records of notices sent to recipients of corrected information",
            ],
          },
          {
            title: "s. 10(1) and Reg. s. 2 to 3 Security arrangements",
            description:
              "The head of the public body must protect personal information with reasonable security arrangements against unauthorized access, collection, use, disclosure or destruction. The regulation requires a security classification level for all personal information, data derived from personal information and non-personal data, and arrangements proportional to that level",
            order_no: 6,
            summary: "Classify information and protect it in proportion to its sensitivity",
            questions: [
              "Has every holding of personal information, derived data and non-personal data been given a security classification level?",
              "Are safeguards proportional to each classification level?",
              "Are AI systems, prompts, logs and training data that hold personal information covered by the same controls?",
            ],
            evidence_examples: [
              "Information security classification standard",
              "Classified data inventory including AI systems",
              "Access control and encryption standards mapped to classification levels",
            ],
          },
          {
            title: "s. 10(2) and Reg. s. 4 Privacy breach notification",
            description:
              "If personal information is lost, accessed or disclosed without authorization and a reasonable person would consider there is a real risk of significant harm, the public body must notify the individual, the Commissioner and the Minister without unreasonable delay. The regulation sets the factors for assessing that risk and the content of each notice",
            order_no: 7,
            summary: "Assess real risk of significant harm and notify without unreasonable delay",
            questions: [
              "Is there an incident response procedure that covers privacy breaches, including breaches through AI systems?",
              "Does the risk assessment consider misuse, malicious intent, sensitivity and mitigation as the regulation requires?",
              "Do notice templates for individuals, the Commissioner and the Minister include the prescribed content?",
            ],
            evidence_examples: [
              "Privacy incident response procedure",
              "Real risk of significant harm assessment template",
              "Breach log with notification dates and copies of notices",
            ],
          },
        ],
      },
      {
        title: "Part 1, Division 2: Use and disclosure",
        description:
          "The limits on how a public body may use and disclose personal information, including the ban on selling it",
        order_no: 2,
        items: [
          {
            title: "s. 11 Sale of personal information prohibited",
            description:
              "A public body must not sell personal information in any circumstance or for any purpose, including marketing or advertising",
            order_no: 1,
            summary: "Never sell personal information",
            questions: [
              "Do policies prohibit any sale of personal information?",
              "Do contracts with vendors, including AI vendors, prevent the sale or commercial reuse of the public body's personal information?",
            ],
            evidence_examples: [
              "Policy statement prohibiting sale of personal information",
              "Vendor and AI service contract clauses on data use",
            ],
          },
          {
            title: "s. 12 Use of personal information",
            description:
              "Personal information may be used only for the purpose it was collected or compiled for, or a consistent use, with the individual's consent in the prescribed manner, or for a purpose for which it may be disclosed under sections 13, 15 or 16, and only to the extent necessary to carry out the purpose in a reasonable manner",
            order_no: 2,
            summary: "Use personal information only for authorized purposes and as needed",
            questions: [
              "Is each new use of personal information, including use in AI systems, checked against the original purpose?",
              "Is only the personal information needed for the purpose used?",
              "Where consent is relied on, is it obtained and recorded in the prescribed manner?",
            ],
            evidence_examples: [
              "Purpose and use assessments for new initiatives and AI use cases",
              "Data minimization records for AI inputs",
              "Consent records",
            ],
          },
          {
            title: "s. 13 and 14 Disclosure of personal information",
            description:
              "Personal information may be disclosed only in the circumstances listed in section 13, such as for the original or a consistent purpose, with consent, as required by an enactment, or to another public body for data matching under section 17(1). Section 14 sets when a use or disclosure is consistent with the original purpose",
            order_no: 3,
            summary: "Disclose personal information only where section 13 allows",
            questions: [
              "Is the section 13 authority identified before personal information is disclosed?",
              "Are disclosures to service providers, including AI and cloud providers, covered by an authority and an agreement?",
              "Are disclosures logged?",
            ],
            evidence_examples: [
              "Disclosure procedure and authority checklist",
              "Information sharing and data processing agreements",
              "Disclosure log",
            ],
          },
          {
            title: "s. 15 Disclosure for research or statistical purposes",
            description:
              "Personal information may be disclosed to a person other than a public body for research, including statistical research, only if the research cannot reasonably be done without individually identifiable information or the Commissioner has approved it, any data matching is not harmful and clearly in the public interest, the head of the public body has approved conditions on security, removal of identifiers and further use, and the recipient has signed an agreement to comply with them",
            order_no: 4,
            summary: "Disclose for research only under section 15 conditions and an agreement",
            questions: [
              "Are research disclosures to persons other than public bodies reviewed against the section 15 conditions?",
              "Has the head of the public body approved conditions on security, removal of identifiers and further use?",
              "Is a research agreement signed before disclosure?",
            ],
            evidence_examples: [
              "Research disclosure review records",
              "Approved research conditions",
              "Signed research agreements",
            ],
          },
        ],
      },
      {
        title: "Part 3, Division 1: Data matching and data derived from personal information",
        description:
          "Rules for linking personal information across databases and for the identifying data this creates",
        order_no: 3,
        items: [
          {
            title: "s. 17 Data matching",
            description:
              "Data matching to create data derived from personal information is allowed only for research and analysis, for planning, administering, delivering, managing, monitoring or evaluating a program or service, or for prescribed purposes. It must follow the prescribed security arrangements, and the personal information must come from another public body or the public body's own holdings, not directly from the individual",
            order_no: 1,
            summary: "Match data only for permitted purposes and from permitted sources",
            questions: [
              "Is each data matching activity recorded with its purpose?",
              "Are the sources of matched data limited to other public bodies and the public body's own holdings?",
              "Are data matching pipelines, including those that feed AI systems, reviewed before they run?",
            ],
            evidence_examples: [
              "Data matching register with purposes and sources",
              "Approval records for data matching activities",
              "Security design for matching environments",
            ],
          },
          {
            title: "s. 18 Retention and use of derived data",
            description:
              "Data derived from personal information may be kept and used only for the purpose it was created for and only as long as reasonably necessary. When that purpose is complete, it must be destroyed or transformed into non-personal data as soon as reasonably possible",
            order_no: 2,
            summary: "Use derived data only for its purpose, then destroy or de-identify it",
            questions: [
              "Does each derived dataset have a recorded purpose and end date?",
              "Is derived data destroyed or turned into non-personal data when the purpose is complete?",
            ],
            evidence_examples: [
              "Derived data inventory with purposes and retention dates",
              "Destruction or de-identification certificates",
            ],
          },
          {
            title: "s. 19 Disclosure of derived data",
            description:
              "A public body must not disclose data derived from personal information, except in the limited cases section 19 allows",
            order_no: 3,
            summary: "Do not disclose derived data outside the section 19 exceptions",
            questions: [
              "Are requests to share derived data checked against section 19 before release?",
              "Are AI models or outputs built on derived data reviewed for disclosure risk before sharing?",
            ],
            evidence_examples: [
              "Derived data sharing procedure",
              "Records of disclosure decisions",
            ],
          },
          {
            title: "s. 20 and Reg. s. 3(2) Protection, human oversight and validation",
            description:
              "The head of the public body must protect data derived from personal information with reasonable security arrangements. The regulation requires human oversight, auditing and validation measures for systems used to create data derived from personal information or non-personal data, to ensure the data is accurate and reliable",
            order_no: 4,
            summary:
              "Secure derived data and keep human oversight and validation over systems that create it",
            questions: [
              "Are systems that create derived or non-personal data, including AI systems, under named human oversight?",
              "Are their outputs audited and validated for accuracy and reliability?",
              "Are derived datasets protected in line with their security classification?",
            ],
            evidence_examples: [
              "Human oversight assignments for data creation systems",
              "Validation and audit reports",
              "Access controls on derived datasets",
            ],
          },
        ],
      },
      {
        title: "Part 3, Division 2: Non-personal data",
        description:
          "Rules for creating, using, disclosing and protecting data that no longer identifies anyone, including synthetic data",
        order_no: 4,
        items: [
          {
            title: "s. 21(1) to (3) and Reg. s. 5(1) Creation and quality assurance",
            description:
              "Non-personal data, including synthetic data, may be created only for permitted purposes, in line with generally accepted best practices and prescribed requirements, and only from information already in the public body's custody or control. The regulation requires a data quality assurance process that verifies the methods used, makes them repeatable for audit, identifies and accounts for potential bias, and ensures accuracy and completeness when the data informs decisions about programs or services",
            order_no: 1,
            summary:
              "Create non-personal data with tested, repeatable methods that account for bias",
            questions: [
              "Is there a documented method for anonymizing data or generating synthetic data?",
              "Can the method be repeated for audit?",
              "Is the resulting data tested for potential bias, and for accuracy and completeness when it informs decisions?",
            ],
            evidence_examples: [
              "De-identification and synthetic data standard",
              "Data quality assurance reports including bias analysis",
              "Method documentation sufficient to repeat the process",
            ],
          },
          {
            title: "s. 21(4) Record of creation",
            description:
              "Each time non-personal data is created, the public body must keep a record of the personal information or derived data used, the purpose, the method, and the assessment done to ensure no individual can be identified or re-identified",
            order_no: 2,
            summary: "Keep a record each time non-personal data is created",
            questions: [
              "Is a record kept for every non-personal dataset created?",
              "Does each record include the source, purpose, method and re-identification assessment?",
            ],
            evidence_examples: ["Non-personal data creation records", "Dataset register entries"],
          },
          {
            title:
              "s. 22 and 23 and Reg. s. 5(2) Use and disclosure after a re-identification assessment",
            description:
              "Non-personal data may be used for any purpose and disclosed to another public body for any purpose, or to others only for the purposes and under the conditions in section 23. Before using or disclosing it, the public body must assess that individuals cannot be identified or re-identified, identify its security classification level and identify the re-identification risk and the measures taken to reduce it",
            order_no: 3,
            summary: "Assess re-identification risk before using or disclosing non-personal data",
            questions: [
              "Is a re-identification risk assessment completed before non-personal data is used or disclosed, including for training or testing AI models?",
              "Are disclosures to persons other than public bodies limited to the section 23 purposes and conditions?",
            ],
            evidence_examples: [
              "Re-identification risk assessments",
              "Data sharing agreements for non-personal data",
            ],
          },
          {
            title: "s. 24 Protection of non-personal data",
            description:
              "The head of the public body must protect non-personal data with reasonable security arrangements against unauthorized access, collection, use, disclosure or destruction",
            order_no: 4,
            summary: "Secure non-personal data against misuse and re-identification",
            questions: [
              "Are non-personal datasets classified and protected in proportion to their re-identification risk?",
              "Is access to non-personal data controlled and logged?",
            ],
            evidence_examples: [
              "Access control lists for non-personal datasets",
              "Classification records for non-personal data",
            ],
          },
        ],
      },
      {
        title: "Part 4: Privacy management program",
        description:
          "The documented program of policies and procedures every public body must have, with extra content for those holding a high volume of personal information or highly sensitive personal information (biometric, financial, or about minors, seniors or vulnerable individuals)",
        order_no: 5,
        items: [
          {
            title: "s. 25 and Reg. s. 6(1)(a) Program and privacy officer",
            description:
              "A public body must establish and implement a privacy management program of documented policies and procedures, proportional to the volume and sensitivity of its personal information, and designate a privacy officer responsible for its compliance with the Act",
            order_no: 1,
            summary: "Run a documented privacy program led by a named privacy officer",
            questions: [
              "Is there a documented privacy management program approved by the head of the public body?",
              "Is a privacy officer designated, with the authority to ensure compliance?",
              "Is the program scaled to the volume and sensitivity of personal information held?",
            ],
            evidence_examples: [
              "Privacy management program document",
              "Privacy officer designation",
              "Assessment of volume and sensitivity of personal information held",
            ],
          },
          {
            title: "Reg. s. 6(1)(b) Policies, including automated systems",
            description:
              "The program must include policies and procedures for correction requests, privacy breaches and complaints, for creating, using and disclosing non-personal data, and for how automated systems will use personal information, including security and technical safeguards, if personal information is used in an automated system to generate content or make decisions, recommendations or predictions",
            order_no: 2,
            summary:
              "Document policies for requests, breaches, complaints, non-personal data and automated systems",
            questions: [
              "Are there written procedures for correction requests, breaches and complaints?",
              "Is there a policy on how automated and AI systems use personal information, with their security and technical safeguards?",
              "Is there a policy for creating, using and disclosing non-personal data?",
            ],
            evidence_examples: [
              "Automated systems and AI use policy",
              "Correction, breach and complaint procedures",
              "Non-personal data policy",
            ],
          },
          {
            title: "Reg. s. 6(1)(c) Security classification system",
            description:
              "The program must establish a security classification system for personal information, data derived from personal information and non-personal data",
            order_no: 3,
            summary: "Set up a classification system for all three kinds of data",
            questions: [
              "Is there a classification system covering personal information, derived data and non-personal data?",
              "Is it applied to AI systems and their data stores?",
            ],
            evidence_examples: ["Classification system document", "Classification register"],
          },
          {
            title: "Reg. s. 6(1)(d) Mandatory privacy training",
            description:
              "The program must include mandatory training for employees about their obligations under the Act, with set expiry periods after which retraining is required",
            order_no: 4,
            summary: "Train employees and retrain them on a set cycle",
            questions: [
              "Is privacy training mandatory for all employees?",
              "Is there a defined expiry period after which retraining is required?",
              "Does training cover the use of personal information in AI tools?",
            ],
            evidence_examples: ["Training curriculum", "Completion and expiry records"],
          },
          {
            title: "Reg. s. 6(1)(e) and s. 25(3) Review and public availability",
            description:
              "The program must set timelines for its periodic review, assessment and update, and the public body must make it public on its website or provide a copy or directions to it within 30 business days of a request",
            order_no: 5,
            summary: "Review the program on a schedule and make it available to the public",
            questions: [
              "Is there a review schedule for the program, and was the last review completed on time?",
              "Is the program published, or is there a process to provide it within 30 business days?",
              "Is information withheld from the published program only where it would compromise security?",
            ],
            evidence_examples: [
              "Program review schedule and review records",
              "Published program or request handling procedure",
            ],
          },
          {
            title: "Reg. s. 6(2) High-volume or high-sensitivity programs, including AI policies",
            description:
              "A public body holding a high volume of personal information or highly sensitive personal information must also document its privacy management structure and roles, its process for completing and submitting privacy impact assessments, proactive monitoring of systems holding personal, derived or non-personal data, its consent policies, and its policies on using personal information in artificial intelligence systems, creating derived data and creating non-personal data, plus written administrative, technical and physical safeguards",
            order_no: 6,
            summary:
              "Add roles, PIA process, monitoring, consent and AI policies when data is high volume or highly sensitive",
            questions: [
              "Has the public body determined whether it holds a high volume of personal information or highly sensitive personal information, such as financial or biometric information?",
              "Is there a policy on the use of personal information in artificial intelligence systems?",
              "Are information systems holding personal, derived or non-personal data proactively monitored?",
              "Are roles, responsibilities and accountabilities for the Act documented?",
            ],
            evidence_examples: [
              "Artificial intelligence and personal information policy",
              "Privacy roles and responsibilities matrix",
              "Monitoring procedures and reports for information systems",
              "Written administrative, technical and physical safeguards",
            ],
          },
        ],
      },
      {
        title: "Part 4: Privacy impact assessments",
        description:
          "When a privacy impact assessment must be prepared, what it must contain and when it must go to the Commissioner",
        order_no: 6,
        items: [
          {
            title: "s. 26 and Reg. s. 7(1) to (4) Preparing a privacy impact assessment",
            description:
              "A privacy impact assessment is required for a new, or substantially changed, practice, program, project or service that collects, uses or discloses personal information where a breach could cause significant harm or a submission factor applies. It must summarize the purpose, identify the personal information and its safeguards, the legal authority, privacy risks and mitigations, how data is transmitted, matched or linked, accuracy, correction and retention procedures, and, for joint programs or data matching, a governance structure, in detail matching the initiative's complexity",
            order_no: 1,
            summary:
              "Assess privacy impact before launching or substantially changing a program or system",
            questions: [
              "Is a privacy impact assessment screening done before new or substantially changed initiatives, including AI deployments?",
              "Does each assessment cover every element the regulation lists?",
              "Are assessments updated when an AI system or its data use changes substantially?",
            ],
            evidence_examples: [
              "Privacy impact assessment screening checklist",
              "Completed privacy impact assessments for AI systems",
              "Privacy impact assessment register",
            ],
          },
          {
            title: "Reg. s. 7(5) and (6) Submission to the Commissioner",
            description:
              "A privacy impact assessment must be submitted to the Commissioner if the initiative involves personal information of high sensitivity, a significant share of the population served, data matching between public bodies, a common or integrated program, the development or use of innovative technology, or if the Commissioner asks for it. The privacy parts of any required agreement go with it, and a requested assessment must be provided within 30 business days",
            order_no: 2,
            summary:
              "Submit assessments to the Commissioner for sensitive, large-scale, shared or innovative-technology initiatives",
            questions: [
              "Is each assessment checked against the submission factors, including the use of innovative technology such as AI?",
              "Are required assessments and the privacy parts of related agreements submitted before launch?",
              "Can an assessment be provided to the Commissioner within 30 business days of a request?",
            ],
            evidence_examples: [
              "Submission factor checklist",
              "Submission correspondence with the Commissioner",
              "Commissioner feedback and responses",
            ],
          },
        ],
      },
      {
        title: "Parts 5 to 7: Oversight, complaints and offences",
        description:
          "Duties that follow from the Commissioner's oversight, individuals' complaints and the Act's offences",
        order_no: 7,
        items: [
          {
            title: "s. 27, 37 to 38 and 42 Commissioner oversight and complaints",
            description:
              "The Commissioner may investigate compliance and request privacy impact assessments, and after an inquiry may order a public body to perform a duty or stop collecting, using or disclosing personal information in contravention of the Act. Individuals may ask the Commissioner to review the collection, use or disclosure of their personal information or a correction decision",
            order_no: 1,
            summary: "Be ready to respond to Commissioner reviews, requests and orders",
            questions: [
              "Is there a procedure and a named contact for responding to the Commissioner?",
              "Are complaints about collection, use and disclosure tracked through to resolution?",
              "Are Commissioner orders and recommendations tracked to completion?",
            ],
            evidence_examples: [
              "Commissioner response procedure",
              "Complaint log",
              "Tracker of Commissioner orders and recommendations",
            ],
          },
          {
            title: "s. 60 Offences and foreign demands",
            description:
              "Knowingly collecting, using or disclosing personal information in contravention of Part 1, misusing or improperly accessing derived or non-personal data, or re-identifying non-personal data is an offence. Fines for organizations reach $750,000, or $1,000,000 for offences involving derived or non-personal data, including re-identification. Disclosing personal information, derived data or non-personal data in response to a subpoena, warrant or order from a body with no jurisdiction in Alberta is also an offence",
            order_no: 2,
            summary:
              "Prevent knowing contraventions, re-identification and disclosure to foreign demands",
            questions: [
              "Do employees and contractors know which acts are offences, including re-identifying non-personal data?",
              "Is there a procedure for subpoenas, warrants and orders from outside Alberta?",
              "Do contracts with vendors, including AI and cloud providers, address foreign disclosure demands?",
            ],
            evidence_examples: [
              "Acceptable use and confidentiality agreements",
              "Procedure for legal demands from outside Alberta",
              "Vendor contract clauses on foreign disclosure demands",
            ],
          },
        ],
      },
    ],
  },
};

export default albertaPopaStructure;
