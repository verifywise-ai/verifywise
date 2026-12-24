import type { ArticleContent } from '../../contentTypes';

export const aiGatewaySettingsContent: ArticleContent = {
  blocks: [
    {
      type: 'heading',
      id: 'overview',
      level: 2,
      text: 'Overview',
    },
    {
      type: 'paragraph',
      text: 'The Settings page has five tabs: API keys for LLM providers, Budget (with spend limits), Virtual keys, Guardrail settings (which also covers log retention, log integrity and request body logging) and Suggested risks. Changes take effect immediately.',
    },
    {
      type: 'heading',
      id: 'api-keys',
      level: 2,
      text: 'API keys',
    },
    {
      type: 'paragraph',
      text: 'API keys connect the gateway to LLM providers. Each key is encrypted at rest using AES-256-GCM and is decrypted only inside the gateway, when a request is proxied, a key is verified or the masked value is shown. Keys are scoped to your organization and can be referenced by multiple endpoints.',
    },
    {
      type: 'heading',
      id: 'adding-key',
      level: 3,
      text: 'Adding a key',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Click "Add key"' },
        { text: 'Enter a name (e.g., "Production OpenAI key")' },
        { text: 'Select the provider from the dropdown: OpenAI, Anthropic, Google Gemini, Mistral, xAI, OpenRouter, Together AI, Cohere, Google Vertex AI or Custom (OpenAI-compatible). Azure OpenAI and AWS Bedrock are not supported yet.' },
        { text: 'Paste your API key. Google Vertex AI and the custom provider have fields of their own, described below' },
        { text: 'Click "Add key"' },
      ],
    },
    {
      type: 'heading',
      id: 'vertex-provider-key',
      level: 3,
      text: 'Google Vertex AI keys',
    },
    {
      type: 'paragraph',
      text: 'Use this provider to call Gemini, Claude and Google text embedding models through your own Google Cloud project. First, in Google Cloud:',
    },
    {
      type: 'ordered-list',
      items: [
        { text: 'Enable the Vertex AI API (`aiplatform.googleapis.com`) in the project.' },
        { text: 'Create a service account and give it the Vertex AI User role (`roles/aiplatform.user`) on the project. Newer Google Cloud pages call this role Agent Platform User.' },
        { text: 'To use Claude, open the model in Model Garden and enable it for the project.' },
        { text: 'Create a JSON key for the service account and download it.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'Then click "Add key", choose Google Vertex AI and fill in these fields:',
    },
    {
      type: 'table',
      columns: [
        { key: 'field', label: 'Field', width: '30%' },
        { key: 'description', label: 'What to enter', width: '70%' },
      ],
      rows: [
        { field: 'Project ID', description: 'The Google Cloud project that is called and billed. If it is empty when you paste the key, it is filled in from the key.' },
        { field: 'Region', description: 'A region such as us-central1, or global, us or eu. Requests go only to this location. Not every model is offered in every region, so check Google\'s list of model locations first.' },
        { field: 'Service account key (JSON)', description: 'The whole content of the JSON key file.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'When you save, the gateway asks Google to accept the key. A key Google refuses is not saved. If Google cannot be reached, the key is saved and a notice says it was not checked. Access to the project and its models is checked on the first request, so test the endpoint in the Playground. The key list shows the project, the region and the service account\'s email. It has no edit form: to use another project or region, add a new key.',
    },
    {
      type: 'paragraph',
      text: 'If your deployment allows it, Admins, and custom roles with the LLM keys permission, can leave the service account key empty. The gateway then uses its own Google Cloud identity, and the key list shows "Gateway identity". This is off by default. Whoever runs your deployment turns it on.',
    },
    {
      type: 'heading',
      id: 'custom-provider-key',
      level: 3,
      text: 'Custom (OpenAI-compatible) keys',
    },
    {
      type: 'paragraph',
      text: 'Use this provider for a server you host that speaks the OpenAI API. The Base URL is required: it is the address of the server, usually ending in /v1, for example http://10.0.0.5:8000/v1. The "API key (optional)" field can be left empty. The gateway must be able to reach the address. A trailing slash is removed. Private addresses and localhost are allowed. Addresses that contain credentials, a query string or a fragment are refused, as are cloud metadata addresses.',
    },
    {
      type: 'paragraph',
      text: 'When you save, the gateway checks the key by calling the server\'s /models route. A key the server refuses (401 or 403) is not saved. If the server cannot be reached, or answers but not as an OpenAI-compatible API (often a base URL without /v1), the key is saved anyway and a notice tells you so. The key list has no edit form: to change the base URL of a key through the API, send the API key again with it.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'Key security',
      text: 'API keys are never displayed in full after creation. The key list shows a masked version (the first four and last four characters). For Google Vertex AI it shows the service account\'s email instead, never the private key.',
    },
    {
      type: 'heading',
      id: 'budget',
      level: 2,
      text: 'Budget',
    },
    {
      type: 'paragraph',
      text: 'Budgets set a monthly spending limit across all endpoints. The budget section shows current spend with a progress bar, alert threshold and hard limit status. Spend resets automatically on the 1st of each month.',
    },
    {
      type: 'heading',
      id: 'budget-options',
      level: 3,
      text: 'Budget options',
    },
    {
      type: 'table',
      columns: [
        { key: 'setting', label: 'Setting', width: '25%' },
        { key: 'description', label: 'Description', width: '75%' },
      ],
      rows: [
        { setting: 'Monthly limit', description: 'Maximum spend in USD per month. Must be a positive number.' },
        { setting: 'Alert threshold', description: 'Percentage (0-100) at which the progress bar turns red as a visual warning.' },
        { setting: 'Hard limit', description: 'When enabled, requests are rejected once the budget would be exceeded: API requests sent with a virtual key get HTTP 402, Playground requests get HTTP 429. When disabled, requests continue past the limit; the progress bar stays full and red and the current spend shows the overage.' },
      ],
    },
    {
      type: 'heading',
      id: 'budget-alerts',
      level: 3,
      text: 'Budget alerts',
    },
    {
      type: 'paragraph',
      text: 'When spend crosses the alert threshold percentage, Admins are notified. Alerts are deduplicated per month (only 1 alert per threshold crossing per month). Playground requests and requests sent with a virtual key both trigger the alert. The check runs in the background after the spend is recorded, at most every 30 seconds per budget, so the alert can arrive up to 30 seconds after the request that crossed the threshold. On the 1st of the month no alert is sent until the monthly reset has run, so last month\'s spend never triggers one. The budget spend resets automatically on the 1st of each month via a background job.',
    },
    {
      type: 'heading',
      id: 'spend-limits',
      level: 2,
      text: 'Spend limits',
    },
    {
      type: 'paragraph',
      text: 'Spend limits cap the API calls sent with virtual keys for one key, one team or one end user. Find them on the Budget tab under Spend limits. Admins add, edit and delete limits with Add limit; other roles see the list and this period\'s usage. Limits apply to chat and embedding calls sent with a virtual key, not to the Playground.',
    },
    {
      type: 'table',
      columns: [
        { key: 'setting', label: 'Applies to', width: '25%' },
        { key: 'description', label: 'Which calls count', width: '75%' },
      ],
      rows: [
        { setting: 'Virtual key', description: 'Every call sent with that key.' },
        { setting: 'Tag', description: 'Every call sent with a key that has this tag, for example team = search. Only the tags an Admin set on the key count. Tags an app sends in a request never count, so an app cannot spend another team\'s limit.' },
        { setting: 'End user', description: 'Calls whose user field names this user, or each user on their own when you leave the user empty. The app sends the user field, so the gateway cannot check it. Usage counts per virtual key and user: a user\'s calls through one app do not use up their limit in another. Calls without a user field are not covered.' },
      ],
    },
    {
      type: 'paragraph',
      text: 'A limit can have a budget in USD and a token cap for the period (day, week starting Monday, or month), plus tokens per minute and requests per minute. Set at least one. Every limit that applies to a call must allow it, and so must the organization budget.',
    },
    {
      type: 'paragraph',
      text: 'A call is let through while the period\'s usage is under the budget and token cap, counting calls still running at their estimate. A call that is let through can take usage past the cap, so a cap can be passed by the calls admitted just before it was reached. Once a cap is reached, calls get HTTP 402 until the next period starts. Tokens per minute and requests per minute caps answer HTTP 429. If the rate limit service is unavailable, calls get HTTP 503 or go through uncounted, depending on the deployment\'s rate limit setting.',
    },
    {
      type: 'heading',
      id: 'guardrail-settings',
      level: 2,
      text: 'Guardrail settings',
    },
    {
      type: 'paragraph',
      text: 'These settings control the global behavior of guardrail scanning. They apply to all guardrail rules regardless of type.',
    },
    {
      type: 'heading',
      id: 'error-behavior',
      level: 3,
      text: 'Error behavior',
    },
    {
      type: 'paragraph',
      text: 'Controls what happens when the guardrail scanner itself fails (e.g., the AI Gateway service is temporarily unavailable):',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'PII scan on error: Block (default)', text: 'If PII scanning fails, all requests are blocked. Fail-closed. Recommended for regulated environments. A message that is too long to check is blocked with either choice.' },
        { bold: 'Content filter on error: Allow (default)', text: 'If content filtering fails, requests go through. Fail-open. Prevents a scanner outage from blocking all AI traffic.' },
      ],
    },
    {
      type: 'heading',
      id: 'replacement-text',
      level: 3,
      text: 'Replacement text',
    },
    {
      type: 'paragraph',
      text: 'When a guardrail masks content, these settings control the replacement text:',
    },
    {
      type: 'bullet-list',
      items: [
        { bold: 'PII replacement format', text: 'Default: "<ENTITY_TYPE>". The placeholder ENTITY_TYPE is replaced with the detected type (e.g., "<EMAIL_ADDRESS>", "<CREDIT_CARD>").' },
        { bold: 'Content filter replacement', text: 'Default: "[REDACTED]". A fixed string that replaces any matched keyword or regex pattern.' },
      ],
    },
    {
      type: 'heading',
      id: 'log-retention',
      level: 3,
      text: 'Audit log retention',
    },
    {
      type: 'paragraph',
      text: 'Guardrail detection logs record every blocked or masked request for compliance auditing. Set how long to keep them in "Retention period (days)" and how long to keep spend logs in "Spend log retention (days)"; both default to 90 days. Logs are only deleted automatically when "Delete automatically" is on, which it is not by default; when it is on, logs older than their retention period are deleted every day. Use the "Purge old logs" button to delete guardrail logs older than the retention period right away.',
    },
    {
      type: 'callout',
      variant: 'warning',
      title: 'Log purge is irreversible',
      text: 'Purged logs cannot be recovered. Ensure your retention period meets your organization\'s compliance requirements before reducing it.',
    },
    {
      type: 'heading',
      id: 'log-integrity',
      level: 3,
      text: 'Log integrity',
    },
    {
      type: 'paragraph',
      text: 'Spend logs (with the prompts and responses, when body logging is on), guardrail logs and Agent Control logs are sealed in hash-chained batches every 10 minutes, once they have settled: after an hour, or a day for Agent Control logs, which get the tool result later. A sealed log cannot be edited, and it can only be deleted by retention or with the demo data, which is recorded. Retention deletes whole sealed batches, so a log can stay a little past its retention period until its whole batch is old enough.',
    },
    {
      type: 'paragraph',
      text: 'The Log integrity card shows, for each kind of log, what is sealed and up to when, how many logs are waiting to be sealed, and the latest seal hash. Click "Verify logs" to recompute every seal. "Intact" means no sealed log was changed or deleted outside retention; "Changed" names the time range of the first batch that no longer matches its seal. Admins and Auditors see the card.',
    },
    {
      type: 'callout',
      variant: 'info',
      title: 'What verification covers',
      text: 'Verification detects logs changed or deleted through VerifyWise or by mistake. Seals are stored in the same database as the logs, so someone with full access to that database could rewrite both together. To catch that too, your administrator can set LOG_SEAL_ANCHOR_DATABASE_URL: every seal is then copied to a second database the gateway can only add to, and verification compares each seal with its copy. A seal is copied within 10 minutes of being made. The card says whether the copy is on.',
    },
    {
      type: 'paragraph',
      text: 'Your deployment can also copy the sealed logs every night to a locked bucket your organization owns, where they cannot be changed or deleted until the bucket\'s retention period ends. The "Locked copy in your bucket" section of the card shows how far the copy reaches. See [[Locked copy of your logs]](ai-gateway/locked-log-copy).',
    },
    {
      type: 'article-links',
      title: 'Related articles',
      items: [
        {
          collectionId: 'ai-gateway',
          articleId: 'guardrails',
          title: 'Guardrails',
          description: 'Create and manage the PII and content filter rules configured here.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'endpoints',
          title: 'Endpoints',
          description: 'Endpoints reference the API keys managed in settings.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'virtual-keys',
          title: 'Virtual keys',
          description: 'Virtual keys have their own per-key budgets separate from the org budget.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'logs',
          title: 'Logs',
          description: 'Request and response body logging is controlled by settings on this page.',
        },
        {
          collectionId: 'ai-gateway',
          articleId: 'locked-log-copy',
          title: 'Locked copy of your logs',
          description: 'Set up and check the nightly copy of sealed logs to a locked bucket.',
        },
      ],
    },
  ],
};
