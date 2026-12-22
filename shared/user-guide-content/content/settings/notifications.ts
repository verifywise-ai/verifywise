import type { ArticleContent } from '../../contentTypes';

export const notificationsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise sends notifications to keep you informed about governance activities. They help make sure team members know about updates, deadlines and actions that need attention.',
    },
    {
      type: 'heading',
      id: 'notification-types',
      level: 2,
      text: 'Types of notifications',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise notifies you about governance events such as tasks assigned to you, approval requests and decisions, approaching risk deadlines, policy reviews, training due dates, vendor reviews, AI Detection scan results and new Microsoft 365 Copilot findings.',
    },
    {
      type: 'heading',
      id: 'slack-notifications',
      level: 2,
      text: 'Slack notifications',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise notifies you in three ways. The bell at the top of every page lists your in-app notifications, many events also send you an email, and an Admin can connect Slack channels to receive notifications too.',
    },
    {
      type: 'paragraph',
      text: 'To set up Slack notifications:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In the sidebar, open **Settings** and select **Extensions**. You can also use the Extensions icon in the page header' },
        { text: 'On the Slack card, click **Enable**, then **Configure**' },
        { text: 'Click **Add to Slack** and authorize VerifyWise to connect to your Slack workspace' },
        { text: 'Pick the channel that should receive notifications' },
        { text: 'In the connection\'s row, select the Edit routing icon and choose which notification types that channel receives' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      text: 'Only Admins, or custom roles with the extensions permission, can enable and configure the Slack extension. Once it\'s set up, notifications go to the connected channels for everyone in them to see.',
    },
    {
      type: 'heading',
      id: 'notification-routing',
      level: 2,
      text: 'Notification routing',
    },
    {
      type: 'paragraph',
      text: 'Each Slack connection posts to the channel you picked when you added it. To choose what a channel receives, select the routing icon (Edit routing) in its row. The **Notification routing** dialog lists the types: Membership and roles, Projects and organizations, Policy reminders and status, Evidence and task alerts, and Control or policy changes. Each connection keeps its own selection. See **Slack integration** for details.',
    },
    {
      type: 'heading',
      id: 'in-app-indicators',
      level: 2,
      text: 'In-app indicators',
    },
    {
      type: 'paragraph',
      text: 'On top of external notifications, VerifyWise shows visual indicators within the platform to flag items that need attention:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Dashboard widgets', text: 'Priority indicators and status charts on the main dashboard' },
        { bold: 'Status badges', text: 'Visual badges showing item status throughout the platform' },
        { bold: 'Review dates', text: 'Policies and assessments show when reviews are due' },
        { bold: 'Risk severity', text: 'Color-coded indicators for risk levels' },
      ],
    },
    {
      type: 'heading',
      id: 'staying-informed',
      level: 2,
      text: 'Staying informed',
    },
    {
      type: 'paragraph',
      text: 'To stay on top of your governance program:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Check the dashboard regularly', text: 'It gives you a real-time overview of your governance status' },
        { bold: 'Set up Slack integration', text: 'Get notifications in the tool you already use every day' },
        { bold: 'Review status cards', text: 'Status breakdowns help you spot areas that need attention' },
        { bold: 'Watch review dates', text: 'Keep track of when policies and assessments need review' },
      ],
    },
    {
      type: 'heading',
      id: 'faq',
      level: 2,
      text: 'Frequently asked questions',
    },
    {
      type: 'heading',
      id: 'faq-email-notifications',
      level: 3,
      text: 'Does VerifyWise send email notifications?',
    },
    {
      type: 'paragraph',
      text: 'Yes. Besides invitations and password resets, VerifyWise emails you about governance events such as tasks assigned to you, approaching risk deadlines, policy reviews and training reminders. The same events also appear under the notification bell.',
    },
    {
      type: 'heading',
      id: 'faq-disable-notifications',
      level: 3,
      text: 'Can I turn off certain notifications?',
    },
    {
      type: 'paragraph',
      text: 'You can choose which notification types each Slack channel receives in the Slack extension. In-app and email notifications can\'t be turned off per user. For Microsoft 365 Copilot findings, an Admin chooses which Admins get them in the extension\'s settings. See [[Choose who is notified]](shadow-ai/copilot-setup#notifications).',
    },
    {
      type: 'heading',
      id: 'faq-who-receives',
      level: 3,
      text: 'Who receives notifications?',
    },
    {
      type: 'paragraph',
      text: 'In-app and email notifications go to the people involved, such as the owner, assignee or approver, and sometimes to the organization\'s Admins. Slack notifications go to channels, so anyone with access to the channel sees them. Channel membership is managed in Slack.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'integrations',
          articleId: 'slack-integration',
          title: 'Slack integration',
          description: 'Set up Slack notifications',
        },
        {
          collectionId: 'reporting',
          articleId: 'dashboard-analytics',
          title: 'Dashboard overview',
          description: 'Monitor governance status',
        },
      ],
    },
  ],
};
