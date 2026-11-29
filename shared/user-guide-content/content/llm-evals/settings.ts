import type { ArticleContent } from '../../contentTypes';

export const evalsSettingsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'LLM Evals settings',
    },
    {
      type: 'paragraph',
      text: 'This is where you manage API keys for the LLM providers your organization uses. Keys are shared across all projects. Experiments and Arena battles against a cloud provider need that provider\'s key. You can add it here or enter it in the New experiment wizard, where it is saved for later runs. Models on Ollama or another local endpoint need no key.',
    },
    {
      type: 'heading',
      id: 'supported-providers',
      level: 2,
      text: 'Supported providers',
    },
    {
      type: 'paragraph',
      text: 'You can add API keys for these providers:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'OpenRouter', text: 'Routes to multiple providers through one key' },
        { bold: 'OpenAI', text: 'GPT models' },
        { bold: 'Anthropic', text: 'Claude model family' },
        { bold: 'Gemini', text: 'Google\'s Gemini models' },
        { bold: 'xAI', text: 'Grok models' },
        { bold: 'Mistral', text: 'Mistral models' },
      ],
    },
    {
      type: 'paragraph',
      text: 'To run models on your own machine, add an Ollama or local endpoint under **Local providers** instead. Local providers are only available on self-hosted deployments.',
    },
    {
      type: 'heading',
      id: 'adding-key',
      level: 2,
      text: 'Adding an API key',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'In the sidebar, open **Enforce > LLM Evals** and click **Settings**.' },
        { text: 'Click **Add API key**.' },
        { text: 'Select a provider from the list.' },
        { text: 'Paste your API key. The format is validated automatically (e.g., OpenAI keys must start with `sk-`).' },
        { text: 'Click **Add API key** to save.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Keys are encrypted before storage. The settings page only shows a masked version with the first and last four characters (e.g., `sk-p...c123`).',
    },
    {
      type: 'heading',
      id: 'managing-keys',
      level: 2,
      text: 'Managing keys',
    },
    {
      type: 'paragraph',
      text: 'LLM Evals uses the newest key saved for each provider. To replace a key, click the edit icon next to the provider and enter the new key; the previous key stays in AI Gateway settings until an Admin removes it there. To remove a key, click the delete icon and confirm.',
    },
    {
      type: 'callout',
      variant: 'warning',
      text: 'Removing an API key will prevent experiments from running against that provider. Make sure no active experiments depend on the key before deleting it.',
    },
    {
      type: 'heading',
      id: 'arena',
      level: 2,
      text: 'Arena',
    },
    {
      type: 'paragraph',
      text: 'The **Arena** section turns LLM Arena on or off for the whole organization. It is off by default. Organizations that already have Arena comparisons start with it on. Once an Admin saves the setting, the saved value applies.',
    },
    {
      type: 'paragraph',
      text: 'Admins can change it, as can custom roles with the **Update organization settings** permission. Other users see the current value but can\'t change it.',
    },
    {
      type: 'heading',
      id: 'permissions',
      level: 2,
      text: 'Who can manage keys',
    },
    {
      type: 'paragraph',
      text: 'Only Admins, and custom roles with the LLM keys permission, can add, edit or delete keys on this page. Editors can also save a key by entering it in the New experiment wizard. Other users see which providers are configured and a masked key, never the key itself.',
    },
  ],
};
