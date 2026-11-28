import type { ArticleContent } from '../../contentTypes';

export const linkedModelsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The Linked models tab in a use case shows which AI models from your model inventory are connected to it. This gives you a direct view of what models power the use case and lets you navigate to their inventory records.',
    },
    {
      type: 'heading',
      id: 'viewing',
      level: 2,
      text: 'Viewing linked models',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Open a use case from **Inventory** > **Use cases**.' },
        { text: 'Click the **Linked models** tab.' },
        { text: 'You\'ll see a list of all models linked to this use case, with their provider, model, version and status.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Click any model row to open its full record in the model inventory.',
    },
    {
      type: 'heading',
      id: 'linking',
      level: 2,
      text: 'How models get linked',
    },
    {
      type: 'paragraph',
      text: 'Models are linked to use cases through the model inventory. When you create or edit a model in the inventory, you can assign it to one or more use cases in its **Used in use cases** field. The linked models tab is a read-only view of those associations.',
    },
    {
      type: 'paragraph',
      text: 'To link a model to a use case, or remove that link, you need permission to edit models (Admins and Editors have it) and access to the use case: you own it, are a member of it, or are an Admin. The tab lists only models linked to the use case directly. A model linked to a framework is not linked to any use case through it, so it does not appear here.',
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Where to link',
      text: 'To add or remove model links, go to the model inventory and change the model\'s **Used in use cases** field. The linked models tab on the use case is a view, not an editor.',
    },
    {
      type: 'heading',
      id: 'why-it-matters',
      level: 2,
      text: 'Why this matters',
    },
    {
      type: 'paragraph',
      text: 'Auditors and compliance reviewers need to know exactly which AI models are used in each use case. The linked models tab provides that traceability without requiring you to maintain a separate spreadsheet.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-governance',
          articleId: 'model-inventory',
          title: 'Managing model inventory',
          description: 'Register and manage your AI models.',
        },
        {
          collectionId: 'ai-governance',
          articleId: 'datasets',
          title: 'Datasets',
          description: 'Track the datasets that feed into your models.',
        },
      ],
    },
  ],
};
