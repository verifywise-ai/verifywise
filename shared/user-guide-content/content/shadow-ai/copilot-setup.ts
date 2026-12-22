import type { ArticleContent } from '../../contentTypes';

export const copilotSetupContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The Copilot usage extension checks what people in the teams you choose type into Microsoft 365 Copilot. It compares each prompt with your own list of sensitive uses, such as ranking job applicants, and opens a finding when a prompt matches one that has no approval.',
    },
    {
      type: 'paragraph',
      text: 'This article covers the setup. For the results and the list of sensitive uses, see [[Microsoft 365 Copilot]](shadow-ai/copilot-usage).',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Which Microsoft app it signs in with',
      text: 'Copilot usage is available to every organization. If whoever runs your VerifyWise deployment has set up a Microsoft app, you can connect right away. If not, add your organization\'s own app registration first. See [[Use your own app registration]](shadow-ai/copilot-setup#own-app-registration).',
    },
    {
      type: 'heading',
      id: 'before-you-start',
      level: 2,
      text: 'Before you start',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'A VerifyWise Admin', text: 'An Admin can do every step. A custom role with only the extensions permission can do the rest, but not list and turn on the sensitive uses.' },
        { bold: 'A Microsoft 365 administrator', text: 'with the Global Administrator or Privileged Role Administrator role. They sign in once to give the permission.' },
        { bold: 'The teams to cover', text: 'as Microsoft 365 groups. You need each group\'s object ID from Microsoft Entra.' },
        { bold: 'An LLM key', text: 'in VerifyWise. The provider of this key receives the prompts and checks them.' },
        { bold: 'Told employees', text: 'You have to confirm that your employees know their Copilot prompts will be checked. Find out first whether you need an agreement with a works council.' },
      ],
    },
    {
      type: 'heading',
      id: 'own-app-registration',
      level: 2,
      text: 'Use your own app registration',
    },
    {
      type: 'paragraph',
      text: 'When the deployment has no Microsoft app of its own, the Copilot usage settings page shows a **Microsoft app registration** section. An Admin adds the app of your organization there. It is also shown once you have saved one, so you can replace or remove it. If the deployment does have a Microsoft app, you don\'t need this.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In Microsoft Entra, create a new app registration. Under **Supported account types**, choose **Accounts in any organizational directory (Multitenant)**. Copy its **Application (client) ID**.' },
        { text: 'Open **Settings** > **Extensions**, click **Enable** on the Copilot usage card, then **Configure**. Under **Microsoft app registration**, click **Copy** next to the redirect URI.' },
        { text: 'In the app registration, add that address as a **Web** redirect URI.' },
        { text: 'Create a certificate and upload its public part under **Certificates & secrets**. Don\'t create a client secret: the app signs in with the certificate.' },
        { text: 'Under **Token configuration**, add a groups claim and select **Directory roles**. Without it every sign-in is refused, even for a Global Administrator.' },
        { text: 'Back in VerifyWise, paste the client ID into **Application (client) ID**, the certificate into **Certificate (PEM)** and its private key into **Private key (PEM)**. The key must have no passphrase.' },
        { text: 'Click **Save app registration**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'VerifyWise checks the client ID, that the certificate has not expired and that the key matches it, and stores the certificate and key encrypted. Afterwards the page shows the client ID, the certificate thumbprint and when it expires, never the key. Before the certificate expires, click **Replace** and add a new one.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Renew the certificate while connected',
      text: 'While Microsoft 365 is connected you can still click **Replace** to add a new certificate and key; the client ID stays the same and the connection, teams and findings are kept. If the status says the connection needs attention because the old certificate expired, click **Check again** after saving. To change the client ID or remove the app registration, disconnect first, then connect again. Removing it makes Copilot usage use the deployment\'s Microsoft app if there is one, and otherwise stops it from connecting.',
    },
    {
      type: 'paragraph',
      text: 'You don\'t add API permissions to the app registration yourself. The Microsoft 365 administrator grants them when you connect, in the next section.',
    },
    {
      type: 'heading',
      id: 'connect',
      level: 2,
      text: 'Connect Microsoft 365',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Open **Settings** > **Extensions**, click **Enable** on the Copilot usage card, then **Configure**.' },
        { text: 'Under **Connection**, tick **We have told our employees that their Copilot prompts will be checked.**' },
        { text: 'Click **Connect Microsoft 365** and sign in with the Microsoft 365 administrator account.' },
        { text: 'Review the permissions on Microsoft\'s page and accept them. Microsoft sends you back to VerifyWise.' },
        { text: 'Check that the status reads "Microsoft 365 is connected." If it says the permission is not active yet, wait a few minutes and click **Check again**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'VerifyWise asks for three read-only permissions and changes nothing in Microsoft 365:',
    },
    {
      type: 'table',
      columns: [
        { key: 'permission', label: 'Permission', width: '45%' },
        { key: 'use', label: 'What it is used for', width: '55%' },
      ],
      rows: [
        { permission: '`AiEnterpriseInteraction.Read.All`', use: 'Read Copilot prompts' },
        { permission: '`GroupMember.ReadBasic.All`', use: 'See who is in the groups you choose' },
        { permission: '`User.ReadBasic.All`', use: 'Read names and email addresses' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'The permission covers your whole tenant',
      text: 'Microsoft can\'t limit this permission to certain groups. VerifyWise limits itself: it reads prompts only from people in the teams you add.',
    },
    {
      type: 'heading',
      id: 'teams',
      level: 2,
      text: 'Choose the teams',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Under **Teams**, enter the **Group object ID** and a **Team name**, then click **Add team**. You can add up to 20 teams.' },
        { text: 'Put the teams in order with the arrows. Someone in several groups counts in the first one on the list.' },
        { text: 'Click **Save teams**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click **Check members** to see how many people are in a group. People in nested groups count too.',
    },
    {
      type: 'heading',
      id: 'settings',
      level: 2,
      text: 'Choose the settings',
    },
    {
      type: 'table',
      columns: [
        { key: 'setting', label: 'Setting', width: '30%' },
        { key: 'meaning', label: 'What it does', width: '70%' },
      ],
      rows: [
        { setting: 'AI app', meaning: 'The AI app that stands for Microsoft 365 Copilot in your inventory. You need it before you can add an approval, because approvals link a use case to this app.' },
        { setting: 'LLM key', meaning: 'The key used to check prompts. The line below the field names the provider that receives the prompt text.' },
        { setting: 'Daily limit (prompts)', meaning: 'The most prompts checked in a day, from 100 to 50,000. The default is 5,000. Prompts over the limit wait for the next day. This keeps your LLM costs in check.' },
        { setting: 'Retention (days)', meaning: 'How long flagged prompts are kept, from 30 to 365 days. The default is 90. The prompt text is never part of it. Shortening the period deletes older records at the next daily cleanup, and you are asked to confirm.' },
        { setting: 'Also check earlier prompts', meaning: 'None, Last 7 days or Last 30 days. See [[Earlier prompts]](shadow-ai/copilot-setup#earlier-prompts).' },
        { setting: 'Show employee names', meaning: 'On by default. When it is off, numbers about small groups are hidden or rounded.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click **Save settings** when you are done.',
    },
    {
      type: 'heading',
      id: 'earlier-prompts',
      level: 3,
      text: 'Earlier prompts',
    },
    {
      type: 'paragraph',
      text: 'Checking starts with the first check that finds a person in one of your teams. Prompts from before that are left alone unless you choose 7 or 30 days here. VerifyWise then asks you to confirm that you told your employees about earlier prompts too.',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Earlier prompts start 24 hours after a person\'s first check, and new prompts always go first.' },
        { text: 'They are checked only while less than half of the daily limit is used. If new prompts use half of it every day, raise the limit.' },
        { text: 'They count toward the daily limit, so on a busy day some new prompts may wait until the next day.' },
        { text: 'People who left a team and came back can be left out.' },
      ],
    },
    {
      type: 'heading',
      id: 'sensitive-uses',
      level: 2,
      text: 'Turn on a sensitive use',
    },
    {
      type: 'paragraph',
      text: 'Nothing is checked until at least one sensitive use is switched on. Click **Open Microsoft 365 Copilot** at the top of the settings and go to the **Sensitive uses** tab. See [[Sensitive uses]](shadow-ai/copilot-usage#sensitive-uses).',
    },
    {
      type: 'heading',
      id: 'checks',
      level: 2,
      text: 'Start the checks',
    },
    {
      type: 'paragraph',
      text: 'Go back to the extension\'s settings. Under **Automatic checks**, turn on **Enable automatic sync** and choose how often it runs, from every hour to every 48 hours. Click **Sync now** to run a check straight away.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Don\'t leave long gaps',
      text: 'A new prompt that waits more than 7 days is counted as not checked and is never sent to the model. Keep automatic checks on, and raise the daily limit if it is reached often.',
    },
    {
      type: 'heading',
      id: 'notifications',
      level: 2,
      text: 'Choose who is notified',
    },
    {
      type: 'paragraph',
      text: 'When a check opens findings, VerifyWise sends a notification and an email. All Admins get them unless you change that under **Notifications**:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Set **Who is notified** to **Only the Admins you choose**. The list starts with every Admin.' },
        { text: 'Remove people with the bin icon, or bring one back with **Add an Admin**.' },
        { text: 'Leave **Also notify the owner of the sensitive use** on if owners who are not on the list should hear about their own findings.' },
        { text: 'Click **Save notifications**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Only Admins can be chosen, because nobody else can open the Copilot page. Each person gets one message per check, however many findings it opened. It names the sensitive use and the team, never an employee or what was typed. If employee names are off, the team is left out when its name could point to a group of fewer than 5 people.',
    },
    {
      type: 'heading',
      id: 'privacy',
      level: 2,
      text: 'What is sent and what is stored',
    },
    {
      type: 'table',
      columns: [
        { key: 'what', label: 'Data', width: '32%' },
        { key: 'happens', label: 'What happens to it', width: '68%' },
      ],
      rows: [
        { what: 'Prompt text', happens: 'Read from Microsoft, sent to the provider of your LLM key and then dropped. It is never stored or logged in VerifyWise.' },
        { what: 'Sent along with a prompt', happens: 'Up to 5 earlier prompts of the same conversation, and the names, descriptions and examples of your sensitive uses. VerifyWise adds no employee name, email address or team name, but a prompt can contain whatever the person typed.' },
        { what: 'Copilot\'s answers and attached files', happens: 'Not checked and not stored.' },
        { what: 'People in your teams', happens: 'For everyone covered, flagged or not: their Microsoft user ID (encrypted), their team and how far their prompts were read. Names and email addresses are stored, encrypted, only for people with a flagged prompt and only while **Show employee names** is on. The record is deleted once the person is in none of your teams and has no flagged prompt left.' },
        { what: 'Flagged prompts', happens: 'Stored without their text: the person, team, time, app and the reason for the match. Deleted after your retention period.' },
        { what: 'Findings', happens: 'The sensitive use, the team, the number of prompts and people, and the dates. They have no names and are not deleted by the retention period.' },
        { what: 'Daily counts', happens: 'Numbers per day, team and app, kept for a year.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Changes to the connection, teams, settings, sensitive uses and approvals are written to the audit log.',
    },
    {
      type: 'heading',
      id: 'stop',
      level: 2,
      text: 'Disconnect or turn off',
    },
    {
      type: 'table',
      columns: [
        { key: 'action', label: 'Action', width: '24%' },
        { key: 'effect', label: 'What happens', width: '76%' },
      ],
      rows: [
        { action: 'Disconnect', effect: 'Removes the connection, the teams and the records of checked and flagged prompts. Settings, sensitive uses and the numbers on the Overview tab stay. If checks already ran and you connect again, prompts from before that are not checked.' },
        { action: 'Disable the extension', effect: 'Stops the checks and hides the Copilot page. The connection, teams, settings, sensitive uses and findings are kept. Flagged prompts are still deleted when their retention period ends. New prompts that were still waiting, and those sent while it is off, are never checked, even after you turn it on again.' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Neither one removes the permission you gave in Microsoft 365. A Microsoft 365 administrator has to do that in Microsoft Entra, under Enterprise applications.',
    },
    {
      type: 'heading',
      id: 'troubleshooting',
      level: 2,
      text: 'Troubleshooting',
    },
    {
      type: 'table',
      columns: [
        { key: 'problem', label: 'You see', width: '42%' },
        { key: 'fix', label: 'What to do', width: '58%' },
      ],
      rows: [
        { problem: 'A message to sign in with a Global Administrator or Privileged Role Administrator account', fix: 'The account you used has neither role. Ask someone who has one to sign in. On a self-hosted installation, also check that the app registration sends the administrator role claim.' },
        { problem: 'The permission is not active in Microsoft 365 yet', fix: 'Microsoft can take a few minutes. Wait, then click **Check again**.' },
        { problem: 'Microsoft 365 no longer allows VerifyWise to read the teams', fix: 'The permission was removed. Restore it in Microsoft 365 and click **Check again**, or click **Connect again**.' },
        { problem: 'Microsoft 365 no longer has the group of at least one team', fix: 'The group was deleted. Remove the team, or add the new group. The other teams are still checked.' },
        { problem: 'The daily limit was reached', fix: 'The remaining prompts wait for the next day. Raise **Daily limit (prompts)** if this happens often.' },
        { problem: 'The language model did not answer', fix: 'Check that the LLM key is valid and has credit left.' },
        { problem: 'The sync does not start and names a missing step', fix: 'Finish that step: the connection, the employee notice, a team, an LLM key or a sensitive use that is switched on.' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Self-hosted installations',
      text: 'Copilot usage needs its own Microsoft Entra app registration and the `COPILOT_USAGE_*` variables on the server and the worker. The configuration reference in the VerifyWise repository (`docs/deployment/CONFIGURATION_REFERENCE.md`) lists them, with the steps for the app registration.',
    },
    {
      type: 'article-links',
      title: 'Next steps',
      items: [
        {
          collectionId: 'shadow-ai',
          articleId: 'copilot-usage',
          title: 'Microsoft 365 Copilot',
          description: 'List sensitive uses, approve them and read the results',
        },
        {
          collectionId: 'integrations',
          articleId: 'extensions',
          title: 'Extensions',
          description: 'Enable, configure and disable extensions',
        },
      ],
    },
  ],
};
