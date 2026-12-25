import type { ArticleContent } from '../../contentTypes';

export const automationsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Automations let you set up rules that run when something happens in VerifyWise. Instead of sending routine updates by hand, you choose a trigger and an action. VerifyWise handles the rest.',
    },
    {
      type: 'heading',
      id: 'how-they-work',
      level: 2,
      text: 'How automations work',
    },
    {
      type: 'paragraph',
      text: 'Each automation has 2 parts:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Trigger', text: 'What event starts the automation: a vendor, model, project, task, risk, training, policy or incident is added, updated or deleted; a vendor review date is approaching; a scheduled report is due; or an AI Detection scan finishes, finds new high-risk findings, or fails.' },
        { bold: 'Action', text: 'What happens when the trigger fires: **Send Email Notification** emails the recipients you choose, and **Send Teams message** posts to a Microsoft Teams channel. For update triggers, the message can include a summary of the fields that changed. An automation can have one action of each kind.' },
      ],
    },
    {
      type: 'heading',
      id: 'creating',
      level: 2,
      text: 'Creating an automation',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In the sidebar, open **Workflows** > **Automations**.' },
        { text: 'Click **Create new automation**.' },
        { text: 'Enter a name under **Automation name**. If you leave the default name, VerifyWise renames it after the trigger you pick.' },
        { text: 'Click **Add trigger** and pick the event.' },
        { text: 'Configure the trigger if it has settings, for example how many days before a vendor review date to notify, or the schedule and scope of a scheduled report. An organization-level report covers every use case, so only an Admin can save one. It is sent only if an Admin also created the automation; otherwise create a new one.' },
        { text: 'Click **Add action**, pick **Send Email Notification** and fill in the recipients, subject and body, or pick **Send Teams message** and fill in the Teams webhook URL, title and message.' },
        { text: 'Click **Save this automation**. The automation is active as soon as it is saved. Use its switch in the list to turn it off.' },
      ],
    },
    {
      type: 'heading',
      id: 'teams',
      level: 2,
      text: 'Posting to Microsoft Teams',
    },
    {
      type: 'paragraph',
      text: '**Send Teams message** posts to a channel through a webhook made with the Teams **Workflows** app. No app needs to be registered in your Microsoft tenant.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In Teams, open the channel, choose **Workflows**, and pick the template that posts to a channel when a webhook request is received.' },
        { text: 'Finish the template and copy the URL it gives you.' },
        { text: 'In the automation, paste the URL under **Teams webhook URL**, then write the **Message title** and **Message**. Both can use the same `{{variables}}` as an email.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The URL must be an https address on logic.azure.com, api.powerplatform.com or logic.azure.us; the older Office 365 connector webhooks stopped working in May 2026. Anyone who has the URL can post to the channel, so VerifyWise stores it encrypted and never shows it again: when you open the automation later, the field shows only the address\'s host. Leave the field empty to keep the saved URL, or paste a new one to replace it. Scheduled reports can only be emailed, because a Teams message cannot carry the report files.',
    },
    {
      type: 'heading',
      id: 'managing',
      level: 2,
      text: 'Managing automations',
    },
    {
      type: 'paragraph',
      text: 'The automations list shows each automation\'s name and an on/off switch. Click an automation to edit it, **View history** to see its past runs, or **Delete automation** to remove it. Turning an automation off keeps it without deleting it.',
    },
    {
      type: 'heading',
      id: 'ai-detection-triggers',
      level: 2,
      text: 'AI Detection triggers',
    },
    {
      type: 'paragraph',
      text: 'The AI Detection triggers have no settings. "Finds new high-risk findings" fires when a scan has high-risk findings, exposed secrets included, that the previous scan of the same repository did not have. Their emails can use these variables: `{{scan.repository}}`, `{{scan.url}}`, `{{scan.findings_count}}`, `{{scan.high_risk_count}}`, `{{scan.secret_count}}`, `{{scan.grade}}`, `{{scan.score}}`, `{{scan.previous_grade}}`, `{{scan.new_high_risk_count}}`, `{{scan.new_high_risk_findings}}`, `{{scan.new_secret_count}}`, `{{scan.trigger}}` and, for failed scans, `{{scan.error}}`. A grade or score that could not be calculated shows as "Not calculated".',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Start simple',
      text: 'Begin with a single automation for your most common manual task. Once you see it working, create more. An automation runs on every event of its trigger type, so pick recipients who need every update.',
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
        { action: 'View automations', roles: 'Any signed-in user' },
        { action: 'Create, edit or delete automations', roles: 'Admins and Editors, and custom roles with the automations permission' },
        { action: 'Turn automations on or off', roles: 'Admins and Editors, and custom roles with the automations permission' },
      ],
    },
  ],
};
