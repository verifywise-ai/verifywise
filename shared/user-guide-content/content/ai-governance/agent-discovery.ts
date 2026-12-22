import type { ArticleContent } from '../../contentTypes';

export const agentDiscoveryContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The **AI agents** page (**Inventory** > **Agents** in the sidebar) helps you find and track service accounts, technical users and system identities across your connected source systems. These "agents" are non-human identities that interact with your AI systems. Knowing what they are, who is accountable for them and what they can access is a basic governance requirement.',
    },
    {
      type: 'paragraph',
      text: 'The page has two tabs. **Agents** lists the agents, and **Skills** lists the instructions they load. Both are covered below.',
    },
    {
      type: 'heading',
      id: 'what-are-agents',
      level: 2,
      text: 'What counts as an agent',
    },
    {
      type: 'paragraph',
      text: 'In this context, an agent is any non-human identity that interacts with your systems. Examples:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Service accounts used by automation pipelines' },
        { text: 'API keys or technical users from external integrations' },
        { text: 'Bot accounts or scheduled job runners' },
        { text: 'System identities with elevated permissions' },
      ],
    },
    {
      type: 'heading',
      id: 'discovery',
      level: 2,
      text: 'Discovering agents',
    },
    {
      type: 'paragraph',
      text: 'There are two ways agents get into the inventory:',
    },
    {
      type: 'heading',
      id: 'auto-discovery',
      level: 3,
      text: 'Automatic discovery',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Sync now** to trigger a sync with your connected source systems.' },
        { text: 'The system queries each source and imports any new agents it finds.' },
        { text: 'New agents appear with a status of "Unreviewed" so you can review them before they are confirmed.' },
      ],
    },
    {
      type: 'heading',
      id: 'manual-add',
      level: 3,
      text: 'Manual registration',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Add agent**.' },
        { text: 'Enter the agent\'s name and type. Optionally add a description, owners, a linked use case, a linked model and notes.' },
        { text: 'Manually added agents are marked as such so you can distinguish them from auto-discovered ones.' },
      ],
    },
    {
      type: 'heading',
      id: 'owners',
      level: 2,
      text: 'Owners',
    },
    {
      type: 'paragraph',
      text: 'A manually added agent can have several owners, so more than one person can be accountable for it. Pick them from your organization\'s users in the **Owners** field. The first owner is the primary owner. If an owner\'s user account is deleted, they are removed from the agent\'s owners and the next owner becomes the primary.',
    },
    {
      type: 'paragraph',
      text: 'An auto-discovered agent shows the owner reported by its source system, such as an email address. That owner is not a VerifyWise user and cannot be changed in VerifyWise.',
    },
    {
      type: 'heading',
      id: 'reviewing',
      level: 2,
      text: 'Reviewing agents',
    },
    {
      type: 'paragraph',
      text: 'Each discovered agent needs to be reviewed. The review status tells your team whether the agent has been vetted:',
    },
    {
      type: 'table',
      columns: [
        { key: 'status', label: 'Status', width: '25%' },
        { key: 'meaning', label: 'Meaning', width: '75%' },
      ],
      rows: [
        { status: 'Unreviewed', meaning: 'Agent was discovered but nobody has looked at it yet' },
        { status: 'Confirmed', meaning: 'Agent was reviewed and approved for continued operation' },
        { status: 'Rejected', meaning: 'Agent was reviewed and flagged as unauthorized or unnecessary' },
      ],
    },
    {
      type: 'paragraph',
      text: 'To review an agent, open the row\'s action menu and choose **Review**, or click **Review** on the agent\'s detail page. Users who are not Admins see **Details** in both places instead. The review panel shows the agent\'s details, where you can confirm or reject it and link it to a use case and a model.',
    },
    {
      type: 'heading',
      id: 'detail-page',
      level: 2,
      text: 'Agent detail page',
    },
    {
      type: 'paragraph',
      text: 'Click any agent row to open its detail page. It has four sections:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: '**Lifecycle**: the stages the agent has been through (added, under review, then confirmed or rejected, then active), with who was in charge of each and when it happened. An agent with no activity for 30 days or more is flagged as stale.' },
        { text: '**Ownership & capabilities**: the accountable owners, description, type, source, linked use case, linked model, access categories and permissions. Click the linked use case to open it.' },
        { text: '**Skills**: the skills recorded for the agent, including retired ones. Click a skill to open it.' },
        { text: '**Activity**: the governance actions taken on the agent, such as review status changes, model and use case links and edits, with who made each change and when.' },
      ],
    },
    {
      type: 'heading',
      id: 'row-actions',
      level: 2,
      text: 'Row actions',
    },
    {
      type: 'paragraph',
      text: 'Each row\'s action menu offers:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: '**Review**: opens the review panel. Admins see **Review** and can change the review status, the linked use case or the linked model. Other users see **Details**, which opens the same panel read-only.' },
        { text: '**Edit**: changes the name, type, description, owners, linked use case, linked model and notes. Only for manually added agents, because auto-discovered agents come from their source system. Admin only.' },
        { text: '**Delete**: removes the agent and its data. This cannot be undone. Admin only.' },
      ],
    },
    {
      type: 'heading',
      id: 'filtering',
      level: 2,
      text: 'Searching and filtering',
    },
    {
      type: 'paragraph',
      text: 'The table supports searching by name, source, type, owner or external ID, and filtering by review status, source system, agent type and staleness. Stale agents are those with no activity for 30 days or more, which may indicate they should be decommissioned.',
    },
    {
      type: 'heading',
      id: 'model-linking',
      level: 2,
      text: 'Linking agents to models and use cases',
    },
    {
      type: 'paragraph',
      text: 'From the review panel, you can link any agent, auto-discovered or manually added, to a use case and to a model from the model inventory. This creates a traceable connection between the non-human identity, the AI system it interacts with and the use case it serves, which is useful for risk assessments and access reviews. Click the unlink icon next to a link to remove it.',
    },
    {
      type: 'paragraph',
      text: 'When you add or edit a manually added agent, you can also set both links in the form. Both links are optional, and you can remove either one by clearing the field. Only use cases are offered, not organization-wide framework projects. If the linked use case is deleted, the link is removed. A link set on an auto-discovered agent stays in place when the agent is synced again.',
    },
    {
      type: 'heading',
      id: 'skills',
      level: 2,
      text: 'Skills',
    },
    {
      type: 'paragraph',
      text: 'A skill is a set of instructions, usually a SKILL.md file, that an agent loads to do a certain job. The **Skills** tab of the AI agents page keeps a record of the skills your agents use: who owns each one, what it says, which version was approved and which agents use it.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Approval is a record',
      text: 'Approving a skill in VerifyWise does not install it, and it does not stop an agent from loading another skill or an older version. It shows what your organization reviewed, who approved it and when.',
    },
    {
      type: 'heading',
      id: 'add-skill',
      level: 3,
      text: 'Adding a skill',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Open the **Skills** tab and click **Add skill**.' },
        { text: 'Paste your SKILL.md into **Skill text**, or write the text there. If the pasted text starts with front matter that has a name and a description, those two fields are filled in when they are empty.' },
        { text: 'Check the **Name** and **Description**. You can also add a **Source link** and list the **Tools** the skill uses, one per line.' },
        { text: 'Click **Save**. The skill is saved as a draft and you are its owner.' },
        { text: 'Open the skill and click **Submit for review**.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Do not include passwords, keys or other secrets. Once a version is approved, everyone in your organization can read its text.',
    },
    {
      type: 'paragraph',
      text: 'To change a draft, click **Edit** on the skill page. A version in review cannot be edited: under **More actions**, choose **Withdraw from review** to make it a draft again. **Discard draft**, also under **More actions**, deletes the draft, and the skill with it if the draft is its only version.',
    },
    {
      type: 'heading',
      id: 'review-skill',
      level: 3,
      text: 'Reviewing a skill',
    },
    {
      type: 'paragraph',
      text: 'Admins review skills. The **Skills waiting for review** count on Home opens the list of skills in review.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Open the skill and click **Review**.' },
        { text: 'Read the text. From the second version on, the lines that differ from the current version are marked: a solid edge (+) for added lines and a dashed edge (−) for removed lines.' },
        { text: 'Click **Approve**. To ask for changes instead, say what to change under **What should change** and click **Send back**. The version becomes a draft again and shows your note.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The person who submitted the version is notified in VerifyWise and by email, unless they made the decision themselves. If the version changed after you opened it, your decision is not saved and you see the new text first.',
    },
    {
      type: 'paragraph',
      text: 'An Admin can approve a skill they submitted. To require someone else, turn on **Require a second person to approve skills** under **Settings**, in the **Features** section. Whoever created, last edited or submitted a version then cannot approve it, but an Admin can still send it back. Renaming a skill in review counts as an edit.',
    },
    {
      type: 'heading',
      id: 'skill-versions',
      level: 3,
      text: 'Versions',
    },
    {
      type: 'paragraph',
      text: 'An approved version cannot be changed. To update a skill, click **New version**, which starts a draft with the current text. Edit it and submit it for review. Until it is approved, everyone else keeps seeing the current version. Click **Show** under **Versions** to read an earlier one.',
    },
    {
      type: 'paragraph',
      text: 'Two approved or retired skills cannot have the same name. After the first approval, only an Admin can rename a skill. To rename it, change the **Name** field under **Edit** while you have a draft to edit, or choose **More actions** > **Rename**. An Admin can hand a skill to someone else with **More actions** > **Change owner**.',
    },
    {
      type: 'heading',
      id: 'skill-agents',
      level: 3,
      text: 'Linking agents to a skill',
    },
    {
      type: 'paragraph',
      text: 'Once a skill has an approved version, click **Edit agents** on its page and select the agents that use it. This records the use and does not install the skill. Each linked agent shows the skill on its own detail page.',
    },
    {
      type: 'heading',
      id: 'retire-skill',
      level: 3,
      text: 'Retiring and restoring a skill',
    },
    {
      type: 'paragraph',
      text: 'When a skill is no longer in use, an Admin can choose **More actions** > **Retire skill**. Only a skill with an approved version can be retired. It leaves the default list and cannot be changed, and a version in review becomes a draft again. Versions and linked agents are kept. To find retired skills, filter the list by the status **Retired**. Click **Restore** on the skill page to bring one back. An approved skill can be retired but not deleted.',
    },
    {
      type: 'heading',
      id: 'skill-visibility',
      level: 3,
      text: 'Who sees what',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Everyone in your organization sees approved and retired skills, their approved versions, and who approved each one and when.' },
        { text: 'Drafts, versions in review, review notes and the **History** section are visible to the skill\'s owner, the person who created it, Admins and Auditors. Others do not see that a draft exists.' },
        { text: 'If a user account is deleted, the name of that person is removed from the versions they submitted or approved, and the dates stay. History entries that mention the person, such as an approval, keep the name as text.' },
        { text: 'When your organization sets a retention period for audit records, older history entries are deleted. The approved versions are kept.' },
      ],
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
        { action: 'View agents, their detail pages and activity', roles: 'Any authenticated user' },
        { action: 'Add or edit agents', roles: 'Admin' },
        { action: 'Sync now', roles: 'Admin' },
        { action: 'Review agents and link them to use cases and models', roles: 'Admin' },
        { action: 'Delete agents', roles: 'Admin' },
        { action: 'View approved and retired skills', roles: 'Any authenticated user' },
        { action: 'View all drafts, review notes and skill history', roles: 'Admin or Auditor' },
        { action: 'Add skills', roles: 'Admin or Editor' },
        { action: 'Edit, submit, withdraw or discard a draft, start a version, link agents', roles: 'Admin, or an Editor who owns or created the skill' },
        { action: 'Approve or send back a skill, retire or restore it, change its owner', roles: 'Admin' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Custom roles can be given the **Agent skills** permissions, to add and edit skills or to view all drafts and history. Approving, sending back, retiring, restoring and changing the owner need the **AI agent discovery** admin permission.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-governance',
          articleId: 'model-inventory',
          title: 'Managing model inventory',
          description: 'Link discovered agents to the models they interact with.',
        },
        {
          collectionId: 'risk-management',
          articleId: 'risk-assessment',
          title: 'Conducting risk assessments',
          description: 'Assess risks related to non-human identities accessing AI systems.',
        },
      ],
    },
  ],
};
