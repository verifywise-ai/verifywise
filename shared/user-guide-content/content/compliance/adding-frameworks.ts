import type { ArticleContent } from '../../contentTypes';

export const addingFrameworksContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise comes with 30 compliance frameworks: EU AI Act, ISO 42001, ISO 27001 and NIST AI RMF, plus 26 more bundled frameworks covering privacy, security, sector rules and AI ethics. Every framework is available to every organization. There is nothing to enable or install; you add the ones you need.',
    },
    {
      type: 'paragraph',
      text: 'Each framework is one of two types, and the type decides where you add it:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Organization-level', text: 'Applies to the organization as a whole. You add it on the **Frameworks** page.' },
        { bold: 'Use case-level', text: 'Applies to one AI system. You add it to a use case from its **Frameworks/regulations** tab.' },
      ],
    },
    {
      type: 'heading',
      id: 'organization-frameworks',
      level: 2,
      text: 'Organization-level frameworks',
    },
    {
      type: 'table',
      columns: [
        { key: 'name', label: 'Framework', width: '100%' },
      ],
      rows: [
        { name: 'ISO 42001' },
        { name: 'ISO 27001' },
        { name: 'NIST AI RMF' },
        { name: 'SOC 2 Type II Framework' },
        { name: 'GDPR Compliance Framework' },
        { name: 'CCPA Compliance Framework' },
        { name: 'DORA Compliance Framework' },
        { name: 'CIS Controls v8' },
        { name: 'Data Governance Framework' },
        { name: 'NIST Cybersecurity Framework' },
        { name: 'EN 18286' },
        { name: 'UAE Personal Data Protection Law' },
        { name: 'Saudi Arabia Personal Data Protection Law' },
        { name: 'Saudi National AI Index (NAII)' },
        { name: 'Qatar Personal Data Privacy Law' },
        { name: 'Bahrain Personal Data Protection Law' },
        { name: 'Quebec Law 25 Compliance Framework' },
        { name: 'Alberta Protection of Privacy Act (POPA)' },
        { name: 'OSFI E-23 Model Risk Management' },
      ],
    },
    {
      type: 'heading',
      id: 'use-case-frameworks',
      level: 2,
      text: 'Use case-level frameworks',
    },
    {
      type: 'table',
      columns: [
        { key: 'name', label: 'Framework', width: '100%' },
      ],
      rows: [
        { name: 'EU AI Act' },
        { name: 'PCI-DSS Lite Framework' },
        { name: 'HIPAA Security Rule Framework' },
        { name: 'ALTAI - Assessment List for Trustworthy AI' },
        { name: 'FTC AI Guidelines' },
        { name: 'NYC Local Law 144 - Automated Employment Decision Tools' },
        { name: 'AI Ethics & Governance Framework' },
        { name: 'OECD AI Principles' },
        { name: 'Texas Responsible AI Governance Act Framework' },
        { name: 'Colorado Artificial Intelligence Act Framework' },
        { name: 'EN 18286 AI systems' },
      ],
    },
    {
      type: 'heading',
      id: 'saudi-naii',
      level: 2,
      text: 'Saudi National AI Index (NAII)',
    },
    {
      type: 'paragraph',
      text: 'The Saudi National AI Index is published by the Saudi Data and AI Authority (SDAIA, document SDAIA-P123, May 2025). It measures how ready a government entity is to adopt AI. In VerifyWise it is an organization-level framework with 7 sub-pillars and 23 domains, matching the index one to one:',
    },
    {
      type: 'table',
      columns: [
        { key: 'subPillar', label: 'Sub-pillar', width: '35%' },
        { key: 'domains', label: 'Domains', width: '65%' },
      ],
      rows: [
        { subPillar: 'Directions: Strategy', domains: 'Planning and performance, Initiatives, Budget' },
        { subPillar: 'Directions: Governance', domains: 'Frameworks and policies, Regulatory enablement, Reliability and safety, Regulatory compliance' },
        { subPillar: 'Enablers: Data', domains: 'Availability and accessibility, Quality and integration, Reliability' },
        { subPillar: 'Enablers: Infrastructure', domains: 'Technical standards, Availability and monitoring, Operational resilience' },
        { subPillar: 'Enablers: Human capabilities', domains: 'Headcount and diversity, Professional development, Academic collaboration, Job stability' },
        { subPillar: 'Outputs: Applications', domains: 'Development and deployment, Privacy and security, Operation and management' },
        { subPillar: 'Outputs: Impact', domains: 'Operational efficiency, Employee productivity, Service quality and improvement' },
      ],
    },
    {
      type: 'paragraph',
      text: "SDAIA scores each entity on 6 adoption levels. Record your own assessment of each domain in its drawer under Adoption level, next to the status. The level shows on the domain's row and in the framework requirements table of reports. Each sub-pillar heading, on the page and in reports, shows how many of its domains are assessed and the lowest and highest level among them, for example \"2 of 3 domains assessed · levels 2 to 4\". It is your self-assessment, not SDAIA's result, and VerifyWise does not combine the domain levels into an overall NAII level, because SDAIA does not publish the weight of each domain. The index document and its question appendix name the same levels differently; VerifyWise uses the index document's names.",
    },
    {
      type: 'table',
      columns: [
        { key: 'level', label: 'Level', width: '35%' },
        { key: 'appendix', label: 'Name in the appendix', width: '35%' },
        { key: 'score', label: 'Score', width: '30%' },
      ],
      rows: [
        { level: '0: Absence of capabilities', appendix: 'Absence of capabilities', score: '0% to 4.9%' },
        { level: '1: Establishing', appendix: 'Foundation', score: '5% to 24.9%' },
        { level: '2: Activated', appendix: 'Activation', score: '25% to 49.9%' },
        { level: '3: Managed', appendix: 'Enablement', score: '50% to 79.9%' },
        { level: '4: Excellence', appendix: 'Distinction', score: '80% to 94.9%' },
        { level: '5: Pioneer', appendix: 'Pioneering', score: '95% to 100%' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      title: "SDAIA's questions and evidence",
      text: "Each domain's drawer shows SDAIA's assessment question with its ID (for example AI.AQ.ST.1), what levels 3, 4 and 5 require, and the evidence SDAIA accepts for those levels with its evidence codes (for example ST.1.3.1). Development and deployment has four questions and one adoption level, so pick the level that fits the domain as a whole; its evidence codes AP.1 to AP.4 follow questions AP.1.1 to AP.1.4, and Privacy and security and Operation and management use AP.5 and AP.6. Attach the evidence to each domain so it is ready for the assessment.",
    },
    {
      type: 'heading',
      id: 'alberta-popa',
      level: 2,
      text: 'Alberta Protection of Privacy Act (POPA)',
    },
    {
      type: 'paragraph',
      text: "Alberta's Protection of Privacy Act (SA 2024, c P-28.5) and its Ministerial Regulation (AR 143/2025) came into force on 11 June 2025. They set how Alberta public bodies collect, use, disclose and protect personal information. In VerifyWise POPA is an organization-level framework with 7 groups and 29 requirements. Each requirement's title starts with the section of the Act (\"s. 5(2)\") or of the regulation (\"Reg. s. 6(1)(d)\") it covers:",
    },
    {
      type: 'table',
      columns: [
        { key: 'group', label: 'Group', width: '40%' },
        { key: 'covers', label: 'Covers', width: '60%' },
      ],
      rows: [
        { group: 'Part 1, Division 1: Collection, accuracy and protection', covers: 'Authority to collect, direct collection, notice, accuracy for decisions, correction, security, breach notification' },
        { group: 'Part 1, Division 2: Use and disclosure', covers: 'No sale, use, disclosure, research disclosure' },
        { group: 'Part 3, Division 1: Data matching and data derived from personal information', covers: 'Data matching, retention, disclosure and protection of derived data, human oversight' },
        { group: 'Part 3, Division 2: Non-personal data', covers: 'Creation and quality assurance, records, re-identification assessment, protection' },
        { group: 'Part 4: Privacy management program', covers: 'Program and privacy officer, policies, classification, training, review, extra content for high-volume or highly sensitive data' },
        { group: 'Part 4: Privacy impact assessments', covers: 'Preparing an assessment, submitting it to the Commissioner' },
        { group: 'Parts 5 to 7: Oversight, complaints and offences', covers: 'Commissioner reviews and orders, complaints, offences and foreign demands' },
      ],
    },
    {
      type: 'paragraph',
      text: "Several requirements cover AI directly: telling individuals when their information will go into an automated system that generates content or makes decisions, recommendations or predictions (s. 5(2)), keeping information used in automated decisions accurate and for at least a year (s. 6), human oversight and validation of systems that create derived or non-personal data (Reg. s. 3(2)), checking non-personal data for bias (Reg. s. 5(1)), and policies on automated systems and AI in the privacy management program (Reg. s. 6(1)(b) and 6(2)).",
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Questions and evidence',
      text: "Neither the Government of Alberta nor the Information and Privacy Commissioner publishes an assessment questionnaire for POPA. The questions and evidence examples in each requirement's drawer are VerifyWise guidance, not official text.",
    },
    {
      type: 'heading',
      id: 'add-to-organization',
      level: 2,
      text: 'Adding a framework to your organization',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Frameworks** in the sidebar.' },
        { text: 'Click **Manage frameworks** and choose **Add/remove frameworks**.' },
        { text: 'In the **AI Frameworks** dialog, click **Add** on each framework you want. Added frameworks show an **Added** badge.' },
        { text: 'Click **Done**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The dialog only lists organization-level frameworks. Type in the search box at the top to filter them by name or description. Your frameworks then appear on the **Requirements and Controls** tab; use the switcher at the top of the tab to move between them. The page also has **Dashboard**, **Framework risks**, **Linked models** and **Settings** tabs.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'First time on the Frameworks page',
      text: 'If your organization has no organization-level project yet, the page says "No Organizational Project Found". Click **New Project** to open the **Create new framework** form, choose frameworks under **Applicable regulations (optional)** if you like, and click **Create framework**. After that, **Manage frameworks** is available.',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Use Manage frameworks, not the Settings tab',
      text: 'The **Settings** tab on the Frameworks page only offers ISO 27001, ISO 42001 and NIST AI RMF. To add any of the other organization-level frameworks, use **Manage frameworks** > **Add/remove frameworks**.',
    },
    {
      type: 'heading',
      id: 'add-to-use-case',
      level: 2,
      text: 'Adding a framework to a use case',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In the sidebar, open **Inventory** > **Use cases** and open the use case.' },
        { text: 'Open the **Frameworks/regulations** tab.' },
        { text: 'Click **Manage frameworks/regulations**. If the use case has no frameworks yet ("No frameworks installed"), click **Add Framework** instead.' },
        { text: 'In the **AI Frameworks** dialog, click **Add** on each framework you want, then click **Done**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The dialog only lists use case-level frameworks. Type in the search box at the top to filter them by name or description. You can also pick frameworks when you create a use case, in the **Applicable regulations (optional)** field.',
    },
    {
      type: 'heading',
      id: 'suggested-evidence',
      level: 2,
      text: 'Suggested evidence',
    },
    {
      type: 'paragraph',
      text: "VerifyWise can look for evidence you already have for a use case's EU AI Act or other use case-level framework. It compares the use case's files that already have an AI analysis you can see with the framework's requirements. This uses your organization's LLM key, up to 300 model calls per check, and it runs in the background, so you can keep working.",
    },
    {
      type: 'paragraph',
      text: "A check runs when someone clicks **Analyze and match** above the framework. It also runs when a framework is added, but only if an Admin turned on **Suggest evidence when a framework is added** in **Settings** > **Organization**, under the defaults for new use cases. That setting is off by default. While it's on and your organization has an LLM key, the Add framework dialog says so under the framework list.",
    },
    {
      type: 'paragraph',
      text: 'A match shows at the top of the requirement\'s **Evidence** tab, for example "Suggested evidence: risk-policy.pdf (AI match, 82%)". In EU AI Act, open a control and look at the Evidence tab of each subcontrol.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Accept', text: 'Links the file to the requirement as evidence, the same as attaching it yourself. The requirement\'s status doesn\'t change.' },
        { bold: 'Dismiss', text: 'Removes the suggestion. The same file isn\'t suggested again for that requirement.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'A suggestion links nothing until you accept it. To undo an accepted one, remove the file like any other evidence: in the requirement\'s Evidence tab, click the trash icon next to the file (**Delete**, or **Delete file** outside EU AI Act), then **Save**. The file stays in the file manager.',
    },
    {
      type: 'paragraph',
      text: 'A line above the framework tells you what happened: "Checking this use case\'s analyzed files..." while the check runs, "Could not check the files. Try again." if the check failed, "Add an LLM key in Settings to get evidence suggestions." if your organization has no LLM key (click it to open the LLM key settings), or how many files weren\'t checked because they have no analysis yet. Files with no readable text aren\'t counted, and neither are files whose analysis failed in the last day.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Files are only analyzed when you ask',
      text: "Adding a framework never analyzes a file. To include files that have no analysis yet, click **Analyze and match** in that line. VerifyWise analyzes up to 25 of them at a time, visible to everyone in your organization, then checks again. A file it couldn't analyze is tried again a day later. Each check covers up to 50 files, newest analyses first; a file that hasn't changed since its last check is skipped. When analyzed files are still waiting to be checked, the line says how many; click the button to check them. The button is also there to try again after a failed check. After adding an LLM key, and for frameworks added before suggestions existed, it shows when there are files to check; when there are none, the line doesn't show. With no LLM key, only the link to the settings shows. Analyzing never links a file to a requirement; only Accept does. Matches that come from your private analysis are shown only to you.",
    },
    {
      type: 'heading',
      id: 'rules',
      level: 2,
      text: 'Rules to know',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'No duplicates', text: 'A framework can only be added once to the same organization or use case.' },
        { bold: 'Type must match', text: 'Organization-level frameworks go on the Frameworks page, use case-level frameworks go on use cases. You can\'t mix them.' },
        { bold: 'EU AI Act (organization)', text: 'Added for you, not from the dialog. It is the part of EU AI Act that applies to the organization as a whole, shown with the same requirements and assessments screens and numbers as EU AI Act. The first time a use case gets EU AI Act, VerifyWise adds EU AI Act (organization) to the Frameworks page, and creates the organization-level project if there is none. While a use case has EU AI Act, it can\'t be removed and the organization-level project can\'t be deleted.' },
        { bold: 'Pending approval', text: 'While a use case has a pending approval request, you can\'t add or remove its frameworks, or accept or dismiss suggested evidence (the suggestions stay listed). VerifyWise shows "This use case has a pending approval request…" until the approval process is complete.' },
        { bold: 'Starting point', text: 'Adding a framework creates all of its requirements with the status "Not started".' },
      ],
    },
    {
      type: 'heading',
      id: 'removing',
      level: 2,
      text: 'Removing a framework',
    },
    {
      type: 'paragraph',
      text: 'Open the same **AI Frameworks** dialog and click **Remove** on the framework. Confirm in the **Confirm framework removal** dialog by clicking **Remove**.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Removing deletes your work on that framework',
      text: 'Removing a framework deletes all of its implementation data for that organization or use case: statuses, assignments, due dates, and links to evidence and risks. For EU AI Act, ISO 42001, ISO 27001 and NIST AI RMF, the evidence files uploaded to that framework are deleted too. Adding it again starts from "Not started".',
    },
    {
      type: 'heading',
      id: 'working-requirements',
      level: 2,
      text: 'Working on a requirement',
    },
    {
      type: 'paragraph',
      text: 'In any of the 26 bundled frameworks, click a requirement to open its drawer. The drawer has four tabs:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Details', text: 'Read what the requirement asks for, and set the **Status**, **Owner**, **Reviewer**, **Approver** and **Due date**.' },
        { bold: 'Evidence', text: 'Add proof with **Upload new files**, or reuse files already in VerifyWise with **Attach existing files**.' },
        { bold: 'Cross mappings', text: 'Link the risks this requirement addresses with **Add/remove risks**. For OSFI E-23, this tab also lists **Related requirements**: the NIST AI RMF and ISO 42001 items that cover the same ground, each marked Direct (they ask for much the same thing) or Partial (they overlap), with the reason. They come with VerifyWise, the same for every organization, and are mapped for each principle, so every requirement in a principle shows the same list. ISO 42001 items use the numbering of the ISO 42001 page in VerifyWise.' },
        { bold: 'Notes', text: 'Leave notes for your team.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click **Save** to keep your changes. The available statuses are Not started, Draft, In progress, Awaiting review, Awaiting approval, Implemented, Audited and Needs rework.',
    },
    {
      type: 'heading',
      id: 'reports',
      level: 2,
      text: 'Reports',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Generated reports include the 26 bundled frameworks through the Framework requirements section, alongside EU AI Act, ISO 42001, ISO 27001 and NIST AI RMF. See Generating reports for how to select it.',
    },
    {
      type: 'heading',
      id: 'roles',
      level: 2,
      text: 'Who can do what',
    },
    {
      type: 'table',
      columns: [
        { key: 'action', label: 'Action', width: '60%' },
        { key: 'roles', label: 'Required role', width: '40%' },
      ],
      rows: [
        { action: 'View frameworks and requirements', roles: 'Admin, Reviewer, Editor, Auditor' },
        { action: 'Add or remove frameworks', roles: 'Admin, Editor' },
        { action: 'Update requirements', roles: 'Admin, Editor (Auditors can add auditor feedback)' },
        { action: 'Accept or dismiss suggested evidence', roles: 'Admin, Editor' },
        { action: 'Analyze and match', roles: 'Admin, Editor' },
      ],
    },
    {
      type: 'heading',
      id: 'custom-frameworks',
      level: 2,
      text: 'Frameworks that aren\'t listed',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'If you need a framework that isn\'t listed, you can import your own from an Excel file once an Admin enables the Framework import extension. See Importing your own framework.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'compliance',
          articleId: 'framework-import',
          title: 'Importing your own framework',
          description: 'Import a framework from Excel, add it to use cases and assess it',
        },
        {
          collectionId: 'compliance',
          articleId: 'assessments',
          title: 'Compliance overview',
          description: 'Compare frameworks and choose the right ones',
        },
        {
          collectionId: 'ai-governance',
          articleId: 'use-cases',
          title: 'Use cases',
          description: 'Create and manage the AI systems you govern',
        },
        {
          collectionId: 'ai-governance',
          articleId: 'approval-workflows',
          title: 'Approval workflows',
          description: 'How approvals affect changes to a use case',
        },
        {
          collectionId: 'reporting',
          articleId: 'generating-reports',
          title: 'Generating reports',
          description: 'Create reports for audits and stakeholders',
        },
      ],
    },
  ],
};
