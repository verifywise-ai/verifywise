import type { ArticleContent } from '../../contentTypes';

export const llmArenaContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'What is LLM Arena?',
    },
    {
      type: 'paragraph',
      text: 'LLM Arena runs a battle between two or more models on the same prompts. Each model answers every prompt from a dataset you pick, and a judge model compares their answers against criteria you choose and picks a winner for each prompt.',
    },
    {
      type: 'heading',
      id: 'turning-on',
      level: 2,
      text: 'Turning Arena on',
    },
    {
      type: 'paragraph',
      text: 'Arena is off by default. An Admin can turn it on under **Arena** in **Settings**, the last item under **Enforce > LLM Evals** in the sidebar. While Arena is off, it is hidden from the sidebar and battles can\'t be created, opened or deleted. Turning Arena off keeps your battles, and they reappear when an Admin turns it back on.',
    },
    {
      type: 'paragraph',
      text: 'Organizations that ran Arena battles before this setting existed have Arena on until an Admin changes it.',
    },
    {
      type: 'heading',
      id: 'starting',
      level: 2,
      text: 'Starting a comparison',
    },
    {
      type: 'paragraph',
      text: 'In the sidebar, open **Enforce > LLM Evals** and click **Arena**, then click **New battle**. The **Create arena battle** window has two steps.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'On **Settings**, enter a **Battle name**, choose the **Judge model**, tick at least one **Evaluation criteria** option (Helpfulness, Accuracy, Coherence, Conciseness, Relevance, Safety, Creativity or Instruction following) and pick a **Dataset**. You can use one of your own datasets or a template dataset. Simulated (multi-turn scenario) datasets are not offered.' },
        { text: 'On **Contestants**, choose a provider and model for each player. A battle starts with two players; click **Add player** to compare more. Players can come from different providers or be different models from the same provider.' },
        { text: 'Click **Start battle**.' },
      ],
    },
    {
      type: 'heading',
      id: 'running',
      level: 2,
      text: 'Running comparisons',
    },
    {
      type: 'paragraph',
      text: 'The battle runs in the background. Every contestant answers each prompt from the dataset, up to the first 10 prompts. The Arena list shows each battle\'s status (Pending, Running, Completed or Failed) until it finishes.',
    },
    {
      type: 'paragraph',
      text: 'Each battle is saved with its prompts, answers and verdicts, so you can build up a set of battles over time.',
    },
    {
      type: 'heading',
      id: 'evaluation',
      level: 2,
      text: 'Evaluating responses',
    },
    {
      type: 'paragraph',
      text: 'The judge is part of every battle. For each prompt, the judge model compares the contestants\' answers against all the criteria you selected and picks the round\'s winner, or calls a tie, with a short explanation of its reasoning.',
    },
    {
      type: 'heading',
      id: 'results',
      level: 2,
      text: 'Viewing results',
    },
    {
      type: 'paragraph',
      text: 'Open a completed battle to see the overall winner (for example, "7 of 10 rounds won"), a table with each contestant\'s wins, losses, ties and win rate, and a card for each round. Open a round to read the prompt, every contestant\'s answer and the judge\'s verdict and reasoning. From the Arena list you can also download a battle\'s results as JSON or copy them to the clipboard. Use this to build evidence for model selection decisions.',
    },
    {
      type: 'callout',
      text: 'Arena picks a winner between models on a small set of prompts (up to 10 per battle). To score a model on many prompts with detailed metrics, use Experiments instead.',
    },
  ],
};
