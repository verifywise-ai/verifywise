import type { ArticleContent } from '../../contentTypes';

export const evidenceCollectionContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Evidence collection is the practice of gathering and organizing documentation that proves your AI governance activities are actually happening. Good governance isn\'t just about having policies, it\'s about demonstrating that those policies are being followed through tangible artifacts like test results, approval records, audit logs and compliance assessments.',
    },
    {
      type: 'paragraph',
      text: 'When auditors, regulators or internal stakeholders ask how you govern AI, evidence is what transforms your answer from "we have a process" to "here\'s the documented proof." Without organized evidence, even well-governed AI programs struggle to show their practices. That creates unnecessary compliance risk and audit friction.',
    },
    {
      type: 'heading',
      id: 'why-collect-evidence',
      level: 2,
      text: 'Why collect evidence?',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Audit readiness', text: 'Respond quickly to audit requests with organized documentation' },
        { bold: 'Regulatory compliance', text: 'Keep the documents that frameworks such as the EU AI Act and ISO 42001 ask for in one place' },
        { bold: 'Accountability', text: 'Create clear records of who approved what, when and why' },
        { bold: 'Institutional memory', text: 'Preserve knowledge about how decisions were made as teams change' },
        { bold: 'Continuous improvement', text: 'Evidence of past practices helps you see what\'s working and what needs fixing' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Start collecting evidence early in your AI projects. You\'ll thank yourself later when an audit comes up and you don\'t have to scramble for documentation across ISO 42001, EU AI Act or NIST AI RMF.',
    },
    {
      type: 'heading',
      id: 'evidence-hub',
      level: 2,
      text: 'The evidence hub',
    },
    {
      type: 'paragraph',
      text: 'The evidence hub is a tab on the models page. Open **Inventory** > **Models** in the sidebar and select the **Evidence hub** tab. Your files themselves live in **Record** > **Evidence & reports** > **Evidence**, the Evidence & documents page. Together they provide:',
    },
    {
      type: 'checklist',
      items: [
        'Searchable storage for all evidence files',
        'Categorization by evidence type',
        'Linking between evidence and AI models and risks',
        'Expiry dates on files in Evidence & documents',
        'Upload history and metadata',
      ],
    },
    {
      type: 'image',
      src: '/images/user-guide/evidence-hub.png',
      alt: 'Evidence and documents page showing a table of uploaded files with columns for file name, use case, upload date, uploader, source, and actions',
      caption: 'The Evidence & documents page lists your uploaded files.',
    },
    {
      type: 'heading',
      id: 'adding-evidence',
      level: 2,
      text: 'Adding evidence',
    },
    {
      type: 'paragraph',
      text: 'To add new evidence to the hub, click **Upload evidence** and provide:',
    },
    {
      type: 'ordered-list',
      items: [
        { bold: 'Evidence name', text: 'A descriptive name for easy identification.' },
        { bold: 'Evidence type', text: 'The kind of document (see types below).' },
        { bold: 'Description', text: 'Optional details about the evidence content.' },
        { bold: 'Tags', text: 'Optional keywords; type one and press Enter.' },
        { bold: 'Files', text: 'Upload one or more supporting documents.' },
        { bold: 'Mapped models and Mapped risks', text: 'The models and risks the evidence supports.' },
        { bold: 'Assign reviewer / owner', text: 'The person responsible for it.' },
      ],
    },
    {
      type: 'image',
      src: '/images/user-guide/upload-files.png',
      alt: 'Upload files modal with drag and drop area supporting documents, images, and videos up to 30MB',
      caption: 'Upload evidence files by dragging and dropping or clicking to browse.',
    },
    {
      type: 'heading',
      id: 'evidence-types',
      level: 2,
      text: 'Evidence types',
    },
    {
      type: 'paragraph',
      text: 'Pick the type that matches the document: Model Card, Risk Assessment Report, Bias and Fairness Report, Security Assessment Report, Data Protection Impact Assessment, Robustness and Stress Test Report, Evaluation Metrics Summary, Human Oversight Plan, Post-Market Monitoring Plan, Version Change Log, Third-Party Audit Report, Conformity Assessment Report, Technical File / CE Documentation, Vendor Model Documentation or Internal Approval Record.',
    },
    {
      type: 'heading',
      id: 'linking-models',
      level: 2,
      text: 'Linking evidence to models',
    },
    {
      type: 'paragraph',
      text: 'You can link evidence to one or more AI models in your inventory. This creates a traceable connection between your documentation and the systems it covers. When auditors review a specific model, they can pull up all the associated evidence right away.',
    },
    {
      type: 'paragraph',
      text: 'To link evidence to models, use the **Mapped models** field when creating or editing evidence. You can also add evidence links directly from the model inventory view.',
    },
    {
      type: 'heading',
      id: 'file-management',
      level: 2,
      text: 'File management',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise supports various file formats for evidence. Each uploaded file tracks:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Original filename and file type' },
        { text: 'File size' },
        { text: 'Who uploaded the file' },
        { text: 'Upload date and time' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Evidence & documents shows only the files you can open. Files that don\'t belong to a use case are visible to everyone in your organization. A use case\'s files are visible to the person who uploaded them, the use case\'s owner, its members and groups, and Admins. Folder counts follow the same rule, so two people can see different numbers for one folder. You can\'t delete a folder that holds files you can\'t open; ask an Admin to do it.',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Best practice',
      text: 'Use consistent naming for your evidence files. Include the date, document type and relevant model or project name so they\'re easy to find later.',
    },
    {
      type: 'heading',
      id: 'expiry-tracking',
      level: 2,
      text: 'Expiry tracking',
    },
    {
      type: 'paragraph',
      text: 'Some evidence has a limited validity period. Examples include:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Annual security assessments' },
        { text: 'Vendor certifications' },
        { text: 'Periodic risk reviews' },
        { text: 'Training completion records' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Set an expiry date on a time-sensitive file in **Evidence & documents** (edit its metadata). The person who uploaded it is notified during the seven days before it expires.',
    },
    {
      type: 'heading',
      id: 'analyzing-files',
      level: 2,
      text: 'Analyzing files with AI',
    },
    {
      type: 'paragraph',
      text: 'On the Evidence & documents page, click **Analyze with AI** on a file to get a summary, a quality grade and suggested links to EU AI Act and ISO 42001 controls. Click the grade to open the analysis. Your organization needs an LLM key, and your role needs the File manager\'s "Manage files and folders" permission.',
    },
    {
      type: 'paragraph',
      text: 'If your role can edit framework controls, the suggested links are added when the analysis finishes. Otherwise the suggestions are only saved, and someone who can edit controls and analyze files can open the analysis and click **Apply all** to add them.',
    },
    {
      type: 'heading',
      id: 'audit-preparation',
      level: 2,
      text: 'Preparing for audits',
    },
    {
      type: 'paragraph',
      text: 'When preparing for a compliance audit, use the evidence hub and the Evidence & documents page to:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Review all evidence linked to the systems in scope' },
        { text: 'Check expiry dates and renew outdated documents' },
        { text: 'Verify that all required evidence types are present' },
        { text: 'Download the files auditors ask for from the Evidence & documents page' },
      ],
    },
    {
      type: 'heading',
      id: 'assessment-evidence',
      level: 2,
      text: 'Assessment evidence',
    },
    {
      type: 'paragraph',
      text: 'Beyond the evidence hub, you can attach evidence directly to compliance assessments. This links specific assessment questions to the documentation that backs up your compliance.',
    },
    {
      type: 'paragraph',
      text: 'Files attached this way show where they came from in the **Source** column of the Evidence & documents page, for example Requirements tracker group, Controls tracker group, Management system clauses group or Reference controls group.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-governance',
          articleId: 'model-inventory',
          title: 'Managing model inventory',
          description: 'Link evidence to your registered AI models',
        },
        {
          collectionId: 'compliance',
          articleId: 'assessments',
          title: 'Compliance assessments',
          description: 'Attach evidence to assessment responses',
        },
        {
          collectionId: 'compliance',
          articleId: 'iso-42001',
          title: 'ISO 42001 certification',
          description: 'Evidence requirements for AI management systems',
        },
      ],
    },
  ],
};
