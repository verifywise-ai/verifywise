/**
 * How OSFI E-23 principles relate to NIST AI RMF and ISO 42001, as shown in
 * the Cross mappings tab of each OSFI E-23 requirement. Written per
 * principle; see ../relatedRequirements.ts.
 *
 * NIST AI RMF items use the standard's own codes. ISO 42001 items use the
 * numbering of VerifyWise's ISO 42001 pages, so a user finds them there.
 * "direct": the two ask for substantially the same thing. "partial": they
 * overlap, but one is narrower or framed differently.
 */
import type { GroupRelations, RelatedRequirement, RelatedTarget } from "../relatedRequirements";

const NIST = "NIST AI RMF";
const ISO = "ISO 42001";

const TARGETS = {
  "GOVERN 1": {
    framework: NIST,
    title: "Policies, processes and practices for AI risk management",
  },
  "GOVERN 1.3": {
    framework: NIST,
    title: "Level of risk management activity set by risk tolerance",
  },
  "GOVERN 1.6": { framework: NIST, title: "Inventory of AI systems" },
  "GOVERN 1.7": { framework: NIST, title: "Safe decommissioning and phase-out of AI systems" },
  "GOVERN 2": { framework: NIST, title: "Accountability structures, roles and training" },
  "GOVERN 6": { framework: NIST, title: "Third-party software, data and supply chain risks" },
  "MAP 1": { framework: NIST, title: "Context established and understood" },
  "MAP 2": { framework: NIST, title: "Categorization of the AI system" },
  "MAP 3": { framework: NIST, title: "Capabilities, usage, benefits and costs" },
  "MAP 4": {
    framework: NIST,
    title: "Risks and benefits of all components, including third-party",
  },
  "MAP 5": { framework: NIST, title: "Impacts characterized" },
  "MEASURE 1": { framework: NIST, title: "Methods and metrics identified and applied" },
  "MEASURE 1.3": { framework: NIST, title: "Assessment by independent experts" },
  "MEASURE 2": { framework: NIST, title: "Evaluation for trustworthy characteristics" },
  "MEASURE 2.9": { framework: NIST, title: "Model explained, validated and documented" },
  "MEASURE 2.11": { framework: NIST, title: "Fairness and bias evaluated" },
  "MEASURE 3": { framework: NIST, title: "Risks tracked over time" },
  "MANAGE 1": { framework: NIST, title: "Risks prioritized, responded to and managed" },
  "MANAGE 1.1": {
    framework: NIST,
    title: "Decision whether to proceed with development or deployment",
  },
  "MANAGE 2": { framework: NIST, title: "Strategies to maximize benefits and minimize impacts" },
  "MANAGE 2.4": { framework: NIST, title: "Mechanisms to supersede, disengage or deactivate" },
  "MANAGE 4": { framework: NIST, title: "Risk treatments and post-deployment monitoring" },
  "Clause 5.3": { framework: ISO, title: "Organizational roles, responsibilities and authorities" },
  "Clause 6.1": { framework: ISO, title: "Actions to address risks and opportunities" },
  "Clause 7.2": { framework: ISO, title: "Competence" },
  "Clause 7.5": { framework: ISO, title: "Documented information" },
  "Clause 8.2": { framework: ISO, title: "AI risk assessment (operational)" },
  "Clause 9.1": { framework: ISO, title: "Monitoring, measurement, analysis and evaluation" },
  "Clause 9.2": { framework: ISO, title: "Internal audit" },
  "Clause 9.3": { framework: ISO, title: "Management review" },
  "A.5.1": { framework: ISO, title: "Policies for AI" },
  "A.6.2": { framework: ISO, title: "Accountability for AI systems" },
  "A.7.4": { framework: ISO, title: "System resources" },
  "A.8.2": { framework: ISO, title: "AI system requirements analysis" },
  "A.8.3": { framework: ISO, title: "AI system design" },
  "A.8.5": { framework: ISO, title: "Model building and evaluation" },
  "A.8.6": { framework: ISO, title: "AI system verification and validation" },
  "A.8.7": { framework: ISO, title: "AI system deployment" },
  "A.8.8": { framework: ISO, title: "AI system operation and monitoring" },
  "A.8.9": { framework: ISO, title: "AI system maintenance and retirement" },
  "A.9": { framework: ISO, title: "Data for AI systems" },
  "A.11.1": { framework: ISO, title: "Management of third-party AI related risks" },
  "A.13.1": { framework: ISO, title: "Responsible use of AI" },
  "A.13.2": { framework: ISO, title: "Intended use documentation" },
} satisfies Record<string, Omit<RelatedTarget, "code">>;

type TargetCode = keyof typeof TARGETS;

const direct = (code: TargetCode, rationale: string): RelatedRequirement => ({
  code,
  ...TARGETS[code],
  strength: "direct",
  rationale,
});

const partial = (code: TargetCode, rationale: string): RelatedRequirement => ({
  code,
  ...TARGETS[code],
  strength: "partial",
  rationale,
});

