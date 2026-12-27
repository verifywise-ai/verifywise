import type { ArticleContent } from '../../contentTypes';

export const organizationSettingsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Organization settings hold your organization\'s name and logo, the default retention policy for new files, the region and frameworks new use cases start with, and how often use case owners are asked to confirm a use case is still live.',
    },
    {
      type: 'heading',
      id: 'accessing-org-settings',
      level: 2,
      text: 'Accessing organization settings',
    },
    {
      type: 'paragraph',
      text: 'To access organization settings:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In the sidebar, under **Workspace**, open **Settings** and select **Settings**' },
        { text: 'Select the **Organization** section' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The page is split into four cards: **Organization details** (name and logo), **File retention**, **Defaults for new use cases** and **Still-live check**. Each card has its own save button and saves only its own settings. A new logo is saved as soon as you upload it.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Only Admins, or custom roles with the organization permission, can change the organization name, the logo and the defaults on this page. Other users can see them but can\'t make changes.',
    },
    {
      type: 'heading',
      id: 'organization-name',
      level: 2,
      text: 'Organization name',
    },
    {
      type: 'paragraph',
      text: 'The organization name identifies your company or team across VerifyWise. It shows up in reports, documentation and throughout the platform.',
    },
    {
      type: 'paragraph',
      text: 'To update your organization name:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Enter the new name in the Organization name field' },
        { text: 'Click Save to apply the change' },
      ],
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Name requirements', text: 'The organization name must be between 2 and 50 characters' },
        { bold: 'Updates apply right away', text: 'The new name appears across the platform once saved' },
        { bold: 'Reports use current name', text: 'Generated reports show the organization name at the time of generation' },
      ],
    },
    {
      type: 'heading',
      id: 'organization-logo',
      level: 2,
      text: 'Organization logo',
    },
    {
      type: 'paragraph',
      text: 'Upload your organization\'s logo. It is the logo shown on your public AI trust center page.',
    },
    {
      type: 'heading',
      id: 'uploading-logo',
      level: 3,
      text: 'Uploading a logo',
    },
    {
      type: 'paragraph',
      text: 'To upload an organization logo:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Change** below the logo placeholder' },
        { text: 'Select an image file from your computer' },
        { text: 'The logo uploads and displays automatically' },
      ],
    },
    {
      type: 'image',
      src: '/images/user-guide/organization-settings.png',
      alt: 'Organization settings section showing the organization name field and the logo with Delete and Change options',
      caption: 'Configure your organization name and logo from the Organization settings section.',
    },
    {
      type: 'paragraph',
      text: 'Logo requirements:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Recommended size', text: '200 x 200 pixels for best display quality' },
        { bold: 'Maximum file size', text: '5MB' },
        { bold: 'Supported formats', text: 'PNG, JPG, JPEG, GIF and SVG' },
      ],
    },
    {
      type: 'heading',
      id: 'removing-logo',
      level: 3,
      text: 'Removing the logo',
    },
    {
      type: 'paragraph',
      text: 'To remove your organization logo:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click the Delete button below the current logo' },
        { text: 'Confirm the removal when prompted' },
        { text: 'The logo is removed and a placeholder is shown' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Logo tips',
      text: 'Use a square logo with a transparent background for the best look. The logo displays in a circular frame, so centered designs work best.',
    },
    {
      type: 'heading',
      id: 'file-retention',
      level: 2,
      text: 'File retention',
    },
    {
      type: 'paragraph',
      text: 'The **File retention** part of the section sets the **Default retention policy** for new uploads. It applies to every new file that doesn\'t set its own retention or expiry, and uploaders can still change it per file. Select **Save retention settings** to apply it.',
    },
    {
      type: 'heading',
      id: 'use-case-defaults',
      level: 2,
      text: 'Defaults for new use cases',
    },
    {
      type: 'paragraph',
      text: 'Under **Defaults for new use cases**, choose the **Region** and the **Frameworks** that new use cases start with. People can still change them on each use case. Select **Save use case defaults** to apply them.',
    },
    {
      type: 'heading',
      id: 'still-live-check',
      level: 2,
      text: 'Still-live check',
    },
    {
      type: 'paragraph',
      text: 'The **Still-live check** sets how often owners confirm that their live use cases and AI apps are still in use. In **Ask owners to confirm**, pick every 30, 90 or 180 days, then select **Save check interval**. Entries nobody confirms in time are marked stale and their owners get an email.',
    },
    {
      type: 'heading',
      id: 'first-time-setup',
      level: 2,
      text: 'First-time setup',
    },
    {
      type: 'paragraph',
      text: 'When you first log in, you may be asked to set your organization name if it hasn\'t been configured yet. This makes sure your governance docs and reports show the right organization identifier from the start.',
    },
    {
      type: 'heading',
      id: 'connect-mcp-client',
      level: 2,
      text: 'Connecting an MCP client',
    },
    {
      type: 'paragraph',
      text: 'Use the **MCP** section under **Settings** to connect Claude Code, Claude, ChatGPT or another MCP client to VerifyWise. Only Admins see this section. It has two tabs: **Connect**, with the setup steps below, and **Call log**. The server runs in your VerifyWise deployment, so there is nothing to install. The connection is limited to your own organization.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Copy the command shown in the MCP section and run it in a terminal. It adds VerifyWise to Claude Code.' },
        { text: 'In Claude Code, run `/mcp`, choose `verifywise` and authenticate. Your browser opens VerifyWise: check the organization and select **Allow**.' },
        { text: 'Run `/mcp` again. You should see `verifywise` connected, with the tools listed in the MCP section.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The connection acts as you, in the organization you were logged in to when you allowed it. It stays signed in until you select **Disconnect** under **Connected clients** in the MCP section. Losing your Admin role, or leaving the organization, also ends its access.',
    },
    {
      type: 'paragraph',
      text: 'For an MCP client without browser sign-in, use **Connect with a token instead** in the MCP section. It creates an API token and shows a command that contains it. Anyone who has the command can use those tools as you, and creating a new command revokes the token you got from this section last time. If you are also a super admin, set up the connection from **Super Admin**, **Settings**, **MCP** instead.',
    },
    {
      type: 'heading',
      id: 'connect-claude-chatgpt',
      level: 2,
      text: 'Connecting Claude or ChatGPT',
    },
    {
      type: 'paragraph',
      text: 'Claude and ChatGPT can use VerifyWise as a connector. They connect from their own servers, so your deployment needs a public https address. Copy the server URL under **Connect from Claude or ChatGPT** in the MCP section. You sign in through the browser, so there is no token to paste.',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'In Claude (claude.ai or the desktop app), open **Settings**, **Connectors** and choose **Add custom connector**. Name it VerifyWise, paste the URL, add it and select **Connect**. On Team and Enterprise plans an owner may need to add it for the organization first.' },
        { text: 'In ChatGPT, open **Settings**, **Apps & Connectors**, turn on **Developer mode** under **Advanced settings** and choose **Create**. Name it VerifyWise, paste the URL, choose OAuth for authentication and create it.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Your browser then opens VerifyWise, and the page names the assistant asking for access. Check the organization and select **Allow**. The connector then appears under **Connected clients**, where you can disconnect it.',
    },
    {
      type: 'heading',
      id: 'mcp-call-log',
      level: 2,
      text: 'MCP call log',
    },
    {
      type: 'paragraph',
      text: 'The **Call log** tab of the MCP section lists every call MCP clients made in your organization, newest first, including calls that were refused. Each row shows who made the call, the tool, the client, the outcome and how long it took. Select a row to see the arguments, any error, the IP address and the user agent. You can filter the list by outcome or by tool.',
    },
    {
      type: 'paragraph',
      text: 'Values that look like secrets, such as passwords and tokens, are removed from the arguments before they are stored, and tool results are not stored at all. Calls are deleted with your other audit records once they pass the audit retention period set under **Data retention**.',
    },
    {
      type: 'heading',
      id: 'audit-ledger-notifications',
      level: 2,
      text: 'Notifications in the audit ledger',
    },
    {
      type: 'paragraph',
      text: 'The **Audit ledger** section in Settings also lists the notifications VerifyWise sends for your organization. Choose **Notification** in the entry type filter (it shows **All entry types** until you pick one) to see only those. Each entry shows the channel (in-app, email, Slack or Teams), whether it was sent or failed, the recipient and the subject, and the type and ID of the related item when there is one. The audit ledger export can be limited to notifications the same way.',
    },
    {
      type: 'paragraph',
      text: 'The message text is not stored. A Slack entry shows the channel name, and a Teams entry shows only the host of the workflow URL, never the rest of it. A failed send keeps a short error with any web addresses removed. Password reset emails are not recorded, and nothing is recorded while the audit ledger is turned off for your organization.',
    },
    {
      type: 'heading',
      id: 'skill-second-approver',
      level: 2,
      text: 'Second person for skill approval',
    },
    {
      type: 'paragraph',
      text: 'In the **Features** section in Settings, turn on **Require a second person to approve skills** to stop people from approving their own work on agent skills. Whoever created, last edited, last renamed or submitted a skill version then cannot approve it, but an Admin can still send it back. The setting is off by default and applies at once, also to versions already in review. Only Admins can open this section.',
    },
    {
      type: 'paragraph',
      text: 'Have at least two Admins before you turn it on. A single Admin cannot approve the skill versions they worked on. The **AI agents** article describes how skills are reviewed.',
    },
    {
      type: 'heading',
      id: 'search-api-key',
      level: 2,
      text: 'Search API key for vendor research',
    },
    {
      type: 'paragraph',
      text: 'Vendor research searches the web and the news for risks about your vendors. An Anthropic research key uses Claude\'s own web search. Any other research key, such as an OpenAI or OpenRouter key, has no search of its own: without a Brave search key it gets news only from the GDELT Project, which sometimes refuses requests, so a run can end with no news. For reliable news on such a key, add a Brave Search API key.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Get a key at brave.com/search/api. Brave asks for a card when you sign up.' },
        { text: 'Go to **Settings → API keys**. Below the LLM keys, find the **Search API key** section and select **Add key**.' },
        { text: 'Paste the key and save. VerifyWise checks the key with Brave first. If Brave rejects it, check that you copied all of it. If Brave cannot be reached, you can select **Save anyway**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Brave charges about $5 per 1,000 searches after $5 of free credit a month, and a research run makes about 20 to 30 searches. The section shows only the last four characters of the key. Use **Replace key** to change it and **Remove** to delete it; without a key, research gets its news from the GDELT Project again. An Anthropic research key keeps Claude\'s search and uses Brave only when Claude\'s search is not available. Only Admins see this section.',
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Brave does not allow its search text to be kept. VerifyWise stores the links Brave returned and its own reading of the pages it opens, never Brave\'s titles or excerpts. When a finding rests on a search result whose page could not be read, that source shows only its link and the note "Based on a search excerpt; the source page could not be read."',
    },
    {
      type: 'heading',
      id: 'faq',
      level: 2,
      text: 'Frequently asked questions',
    },
    {
      type: 'heading',
      id: 'faq-change-name',
      level: 3,
      text: 'Can I change the organization name after initial setup?',
    },
    {
      type: 'paragraph',
      text: 'Yes. You can update the organization name at any time from the Organization section in Settings. The change takes effect right away across the platform.',
    },
    {
      type: 'heading',
      id: 'faq-logo-reports',
      level: 3,
      text: 'Does the logo appear in generated reports?',
    },
    {
      type: 'paragraph',
      text: 'No. The logo you upload here is shown on your AI trust center page. Generated reports use the organization name.',
    },
    {
      type: 'heading',
      id: 'data-retention',
      level: 2,
      text: 'Data retention',
    },
    {
      type: 'paragraph',
      text: 'The Data retention section in Settings shows how long each kind of record is kept, whether it is deleted automatically, and when the last cleanup ran. Only Admins can open it and change a period.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Audit records', text: 'Includes the audit ledger, event log, change history, AI Advisor actions and file access logs. They are kept indefinitely until you pick a period of 1, 2, 3, 5, 7 or 10 years. A daily cleanup then removes older records.' },
        { bold: 'AI Gateway logs', text: 'Guardrail logs, spend logs and original prompts have their own periods. Delete automatically covers all three and removes old records every day. It is off by default, and VerifyWise asks you to confirm before turning it on or shortening a period while it is on. Original prompts are kept indefinitely until you enter 1 to 3650 days. The manual purge buttons do not delete them. Agent Control logs have their own period.' },
        { bold: 'Evidence files', text: 'The default retention policy for new files is set here; each file can set its own. Evidence files are archived, not deleted, when their retention ends: they are marked as expired and stay available under Expired files in the file manager.' },
        { bold: 'Agent Control logs', text: 'Tool-call logs and decided approvals use the deployment default period until you set your own. Turn off Use the deployment default and enter a whole number of days, from the deployment\'s minimum (7 by default) up to 3650, or 0 to keep them indefinitely. A daily cleanup removes older records. VerifyWise asks you to confirm before shortening the period, including a change from 0 to a number of days.' },
        { bold: 'Other records', text: 'Model risk metrics and Shadow AI data can be changed here too. Server logs are set by your deployment and shown read only.' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Before you shorten the audit records period, VerifyWise shows how many records the next cleanup will delete. Deleted records can\'t be recovered, so export the audit ledger first if you need a copy. The audit ledger still verifies after cleanup, and its page notes the date before which records were removed.',
    },
    {
      type: 'heading',
      id: 'use-case-templates',
      level: 2,
      text: 'Use case templates',
    },
    {
      type: 'paragraph',
      text: 'A use case template is a starting point for new use cases: the frameworks and the risks your organization always wants for a kind of AI system, such as a refund agent. Build them in **Settings**, under **Use case templates**. Only Admins, or custom roles with the organization permission, see this section. Everyone who can create a use case can pick a template on the creation form.',
    },
    {
      type: 'heading',
      id: 'create-edit-template',
      level: 3,
      text: 'Creating and editing a template',
    },
    {
      type: 'paragraph',
      text: 'Select **New template**. The name is required, up to 128 characters, and must be different from your other template names. You can also set a description, a goal (up to 256 characters), a target industry, an AI risk classification, the high-risk roles (Provider, Deployer) and the frameworks. Only frameworks a use case can take are offered.',
    },
    {
      type: 'paragraph',
      text: 'Add the risks in the risks list. Each risk needs a name; you can add a description, categories, likelihood, severity, AI lifecycle phase and potential impact. You can add, edit, remove and reorder risks, up to 50 per template. These risks are not in your risk register until a use case is created from the template.',
    },
    {
      type: 'paragraph',
      text: 'The list shows each template with its number of frameworks and risks and how many use cases were made from it. Editing a template changes only future use cases. Existing use cases change only when you add missing items to them, as described below.',
    },
    {
      type: 'heading',
      id: 'delete-template',
      level: 3,
      text: 'Deleting a template',
    },
    {
      type: 'paragraph',
      text: 'The confirmation tells you how many use cases use the template. They keep their frameworks and their risks. They lose only the link to the template, so the **Template** column becomes empty for them.',
    },
    {
      type: 'heading',
      id: 'review-missing-items',
      level: 3,
      text: 'Reviewing missing items',
    },
    {
      type: 'paragraph',
      text: 'When you add a framework or a risk to a template, the use cases already made from it do not get it. Select **Review missing items** on the template to see which ones lack something, and add it. Risks an owner deleted from a use case are not added back.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'A missing framework', text: 'is a template framework the use case does not have. A framework waiting for approval does not count as missing.' },
        { bold: 'A missing risk', text: 'is a template risk with no active risk in the use case made from it. A risk that was archived counts as missing again, so you can untick it.' },
        { bold: 'Left out', text: 'Retired use cases are not listed.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The review lists each use case with its missing frameworks and risks, all ticked. Untick what you do not want and select **Add selected**. This only adds: nothing on a use case is changed or removed. Each use case is handled on its own, so a problem with one does not stop the rest. Each addition is recorded in the use case change history.',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'If a use case has an approval request pending, its risks are added and its frameworks are not.' },
        { text: 'If the latest approval request was rejected or withdrawn, nothing is added to that use case.' },
        { text: 'A use case that was retired, or no longer uses the template, is skipped.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'When it finishes, the result shows how many use cases were updated and lists each skipped use case with the reason. The owner of each updated use case gets one notification, unless they made the change themselves. If your organization has turned on evidence suggestions for added frameworks, adding frameworks here starts them as it does when you add a framework by hand.',
    },
    {
      type: 'heading',
      id: 'faq-who-can-edit',
      level: 3,
      text: 'Who can modify organization settings?',
    },
    {
      type: 'paragraph',
      text: 'Admins, and custom roles with the organization permission, can change the organization name, the logo and the defaults on this page. Other users can view them but can\'t make changes. If you need to update settings but don\'t have permission, contact your organization\'s administrator.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'settings',
          articleId: 'user-management',
          title: 'User management',
          description: 'Manage team members and access',
        },
        {
          collectionId: 'settings',
          articleId: 'role-configuration',
          title: 'Roles and permissions',
          description: 'Understand roles and permissions',
        },
        {
          collectionId: 'ai-governance',
          articleId: 'agent-discovery',
          title: 'AI agents',
          description: 'Review the skills your agents use',
        },
      ],
    },
  ],
};
