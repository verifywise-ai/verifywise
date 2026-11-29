import type { ArticleContent } from '../../contentTypes';

export const watchtowerContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Event Tracker gives you a window into VerifyWise. It lists the user actions and system events VerifyWise records, and lets Admins look at the raw server logs for troubleshooting. Use it to see who did what, spot patterns and keep things running smoothly.',
    },
    {
      type: 'paragraph',
      text: 'Whether you\'re auditing recent activity or debugging an issue, Event Tracker shows you what\'s happening in your governance platform.',
    },
    {
      type: 'heading',
      id: 'accessing-event-tracker',
      level: 2,
      text: 'Accessing Event Tracker',
    },
    {
      type: 'paragraph',
      text: 'Navigate to **Workspace > Settings > Event tracker** in the sidebar. The page is organized into two tabs: Events and Logs. Every member sees the Events tab. The Logs tab is shown only to Admins.',
    },
    {
      type: 'heading',
      id: 'events-tab',
      level: 2,
      text: 'Events tab',
    },
    {
      type: 'paragraph',
      text: 'The Events tab displays a table of user actions and system events. Each row shows:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'ID', text: 'Internal event identifier' },
        { bold: 'Event type', text: 'The category of action that occurred' },
        { bold: 'Description', text: 'A short description of the event' },
        { bold: 'User', text: 'Who performed the action, by name and user ID' },
        { bold: 'Timestamp', text: 'When the event happened' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The table is paginated, so you can browse through your event history without performance issues.',
    },
    {
      type: 'heading',
      id: 'logs-tab',
      level: 2,
      text: 'Logs tab',
    },
    {
      type: 'paragraph',
      text: 'The Logs tab provides access to raw application logs. This is useful for technical troubleshooting when you need to see exactly what happened at the system level. Only Admins can open the Logs tab.',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Log table', text: 'Each entry shows its number, timestamp, level, description, function and file' },
        { bold: 'Search and filter', text: 'Search the logs or filter them by level' },
        { bold: 'Recent first', text: 'Logs are sorted with the most recent entries at the top' },
        { bold: 'Refresh', text: 'Click the refresh button to fetch the latest logs' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      text: 'Use the Logs tab when investigating issues or verifying that system processes completed successfully.',
    },
    {
      type: 'heading',
      id: 'use-cases',
      level: 2,
      text: 'Common use cases',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Audit trail', text: 'Review who made changes and when for compliance purposes' },
        { bold: 'Troubleshooting', text: 'Investigate unexpected behavior by examining system logs' },
        { bold: 'Activity monitoring', text: 'Keep track of team activity across your governance program' },
        { bold: 'Verification', text: 'Confirm that automated processes ran correctly' },
      ],
    },
  ],
};
