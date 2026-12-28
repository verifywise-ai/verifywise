import type { ArticleContent } from '../../contentTypes';

export const postMarketMonitoringContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Post-market monitoring (PMM) tracks how a high-risk AI system behaves after it goes live. EU AI Act Article 72 requires providers of high-risk AI systems to establish and document a monitoring plan. VerifyWise turns this into a repeatable process: you set a schedule, the system creates monitoring cycles, stakeholders answer structured questions and a PDF report gets generated automatically when a cycle is submitted.',
    },
    {
      type: 'paragraph',
      text: 'PMM lives inside each use case. Open a use case, then go to the **Monitoring** tab to configure it.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Where to find it',
      text: '**Inventory** > **Use cases** > [your use case] > **Monitoring** tab. To see the reports archive, click **View reports** on the Monitoring tab.',
    },

    // =========================================================================
    // How it works
    // =========================================================================
    {
      type: 'heading',
      id: 'how-it-works',
      level: 2,
      text: 'How it works',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'An Admin or Editor enables monitoring on a use case and sets a schedule (for example, 30 days to complete each cycle).' },
        { text: 'The system creates a monitoring cycle and assigns it to the first team member of the use case, or to the use case owner if it has no team members.' },
        { text: 'The assigned stakeholder receives an email with a link to the monitoring form.' },
        { text: 'They open the form, answer each question and can flag concerns along the way.' },
        { text: 'Drafts are saved so they can come back later.' },
        { text: 'When they submit, VerifyWise captures a context snapshot (risk counts, model counts, vendor counts) and generates a PDF report.' },
        { text: 'The report is stored in the reports archive for download at any time.' },
        { text: 'A reminder goes out a set number of days before the due date. If the cycle is still open the set number of days after the due date, the escalation contact is notified.' },
      ],
    },

    // =========================================================================
    // Enabling monitoring
    // =========================================================================
    {
      type: 'heading',
      id: 'enabling-monitoring',
      level: 2,
      text: 'Enabling monitoring',
    },
    {
      type: 'paragraph',
      text: 'Open a use case and go to the **Monitoring** tab. You\'ll see a card labeled **Post-market monitoring** with a toggle on the right side. The card shows the use case name and references EU AI Act Article 9 and Article 72.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Flip the toggle to enable monitoring.' },
        { text: 'If this is the first time, VerifyWise creates an active configuration and seeds it with seven default questions tagged with EU AI Act articles. Monitoring is on from that moment: the first cycle opens at the next notification time.' },
        { text: 'The schedule and questions sections appear below the toggle.' },
        { text: 'You can flip the toggle off at any time to pause monitoring without deleting your configuration or question set.' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Toggling off vs. deleting',
      text: 'Turning the toggle off keeps your schedule and questions. It stops new cycles and pauses reminders and escalations. An open cycle stays open and can still be submitted. Turn it back on whenever you\'re ready.',
    },

    // =========================================================================
    // Configuring the schedule
    // =========================================================================
    {
      type: 'heading',
      id: 'configuring-schedule',
      level: 2,
      text: 'Configuring the schedule',
    },
    {
      type: 'paragraph',
      text: 'Once monitoring is enabled, the **Monitoring schedule** card appears. It uses a two-column layout with the setting name on the left and the input on the right. Here\'s what each field does.',
    },
    {
      type: 'table',
      columns: [
        { key: 'setting', label: 'Setting', width: '25%' },
        { key: 'description', label: 'What it does', width: '50%' },
        { key: 'default', label: 'Default', width: '25%' },
      ],
      rows: [
        { setting: 'Frequency', description: 'How many days the stakeholder has to complete a cycle. The first cycle\'s due date is the start date plus this number of days. Later cycles, and a first cycle with no start date or a period that is already over, are due this many days after they open. A new cycle opens at the next notification time after the previous one is submitted. The unit is always days.', default: '30 days' },
        { setting: 'Start date', description: 'The earliest date the first cycle can open. If left blank, the first cycle opens at the next notification time.', default: 'None' },
        { setting: 'Notification time', description: 'Hour of the day (00:00 through 23:00), in the server\'s time zone, when new cycles open.', default: '09:00' },
        { setting: 'Reminder after', description: 'How many days before the due date to send a reminder email to the stakeholder.', default: '3 days' },
        { setting: 'Escalate after', description: 'How many days past the due date before the escalation contact gets notified.', default: '7 days' },
        { setting: 'Escalation contact', description: 'The person who gets notified if a cycle is overdue past the escalation threshold. Dropdown lists all users in your organization.', default: 'None' },
      ],
    },
    {
      type: 'paragraph',
      text: 'After filling in the fields, click **Save configuration** at the bottom right. Changes don\'t take effect until you save.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Don\'t forget to save',
      text: 'Changing a field doesn\'t auto-save. Always click Save configuration before leaving the page.',
    },

    // =========================================================================
    // Monitoring questions
    // =========================================================================
    {
      type: 'heading',
      id: 'monitoring-questions',
      level: 2,
      text: 'Monitoring questions',
    },
    {
      type: 'paragraph',
      text: 'Below the schedule card you\'ll find the **Monitoring questions** card. This is the question set that stakeholders answer during each cycle.',
    },

    {
      type: 'heading',
      id: 'default-questions',
      level: 3,
      text: 'Default questions',
    },
    {
      type: 'paragraph',
      text: 'When you first enable monitoring, VerifyWise creates seven default questions. Six are yes/no questions mapped to EU AI Act articles. The seventh is a free-text field for additional observations.',
    },
    {
      type: 'table',
      columns: [
        { key: 'question', label: 'Question', width: '55%' },
        { key: 'type', label: 'Type', width: '15%' },
        { key: 'article', label: 'EU AI Act ref', width: '15%' },
        { key: 'required', label: 'Required', width: '15%' },
      ],
      rows: [
        { question: 'Have you reviewed all identified risks and their mitigations for this use case?', type: 'Yes/No', article: 'Article 9', required: 'Yes' },
        { question: 'Have you reviewed the connected AI models and their associated risks?', type: 'Yes/No', article: 'Article 9', required: 'Yes' },
        { question: 'Have you reviewed the connected vendors and their associated risks?', type: 'Yes/No', article: 'Article 72', required: 'Yes' },
        { question: 'Have there been any incidents, malfunctions, or unexpected behaviors to report?', type: 'Yes/No', article: 'Article 72', required: 'Yes' },
        { question: 'Have any changes been made to the AI system or its operating environment since the last review?', type: 'Yes/No', article: 'Article 9', required: 'Yes' },
        { question: 'Are all required technical documentation and logs up to date?', type: 'Yes/No', article: 'Article 9', required: 'Yes' },
        { question: 'Any additional concerns or observations to report?', type: 'Text', article: '-', required: 'No' },
      ],
    },
    {
      type: 'paragraph',
      text: 'You can edit or delete any of these questions, including the seven that VerifyWise adds.',
    },

    {
      type: 'heading',
      id: 'question-types',
      level: 3,
      text: 'Question types',
    },
    {
      type: 'paragraph',
      text: 'Each question has a response type that determines how the stakeholder answers it.',
    },
    {
      type: 'table',
      columns: [
        { key: 'type', label: 'Type', width: '20%' },
        { key: 'behavior', label: 'How it works', width: '80%' },
      ],
      rows: [
        { type: 'Yes/No', behavior: 'Two radio buttons. When the stakeholder selects "No", optional suggestion text appears in a yellow callout to guide them on next steps.' },
        { type: 'Multiple choice', behavior: 'A list of checkboxes. The stakeholder can select one or more options from a predefined set. You must provide at least two options when creating the question.' },
        { type: 'Text response', behavior: 'A multi-line text area for free-form answers. Good for open-ended observations or explanations.' },
      ],
    },

    {
      type: 'heading',
      id: 'adding-a-question',
      level: 3,
      text: 'Adding a question',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click **Add question** in the top right of the questions card.' },
        { text: 'The question editor modal opens with these fields:' },
        { text: '**Question text** (required). Write the question the stakeholder needs to answer.' },
        { text: '**Response type** (required). Pick Yes/No, Multiple choice or Text response.' },
        { text: 'If you chose Multiple choice, add at least two options using the **Add option** button. Remove an option by clicking the X next to it.' },
        { text: 'If you chose Yes/No, you can add optional **suggestion text** that shows when the answer is "No".' },
        { text: '**EU AI Act reference** (optional). Link the question to a specific article, like "Article 9" or "Article 72". This appears in the PDF report.' },
        { text: '**Required question** checkbox. When checked, the stakeholder must answer this question before submitting.' },
        { text: '**Allow flag for concern** checkbox. When checked, the stakeholder can flag this question as a concern. Flags show in the PDF report.' },
        { text: 'Click **Add** to save the question.' },
      ],
    },

    {
      type: 'heading',
      id: 'editing-a-question',
      level: 3,
      text: 'Editing and deleting questions',
    },
    {
      type: 'paragraph',
      text: 'Each question row shows a pencil icon (edit) and a trash icon (delete) on the right side. Click the pencil to open the same editor modal with the question\'s current values pre-filled. Click **Update** to save your changes.',
    },
    {
      type: 'paragraph',
      text: 'Click the trash icon to delete a question.',
    },

    {
      type: 'heading',
      id: 'reordering-questions',
      level: 3,
      text: 'Reordering questions',
    },
    {
      type: 'paragraph',
      text: 'Each question has a drag handle (six-dot grip icon) on the left. Click and drag to reorder. The new order is saved to the server automatically. If the save fails, the order reverts to where it was.',
    },
    {
      type: 'paragraph',
      text: 'Required questions show a **Required** chip. Each row also shows the question type and the EU AI Act reference, if one is set.',
    },

    // =========================================================================
    // Monitoring cycles
    // =========================================================================
    {
      type: 'heading',
      id: 'monitoring-cycles',
      level: 2,
      text: 'Monitoring cycles',
    },
    {
      type: 'paragraph',
      text: 'A cycle is one round of monitoring. The system creates cycles automatically based on your schedule. Each cycle has a number (#1, #2, #3...), a due date and a status.',
    },
    {
      type: 'table',
      columns: [
        { key: 'status', label: 'Status', width: '20%' },
        { key: 'meaning', label: 'Meaning', width: '80%' },
      ],
      rows: [
        { status: 'Pending', meaning: 'The cycle is open and no answers have been saved yet.' },
        { status: 'In progress', meaning: 'Answers have been saved with **Save draft**, but the cycle hasn\'t been submitted.' },
        { status: 'Completed', meaning: 'All required questions answered, form submitted, PDF report generated.' },
        { status: 'Escalated', meaning: 'The cycle wasn\'t completed by the due date and has been flagged to the escalation contact.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Once a cycle is completed, the system doesn\'t create the next one until the notification hour you configured. A new cycle won\'t be created if there\'s already an active (non-completed) cycle.',
    },

    {
      type: 'heading',
      id: 'how-cycles-are-created',
      level: 3,
      text: 'How cycles are created',
    },
    {
      type: 'paragraph',
      text: 'A background job runs every hour. At the notification hour you set, it checks each active configuration:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Is there already an active cycle? If yes, skip.' },
        { text: 'Has the start date passed (or is there no start date set)? If yes, create a new cycle.' },
        { text: 'The first cycle\'s due date is the start date plus the frequency. Later cycles, and a first cycle with no start date or a period that is already over, count from the current date.' },
        { text: 'The cycle gets assigned to the first team member of the use case, or to the use case owner if it has no team members.' },
      ],
    },

    {
      type: 'heading',
      id: 'manually-starting-a-cycle',
      level: 3,
      text: 'Manually starting a cycle',
    },
    {
      type: 'paragraph',
      text: 'Admins and Editors can start a new cycle on demand through the API without waiting for the scheduler. There is no button for this in the app.',
    },

    // =========================================================================
    // Completing the monitoring form
    // =========================================================================
    {
      type: 'heading',
      id: 'completing-the-form',
      level: 2,
      text: 'Completing the monitoring form',
    },
    {
      type: 'paragraph',
      text: 'When a cycle is active, the assigned stakeholder can open the monitoring form at `/monitoring/cycle/{cycleId}`. They can also reach it through the link in the notification email.',
    },

    {
      type: 'heading',
      id: 'form-layout',
      level: 3,
      text: 'Form layout',
    },
    {
      type: 'paragraph',
      text: 'The form page has three sections:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Status bar', text: 'Shows whether the cycle is in progress or completed, the due date and a completion percentage based on required questions answered.' },
        { bold: 'Question cards', text: 'One card per question, numbered sequentially. Each card shows the question text, a required indicator (*) if applicable and the EU AI Act article reference below it.' },
        { bold: 'Action buttons', text: 'Save draft and Submit at the bottom of the page.' },
      ],
    },

    {
      type: 'heading',
      id: 'answering-questions',
      level: 3,
      text: 'Answering questions',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Yes/No questions', text: 'Select one of the two radio buttons. If you pick "No" and the question has suggestion text, a yellow guidance box appears below your answer.' },
        { bold: 'Multiple choice questions', text: 'Check one or more options from the list.' },
        { bold: 'Text response questions', text: 'Type your answer in the multi-line text area.' },
      ],
    },

    {
      type: 'heading',
      id: 'flagging-concerns',
      level: 3,
      text: 'Flagging concerns',
    },
    {
      type: 'paragraph',
      text: 'If a question has **Allow flag for concern** enabled, you\'ll see a **Flag concern** button in the top right corner of the question card. Click it to flag that question. The button turns red with a filled background when active. Click again to un-flag.',
    },
    {
      type: 'paragraph',
      text: 'A flag is saved with your answers when you click **Save draft** or **Submit**. When a newly flagged question is saved, the escalation contact gets an email listing the flagged questions and their answers. Each flag is emailed once, so saving the draft again doesn\'t send it again. If the configuration has no escalation contact, no email is sent. Flagged questions are also highlighted in the PDF report.',
    },

    {
      type: 'heading',
      id: 'saving-drafts',
      level: 3,
      text: 'Saving drafts',
    },
    {
      type: 'paragraph',
      text: 'Click **Save draft** to save your progress without submitting. Your answers, and the flags on answered questions, are saved. You can close the browser and come back later. The form shows a "Last saved" timestamp in the status bar after each save.',
    },
    {
      type: 'paragraph',
      text: 'When you reopen the form, your previous answers are loaded automatically.',
    },

    {
      type: 'heading',
      id: 'submitting-the-form',
      level: 3,
      text: 'Submitting the form',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Answer all required questions (marked with *).' },
        { text: 'Review your flags. Make sure anything that needs follow-up is flagged.' },
        { text: 'Click **Submit**.' },
        { text: 'If any required questions are unanswered, you\'ll see an error message telling you how many are missing.' },
        { text: 'On success, the system marks the cycle as completed, captures a context snapshot and generates a PDF report.' },
        { text: 'You\'re redirected back to the previous page after a brief confirmation message.' },
      ],
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Submission is final',
      text: 'Once submitted, you can\'t edit the responses. The form then shows only a banner with the completion date and who submitted it. Download the PDF report from the reports archive to see the answers.',
    },

    // =========================================================================
    // Context snapshot
    // =========================================================================
    {
      type: 'heading',
      id: 'context-snapshot',
      level: 2,
      text: 'Context snapshot',
    },
    {
      type: 'paragraph',
      text: 'When a cycle is submitted, VerifyWise captures a snapshot of the use case\'s current state. This snapshot is stored with the report so you can track how the risk profile changes over time.',
    },
    {
      type: 'paragraph',
      text: 'The snapshot includes:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Use case title and current status' },
        { text: 'Total risk count and breakdown by level (high, medium, low)' },
        { text: 'Number of linked AI models and their risk count' },
        { text: 'Number of linked vendors and their risk count' },
        { text: 'Timestamp of when the snapshot was taken' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Comparing snapshots across cycles #1, #2, #3 etc. gives you a clear trend line of whether risk is increasing, stable or decreasing.',
    },

    // =========================================================================
    // PDF reports
    // =========================================================================
    {
      type: 'heading',
      id: 'pdf-reports',
      level: 2,
      text: 'PDF reports',
    },
    {
      type: 'paragraph',
      text: 'A PDF is generated automatically when a cycle is submitted. The report is rendered from an HTML template using Playwright (headless Chromium) and uploaded to VerifyWise\'s file storage.',
    },
    {
      type: 'paragraph',
      text: 'Each report includes:',
    },
    {
      type: 'bullet-list',
      items: [
        { text: 'Organization name, and the organization logo when it is stored as an embedded image (a logo given as a web address is left out)' },
        { text: 'Use case title and ID' },
        { text: 'Cycle number and completion date' },
        { text: 'Name of who completed the cycle' },
        { text: 'The full context snapshot (risks, models, vendors)' },
        { text: 'Every answered question with its response' },
        { text: 'Flagged concerns highlighted visually, with the concern text when one was given (through the AI advisor or the API)' },
        { text: 'EU AI Act article references for each question' },
        { text: 'A summary of all referenced EU AI Act articles' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Report filenames follow the pattern `PMM_Report_{UseCaseTitle}_Cycle{N}_{timestamp}.pdf`.',
    },

    // =========================================================================
    // Reports archive
    // =========================================================================
    {
      type: 'heading',
      id: 'reports-archive',
      level: 2,
      text: 'Reports archive',
    },
    {
      type: 'paragraph',
      text: 'The **Monitoring reports** page opens from **View reports** on a use case\'s Monitoring tab and shows that use case\'s reports. Click **Show all use cases** to see reports for every use case you can access. The table can be filtered and paginated.',
    },

    {
      type: 'heading',
      id: 'archive-filters',
      level: 3,
      text: 'Filters',
    },
    {
      type: 'paragraph',
      text: 'The filter bar at the top lets you narrow results:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Date range', text: 'Pick a "From" and "To" date to filter by completion date. The system validates that "From" isn\'t after "To".' },
        { bold: 'Flagged only', text: 'Check this box to show only reports where at least one question was flagged for concern.' },
        { bold: 'Reset filters', text: 'A text button that appears when any filter is active. Click it to clear all filters.' },
      ],
    },

    {
      type: 'heading',
      id: 'archive-table',
      level: 3,
      text: 'Table columns',
    },
    {
      type: 'table',
      columns: [
        { key: 'column', label: 'Column', width: '25%' },
        { key: 'description', label: 'What it shows', width: '75%' },
      ],
      rows: [
        { column: 'Use case', description: 'The use case the report belongs to. Shown only when you\'re viewing all use cases.' },
        { column: 'Cycle', description: 'The cycle number (e.g. #1, #2, #3).' },
        { column: 'Completed', description: 'The date the cycle was submitted (e.g. "Apr 15, 2026").' },
        { column: 'By', description: 'The name of the person who submitted the cycle.' },
        { column: 'Flagged', description: 'A red flag icon if any questions were flagged. A dash (-) if none were flagged.' },
        { column: 'Actions', description: 'A Download button that saves the PDF to your computer.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Pagination controls at the bottom let you pick 5, 10, 25 or 50 rows per page.',
    },

    // =========================================================================
    // Email notifications
    // =========================================================================
    {
      type: 'heading',
      id: 'email-notifications',
      level: 2,
      text: 'Email notifications',
    },
    {
      type: 'paragraph',
      text: 'Five types of emails are sent during the monitoring lifecycle, all through the BullMQ automation queue. The background scheduler sends the initial, reminder and escalation emails. The flagged-concern and completion emails go out when answers are saved or the cycle is submitted.',
    },
    {
      type: 'table',
      columns: [
        { key: 'type', label: 'Email type', width: '20%' },
        { key: 'when', label: 'When it\'s sent', width: '40%' },
        { key: 'recipient', label: 'Who receives it', width: '40%' },
      ],
      rows: [
        { type: 'Initial', when: 'Once per cycle, on the first scheduler run after the cycle opens', recipient: 'The assigned stakeholder' },
        { type: 'Reminder', when: 'N days before the due date (based on your "Reminder after" setting)', recipient: 'The assigned stakeholder' },
        { type: 'Escalation', when: 'N days after the due date (based on your "Escalate after" setting)', recipient: 'The escalation contact' },
        { type: 'Flagged concern', when: 'When a newly flagged question is saved, with Save draft or Submit', recipient: 'The escalation contact (none is sent if no contact is set)' },
        { type: 'Completion', when: 'When the cycle is submitted', recipient: 'The assigned stakeholder' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The initial and reminder emails link straight to the monitoring form. The escalation email links to the use case\'s **Monitoring** tab. The flagged-concern email links to the form while the cycle is open, and to the reports archive once it\'s submitted. The completion email links to the reports archive. The scheduler runs every hour and opens new cycles at each configuration\'s notification hour.',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'No duplicate emails',
      text: 'The system records when the initial email, the reminder and the escalation are sent, so each cycle gets each of them at most once. A flagged question is emailed once per cycle.',
    },

    // =========================================================================
    // Stakeholder reassignment
    // =========================================================================
    {
      type: 'heading',
      id: 'stakeholder-reassignment',
      level: 2,
      text: 'Stakeholder reassignment',
    },
    {
      type: 'paragraph',
      text: 'If the person assigned to a cycle is unavailable, an Admin or Editor can reassign it to another team member through the API. There is no button for this in the app. The new stakeholder receives the remaining notifications for that cycle. Any saved responses are kept.',
    },

    // =========================================================================
    // Roles and permissions
    // =========================================================================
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
        { action: 'View monitoring configuration and questions', roles: 'Anyone who can open the use case' },
        { action: 'Enable/disable monitoring', roles: 'Admin or Editor' },
        { action: 'Configure schedule settings', roles: 'Admin or Editor' },
        { action: 'Add, edit, delete or reorder questions', roles: 'Admin or Editor' },
        { action: 'Answer monitoring questions and submit cycles', roles: 'The assigned stakeholder, or anyone who can edit the use case' },
        { action: 'View and download reports', roles: 'Anyone who can open the use case, and the cycle\'s assigned stakeholder' },
        { action: 'Reassign stakeholders (API only)', roles: 'Admin or Editor' },
        { action: 'Manually start a new cycle (API only)', roles: 'Admin or Editor' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Users without edit rights (Reviewers and Auditors) see the schedule and question cards dimmed, with a **View only** chip. All inputs are disabled.',
    },

    // =========================================================================
    // Tips
    // =========================================================================
    {
      type: 'heading',
      id: 'tips',
      level: 2,
      text: 'Tips for effective monitoring',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Start with the defaults.', text: 'The seven default questions are tagged with EU AI Act Article 9 or Article 72. Try them for a few cycles before customizing.' },
        { bold: 'Keep the question count manageable.', text: 'Long forms lead to rushed answers. Aim for 8-12 questions total.' },
        { bold: 'Use the flag feature.', text: 'Flagged questions stand out in the PDF report and can be filtered in the reports archive. Encourage stakeholders to flag anything that needs follow-up, not just serious issues.' },
        { bold: 'Set a realistic frequency.', text: 'High-risk systems in production might need monthly cycles. Lower-risk systems could use quarterly checks.' },
        { bold: 'Review the context snapshots.', text: 'The risk counts captured with each cycle let you spot trends. If high-risk counts are climbing, investigate before the next cycle.' },
        { bold: 'Name your escalation contact.', text: 'Without one, overdue cycles go unnoticed. Pick someone with authority to act.' },
        { bold: 'Use EU AI Act references.', text: 'Mapping questions to specific articles makes the PDF report audit-ready.' },
      ],
    },

    // =========================================================================
    // Related articles
    // =========================================================================
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'compliance',
          articleId: 'eu-ai-act',
          title: 'EU AI Act compliance',
          description: 'Understand the regulatory context for post-market monitoring.',
        },
        {
          collectionId: 'risk-management',
          articleId: 'risk-assessment',
          title: 'Conducting risk assessments',
          description: 'Risk data that feeds into monitoring snapshots.',
        },
        {
          collectionId: 'compliance',
          articleId: 'fria',
          title: 'Fundamental Rights Impact Assessment',
          description: 'Another EU AI Act compliance assessment that complements monitoring.',
        },
      ],
    },
  ],
};
