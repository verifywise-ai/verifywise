import type { ArticleContent } from '../../contentTypes';

export const configurationContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Project configuration',
    },
    {
      type: 'paragraph',
      text: 'The **Project settings** section of the LLM Evals **Settings** page sets what type of LLM application your project evaluates. The choice determines which scorers and metrics are available when you run experiments.',
    },
    {
      type: 'heading',
      id: 'use-case-types',
      level: 2,
      text: 'Use case types',
    },
    {
      type: 'paragraph',
      text: 'Each project targets one of three use case types:',
    },
    {
      type: 'grid-cards',
      columns: 3,
      items: [
        {
          title: 'RAG',
          description: 'Evaluate retrieval-augmented generation. Scorers measure recall, precision, relevancy and faithfulness.',
          icon: 'FileSearch',
        },
        {
          title: 'Chatbot',
          description: 'Evaluate single and multi-turn conversations. Scorers focus on coherence, correctness and safety.',
          icon: 'MessageSquare',
        },
        {
          title: 'Agent',
          description: 'Evaluate AI agents for planning, tool usage, task completion and step efficiency.',
          icon: 'Bot',
        },
      ],
    },
    {
      type: 'heading',
      id: 'setting',
      level: 2,
      text: 'Setting the use case',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In the sidebar, open **Enforce > LLM Evals**, select your project and click **Settings**.' },
        { text: 'Under **Project settings**, choose **Chatbot**, **RAG** or **Agent** in the **Use case type** dropdown.' },
        { text: 'Click **Save changes**.' },
      ],
    },
    {
      type: 'heading',
      id: 'locking',
      level: 2,
      text: 'Use case locking',
    },
    {
      type: 'paragraph',
      text: 'Once you create your first experiment, the use case becomes locked. This prevents inconsistencies between your experiments and the configured scorers.',
    },
    {
      type: 'paragraph',
      text: 'If you need to evaluate a different use case, create a new project from the project dropdown in the sidebar (**New project**). While the use case is locked, the dropdown is disabled, **Save changes** is hidden and the settings page shows how many experiments the project has.',
    },
    {
      type: 'callout',
      variant: 'warning',
      text: 'Choose your use case carefully before running experiments. You can\'t change it once experiments exist in the project.',
    },
  ],
};
