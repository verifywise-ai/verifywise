/**
 * Hover cards for the unified sidebar's top-level items: what the area is
 * for, two examples, and the guide article that explains it.
 *
 * Strings are English source keys, translated with `t()` from the `common`
 * module (it loads on every route, like the sidebar). `guidePath` is a
 * `collectionId/articleId` from @user-guide-content's userGuideConfig;
 * navCards.test.ts checks every top-level item has a card and every path
 * resolves to an article.
 */

export interface NavCard {
  description: string;
  examples: readonly [string, string];
  /** Left out when there is no article about the area. */
  guidePath?: string;
}

export const NAV_CARDS: Record<string, NavCard> = {
  "home": {
    description:
      "Start here each day. Today lists what is waiting on you across approvals, tasks, intake, risks, policies, vendors and incidents.",
    examples: [
      "See which approvals are due before your next review meeting.",
      "Open the intake submissions waiting for your review.",
    ],
    guidePath: "getting-started/home",
  },
  "dashboard": {
    description:
      "A snapshot of your AI governance program: the models you track, risks that need attention, compliance progress and overdue tasks.",
    examples: [
      "Check where compliance stands before a board update.",
      "See how many tasks are overdue.",
    ],
    guidePath: "getting-started/dashboard",
  },
  "workflows": {
    description:
      "Automate repeated governance work with rules and require sign-off before changes take effect.",
    examples: [
      "Require approval from legal before a use case is approved.",
      "Email the risk team when a new risk is added.",
    ],
    guidePath: "ai-governance/approval-workflows",
  },
  "incidents": {
    description:
      "Record AI incidents, follow their investigation and keep a history of how each one was resolved.",
    examples: [
      "Log a chatbot that gave a customer the wrong refund terms.",
      "Track a data leak through an AI tool until it is closed.",
    ],
    guidePath: "ai-governance/incident-management",
  },
  "tasks": {
    description: "Assign governance work to people with due dates and follow it through to done.",
    examples: [
      "Ask a model owner to upload test results by Friday.",
      "See which tasks are overdue and who is assigned to them.",
    ],
    guidePath: "ai-governance/task-management",
  },
  "inventory": {
    description:
      "The register of what you govern: use cases, models, AI apps, agents and datasets, each with an owner.",
    examples: [
      "Find every model a use case depends on.",
      "Check who owns each AI agent your teams use.",
    ],
    guidePath: "ai-governance/use-cases",
  },
  "ai-trust-index": {
    description:
      "Independent privacy and transparency scores for AI apps. Track the tools your organization uses and get a weekly digest when scores change.",
    examples: [
      "Compare two meeting note takers before one is approved.",
      "Watch for a change in the privacy score of a tool your teams use.",
    ],
    guidePath: "ai-trust-index/dashboard",
  },
  "ai-detection": {
    description:
      "Find AI you did not know about: AI tools in your network traffic and AI libraries in your code repositories.",
    examples: [
      "See which teams use a chatbot that hasn't been approved.",
      "Find code repositories that use an LLM library.",
    ],
    guidePath: "shadow-ai/insights",
  },
  "evidence-reports": {
    description:
      "Keep the files that prove your governance works, create reports for audits and publish your AI trust center.",
    examples: [
      "Create a report on a use case for an auditor.",
      "Publish a trust center page that shows customers how you govern AI.",
    ],
    guidePath: "ai-governance/evidence-collection",
  },
  "intake": {
    description:
      "Publish forms that let business teams request a new AI use case or register a model. Submissions are scored and wait for your review.",
    examples: [
      "Share a form so business teams can propose AI projects.",
      "Let a team register a model they plan to use.",
    ],
    guidePath: "ai-governance/intake-forms",
  },
  "ai-risks": {
    description:
      "Identify, assess and reduce the risks your AI systems create. Each risk has an owner and a mitigation plan you can track to closure.",
    examples: [
      "Record a bias risk on a credit scoring model and follow its mitigation.",
      "Give a privacy risk an owner and a mitigation deadline.",
    ],
    guidePath: "risk-management/risk-assessment",
  },
  "vendors": {
    description: "Review the third-party AI vendors you rely on and track the risks they bring.",
    examples: [
      "Review a chatbot provider before procurement signs the contract.",
      "Track the risks of a vendor that stores your customer data.",
    ],
    guidePath: "risk-management/vendor-management",
  },
  "frameworks": {
    description:
      "Work through the requirements of the EU AI Act, ISO 42001, NIST AI RMF and other frameworks. See how far along you are in each one.",
    examples: [
      "Find the EU AI Act requirements that have no evidence yet.",
      "Check your progress on ISO 42001.",
    ],
    guidePath: "compliance/adding-frameworks",
  },
  "policy": {
    description:
      "Write, approve and review the AI policies your organization follows. Track the training people need.",
    examples: [
      "Send the acceptable use policy for approval.",
      "Record who has completed AI literacy training.",
    ],
    guidePath: "policies/policy-management",
  },
  "user-controls": {
    description:
      "Check how the teams you chose use Microsoft 365 Copilot. Their prompts are compared with your list of sensitive uses.",
    examples: [
      "Find out that a team uses Copilot to rank job applicants.",
      "Approve a sensitive use for one team and link it to a use case.",
    ],
  },
  "llm-evals": {
    description:
      "Test your LLM applications for quality, safety and bias. Run experiments with scorers and compare results side by side.",
    examples: [
      "Check that a new model version answers as well as the old one.",
      "Test a chatbot for harmful or biased answers before release.",
    ],
    guidePath: "llm-evals/llm-evals-overview",
  },
  "ai-gateway": {
    description: "Route LLM requests through one gateway with cost tracking, guardrails and logs.",
    examples: [
      "Set a monthly spending limit across all your LLM endpoints.",
      "Block or mask personal data in prompts before they reach a model.",
    ],
    guidePath: "ai-gateway/getting-started",
  },
  "agent-controls": {
    description:
      "Govern what your AI agents can do. Each tool call is checked against keys, guardrails and approval rules. The gateway logs each call.",
    examples: [
      "Require approval before an agent runs a command that deletes files.",
      "Review the tool calls an agent made during one run.",
    ],
    guidePath: "ai-gateway/mcp-overview",
  },
  "settings": {
    description:
      "Set up your organization: users with their roles, branding, notifications, single sign-on and extensions.",
    examples: [
      "Invite a colleague and give them the Reviewer role.",
      "Turn on single sign-on for your organization.",
    ],
    guidePath: "settings/user-management",
  },
};
