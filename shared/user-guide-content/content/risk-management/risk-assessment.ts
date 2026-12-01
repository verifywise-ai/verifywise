import type { ArticleContent } from '@user-guide-content/contentTypes';

export const riskAssessmentContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Risk assessment is about figuring out what could go wrong with your AI systems, how likely it is to happen and how bad the consequences would be. It helps you decide which risks need immediate attention and which ones you can monitor over time.',
    },
    {
      type: 'paragraph',
      text: 'AI systems bring risks that traditional software doesn\'t, like biased decision-making or unexpected model behaviors. Identifying these risks early lets you put controls in place before problems happen rather than reacting after the fact.',
    },
    {
      type: 'heading',
      id: 'why-assess-risks',
      level: 2,
      text: 'Why assess AI risks?',
    },
    {
      type: 'paragraph',
      text: 'AI systems present challenges that make formal risk assessment worth the effort:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Regulatory compliance', text: 'Regulations like the EU AI Act require documented risk assessments for AI systems' },
        { bold: 'Stakeholder protection', text: 'Spotting risks helps protect users, customers and affected communities' },
        { bold: 'Business continuity', text: 'Knowing your risks prevents costly failures and reputation damage' },
        { bold: 'Informed decision-making', text: 'Risk data helps you prioritize resources and mitigation efforts' },
        { bold: 'Accountability', text: 'Documented assessments show auditors and regulators you\'ve done your homework' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'You can link risks in VerifyWise to both use cases and compliance frameworks, so you can track them across different contexts and regulatory requirements.',
    },
    {
      type: 'image',
      src: '/images/user-guide/risk-management.png',
      alt: 'Risk Management page showing risk level summary cards and a table of risks with severity, likelihood, mitigation status, and risk level columns',
      caption: 'The risk management page shows all identified risks across your AI use cases.',
    },
    {
      type: 'heading',
      id: 'creating-risks',
      level: 2,
      text: 'Creating a risk',
    },
    {
      type: 'paragraph',
      text: 'To create a new risk, open **AI risks** in the sidebar, select **Add new risk** and fill in these details:',
    },
    {
      type: 'ordered-list',
      items: [
        { bold: 'Risk name', text: 'A clear, descriptive name for the risk' },
        { bold: 'Action owner', text: 'The person responsible for managing this risk' },
        { bold: 'Risk description', text: 'Detailed explanation of the risk and its potential consequences' },
        { bold: 'AI lifecycle phase', text: 'When in the AI lifecycle this risk applies' },
        { bold: 'Risk categories', text: 'One or more classifications of the risk type' },
        { bold: 'Potential impact', text: 'What happens if the risk materializes' },
        { bold: 'Likelihood and severity', text: 'The two ratings that set the risk level (see below)' },
      ],
    },
    {
      type: 'image',
      src: '/images/user-guide/add-new-risk.png',
      alt: 'Add a new risk modal showing fields for applicable use cases, frameworks, risk name, action owner, AI lifecycle phase, risk description, risk categories, potential impact, likelihood, severity, and calculated risk level',
      caption: 'The risk creation form captures everything you need to document and assess a new risk.',
    },
    {
      type: 'heading',
      id: 'lifecycle-phases',
      level: 2,
      text: 'AI lifecycle phases',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise tracks risks across the full AI system lifecycle:',
    },
    {
      type: 'icon-cards',
      items: [
        {
          icon: 'FileText',
          title: 'Problem definition & planning',
          description: 'Initial project scoping, requirements gathering, and feasibility assessment.',
        },
        {
          icon: 'Database',
          title: 'Data collection & processing',
          description: 'Data sourcing, cleaning, labeling, and preparation activities.',
        },
        {
          icon: 'Brain',
          title: 'Model development & training',
          description: 'Algorithm selection, model architecture, and training processes.',
        },
        {
          icon: 'CheckCircle',
          title: 'Model validation & testing',
          description: 'Performance evaluation, bias testing, and quality assurance.',
        },
        {
          icon: 'Rocket',
          title: 'Deployment & integration',
          description: 'Production rollout and system integration activities.',
        },
        {
          icon: 'Activity',
          title: 'Monitoring & maintenance',
          description: 'Ongoing performance monitoring and model updates.',
        },
        {
          icon: 'Archive',
          title: 'Decommissioning & retirement',
          description: 'Retiring the model or system and handling its data and dependencies.',
        },
      ],
    },
    {
      type: 'heading',
      id: 'risk-analysis',
      level: 2,
      text: 'Risk analysis',
    },
    {
      type: 'paragraph',
      text: 'Each risk gets analyzed using likelihood and severity. VerifyWise calculates the inherent risk level automatically from these inputs, on the server, every time you save a risk.',
    },
    {
      type: 'heading',
      id: 'likelihood-assessment',
      level: 3,
      text: 'Likelihood assessment',
    },
    {
      type: 'paragraph',
      text: 'Rate how probable the risk is to occur:',
    },
    {
      type: 'table',
      columns: [
        { key: 'level', label: 'Likelihood', width: '1fr' },
        { key: 'description', label: 'Description', width: '2fr' },
      ],
      rows: [
        { level: 'Rare', description: 'Highly unlikely to occur' },
        { level: 'Unlikely', description: 'Not expected but possible' },
        { level: 'Possible', description: 'May occur at some point' },
        { level: 'Likely', description: 'Expected to occur' },
        { level: 'Almost Certain', description: 'Will almost definitely occur' },
      ],
    },
    {
      type: 'heading',
      id: 'severity-assessment',
      level: 3,
      text: 'Severity assessment',
    },
    {
      type: 'paragraph',
      text: 'Rate the potential impact if the risk materializes:',
    },
    {
      type: 'table',
      columns: [
        { key: 'level', label: 'Severity', width: '1fr' },
        { key: 'description', label: 'Description', width: '2fr' },
      ],
      rows: [
        { level: 'Negligible', description: 'Minimal impact, easily addressed' },
        { level: 'Minor', description: 'Limited impact, manageable consequences' },
        { level: 'Moderate', description: 'Noticeable impact requiring attention' },
        { level: 'Major', description: 'Significant impact on operations or stakeholders' },
        { level: 'Catastrophic', description: 'Severe impact with long-term consequences' },
      ],
    },
    {
      type: 'heading',
      id: 'risk-levels',
      level: 2,
      text: 'Calculated risk levels',
    },
    {
      type: 'paragraph',
      text: 'Each rating counts from 1 to 5 (Rare to Almost certain, Negligible to Catastrophic). VerifyWise adds the likelihood once and the severity three times: score = likelihood + 3 × severity. The score decides the level:',
    },
    {
      type: 'table',
      columns: [
        { key: 'score', label: 'Score', width: '1fr' },
        { key: 'level', label: 'Risk level', width: '1fr' },
        { key: 'action', label: 'Recommended action', width: '2fr' },
      ],
      rows: [
        { score: '4', level: 'No risk', action: 'No action required' },
        { score: '5 to 8', level: 'Low risk', action: 'Standard monitoring and review' },
        { score: '9 to 12', level: 'Medium risk', action: 'Active management required' },
        { score: '13 to 16', level: 'High risk', action: 'Priority attention needed' },
        { score: '17 to 20', level: 'Very high risk', action: 'Immediate action required' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The same formula applies everywhere a level is calculated: the risk form, imports, the AI advisor, intake forms and AI suggestions. After mitigation, the residual level uses the same formula on the mitigated likelihood and severity.',
    },
    {
      type: 'heading',
      id: 'which-level-is-shown',
      level: 3,
      text: 'Which level a risk shows',
    },
    {
      type: 'paragraph',
      text: 'A risk can have two levels. The inherent level is calculated from likelihood and severity. The current level is one you pick by hand in the Mitigation tab. VerifyWise shows the current level when you have set one and the inherent level otherwise. This level drives the chip in the risks table, sorting, the summary cards, filters, exports, reports, the dashboard and the compliance score.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Table chip', text: 'Hover over the chip to see the inherent level' },
        { bold: 'Heat map', text: 'The heat map plots likelihood against severity, so it always shows the inherent level. Its tab reads "Heat map (inherent level)"' },
      ],
    },
    {
      type: 'heading',
      id: 'linking-risks',
      level: 2,
      text: 'Linking risks to use cases and frameworks',
    },
    {
      type: 'paragraph',
      text: 'Risks can be associated with:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Use cases', text: 'Link risks to specific AI use cases in your portfolio' },
        { bold: 'Frameworks', text: 'Associate risks with compliance frameworks like EU AI Act or ISO 42001' },
        { bold: 'Controls', text: 'Link a risk to a control from the control\'s side panel in its framework' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Best practice',
      text: 'Link each risk to its relevant use case and any applicable compliance frameworks. That way, risks show up in both use case reviews and compliance assessments.',
    },
    {
      type: 'heading',
      id: 'who-can-see-a-risk',
      level: 2,
      text: 'Who can see a risk',
    },
    {
      type: 'paragraph',
      text: 'Admins see every risk in the organization. Other users see a risk when any of these applies:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'The risk is not archived and not linked to a use case. A risk linked only to frameworks counts as not linked.' },
        { text: 'The risk is linked to a use case you own, are a team member of or reach through a group.' },
        { text: 'You are the risk\'s action owner or its approver.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'When the last use case link of an active risk is removed, everyone in the organization can see the risk. This also happens when that use case is deleted. An archived risk with no use case link stays private: only Admins, its action owner and its approver can see it. Before you delete a use case, the delete dialog tells you how many of its risks are linked to no other use case and lets you archive them or keep them visible to everyone. Archiving is selected by default, and the risks are archived and the use case deleted together, so if something goes wrong nothing changes. Deleting a use case through the AI advisor or the Jira Assets integration archives these risks too, and the AI advisor deletes a use case only for a user whose role can archive risks. To keep such a risk active and private instead, cancel and link it to another use case first. If an archived risk with no use case link is ever restored, everyone in the organization can see it again.',
    },
    {
      type: 'paragraph',
      text: 'A risk you cannot see is left out of the risk register, search results, change history, linked risks, policy links, the vendor exposure report and the AI advisor\'s answers. Opening it directly behaves as if the risk does not exist.',
    },
    {
      type: 'paragraph',
      text: 'Being assigned a task on a use case, or approving its workflow, lets you open the use case. It does not show you its risks. On such a use case you see only the risks you own or approve.',
    },
    {
      type: 'paragraph',
      text: 'A risk you can see names only the use cases you can access, in the risk register, on the risk itself and in the link pickers. To link a risk to a use case, you need access to that use case. The **Applicable use cases** field lists only the use cases you can access. When you edit a risk that is also linked to a use case you cannot access, that link is hidden from you. Saving the risk keeps it.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Totals count every risk',
      text: 'Dashboard counts, risk history over time and the organization\'s quantitative risk totals include every risk in the organization. So do the AI advisor\'s risk analytics, which give counts only. A few places don\'t apply this rule yet and can show risks you otherwise can\'t see: organization reports, deadlines, the evidence hub, FRIA and approval requests.',
    },
    {
      type: 'heading',
      id: 'archiving-and-bulk-edits',
      level: 2,
      text: 'Archiving, bulk edits and export',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Archiving', text: 'Archiving a risk, one at a time, in bulk or through the AI advisor, removes it from the risk register, from reports and from every policy it was linked to. Its change history keeps a deletion entry. Archived risks no longer count towards use case totals, framework control panels or post-market monitoring cycle snapshots' },
        { bold: 'Bulk owner and category', text: 'Setting the owner or category on several risks records change history on each changed risk. A new owner gets one notification listing the risks assigned to them, and automations run once for the whole bulk action, with a summary of the changes. Risks that already have the value are skipped' },
        { bold: 'Removing a use case or framework', text: 'When you remove a use case or framework from a risk, the risk\'s links to controls in every framework of that use case are removed too' },
        { bold: 'Export', text: 'Export includes the risks that match your current filters and search. If nothing matches, there is nothing to export and the export button is disabled' },
      ],
    },
    {
      type: 'heading',
      id: 'risk-tracking',
      level: 2,
      text: 'Risk tracking',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise gives you a few ways to monitor your risks:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'View all risks across your organization' },
        { text: 'Filter risks by use case' },
        { text: 'Filter risks by compliance framework' },
        { text: 'Track risk status changes over time' },
      ],
    },
    {
      type: 'heading',
      id: 'additional-fields',
      level: 2,
      text: 'Additional risk fields',
    },
    {
      type: 'paragraph',
      text: 'Each risk record can include:',
    },
    {
      type: 'checklist',
      items: [
        'Potential impact for detailed consequence analysis',
        'Review notes for ongoing observations',
        'Assessment date for tracking when the risk was evaluated',
      ],
    },
    {
      type: 'paragraph',
      text: 'To link a risk to a control, open the control in its framework and pick the risk there.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'risk-management',
          articleId: 'quantitative-risk-assessment',
          title: 'Quantitative risk assessment (FAIR)',
          description: 'Quantify AI risks in financial terms with ALE calculations and industry benchmarks',
        },
        {
          collectionId: 'risk-management',
          articleId: 'risk-mitigation',
          title: 'Risk mitigation strategies',
          description: 'Learn how to implement controls for identified risks',
        },
        {
          collectionId: 'risk-management',
          articleId: 'vendor-risks',
          title: 'Vendor risk assessment',
          description: 'Assess risks from third-party AI vendors',
        },
        {
          collectionId: 'compliance',
          articleId: 'eu-ai-act',
          title: 'EU AI Act compliance',
          description: 'Understand regulatory risk requirements',
        },
      ],
    },
  ],
};
