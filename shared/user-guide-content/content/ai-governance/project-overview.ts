import type { ArticleContent } from '../../contentTypes';

export const projectOverviewContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'The Overview tab',
    },
    {
      type: 'paragraph',
      text: "When you click into a use case, you land on the Overview tab. It's a summary of where things stand: compliance progress, risk posture and the basic details about the AI system.",
    },
    {
      type: 'heading',
      id: 'what-you-see',
      level: 2,
      text: "What's on this tab",
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Lifecycle', text: 'The use case\'s lifecycle stage, department and approval workflow. Users who can manage it mark the use case as live, confirm it is still live, or retire it here. Not on the organizational use case.' },
        { bold: 'Use case details', text: 'Owner, use case status, last updated, last updated by, description and team members. The UC ID and title appear in the page header.' },
        { bold: 'Linked AI apps', text: 'The AI apps linked to this use case.' },
        { bold: 'Framework progress', text: 'A completion bar for each attached framework, for example requirements and assessments for the EU AI Act, or clauses and annexes for ISO 42001.' },
        { bold: 'Risk summary', text: 'The total number of risks on this use case and the counts for each risk level: Very high, High, Medium, Low and Very low.' },
        { bold: 'Intake submission', text: 'If this use case was created through an intake form, the original submission appears in the Settings tab.' },
      ],
    },
    {
      type: 'heading',
      id: 'navigating-tabs',
      level: 2,
      text: 'Other tabs in the use case',
    },
    {
      type: 'paragraph',
      text: 'The tab bar at the top lets you move between different aspects of the use case:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Use case risks', text: 'A risk register scoped to this use case. Shows a badge with the current risk count.' },
        { bold: 'Linked models', text: 'Which AI models from your inventory are associated with this use case.' },
        { bold: 'Frameworks/regulations', text: 'The controls and assessments for each attached compliance framework.' },
        { bold: 'CE marking', text: 'EU conformity assessment steps for high-risk AI systems. Only on use cases with the EU AI Act.' },
        { bold: 'FRIA', text: 'Fundamental Rights Impact Assessment (required under EU AI Act Article 27). Only on use cases with the EU AI Act.' },
        { bold: 'Activity', text: 'Chronological log of every change: who, what, when, old value, new value.' },
        { bold: 'RACI', text: 'Who is responsible, accountable, consulted and informed. Not on the organizational use case.' },
        { bold: 'Monitoring', text: 'Post-market monitoring questionnaires and recurring check cycles.' },
        { bold: 'Settings', text: 'Edit metadata, transfer ownership, manage members, add/remove frameworks or delete the use case. Only users who can edit use cases see it enabled.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'CE marking and FRIA belong to the EU AI Act. A use case without it, the organizational use case included, does not show them. If either tab already holds saved work, it stays, with a note that it applies when the EU AI Act is added. Users who can manage frameworks get an **Add EU AI Act** button in that note.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'If the use case has a pending approval request, or was rejected, all tabs are disabled. The Overview shows a notice explaining the approval status.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-governance',
          articleId: 'use-cases',
          title: 'Use cases',
          description: 'Full guide to creating and managing use cases.',
        },
        {
          collectionId: 'risk-management',
          articleId: 'risk-assessment',
          title: 'Risk assessments',
          description: 'How risks are identified and scored.',
        },
      ],
    },
  ],
};
