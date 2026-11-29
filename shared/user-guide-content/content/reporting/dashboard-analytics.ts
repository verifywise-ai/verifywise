import type { ArticleContent } from '../../contentTypes';

export const dashboardAnalyticsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The dashboard is the first screen you see after logging in. It shows key numbers from across your AI governance program in one place. This article is a short summary; the **Dashboard** article in Getting started describes every widget, the AI governance score and the layout options in detail.',
    },
    {
      type: 'image',
      src: '/images/user-guide/dashboard-overview.png',
      alt: 'VerifyWise dashboard showing widget cards with status charts',
      caption: 'The dashboard gives you an at-a-glance view of your governance program.',
    },
    {
      type: 'heading',
      id: 'dashboard-widgets',
      level: 2,
      text: 'Dashboard widgets',
    },
    {
      type: 'paragraph',
      text: 'The dashboard is made of widgets. **Quick stats** shows counts for models, vendors, policies, trainings and incidents. Other widgets show the task radar, incident status, evidence coverage, the AI governance score, use case and framework risks, vendor risks, model risks, recent use cases, recent activity, the use case lifecycle, training status, policy status, model lifecycle and your organizational frameworks.',
    },
    {
      type: 'heading',
      id: 'dashboard-views',
      level: 2,
      text: 'Dashboard views and layout',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Operations view', text: 'Starts with your day-to-day work, such as the task radar, incident status and evidence coverage.' },
        { bold: 'Executive view', text: 'Starts with organizational frameworks, the AI governance score and risk summaries, and adds the quantitative risk portfolio when you have one.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Switch views with the toggle in the top right. Click **Edit layout** to show, hide or reorder the widgets in the current view, then click **Save**. Each view keeps its own layout. Your selected view is remembered in your browser, and your layout is saved to your account, so other team members keep their own.',
    },
    {
      type: 'heading',
      id: 'navigating',
      level: 2,
      text: 'Navigating from the dashboard',
    },
    {
      type: 'paragraph',
      text: 'Most widgets link to their page: for example, Model lifecycle opens Models, Vendor risks opens the vendor risks tab, Policy status opens the Policy manager, Training status opens the Training registry, Incident status opens Incidents, Evidence coverage opens Evidence and Recent use cases opens Use cases.',
    },
    {
      type: 'paragraph',
      text: 'The **Add new** dropdown in the top right lets you create a use case, vendor, model, risk, policy, vendor risk, model risk, training or incident without leaving the dashboard.',
    },
    {
      type: 'heading',
      id: 'faq',
      level: 2,
      text: 'Frequently asked questions',
    },
    {
      type: 'heading',
      id: 'faq-data-real-time',
      level: 3,
      text: 'How current is the data on the dashboard?',
    },
    {
      type: 'paragraph',
      text: 'The dashboard may show the last loaded numbers first and then update with fresh data. Refresh the page to load the latest numbers.',
    },
    {
      type: 'heading',
      id: 'faq-mobile',
      level: 3,
      text: 'Does the dashboard work on mobile devices?',
    },
    {
      type: 'paragraph',
      text: 'The dashboard is designed for desktop screens. On narrow screens the Quick stats cards wrap, but other widget rows keep their columns.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'getting-started',
          articleId: 'dashboard',
          title: 'Dashboard',
          description: 'Widgets, views, layout and the AI governance score in detail',
        },
        {
          collectionId: 'reporting',
          articleId: 'generating-reports',
          title: 'Generating reports',
          description: 'Create governance and compliance reports',
        },
        {
          collectionId: 'getting-started',
          articleId: 'quick-start',
          title: 'Quick start guide',
          description: 'Get started with VerifyWise',
        },
      ],
    },
  ],
};
