import type { ArticleContent } from '../../contentTypes';

export const modelsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Managing models',
    },
    {
      type: 'paragraph',
      text: 'The Models page is your central registry for the AI models used across your evaluation experiments. It lists the models your experiments use and their providers.',
    },
    {
      type: 'heading',
      id: 'model-list',
      level: 2,
      text: 'Model list',
    },
    {
      type: 'paragraph',
      text: 'Each row shows the model name, its provider (a cloud provider, Ollama, Hugging Face or a custom endpoint) and the date it was added. Models are added automatically when they\'re used in experiments, so you don\'t need to register them before running evaluations. You can also add one yourself with **New model**.',
    },
    {
      type: 'heading',
      id: 'providers',
      level: 2,
      text: 'Supported providers',
    },
    {
      type: 'paragraph',
      text: 'VerifyWise supports a wide range of model providers:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'OpenAI', text: 'Current GPT models.' },
        { bold: 'Anthropic', text: 'Current Claude models.' },
        { bold: 'Google Gemini', text: 'Current Gemini models.' },
        { bold: 'xAI', text: 'Grok models.' },
        { bold: 'Mistral', text: 'Mistral and Magistral models.' },
        { bold: 'OpenRouter', text: 'One key for models from many providers.' },
        { bold: 'Hugging Face', text: 'A model from Hugging Face.' },
        { bold: 'Ollama (self-hosted)', text: 'Locally-hosted models running on your own hardware.' },
        { bold: 'Custom', text: 'Any OpenAI-compatible endpoint.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'The model lists follow each provider\'s current models, and you can type a model ID that isn\'t listed.',
    },
    {
      type: 'heading',
      id: 'api-keys',
      level: 2,
      text: 'API key configuration',
    },
    {
      type: 'paragraph',
      text: 'API keys for cloud providers are set on the LLM Evals **Settings** page and shared by every project in your organization. Admins can add, update or remove them there. If a provider has no key yet, you can also enter one when you add a model, and it is saved for later.',
    },
    {
      type: 'callout',
      text: 'For local models (Ollama), no API key is needed. Just make sure your Ollama instance is running and accessible from the server.',
    },
  ],
};
