import type { ArticleContent } from '../../contentTypes';

export const endpointsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'Each endpoint maps a URL-safe slug to a provider, model, and API key. Applications call the slug, not the model directly, so you can swap models without changing any application code.',
    },
    {
      type: 'heading',
      id: 'creating-endpoint',
      level: 2,
      text: 'Creating an endpoint',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click "Add endpoint" in the top right' },
        { text: 'Enter a display name (e.g., "Production GPT-4o"). A URL-safe slug is generated automatically.' },
        { text: 'Select a provider, then a model. The model list shows the chat models for that provider and, for Google Vertex AI, its text embedding models too.' },
        { text: 'Select an API key to authenticate with the provider. If no keys are available, add one in Settings first.' },
        { text: 'Optionally set max tokens, temperature, system prompt and rate limit (RPM).' },
        { text: 'Optionally select a fallback endpoint (used if the primary provider is down).' },
        { text: 'Click "Create endpoint"' },
      ],
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'System prompts',
      text: 'If you set a system prompt on an endpoint, it gets prepended to every request. Good for enforcing consistent behavior or response formatting without changing your application.',
    },
    {
      type: 'heading',
      id: 'endpoint-slugs',
      level: 2,
      text: 'Endpoint slugs',
    },
    {
      type: 'paragraph',
      text: 'Each endpoint has a unique slug (e.g., "production-gpt-4o") that is used to route requests. The slug is generated from the endpoint name when you create the endpoint: lowercase letters, numbers and hyphens. It can\'t be changed afterwards, so pick the name with the slug in mind.',
    },
    {
      type: 'heading',
      id: 'managing-endpoints',
      level: 2,
      text: 'Managing endpoints',
    },
    {
      type: 'paragraph',
      text: 'The endpoint list shows each endpoint with its provider icon, display name, model, associated API key, guardrail status and active/inactive state. You can:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Edit', text: 'Click a row or its pencil icon to change the endpoint. The slug stays the same.' },
        { bold: 'Turn on or off', text: 'Use the toggle to stop or resume traffic to the endpoint without deleting it.' },
        { bold: 'Delete', text: 'Removes the endpoint. Requests using this slug will fail, and a virtual key that may only use this endpoint can no longer make calls.' },
        { bold: 'View guardrail status', text: 'Shows how many guardrail rules are currently active across all endpoints.' },
        { bold: 'RPM badge', text: 'Shows the rate limit in requests per minute, if configured.' },
        { bold: 'Fallback badge', text: 'Shows "has fallback" when a fallback endpoint is configured.' },
      ],
    },
    {
      type: 'heading',
      id: 'rate-limiting',
      level: 2,
      text: 'Rate limiting',
    },
    {
      type: 'paragraph',
      text: 'Set "Rate limit (RPM)" on an endpoint to cap requests per minute. When the limit is hit, additional requests return HTTP 429. The limit uses a Redis sliding window, so it resets continuously (not on a fixed clock boundary). Leave the field empty for no limit.',
    },
    {
      type: 'heading',
      id: 'fallback-endpoints',
      level: 2,
      text: 'Fallback endpoints',
    },
    {
      type: 'paragraph',
      text: 'Select a fallback endpoint when creating or editing an endpoint. If the primary provider returns an error (timeout, 500, rate limit from the provider side), the gateway automatically retries the request using the fallback endpoint. This works for all Playground requests and for non-streaming API requests. Streaming requests sent with a virtual key do not use the fallback yet. A virtual key never falls back to an endpoint, model or provider it is not allowed to use: the request then returns the first endpoint\'s error. A Playground request likewise never falls back to an endpoint that is closed to your role.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Fallback chain',
      text: 'The fallback endpoint can itself have a fallback, forming a chain. The gateway follows the chain until it finds a working endpoint, up to 3 fallbacks after the first attempt. For API requests sent with a virtual key, guardrails run once, before the first attempt, and every fallback receives the already-scanned request. Rules that apply to answers check the answer of whichever endpoint replies, and a refused answer starts no fallback. In the Playground, each attempt is scanned again and counts toward rate limits. Avoid circular chains (A to B to A): they stop after 4 provider calls, each of them logged as a failure.',
    },
    {
      type: 'heading',
      id: 'access-controls',
      level: 2,
      text: 'Role-based access',
    },
    {
      type: 'paragraph',
      text: 'Each endpoint has an allowed roles list (defaults to all 4 roles: Admin, Reviewer, Editor, Auditor). Users only see endpoints their role has access to. This applies to the Endpoints page, the Playground dropdown and any API call that lists endpoints or reads a single endpoint\'s settings; such a read reports an endpoint outside your role as not found.',
    },
    {
      type: 'heading',
      id: 'supported-providers',
      level: 2,
      text: 'Supported providers',
    },
    {
      type: 'paragraph',
      text: 'An endpoint uses a stored provider API key, so it can call models from these providers. The model dropdown lists the models available for the selected provider:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'Direct providers', text: 'OpenAI, Anthropic, Google Gemini, Mistral, xAI, Cohere' },
        { bold: 'Aggregators', text: 'OpenRouter, Together AI' },
        { bold: 'Google Cloud', text: 'Google Vertex AI, for Gemini, Claude and Google text embedding models' },
        { bold: 'Your own server', text: 'Any server that speaks the OpenAI API, such as vLLM, through the Custom (OpenAI-compatible) provider' },
        { bold: 'Not supported yet', text: 'AWS Bedrock and Azure OpenAI' },
      ],
    },
    {
      type: 'callout',
      variant: 'tip',
      title: 'Model format',
      text: 'Models follow the LiteLLM format: "provider/model-name" (e.g., "openai/gpt-4o", "anthropic/claude-sonnet-4-20250514"). For OpenRouter, use "openrouter/provider/model" (e.g., "openrouter/meta-llama/llama-3.3-70b-instruct").',
    },
    {
      type: 'heading',
      id: 'vertex-ai',
      level: 3,
      text: 'Using Google Vertex AI',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Add a Google Vertex AI key with your project and region. See [[Settings]](ai-gateway/settings) for the Google Cloud steps.' },
        { text: 'Create an endpoint, choose Google Vertex AI as the provider and pick a Gemini, Claude or text embedding model.' },
        { text: 'Select the key. The endpoint calls the model in that key\'s project and region.' },
        { text: 'For a chat model, send a test message from the Playground.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Chat completions, with or without streaming, and embeddings work through virtual keys. Guardrails, budgets, rate limits, role access, logs and fallback endpoints apply as they do for other providers. Other Vertex AI models, such as Llama, Mistral, tuned models and models you deployed yourself, can\'t be used. LLM Evals does not use Google Vertex AI keys.',
    },
    {
      type: 'paragraph',
      text: 'Requests can\'t contain Cloud Storage links (`gs://`). Send the file\'s content in the request instead. The Gemini embedding models take up to 100 texts per request.',
    },
    {
      type: 'paragraph',
      text: 'If the first request fails, check four things in Google Cloud: the Vertex AI API is enabled in the project, the service account has the Vertex AI User role (`roles/aiplatform.user`), the model is offered in the key\'s region and, for Claude, the model is enabled in Model Garden.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Cost can differ from your invoice',
      text: 'The gateway calculates cost from list prices. Google charges more for some models in regional and multi-region locations, so the logged cost can be lower than your invoice there. Budgets and spend limits count the logged cost.',
    },
    {
      type: 'heading',
      id: 'custom-server',
      level: 3,
      text: 'Using your own server',
    },
    {
      type: 'paragraph',
      text: 'To route requests to a model you host, add an API key with the provider "Custom (OpenAI-compatible)" in Settings (see the Settings article). Enter the base URL of the server, which usually ends in /v1, for example http://10.0.0.5:8000/v1. The API key is optional, so leave it empty if your server does not check one. The gateway itself must be able to reach that address from where it runs.',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Create an endpoint and choose the custom provider and the key you added.' },
        { text: 'Type the model name exactly as your server expects it, for example meta-llama/Llama-3.1-8B-Instruct. The gateway stores the name as you typed it.' },
        { text: 'Save the endpoint. One key can back several endpoints, for example one for a chat model and one for an embedding model.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Chat completions, with or without streaming, and embeddings work through virtual keys with any OpenAI-compatible SDK. Guardrails, rate limits, role access and request logs apply as they do for other providers. The gateway logs token counts for these requests, but their cost is always $0, so budgets do not limit traffic to your own server. An endpoint\'s provider must match the provider of its key.',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'settings',
          title: 'Settings',
          description: 'Add the API keys that endpoints use to authenticate with providers.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'guardrails',
          title: 'Guardrails',
          description: 'Set up PII detection and content filtering applied to all endpoints.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'virtual-keys',
          title: 'Virtual keys',
          description: 'Restrict which endpoints a developer key can call.',
        },
      ],
    },
  ],
};
