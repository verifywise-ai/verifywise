import type { ArticleContent } from '../../contentTypes';

export const shareLinksContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Share links let you give external stakeholders read-only access to specific resources in VerifyWise without requiring them to create an account. Each link is a unique URL with a random token. A link made in the app has no expiry date and works until you turn it off. An expiry date can be set through the API.',
    },
    {
      type: 'heading',
      id: 'creating',
      level: 2,
      text: 'Creating a share link',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Open **Inventory** > **Models**. The Share button there shares the whole model list; links to use cases, risks, vendors and policies can only be created through the API.' },
        { text: 'Click the **Share** button. It is turned off if you cannot edit models.' },
        { text: 'Turn on the switch in the **Share view** panel. The link is created at once and shown under **Shareable link**.' },
        { text: 'Optionally turn on **Share all fields** to show every shareable field instead of the essential ones.' },
        { text: 'Optionally turn off **Allow data to be exported** (it is on by default).' },
        { text: 'Click **Copy link** to copy the URL to your clipboard.' },
      ],
    },
    {
      type: 'heading',
      id: 'what-recipients-see',
      level: 2,
      text: 'What recipients see',
    },
    {
      type: 'paragraph',
      text: 'When someone opens a share link, they see a read-only view of the resource with the essential fields, or every shareable field when **Share all fields** is on. They don\'t need a VerifyWise account. The shared view says it has been shared with them and shows a "Powered by VerifyWise" footer. A link to a list shows up to the 100 most recently created records.',
    },
    {
      type: 'paragraph',
      text: 'Even with **Share all fields** on, a share link never shows internal fields: organization and user IDs, external keys, model risk management (MRM) fields, security assessment files or the contact details of an external owner. A model\'s approver is shown by name.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Link security',
      text: 'Anyone with the link can view the shared data until the link is turned off or expires. Only share links through secure channels, and turn a link off once it is no longer needed.',
    },
    {
      type: 'heading',
      id: 'policy-links',
      level: 2,
      text: 'Policy share links',
    },
    {
      type: 'paragraph',
      text: 'Policy share links can only be created through the API. A link to the policy list shows your organization\'s 100 most recently created policies, whatever their status, drafts and archived policies included. With **Share all fields** on, the link also shows the full text of every policy it covers. If data export is on (the default when a link is created without settings), anyone with the link can download what it shows.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Check the warnings',
      text: 'When you create, update or list a policy share link through the API, the response includes a `warnings` list that says what the link exposes. Read it before you send the link to anyone.',
    },
    {
      type: 'heading',
      id: 'managing',
      level: 2,
      text: 'Managing share links',
    },
    {
      type: 'paragraph',
      text: 'In the app, turn the switch off to stop the link working, or click **Refresh link** to replace it with a new one. The **Share view** panel also lists the existing links of the model list, where you can turn off or revoke your own links, and an Admin any link. Through the API you can list a resource\'s share links, see when they expire and revoke them. Expired links automatically stop working.',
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
        { key: 'action', label: 'Action', width: '50%' },
        { key: 'roles', label: 'Required role', width: '50%' },
      ],
      rows: [
        { action: 'Create or change share links', roles: 'Anyone who can edit what is shared (for example, edit models for the model list). A use case or risk link also needs access to that use case or risk; a link to the whole use case or risk list needs a role that sees every use case.' },
        { action: 'View active share links', roles: 'Any signed-in member' },
        { action: 'Turn off or revoke share links', roles: 'The creator, even after losing edit access, or an Admin for any link in the organization' },
        { action: 'Access shared view (external)', roles: 'Anyone with the link' },
      ],
    },
  ],
};