export const OSFI_E23_RELATED: GroupRelations[] = [
  {
    group: "Principle 1.1",
    related: [
      direct(
        "GOVERN 2",
        "Both assign accountability, roles and skills for managing model or AI risk.",
      ),
      direct(
        "Clause 5.3",
        "Both require top management to set roles, responsibilities and authorities.",
      ),
      partial(
        "Clause 7.2",
        "ISO asks for competence in general; OSFI adds MRM skills, including for AI.",
      ),
    ],
  },
  {
    group: "Principle 1.2",
    related: [
      direct(
        "GOVERN 1",
        "Both require an organization-wide framework of policies and processes for model or AI risk.",
      ),
      direct(
        "Clause 6.1",
        "Both require a planned approach to identify and address risks, tied to the wider risk framework.",
      ),
      partial(
        "Clause 9.3",
        "OSFI's periodic framework review overlaps with ISO's management review.",
      ),
      partial(
        "GOVERN 6",
        "Both cover externally sourced models and data; NIST frames it as supply chain risk.",
      ),
      partial(
        "A.11.1",
        "Both cover risks from third-party models and data; ISO is broader than models.",
      ),
    ],
  },
  {
    group: "Principle 1.3",
    related: [
      direct(
        "MAP 3",
        "Both weigh a model's capabilities, benefits and costs against its intended use.",
      ),
      partial(
        "MAP 1",
        "NIST's context setting supports OSFI's requirement that models have a clear purpose.",
      ),
      partial("A.13.1", "ISO's responsible use overlaps with OSFI's fitness for business purpose."),
    ],
  },
  {
    group: "Principle 2.1",
    related: [
      direct("GOVERN 1.6", "Both require an inventory of models or AI systems."),
      partial(
        "MAP 2",
        "NIST's categorization overlaps with OSFI's identification and triage of models.",
      ),
      partial(
        "A.7.4",
        "ISO asks for AI system resources to be documented; OSFI asks for a full model inventory.",
      ),
    ],
  },
  {
    group: "Principle 2.2",
    related: [
      direct(
        "Clause 8.2",
        "Both require a defined, repeatable assessment of risk for each model or AI system.",
      ),
      partial(
        "MAP 5",
        "NIST characterizes impacts; OSFI rates inherent model risk with set criteria.",
      ),
      partial(
        "MANAGE 1",
        "Both act on assessed risk; OSFI adds remediation when risk exceeds appetite.",
      ),
    ],
  },
  {
    group: "Principle 2.3",
    related: [
      direct("GOVERN 1.3", "Both set the level of risk management activity by the risk involved."),
      direct("MANAGE 1", "Both prioritize the response to risk by its assessed level."),
      partial("Clause 6.1", "ISO's risk planning supports OSFI's proportional intensity."),
    ],
  },
  {
    group: "Principle 3.1",
    related: [
      direct("GOVERN 1", "Both require documented policies and procedures across the lifecycle."),
      partial(
        "GOVERN 2",
        "Both set stakeholder responsibilities; OSFI adds independence and objectivity.",
      ),
      direct("A.5.1", "Both require approved policies for models or AI."),
      partial(
        "Clause 7.5",
        "ISO's documented information supports OSFI's fully documented policies.",
      ),
    ],
  },
  {
    group: "Model design",
    related: [
      direct(
        "MAP 1",
        "Both require the purpose, scope and context of use to be set before design.",
      ),
      direct("A.8.2", "Both require requirements and intended use to be defined at design."),
      partial("A.13.2", "ISO documents intended use; OSFI also asks for the risks of that use."),
    ],
  },
  {
    group: "Principle 3.2",
    related: [
      direct("A.9", "Both cover data quality, provenance, preparation and bias for models or AI."),
      partial(
        "MEASURE 2.11",
        "Both address bias; OSFI requires data bias to be identified and managed.",
      ),
      partial("MAP 4", "Both cover third-party data; NIST maps risks of all components."),
    ],
  },
  {
    group: "Principle 3.3",
    related: [
      direct("A.8.5", "Both govern how models are built, selected and evaluated."),
      partial(
        "A.8.3",
        "ISO's system design overlaps with OSFI's methodology and selection guidelines.",
      ),
      partial("MEASURE 1", "Both set metrics; OSFI sets monitoring criteria at development."),
      partial("MEASURE 2.9", "Both require models to be explained and documented."),
    ],
  },
  {
    group: "Principle 3.4",
    related: [
      direct("MEASURE 2", "Both require models to be evaluated before and during use."),
      direct("MEASURE 1.3", "Both require review by people independent of development."),
      direct("A.8.6", "Both require verification and validation of the model or AI system."),
      partial(
        "Clause 9.2",
        "ISO's internal audit adds independent assurance, but of the management system.",
      ),
    ],
  },
  {
    group: "Model approval",
    related: [
      direct(
        "MANAGE 1.1",
        "Both require a decision on whether a model or AI system may proceed to use.",
      ),
      partial(
        "A.8.7",
        "ISO covers deployment; OSFI requires formal approval, including with known limitations.",
      ),
      partial("A.6.2", "Both set accountability; OSFI ties it to the approver of each model."),
    ],
  },
  {
    group: "Principle 3.5",
    related: [
      direct("A.8.7", "Both govern how models or AI systems are deployed."),
      partial(
        "MANAGE 2",
        "NIST plans for deployment impacts; OSFI requires production testing and procedures.",
      ),
    ],
  },
  {
    group: "Principle 3.6",
    related: [
      direct("MEASURE 3", "Both require risks and performance to be tracked over time."),
      direct("MANAGE 4", "Both require post-deployment monitoring with escalation."),
      direct("A.8.8", "Both require models or AI systems to be monitored in operation."),
      partial("Clause 9.1", "ISO monitors the management system; OSFI monitors each model."),
    ],
  },
  {
    group: "Model decommission",
    related: [
      direct("GOVERN 1.7", "Both require a safe, planned process to retire models or AI systems."),
      partial("MANAGE 2.4", "NIST covers disengaging a system; OSFI covers its full retirement."),
      direct("A.8.9", "Both cover retirement, including keeping records."),
    ],
  },
  {
    group: "Appendix 1",
    related: [
      direct("GOVERN 1.6", "Both set what must be recorded in the model or AI system inventory."),
      partial(
        "Clause 7.5",
        "ISO's documented information supports OSFI's model information tracking.",
      ),
    ],
  },
];
