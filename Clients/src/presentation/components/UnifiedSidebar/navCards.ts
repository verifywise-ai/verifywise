/**
 * Hover cards for the unified sidebar's top-level items: what the area is
 * for, one example, and the guide article that explains it.
 *
 * Strings are English source keys, translated with `t()` from the `common`
 * module (it loads on every route, like the sidebar). `guidePath` is a
 * `collectionId/articleId` from @user-guide-content's userGuideConfig;
 * navCards.test.ts checks every top-level item has a card and every path
 * resolves to an article.
 */

export interface NavCard {
  description: string;
  example: string;
  guidePath: string;
}

export const NAV_CARDS: Record<string, NavCard> = {
  "home": {
    description:
      "Start here each day. Today lists what is waiting on you across approvals, tasks, intake, risks, policies, vendors and incidents.",
    example: "See which approvals are due before your next review meeting.",
    guidePath: "getting-started/home",
  },
  "dashboard": {
    description:
      "A snapshot of your AI governance program: the models you track, risks that need attention, compliance progress and overdue tasks.",
    example: "Check where compliance stands before a board update.",
    guidePath: "getting-started/dashboard",
  },
  "workflows": {
    description:
      "Automate repeated governance work with rules, and require sign-off before changes take effect.",
    example: "Require approval from legal before a use case is approved.",
    guidePath: "ai-governance/approval-workflows",
  },
  "incidents": {
    description:
      "Record AI incidents, follow their investigation and keep a history of how each one was resolved.",
    example: "Log a chatbot that gave a customer the wrong refund terms.",
    guidePath: "ai-governance/incident-management",
  },
  "tasks": {
    description: "Assign governance work to people with due dates and follow it through to done.",
    example: "Ask a model owner to upload test results by Friday.",
    guidePath: "ai-governance/task-management",
  },
  "inventory": {
    description:
      "The register of what you govern: use cases, models, AI apps, agents and datasets, each with an owner.",
    example: "Find every model a use case depends on.",
    guidePath: "ai-governance/use-cases",
  },
  "ai-trust-index": {
    description:
      "Independent privacy and transparency scores for AI apps. Track the tools your organization uses and get a weekly digest when scores change.",
    example: "Compare two meeting note takers before one is approved.",
    guidePath: "ai-trust-index/dashboard",
  },
  "ai-detection": {
    description:
      "Find AI you did not know about: AI tools in your network traffic, and AI libraries in your code repositories.",
    example: "See which teams use a chatbot that hasn't been approved.",
    guidePath: "shadow-ai/insights",
  },
  "evidence-reports": {
    description:
      "Keep the files that prove your governance works, create reports for audits and publish your AI trust center.",
    example: "Create a report on a use case for an auditor.",
    guidePath: "ai-governance/evidence-collection",
  },
  "intake": {
    description:
      "Publish forms that let anyone request a new AI use case or register a model. Submissions are scored and wait for your review.",
    example: "Share a form so business teams can propose AI projects.",
    guidePath: "ai-governance/intake-forms",
  },
  "ai-risks": {
    description:
      "Identify, assess and reduce the risks your AI systems create. Each risk has an owner and a mitigation plan you can track to closure.",
    example: "Record a bias risk on a credit scoring model and follow its mitigation.",
    guidePath: "risk-management/risk-assessment",
  },
  "vendors": {
    description: "Review the third-party AI vendors you rely on and track the risks they bring.",
    example: "Review a chatbot provider before procurement signs the contract.",
    guidePath: "risk-management/vendor-management",
  },
  "frameworks": {
    description:
      "Work through the requirements of the EU AI Act, ISO 42001, NIST AI RMF and other frameworks, and see how far along you are.",
    example: "Find the EU AI Act requirements that still need evidence.",
    guidePath: "compliance/adding-frameworks",
  },
  "policy": {
    description:
      "Write, approve and review the AI policies your organization follows, and track the training people need.",
    example: "Send the acceptable use policy for approval.",
    guidePath: "policies/policy-management",
  },
  "llm-evals": {
    description:
      "Test your LLM applications for quality, safety and bias with experiments, scorers and side-by-side comparisons.",
    example: "Check that a new model version answers as well as the old one.",
    guidePath: "llm-evals/llm-evals-overview",
  },
  "ai-gateway": {
    description: "Route LLM requests through one gateway with cost tracking, guardrails and logs.",
    example: "Set a monthly spending limit across all your LLM endpoints.",
    guidePath: "ai-gateway/getting-started",
  },
  "agent-controls": {
    description:
      "Govern what your AI agents can do. Each tool call is checked against keys, guardrails and approval rules, and logged.",
    example: "Require approval before an agent runs a command that deletes files.",
    guidePath: "ai-gateway/mcp-overview",
  },
  "settings": {
    description:
      "Set up your organization: users and roles, branding, notifications, single sign-on and extensions.",
    example: "Invite a colleague and give them the Reviewer role.",
    guidePath: "settings/user-management",
  },
};
