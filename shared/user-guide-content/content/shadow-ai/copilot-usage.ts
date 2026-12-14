import type { ArticleContent } from '../../contentTypes';

export const copilotUsageContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The Microsoft 365 Copilot page shows how the teams you chose use Copilot, and whether they use it for something sensitive that nobody approved. Open it under **Enforce** > **User controls** > **Microsoft 365 Copilot**. In the classic look it is under **Shadow AI**.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Pilot organizations only',
      text: 'The page appears once an Admin has enabled the Copilot usage extension, which is open to pilot organizations. See [[Set up Microsoft 365 Copilot]](shadow-ai/copilot-setup).',
    },
    {
      type: 'table',
      columns: [
        { key: 'tab', label: 'Tab', width: '24%' },
        { key: 'shows', label: 'What it shows', width: '46%' },
        { key: 'who', label: 'Who can open it', width: '30%' },
      ],
      rows: [
        { tab: 'Overview', shows: 'What was checked in the last 30 days, and what was not', who: 'Admins' },
        { tab: 'Findings', shows: 'Which teams used Copilot for a sensitive use without an approval', who: 'Admins' },
        { tab: 'Sensitive uses', shows: 'The uses of Copilot you want to know about, and their approvals', who: 'Admins' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Test installations can also have a **Prompts** tab, which reads recent prompts live from Microsoft. It is off for everyone else.',
    },
    {
      type: 'heading',
      id: 'sensitive-uses',
      level: 2,
      text: 'Sensitive uses',
    },
    {
      type: 'paragraph',
      text: 'A sensitive use describes one thing people might do with Copilot that you want to control. Every check compares prompts with the uses that are switched on. You can list up to 30.',
    },
    {
      type: 'heading',
      id: 'common-examples',
      level: 3,
      text: 'Start with the common examples',
    },
    {
      type: 'paragraph',
      text: 'Click **Add common examples** to add six ready-made uses. They are switched off until you review them, give each one an owner and turn it on:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Ranking or screening job applicants' },
        { text: 'Evaluating employees' },
        { text: 'Credit or insurance decisions' },
        { text: 'Medical decisions about a person' },
        { text: 'Legal decisions about a person' },
        { text: 'Grading students' },
      ],
    },
    {
      type: 'heading',
      id: 'add-sensitive-use',
      level: 3,
      text: 'Add your own',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Add sensitive use** and give it a **Name**.' },
        { text: 'In **Description**, say what counts and what does not. The model decides by this text, so be specific. For example: "Comparing or scoring people who applied for a job. Does not count: writing a job advert."' },
        { text: 'Add up to five **Example prompts**, one per line.' },
        { text: 'Choose the **Rule**: **Needs approval** or **Not allowed**.' },
        { text: 'Choose an **Owner**, and a **Policy** if one applies. The owner has to be an Admin.' },
        { text: 'Turn on **Check prompts** and click **Save**. This needs a description and an owner.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Deleting a sensitive use also deletes its approvals and closes its open findings.',
    },
    {
      type: 'heading',
      id: 'approvals',
      level: 2,
      text: 'Approvals',
    },
    {
      type: 'paragraph',
      text: 'An approval says that a team may use Copilot for a sensitive use. Prompts from an approved team don\'t open a finding. Each approval needs a use case, which records why the work is allowed, who owns it and what its risks are.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'On the **Sensitive uses** tab, click the arrow in front of a use whose rule is **Needs approval**.' },
        { text: 'Click **Add approval** and choose the **Use case**. Saving links it to your Copilot app. If no Copilot app is chosen yet, an Admin sets it in **Copilot settings**.' },
        { text: 'Choose **All teams** or certain teams.' },
        { text: 'Set a **Start date** and, if you want one, an **End date**. Both days are included and use UTC time.' },
        { text: 'Click **Save**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The status tells you whether an approval counts:',
    },
    {
      type: 'table',
      columns: [
        { key: 'status', label: 'Status', width: '38%' },
        { key: 'meaning', label: 'Meaning', width: '62%' },
      ],
      rows: [
        { status: 'Active', meaning: 'Prompts from its teams are approved.' },
        { status: 'Not started yet', meaning: 'The start date is in the future.' },
        { status: 'Ended', meaning: 'The end date has passed. Prompts sent after it are no longer approved.' },
        { status: 'Use case waiting for approval', meaning: 'The use case has to be approved first.' },
        { status: 'Use case rejected', meaning: 'The use case was rejected, so the approval does not count.' },
        { status: 'Not linked to the Copilot app', meaning: 'The use case is no longer linked to the Copilot app. Edit the approval and save it to link it again.' },
        { status: 'No effect', meaning: 'The rule of the sensitive use is now **Not allowed**.' },
      ],
    },
    {
      type: 'heading',
      id: 'findings',
      level: 2,
      text: 'When a finding opens',
    },
    {
      type: 'paragraph',
      text: 'A finding means that prompts from a team match a sensitive use that has no approval for that team. Each sensitive use has at most one open finding per team, and later matches are added to it.',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'One clear match opens a finding.' },
        { text: 'Unclear matches open one once there are three for the same team and use.' },
        { text: 'Prompts that are not about real people don\'t count.' },
        { text: 'A use marked **Not allowed** can\'t be approved, so every clear match counts.' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'A finding is a reason to look, not proof',
      text: 'A language model makes the match and it can be wrong, in both directions. Talk to the team before you act on a finding.',
    },
    {
      type: 'paragraph',
      text: 'When a check opens findings, Admins get a notification in VerifyWise and an email. You choose who gets them in the extension\'s settings. See [[Choose who is notified]](shadow-ai/copilot-setup#notifications).',
    },
    {
      type: 'heading',
      id: 'review-findings',
      level: 2,
      text: 'Review the findings',
    },
    {
      type: 'paragraph',
      text: 'The **Findings** tab lists every finding with its team, rule, number of prompts and people, and owner. It opens with the open findings. Use **Status** to see closed ones, or search by sensitive use or team.',
    },
    {
      type: 'paragraph',
      text: 'Click the arrow in front of a finding to see when it started, its policy, the Copilot apps and the employees involved, with the number of prompts of each. VerifyWise never stores what they typed.',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'If **Show employee names** is off, no employee is listed and small teams are not named. For a finding with fewer than 5 people, you see days instead of exact times, no apps, and "Fewer than 5" in place of small numbers.' },
        { text: 'Apps and employees disappear when the retention period of the flagged prompts ends, or when you disconnect Microsoft 365. The finding and its totals stay.' },
        { text: 'A finding also closes when you delete its sensitive use.' },
      ],
    },
    {
      type: 'heading',
      id: 'dismiss-a-finding',
      level: 2,
      text: 'Dismiss a finding',
    },
    {
      type: 'paragraph',
      text: 'Dismiss a finding when it is a false alarm or needs no action:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click the arrow in front of the finding, then **Dismiss finding**.' },
        { text: 'Choose a reason: the prompts do not match the sensitive use, fictional or test data, acceptable use, or other.' },
        { text: 'Click **Dismiss**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The finding closes and can\'t be opened again. Set **Status** to **Closed** to see it with its reason. If more prompts were added after you opened the list, the finding stays open and you are asked to check it again. VerifyWise keeps checking the sensitive use, so later prompts can open a new finding. If that keeps happening, add an approval or change the sensitive use.',
    },
    {
      type: 'heading',
      id: 'reading-the-overview',
      level: 2,
      text: 'Reading the Overview tab',
    },
    {
      type: 'table',
      columns: [
        { key: 'item', label: 'Item', width: '32%' },
        { key: 'meaning', label: 'What it tells you', width: '68%' },
      ],
      rows: [
        { item: 'Prompts checked', meaning: 'Prompts the model gave an answer for.' },
        { item: 'Prompts not checked', meaning: 'Prompts that were read but got no result: they waited more than 7 days, the model gave no usable answer, or a sensitive use was changed during the check.' },
        { item: 'Open findings', meaning: 'Findings that are open now. Click **View findings** to see them.' },
        { item: 'Prompts read per day', meaning: 'Counted on the day of the check (UTC), which can be later than the day a prompt was sent.' },
        { item: 'Prompts by team, Prompts by app', meaning: 'Where Copilot is used most. "Other teams" holds teams you no longer cover.' },
        { item: 'People, by their latest check', meaning: 'How many people had new prompts, had none, or could not be read because Microsoft did not give their prompts.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Messages above the numbers tell you when the latest check failed, ended early or is more than 7 days old.',
    },
    {
      type: 'paragraph',
      text: 'If **Show employee names** is off, numbers about small groups are hidden or rounded so that nobody can be singled out.',
    },
    {
      type: 'heading',
      id: 'not-covered',
      level: 2,
      text: 'What is never covered',
    },
    {
      type: 'paragraph',
      text: 'No findings does not mean there was no sensitive use. These are never checked:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'People outside the teams you chose' },
        { text: 'Copilot Studio agents' },
        { text: 'Personal Copilot accounts' },
        { text: 'Copilot experiences that don\'t save history' },
        { text: 'Copilot\'s answers and the files people attach' },
      ],
    },
    {
      type: 'paragraph',
      text: 'People without a Microsoft 365 Copilot licence may be missing too. The check runs after a prompt was sent, so it can\'t block anything in Copilot.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'shadow-ai',
          articleId: 'copilot-setup',
          title: 'Set up Microsoft 365 Copilot',
          description: 'Connect your tenant, choose teams and start the checks',
        },
        {
          collectionId: 'ai-governance',
          articleId: 'ai-apps',
          title: 'AI apps',
          description: 'Keep Copilot in your inventory and link use cases to it',
        },
        {
          collectionId: 'shadow-ai',
          articleId: 'insights',
          title: 'Insights dashboard',
          description: 'See which other AI tools people use',
        },
      ],
    },
  ],
};
