import type { ArticleContent } from '../../contentTypes';

export const aiTrustCenterContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The AI trust center is your public-facing transparency portal for AI governance. It lets you share information about your AI practices, policies and commitments with customers, partners, regulators and other stakeholders.',
    },
    {
      type: 'paragraph',
      text: 'With growing AI regulation and public scrutiny, showing responsible AI practices builds trust and sets your organization apart. The trust center makes it easy to tell your AI governance story.',
    },
    {
      type: 'heading',
      id: 'why-trust-center',
      level: 2,
      text: 'Why use an AI Trust Center?',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Build customer trust', text: 'Show your commitment to responsible AI through transparency' },
        { bold: 'Regulatory transparency', text: 'Publish the information that regulators and customers ask about, in one place' },
        { bold: 'Stand out', text: 'Set yourself apart from competitors by showing governance maturity' },
        { bold: 'Fewer repetitive questions', text: 'Publish information publicly so stakeholders can self-serve' },
      ],
    },
    {
      type: 'heading',
      id: 'accessing-trust-center',
      level: 2,
      text: 'Accessing the AI Trust Center',
    },
    {
      type: 'paragraph',
      text: 'Go to **Record > Evidence & reports > AI trust center** in the sidebar to configure your public transparency portal. You can customize what information to display and share the public page\'s link with external stakeholders. Select **Preview mode** to open it.',
    },
    {
      type: 'paragraph',
      text: 'Anyone in your organization can view these settings. Only Admins, and custom roles with the organization permission, can change them, including the logo, resources and subprocessors.',
    },
    {
      type: 'heading',
      id: 'content-sections',
      level: 2,
      text: 'Content sections',
    },
    {
      type: 'paragraph',
      text: 'The AI trust center has four tabs: **Overview**, **Resources**, **Subprocessors** and **Settings**. The Overview tab holds these content sections, each with its own visibility toggle:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Introduction', text: 'Share your purpose, AI statement and mission to set the tone for stakeholders' },
        { bold: 'Compliance and certification badges', text: 'Display badges for SOC 2 Type I, SOC 2 Type II, ISO 27001, ISO 42001, CCPA, GDPR, HIPAA and the EU AI Act' },
        { bold: 'Company description and values', text: 'Describe your background, core benefits and compliance documentation' },
        { bold: 'Privacy policy, terms of service, and contact information', text: 'Link to your privacy policy and terms of service and give a company email' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Use **Resources** to publish documents such as policies or reports, and **Subprocessors** to list the third parties that process data for you. Each has its own visibility toggle.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'You control exactly what shows up in your trust center. Sensitive or internal-only data is never exposed unless you explicitly configure it.',
    },
    {
      type: 'heading',
      id: 'customization',
      level: 2,
      text: 'Customization options',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Branding', text: 'Upload your logo and customize the header color to match your brand' },
        { bold: 'Title', text: 'Set a custom title for your AI trust center page' },
        { bold: 'Section toggles', text: 'Enable or disable individual sections to control what visitors see' },
        { bold: 'Visibility', text: 'Set the trust center to Published or Unpublished on the Settings tab. When it is published, anyone with its public link can view it. A new trust center stays unpublished when you upload a logo. When it is unpublished, the link shows visitors nothing, but you and the rest of your organization can still open it while signed in. Select **Preview mode** to open the public page and copy its address' },
      ],
    },
    {
      type: 'heading',
      id: 'best-practices',
      level: 2,
      text: 'Best practices',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Keep it current', text: 'Update your trust center regularly to reflect current practices' },
        { bold: 'Be authentic', text: 'Share genuine commitments and progress, not just marketing copy' },
        { bold: 'Link from your website', text: 'Make the trust center easy to find from your main site' },
        { bold: 'Respond to feedback', text: 'Monitor for stakeholder questions and update content accordingly' },
      ],
    },
  ],
};
